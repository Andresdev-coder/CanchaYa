import { z } from "zod";
import { BILLING } from "../../config/billing";
import { env } from "../../config/env";
import { mercadoPago, type Preapproval } from "../../config/mercadopago";
import { prisma } from "../../config/prisma";
import type { BillingMethod, SubscriptionStatus } from "../../generated/prisma/client";
import { AppError } from "../../middlewares/errorHandler";
import { accessState, activeUntil, addMonths } from "./access";
import { manualPaymentSchema, subscribeSchema } from "./billing.schemas";

const STATUS: Record<string, SubscriptionStatus> = {
  pending: "PENDING",
  authorized: "AUTHORIZED",
  paused: "PAUSED",
  cancelled: "CANCELLED",
  canceled: "CANCELLED",
};

/** Lo que ven el dueño y sus empleados del plan. El detalle de la suscripción y los pagos, solo el dueño. */
export async function overview(establishmentId: string, isOwner: boolean, now = new Date()) {
  const e = await prisma.establishment.findUniqueOrThrow({ where: { id: establishmentId } });
  const access = accessState(e, now);
  const base = {
    ...access,
    trialEndsAt: e.trialEndsAt,
    paidUntil: e.paidUntil,
    monthlyPrice: BILLING.monthlyPrice,
    warnDaysBefore: BILLING.warnDaysBefore,
  };
  if (!isOwner) return base;

  const [subscription, payments] = await Promise.all([
    prisma.subscription.findFirst({
      where: { establishmentId, status: { in: ["AUTHORIZED", "PAUSED", "PENDING"] } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.subscriptionPayment.findMany({ where: { establishmentId }, orderBy: { paidAt: "desc" }, take: 12 }),
  ]);
  return {
    ...base,
    paymentsEnabled: mercadoPago.configured(),
    subscription: subscription && {
      status: subscription.status,
      payerEmail: subscription.payerEmail,
      amount: subscription.amount,
      nextPaymentDate: subscription.nextPaymentDate,
    },
    payments: payments.map((p) => ({
      id: p.id,
      method: p.method,
      amount: p.amount,
      months: p.months,
      paidAt: p.paidAt,
      coversUntil: p.coversUntil,
    })),
  };
}

/**
 * Crea la suscripción en Mercado Pago y devuelve la página donde el dueño la completa. El primer cobro cae cuando
 * se acaba lo que ya tiene (la prueba o el mes pagado); si ya venció, es inmediato.
 */
export async function subscribe(establishmentId: string, input: z.infer<typeof subscribeSchema>, now = new Date()) {
  if (!mercadoPago.configured()) throw new AppError(503, "Los pagos en línea todavía no están disponibles.");

  const e = await prisma.establishment.findUniqueOrThrow({ where: { id: establishmentId } });
  const current = await prisma.subscription.findFirst({ where: { establishmentId, status: "AUTHORIZED" } });
  if (current) throw new AppError(409, "Ya tienes una suscripción activa.");

  const until = activeUntil(e);
  // Mercado Pago pide que la fecha esté en el futuro: si queda menos de una hora, el primer cobro es inmediato.
  const startDate = until.getTime() - now.getTime() > 60 * 60 * 1000 ? until : undefined;
  let pre: Preapproval;
  try {
    pre = await mercadoPago.createPreapproval({
      reason: `CanchaYa · plan mensual · ${e.name}`.slice(0, 120),
      externalReference: establishmentId,
      payerEmail: input.payerEmail,
      amount: BILLING.monthlyPrice,
      startDate,
      backUrl: `${(env.SITE_URL ?? env.CORS_ORIGIN).replace(/\/$/, "")}/app/plan`,
    });
  } catch (err) {
    console.error("Mercado Pago no creó la suscripción", err);
    throw new AppError(502, "No pudimos abrir Mercado Pago. Revisa el correo e inténtalo de nuevo en un momento.");
  }
  if (!pre.init_point) throw new AppError(502, "Mercado Pago no devolvió la página de pago. Inténtalo de nuevo.");

  // Las que quedaron sin completar se reemplazan por esta.
  const stale = await prisma.subscription.findMany({ where: { establishmentId, status: "PENDING" } });
  await prisma.subscription.create({
    data: {
      establishmentId,
      providerId: pre.id,
      status: STATUS[pre.status] ?? "PENDING",
      payerEmail: input.payerEmail,
      amount: BILLING.monthlyPrice,
      nextPaymentDate: pre.next_payment_date ? new Date(pre.next_payment_date) : null,
    },
  });
  await cancelQuietly(stale.map((s) => s.providerId));
  return { initPoint: pre.init_point };
}

/** Cancela la suscripción: no habrá más cobros. Lo que ya está pagado sigue funcionando hasta su fecha. */
export async function cancel(establishmentId: string) {
  const subs = await prisma.subscription.findMany({
    where: { establishmentId, status: { in: ["AUTHORIZED", "PAUSED", "PENDING"] } },
  });
  if (subs.length === 0) throw new AppError(404, "No tienes una suscripción activa.");
  for (const s of subs) {
    try {
      await mercadoPago.cancelPreapproval(s.providerId);
    } catch (err) {
      // Si Mercado Pago ya no la tiene, igual queda cancelada aquí; cualquier otro error se reporta.
      if ((err as { status?: number }).status !== 404) {
        throw new AppError(502, "Mercado Pago no respondió. Inténtalo de nuevo en un momento.");
      }
    }
    await prisma.subscription.update({ where: { id: s.id }, data: { status: "CANCELLED" } });
  }
  return overview(establishmentId, true);
}

/** Pide a Mercado Pago el estado real de las suscripciones pendientes (al volver de pagar, sin esperar el aviso). */
export async function syncPending(establishmentId: string) {
  const pending = await prisma.subscription.findMany({ where: { establishmentId, status: "PENDING" } });
  for (const s of pending) {
    try {
      await applyPreapproval(await mercadoPago.getPreapproval(s.providerId));
    } catch (err) {
      console.error("No se pudo consultar la suscripción en Mercado Pago", err);
    }
  }
}

/**
 * Atiende un aviso de Mercado Pago. Nunca se cree lo que trae el aviso: con su id se consulta a Mercado Pago el
 * dato real. Así un aviso falso no puede marcar nada como pagado.
 */
export async function handleNotification(type: string, dataId: string, now = new Date()) {
  if (type === "subscription_preapproval") {
    await applyPreapproval(await mercadoPago.getPreapproval(dataId));
  } else if (type === "subscription_authorized_payment") {
    const charge = await mercadoPago.getAuthorizedPayment(dataId);
    if (charge.payment?.status !== "approved") return;

    const subscription = await prisma.subscription.findUnique({ where: { providerId: charge.preapproval_id } });
    if (!subscription) {
      console.error("Cobro de una suscripción que CanchaYa no conoce", charge.preapproval_id);
      return;
    }
    await recordPayment({
      establishmentId: subscription.establishmentId,
      method: "MERCADOPAGO",
      providerId: String(charge.id),
      amount: Math.round(Number(charge.transaction_amount)),
      months: 1,
      now,
    });
  }
  // Otros tipos de aviso no le interesan a CanchaYa.
}

/** Un pago manual (Nequi, efectivo), registrado por quien administra CanchaYa. */
export async function recordManualPayment(establishmentId: string, input: z.infer<typeof manualPaymentSchema>) {
  const exists = await prisma.establishment.findUnique({ where: { id: establishmentId }, select: { id: true } });
  if (!exists) throw new AppError(404, "Establecimiento no encontrado");
  await recordPayment({ establishmentId, method: "MANUAL", amount: input.amount, months: input.months, note: input.note });
  return overview(establishmentId, true);
}

async function applyPreapproval(pre: Preapproval) {
  const subscription = await prisma.subscription.findUnique({ where: { providerId: pre.id } });
  if (!subscription) {
    console.error("Aviso de una suscripción que CanchaYa no conoce", pre.id);
    return;
  }
  const status = STATUS[pre.status] ?? subscription.status;
  await prisma.subscription.update({
    where: { id: subscription.id },
    data: { status, nextPaymentDate: pre.next_payment_date ? new Date(pre.next_payment_date) : null },
  });

  // Al quedar autorizada, ninguna otra suscripción del mismo establecimiento debe seguir cobrando.
  if (status === "AUTHORIZED") {
    const others = await prisma.subscription.findMany({
      where: { establishmentId: subscription.establishmentId, id: { not: subscription.id }, status: { in: ["AUTHORIZED", "PENDING", "PAUSED"] } },
    });
    await cancelQuietly(others.map((o) => o.providerId));
  }
}

async function cancelQuietly(providerIds: string[]) {
  for (const providerId of providerIds) {
    try {
      await mercadoPago.cancelPreapproval(providerId);
    } catch (err) {
      console.error("No se pudo cancelar una suscripción vieja en Mercado Pago", providerId, err);
    }
    await prisma.subscription.update({ where: { providerId }, data: { status: "CANCELLED" } });
  }
}

/**
 * Registra un pago y corre la fecha de vencimiento. Si todavía estaba vigente, los meses se suman al final; si ya
 * había vencido, cuentan desde hoy. El mismo cobro de Mercado Pago dos veces no cuenta doble.
 */
async function recordPayment(p: {
  establishmentId: string;
  method: BillingMethod;
  providerId?: string;
  amount: number;
  months: number;
  note?: string;
  now?: Date;
}) {
  const now = p.now ?? new Date();
  await prisma.$transaction(async (tx) => {
    // Bloquea el establecimiento: dos pagos a la vez no deben calcular la fecha sobre el mismo valor viejo.
    await tx.$queryRaw`SELECT id FROM "Establishment" WHERE id = ${p.establishmentId} FOR UPDATE`;
    if (p.providerId && (await tx.subscriptionPayment.findUnique({ where: { providerId: p.providerId } }))) return;

    const e = await tx.establishment.findUniqueOrThrow({ where: { id: p.establishmentId } });
    const from = activeUntil(e) > now ? activeUntil(e) : now;
    const coversUntil = addMonths(from, p.months);
    await tx.subscriptionPayment.create({
      data: {
        establishmentId: p.establishmentId,
        method: p.method,
        providerId: p.providerId,
        amount: p.amount,
        months: p.months,
        note: p.note,
        coversUntil,
        paidAt: now,
      },
    });
    await tx.establishment.update({ where: { id: p.establishmentId }, data: { paidUntil: coversUntil } });
  });
}
