import { z } from "zod";

export const subscribeSchema = z.object({
  /** El correo de la cuenta de Mercado Pago con la que va a pagar (puede ser otro que el de CanchaYa). */
  payerEmail: z.string().trim().email("Escribe un correo válido").toLowerCase(),
});

export const manualPaymentSchema = z.object({
  months: z.number().int().min(1).max(12),
  amount: z.number().int().min(0).max(10_000_000),
  note: z.string().trim().max(200).optional(),
});
