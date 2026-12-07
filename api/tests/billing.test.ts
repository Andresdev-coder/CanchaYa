import { createHmac } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app";
import { BILLING } from "../src/config/billing";
import { env } from "../src/config/env";
import { mercadoPago, type AuthorizedPayment, type Preapproval } from "../src/config/mercadopago";
import { accessState, addMonths } from "../src/modules/billing/access";
import { addStaff, bookableTenant, dayFromNow, http, ok, prisma, registerTenant, slotAt, bookOnline } from "./helpers";

const DAY = 86_400_000;
const SECRET = "secreto-de-webhooks";

// Mercado Pago de mentira: guarda lo que se le pide y responde lo que cada prueba prepara.
const preapprovals = new Map<string, Preapproval>();
const charges = new Map<string, AuthorizedPayment>();
let create: ReturnType<typeof vi.spyOn>;
let cancelSpy: ReturnType<typeof vi.spyOn>;
let seq = 0;

beforeEach(() => {
  vi.spyOn(mercadoPago, "configured").mockReturnValue(true);
  vi.spyOn(mercadoPago, "webhookSecret").mockReturnValue(SECRET);
  create = vi.spyOn(mercadoPago, "createPreapproval").mockImplementation(async (p) => {
    const pre = { id: `pre-${++seq}`, status: "pending", init_point: `https://mp.example/checkout/${seq}`, external_reference: p.externalReference };
    preapprovals.set(pre.id, pre);
    return pre;
  });
  vi.spyOn(mercadoPago, "getPreapproval").mockImplementation(async (id) => preapprovals.get(id)!);
  cancelSpy = vi.spyOn(mercadoPago, "cancelPreapproval").mockImplementation(async (id) => {
    const pre = { ...preapprovals.get(id)!, status: "cancelled" };
    preapprovals.set(id, pre);
    return pre;
  });
  vi.spyOn(mercadoPago, "getAuthorizedPayment").mockImplementation(async (id) => charges.get(id)!);
});
afterEach(() => vi.restoreAllMocks());

/** Un aviso firmado como lo firma Mercado Pago. */
function notify(type: string, dataId: string, secret = SECRET) {
  const ts = String(Math.floor(Date.now() / 1000));
  const requestId = `req-${Math.random()}`;
  const v1 = createHmac("sha256", secret).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest("hex");
  return request(app)
    .post(`/billing/webhook?data.id=${dataId}&type=${type}`)
    .set("x-signature", `ts=${ts},v1=${v1}`)
    .set("x-request-id", requestId)
    .send({ type, action: "updated", data: { id: dataId } });
}

async function subscribed() {
  const owner = await registerTenant();
  ok(await http.post(owner.token, "/billing/subscribe", { payerEmail: "Paga@Correo.com" }), 200);
  const sub = await prisma.subscription.findFirstOrThrow({ where: { establishmentId: owner.establishmentId } });
  return { owner, sub };
}

/** Mercado Pago autoriza la suscripción y cobra un mes. */
async function approveCharge(preId: string, chargeId: string, status = "approved") {
  preapprovals.set(preId, { ...preapprovals.get(preId)!, status: "authorized" });
  ok(await notify("subscription_preapproval", preId), 200);
  charges.set(chargeId, { id: chargeId, preapproval_id: preId, transaction_amount: BILLING.monthlyPrice, payment: { id: 1, status } });
  return notify("subscription_authorized_payment", chargeId);
}

describe("estado del plan", () => {
  it("suma meses sin desbordar al mes siguiente", () => {
    expect(addMonths(new Date("2027-01-31T12:00:00Z"), 1).toISOString()).toBe("2027-02-28T12:00:00.000Z");
    expect(addMonths(new Date("2028-01-31T12:00:00Z"), 1).toISOString()).toBe("2028-02-29T12:00:00.000Z");
    expect(addMonths(new Date("2027-03-15T05:00:00Z"), 12).toISOString()).toBe("2028-03-15T05:00:00.000Z");
  });

  it("prueba, pagado, gracia y pausa", () => {
    const now = new Date("2027-01-10T12:00:00Z");
    const at = (days: number) => new Date(now.getTime() + days * DAY);
    expect(accessState({ trialEndsAt: at(3), paidUntil: null }, now)).toMatchObject({ state: "TRIAL", daysLeft: 3 });
    expect(accessState({ trialEndsAt: at(-40), paidUntil: at(10) }, now).state).toBe("ACTIVE");
    expect(accessState({ trialEndsAt: at(-2), paidUntil: null }, now).state).toBe("GRACE");
    expect(accessState({ trialEndsAt: at(-(BILLING.graceDays + 1)), paidUntil: null }, now).state).toBe("PAUSED");
  });

  it(`al registrarse empieza una prueba de ${BILLING.trialDays} días`, async () => {
    const owner = await registerTenant();
    const plan = ok(await http.get(owner.token, "/billing"), 200);
    expect(plan.state).toBe("TRIAL");
    expect(plan.daysLeft).toBe(BILLING.trialDays);
    expect(plan.monthlyPrice).toBe(BILLING.monthlyPrice);
    expect(plan.subscription).toBeNull();
  });

  it("el empleado ve el estado (para los avisos) pero no la suscripción ni los pagos", async () => {
    const owner = await registerTenant();
    const staff = await addStaff(owner.establishmentId);
    const plan = ok(await http.get(staff, "/billing"), 200);
    expect(plan.state).toBe("TRIAL");
    expect(plan).not.toHaveProperty("subscription");
    expect(plan).not.toHaveProperty("payments");
    expect((await http.post(staff, "/billing/subscribe", { payerEmail: "x@test.com" })).status).toBe(403);
  });
});

