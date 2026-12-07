import { z } from "zod";
import { phoneSchema } from "../establishments/establishments.schemas";

export const registerSchema = z.object({
  establishmentName: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8, "Mínimo 8 caracteres").max(72),
  phone: phoneSchema.optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

/** Pedir el código para poner una contraseña nueva. */
export const forgotSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
});

/** Poner una contraseña nueva con el código que llegó al correo. */
export const resetSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  // Se aceptan espacios o guiones al copiarlo: cuentan solo los dígitos.
  code: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .pipe(z.string().length(6, "El código tiene 6 dígitos")),
  newPassword: z.string().min(8, "Mínimo 8 caracteres").max(72),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "Mínimo 8 caracteres").max(72),
});