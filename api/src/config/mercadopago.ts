import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { env } from "./env";

const API = "https://api.mercadopago.com";

/** Una suscripción de Mercado Pago ("preapproval"). Solo los campos que usa CanchaYa. */
export interface Preapproval {
  id: string;
  status: string;
  init_point?: string;
  external_reference?: string | null;
  next_payment_date?: string | null;
}

/** Un cobro de una suscripción. El dinero se movió si `payment.status` es "approved". */
export interface AuthorizedPayment {
  id: number | string;
  preapproval_id: string;
  external_reference?: string | null;
  transaction_amount: number | string;
  status?: string;
  payment?: { id: number | string; status: string } | null;
}

export interface NewPreapproval {
  reason: string;
  externalReference: string;
  payerEmail: string;
  amount: number;
  /** Fecha del primer cobro. Sin ella, el primer cobro es inmediato. */
  startDate?: Date;
  backUrl: string;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!env.MP_ACCESS_TOKEN) throw new Error("Mercado Pago no está configurado");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      // Si el pedido se repite por un reintento, Mercado Pago no crea dos veces lo mismo.
      ...(method === "POST" ? { "X-Idempotency-Key": randomUUID() } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => null)) as T & { message?: string };
  if (!res.ok) {
    const error = new Error(`Mercado Pago respondió ${res.status}: ${data?.message ?? "sin detalle"}`);
    (error as Error & { status?: number }).status = res.status;
    throw error;
  }
  return data;
}

/**
 * Lo poco que CanchaYa necesita de Mercado Pago, sin su SDK. Es un objeto para que las pruebas reemplacen cada
 * función y no dependan de la red ni de una cuenta real.
 */
export const mercadoPago = {
  configured() {
    return Boolean(env.MP_ACCESS_TOKEN);
  },

  webhookSecret(): string | null {
    return env.MP_WEBHOOK_SECRET ?? null;
  },

  /** Crea la suscripción pendiente: el dueño la completa en `init_point`, la página de Mercado Pago. */
  createPreapproval(p: NewPreapproval) {
    return call<Preapproval>("POST", "/preapproval", {
      reason: p.reason,
      external_reference: p.externalReference,
      payer_email: p.payerEmail,
      back_url: p.backUrl,
      status: "pending",
      auto_recurring: {
        frequency: 1,
        frequency_type: "months",
        transaction_amount: p.amount,
        currency_id: "COP",
        ...(p.startDate ? { start_date: p.startDate.toISOString() } : {}),
      },
    });
  },

  getPreapproval(id: string) {
    return call<Preapproval>("GET", `/preapproval/${encodeURIComponent(id)}`);
  },

  cancelPreapproval(id: string) {
    return call<Preapproval>("PUT", `/preapproval/${encodeURIComponent(id)}`, { status: "cancelled" });
  },

  getAuthorizedPayment(id: string) {
    return call<AuthorizedPayment>("GET", `/authorized_payments/${encodeURIComponent(id)}`);
  },

  /**
   * Comprueba que un aviso (webhook) lo mandó Mercado Pago, como lo hace su SDK oficial: HMAC-SHA256 de
   * "id:{data.id};request-id:{x-request-id};ts:{ts};" con la clave secreta, comparado con v1 de x-signature.
   */
  verifySignature(a: { xSignature?: string; xRequestId?: string; dataId?: string; secret: string }) {
    const parts = Object.fromEntries(
      (a.xSignature ?? "")
        .split(",")
        .map((p) => p.split("=").map((s) => s.trim()))
        .filter(([k, v]) => k && v)
        .map(([k, v]) => [k.toLowerCase(), v]),
    );
    const ts = parts["ts"];
    const v1 = parts["v1"];
    if (!ts || !/^\d+$/.test(ts) || !v1) return false;

    const manifest =
      [a.dataId ? `id:${a.dataId}` : null, a.xRequestId ? `request-id:${a.xRequestId}` : null, `ts:${ts}`]
        .filter(Boolean)
        .join(";") + ";";
    const expected = createHmac("sha256", a.secret).update(manifest).digest("hex");
    return expected.length === v1.length && timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
  },
};