describe("suscribirse con Mercado Pago", () => {
  it("crea la suscripción para cobrar cuando termina la prueba, y devuelve la página de Mercado Pago", async () => {
    const owner = await registerTenant();
    const res = ok(await http.post(owner.token, "/billing/subscribe", { payerEmail: " Paga@Correo.com " }), 200);
    expect(res.initPoint).toMatch(/^https:\/\/mp\.example\/checkout\//);

    const e = await prisma.establishment.findUniqueOrThrow({ where: { id: owner.establishmentId } });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        externalReference: owner.establishmentId,
        payerEmail: "paga@correo.com",
        amount: BILLING.monthlyPrice,
        startDate: e.trialEndsAt,
        backUrl: `${env.CORS_ORIGIN}/app/plan`,
      }),
    );
    const plan = ok(await http.get(owner.token, "/billing"), 200);
    expect(plan.subscription).toMatchObject({ status: "PENDING", payerEmail: "paga@correo.com", amount: BILLING.monthlyPrice });
  });

  it("si ya venció, el primer cobro es inmediato", async () => {
    const owner = await registerTenant();
    await prisma.establishment.update({ where: { id: owner.establishmentId }, data: { trialEndsAt: new Date(Date.now() - DAY) } });
    ok(await http.post(owner.token, "/billing/subscribe", { payerEmail: "paga@correo.com" }), 200);
    expect(create.mock.calls.at(-1)![0].startDate).toBeUndefined();
  });

  it("sin Mercado Pago configurado responde 503", async () => {
    vi.spyOn(mercadoPago, "configured").mockReturnValue(false);
    const owner = await registerTenant();
    expect((await http.post(owner.token, "/billing/subscribe", { payerEmail: "paga@correo.com" })).status).toBe(503);
  });

  it("volver a suscribirse reemplaza la pendiente; con una ya autorizada, responde 409", async () => {
    const { owner, sub } = await subscribed();
    ok(await http.post(owner.token, "/billing/subscribe", { payerEmail: "paga@correo.com" }), 200);
    expect(cancelSpy).toHaveBeenCalledWith(sub.providerId);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe("CANCELLED");

    const latest = await prisma.subscription.findFirstOrThrow({ where: { establishmentId: owner.establishmentId, status: "PENDING" } });
    preapprovals.set(latest.providerId, { ...preapprovals.get(latest.providerId)!, status: "authorized" });
    ok(await notify("subscription_preapproval", latest.providerId), 200);
    expect((await http.post(owner.token, "/billing/subscribe", { payerEmail: "paga@correo.com" })).status).toBe(409);
  });

  it("al volver de Mercado Pago, ?sync=1 consulta el estado real sin esperar el aviso", async () => {
    const { owner, sub } = await subscribed();
    preapprovals.set(sub.providerId, { ...preapprovals.get(sub.providerId)!, status: "authorized" });
    const plan = ok(await http.get(owner.token, "/billing?sync=1"), 200);
    expect(plan.subscription.status).toBe("AUTHORIZED");
  });

  it("cancelar la cancela en Mercado Pago; lo que ya está pagado sigue funcionando", async () => {
    const { owner, sub } = await subscribed();
    ok(await approveCharge(sub.providerId, "c-cancel"), 200);
    const plan = ok(await http.post(owner.token, "/billing/cancel"), 200);
    expect(cancelSpy).toHaveBeenCalledWith(sub.providerId);
    expect(plan.subscription).toBeNull();
    expect(plan.state).toBe("ACTIVE"); // ya pagó: queda activo hasta el final del mes pagado
    expect(plan.paidUntil).not.toBeNull();
  });
});

