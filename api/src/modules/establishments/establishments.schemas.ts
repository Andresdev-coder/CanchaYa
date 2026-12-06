import { z } from "zod";

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?\d{7,15}$/, "Teléfono inválido (solo dígitos, 7 a 15)");

/** Texto opcional: vacío o solo espacios se guarda como null. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v));

/**
 * El enlace de Google Maps que pega el dueño. Se publica en su página, así que solo se aceptan direcciones de
 * Google Maps: un enlace a cualquier otro sitio podría llevar a los jugadores a una página falsa.
 */
const MAPS_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "google.com", "www.google.com", "maps.google.com"]);
const mapsUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    if (v === "") return true;
    try {
      const url = new URL(v);
      return url.protocol === "https:" && MAPS_HOSTS.has(url.hostname) && (url.hostname.endsWith("goo.gl") || url.pathname.startsWith("/maps"));
    } catch {
      return false;
    }
  }, "Pega un enlace de Google Maps (empieza por https://maps.app.goo.gl/ o https://www.google.com/maps/)")
  .nullable()
  .optional()
  .transform((v) => (v === "" ? null : v));

export const AMENITIES = ["PARKING", "LIGHTING", "SHOWERS", "LOCKERS", "CAFETERIA", "WIFI", "STANDS"] as const;

// La dirección web (slug) no se puede cambiar desde aquí: si llega, se ignora.
export const updateEstablishmentSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    phone: phoneSchema.nullable().optional(),
    paymentInstructions: z.string().trim().max(500).nullable().optional(),
    address: optionalText(150),
    mapsUrl: mapsUrlSchema,
    description: optionalText(500),
    amenities: z
      .array(z.enum(AMENITIES))
      .max(AMENITIES.length)
      .transform((list) => [...new Set(list)])
      .optional(),
    cancellationPolicy: optionalText(300),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No hay nada que actualizar" });