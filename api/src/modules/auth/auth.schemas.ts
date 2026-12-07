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

/** Para crear un código de recuperación nuevo hay que confirmar la contraseña. */
export const newRecoveryCodeSchema = z.object({
  password: z.string().min(1),
});

/** Para recuperar la cuenta sin la contraseña: correo, código de recuperación y la contraseña nueva. */
export const recoverSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  code: z.string().trim().min(1).max(40),
  newPassword: z.string().min(8, "Mínimo 8 caracteres").max(72),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "Mínimo 8 caracteres").max(72),
});