describe("avisos de Mercado Pago", () => {
  it("un cobro aprobado corre el vencimiento un mes desde el final de la prueba", async () => {
    const { owner, sub } = await subscribed();
    ok(await approveCharge(sub.providerId, "c-1"), 200);

    const e = await prisma.establishment.findUniqueOrThrow({ where: { id: owner.establishmentId } });
    expect(e.paidUntil!.toISOString()).toBe(addMonths(e.trialEndsAt, 1).toISOString());
    const plan = ok(await http.get(owner.token, "/billing"), 200);
    expect(plan.subscription.status).toBe("AUTHORIZED");
    expect(plan.payments).toEqual([expect.objectContaining({ method: "MERCADOPAGO", amount: BILLING.monthlyPrice, months: 1 })]);
  });

  it("el mismo aviso dos veces no cuenta doble", async () => {
    const { owner, sub } = await subscribed();
    ok(await approveCharge(sub.providerId, "c-dup"), 200);
    ok(await notify("subscription_authorized_payment", "c-dup"), 200);
    expect(await prisma.subscriptionPayment.count({ where: { establishmentId: owner.establishmentId } })).toBe(1);
  });

  it("un cobro rechazado no cambia nada", async () => {
    const { owner, sub } = await subscribed();
    ok(await approveCharge(sub.providerId, "c-rej", "rejected"), 200);
    expect((await prisma.establishment.findUniqueOrThrow({ where: { id: owner.establishmentId } })).paidUntil).toBeNull();
  });

  it("si el establecimiento ya estaba vencido, el mes cuenta desde hoy", async () => {
    const { owner, sub } = await subscribed();
    await prisma.establishment.update({ where: { id: owner.establishmentId }, data: { trialEndsAt: new Date(Date.now() - 20 * DAY) } });
    const before = Date.now();
    ok(await approveCharge(sub.providerId, "c-late"), 200);
    const e = await prisma.establishment.findUniqueOrThrow({ where: { id: owner.establishmentId } });
    expect(e.paidUntil!.getTime()).toBeGreaterThanOrEqual(addMonths(new Date(before), 1).getTime() - 1000);
    expect(ok(await http.get(owner.token, "/billing"), 200).state).toBe("ACTIVE");
  });

  it("con firma equivocada o sin firma se rechaza (401) y no se consulta nada", async () => {
    const getPre = vi.spyOn(mercadoPago, "getPreapproval");
    expect((await notify("subscription_preapproval", "pre-x", "otra-clave")).status).toBe(401);
    expect((await request(app).post("/billing/webhook?data.id=pre-x&type=subscription_preapproval").send({})).status).toBe(401);
    expect(getPre).not.toHaveBeenCalled();
  });

  it("sin la clave secreta configurada, los avisos se rechazan (503)", async () => {
    vi.spyOn(mercadoPago, "webhookSecret").mockReturnValue(null);
    expect((await notify("subscription_preapproval", "pre-x")).status).toBe(503);
  });

  it("un aviso firmado de un cobro que no aparece aprobado en Mercado Pago no marca nada como pagado", async () => {
    // Aunque alguien consiguiera firmar, CanchaYa consulta el cobro real: aquí Mercado Pago dice que no se pagó.
    const { owner, sub } = await subscribed();
    charges.set("c-fake", { id: "c-fake", preapproval_id: sub.providerId, transaction_amount: 79_900, payment: null });
    ok(await notify("subscription_authorized_payment", "c-fake"), 200);
    expect((await prisma.establishment.findUniqueOrThrow({ where: { id: owner.establishmentId } })).paidUntil).toBeNull();
  });

  it("al autorizarse una suscripción, se cancelan las demás del mismo establecimiento", async () => {
    const { owner, sub } = await subscribed();
    const other = await prisma.subscription.create({
      data: { establishmentId: owner.establishmentId, providerId: "pre-vieja", status: "AUTHORIZED", payerEmail: "x@test.com", amount: 79_900 },
    });
    preapprovals.set("pre-vieja", { id: "pre-vieja", status: "authorized" });
    preapprovals.set(sub.providerId, { ...preapprovals.get(sub.providerId)!, status: "authorized" });
    ok(await notify("subscription_preapproval", sub.providerId), 200);
    expect(cancelSpy).toHaveBeenCalledWith("pre-vieja");
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: other.id } })).status).toBe("CANCELLED");
  });
});

