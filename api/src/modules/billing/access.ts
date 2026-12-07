import { BILLING } from "../../config/billing";

export type AccessState = "TRIAL" | "ACTIVE" | "GRACE" | "PAUSED";

const DAY = 24 * 60 * 60 * 1000;

/** Suma meses sin desbordar: 31 de enero + 1 mes = 28 (o 29) de febrero, no 3 de marzo. */
export function addMonths(date: Date, months: number) {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/** Hasta cuándo funciona todo: el final de la prueba o del último periodo pagado, lo que sea más tarde. */
export function activeUntil(e: { trialEndsAt: Date; paidUntil: Date | null }) {
  return e.paidUntil && e.paidUntil > e.trialEndsAt ? e.paidUntil : e.trialEndsAt;
}

/**
 * En qué estado está el servicio de un establecimiento:
 * - TRIAL: prueba gratis. ACTIVE: pagado.
 * - GRACE: venció hace menos de `graceDays`; todo sigue funcionando, con un aviso.
 * - PAUSED: la página pública deja de recibir reservas. La agenda y los datos siguen disponibles.
 */
export function accessState(e: { trialEndsAt: Date; paidUntil: Date | null }, now = new Date()) {
  const until = activeUntil(e);
  const graceEndsAt = new Date(until.getTime() + BILLING.graceDays * DAY);
  let state: AccessState;
  if (now < until) state = e.paidUntil && e.paidUntil > now ? "ACTIVE" : "TRIAL";
  else state = now < graceEndsAt ? "GRACE" : "PAUSED";
  const daysLeft = Math.max(0, Math.ceil((until.getTime() - now.getTime()) / DAY));
  return { state, activeUntil: until, graceEndsAt, daysLeft };
}

/** Si la página pública recibe reservas nuevas. */
export const acceptsBookings = (e: { trialEndsAt: Date; paidUntil: Date | null }, now = new Date()) =>
  accessState(e, now).state !== "PAUSED";
