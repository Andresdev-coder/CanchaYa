import { z } from "zod";

export const addPhotoSchema = z.object({
  publicId: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[\w\-/]+$/, "Identificador de foto inválido"),
});

export const reorderPhotosSchema = z.object({
  ids: z.array(z.uuid("Id inválido")).max(20),
});