describe("plan pausado por falta de pago", () => {
  it("la página pública se ve pero no recibe reservas; el dueño sí puede anotar reservas en su agenda", async () => {
    const { owner, court } = await bookableTenant();
    const date = dayFromNow(2);
    const slot = await slotAt(owner.slug, court.id, date, "08:00");
    await prisma.establishment.update({
      where: { id: owner.establishmentId },
      data: { trialEndsAt: new Date(Date.now() - (BILLING.graceDays + 1) * DAY) },
    });

    const page = ok(await request(app).get(`/public/${owner.slug}`), 200);
    expect(page.establishment.acceptingBookings).toBe(false);
    const res = await bookOnline(owner.slug, { courtId: court.id, start: slot.start });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain("no está recibiendo reservas en línea");

    const manual = await http.post(owner.token, "/bookings", { courtId: court.id, start: slot.start, name: "Cliente", phone: "3101234567" });
    expect(manual.status).toBe(201);
    expect(ok(await http.get(owner.token, "/billing"), 200).state).toBe("PAUSED");
  });

  it("en los días de gracia todo sigue funcionando", async () => {
    const { owner, court } = await bookableTenant();
    await prisma.establishment.update({ where: { id: owner.establishmentId }, data: { trialEndsAt: new Date(Date.now() - DAY) } });
    expect(ok(await request(app).get(`/public/${owner.slug}`), 200).establishment.acceptingBookings).toBe(true);
    const slot = await slotAt(owner.slug, court.id, dayFromNow(2), "09:00");
    expect((await bookOnline(owner.slug, { courtId: court.id, start: slot.start })).status).toBe(201);
  });
});

describe("administración de CanchaYa", () => {
  let admin: Awaited<ReturnType<typeof registerTenant>>;
  beforeEach(async () => {
    admin = await registerTenant();
    env.PLATFORM_ADMIN_EMAILS.push(admin.email);
  });
  afterEach(() => {
    env.PLATFORM_ADMIN_EMAILS.splice(env.PLATFORM_ADMIN_EMAILS.indexOf(admin.email), 1);
  });

  it("solo quien administra CanchaYa entra; a los demás les responde 404", async () => {
    const other = await registerTenant();
    expect((await http.get(other.token, "/admin/establishments")).status).toBe(404);
    expect(ok(await http.get(other.token, "/auth/me"), 200).user.isPlatformAdmin).toBe(false);
    expect(ok(await http.get(admin.token, "/auth/me"), 200).user.isPlatformAdmin).toBe(true);
  });

  it("lista los establecimientos con su dueño y su estado", async () => {
    const owner = await registerTenant("Complejo Para Listar");
    const list = ok(await http.get(admin.token, "/admin/establishments"), 200);
    expect(list.find((e: { id: string }) => e.id === owner.establishmentId)).toMatchObject({
      name: "Complejo Para Listar",
      state: "TRIAL",
      owner: { email: owner.email },
    });
  });

  it("un pago manual (Nequi) reactiva un establecimiento pausado", async () => {
    const owner = await registerTenant();
    await prisma.establishment.update({ where: { id: owner.establishmentId }, data: { trialEndsAt: new Date(Date.now() - 30 * DAY) } });
    expect(ok(await http.get(owner.token, "/billing"), 200).state).toBe("PAUSED");

    ok(await http.post(admin.token, `/admin/establishments/${owner.establishmentId}/payments`, { months: 2, amount: 159_800, note: "Nequi" }), 201);
    const plan = ok(await http.get(owner.token, "/billing"), 200);
    expect(plan.state).toBe("ACTIVE");
    expect(plan.daysLeft).toBeGreaterThanOrEqual(58);
    expect(plan.payments[0]).toMatchObject({ method: "MANUAL", amount: 159_800, months: 2 });
  });

  it("el dueño no puede registrarse pagos a sí mismo", async () => {
    const owner = await registerTenant();
    expect((await http.post(owner.token, `/admin/establishments/${owner.establishmentId}/payments`, { months: 12, amount: 0 })).status).toBe(404);
  });
});

describe("errores de Mercado Pago", () => {
  it("si Mercado Pago rechaza la suscripción, responde 502 con un mensaje claro y no guarda nada", async () => {
    vi.spyOn(mercadoPago, "createPreapproval").mockRejectedValue(new Error("Mercado Pago respondió 400"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const owner = await registerTenant();
    const res = await http.post(owner.token, "/billing/subscribe", { payerEmail: "paga@correo.com" });
    expect(res.status).toBe(502);
    expect(res.body.message).toContain("No pudimos abrir Mercado Pago");
    expect(await prisma.subscription.count({ where: { establishmentId: owner.establishmentId } })).toBe(0);
  });
});
