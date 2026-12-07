import { z } from "zod";

/** Una variable vacía en el .env (`TRUST_PROXY=`) se trata como si no estuviera. */
const blankIsMissing = (value: unknown) => (value === "" ? undefined : value);

export const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, "JWT_SECRET debe tener al menos 32 caracteres"),
  PORT: z.coerce.number().default(3000),
  CORS_ORIGIN: z.string().default("http://localhost:4200"),
  /** La dirección pública del sitio (a donde Mercado Pago devuelve al dueño). Por defecto, CORS_ORIGIN. */
  SITE_URL: z.preprocess(blankIsMissing, z.string().url().optional()),

  /**
   * Cuántos proxies hay delante del servidor (el número de saltos que Express debe creer).
   * Sin definirlo, no se activa ningún límite por IP: con un número equivocado, todos los visitantes
   * compartirían un mismo cupo o el límite se podría burlar. Se mide con IP_DEBUG_TOKEN.
   */
  TRUST_PROXY: z.preprocess(blankIsMissing, z.coerce.number().int().min(0).max(10).optional()),

  /** Apaga los límites de intentos (útil en desarrollo). Las pruebas ya corren sin límites. */
  RATE_LIMIT_OFF: z.preprocess(blankIsMissing, z.enum(["true", "false"]).optional()).transform((v) => v === "true"),

  /**
   * Clave que comparte con el servidor del frontend. Con ella, las peticiones que el frontend le hace a la API para
   * armar una página no gastan el límite de lectura por IP: la API las vería todas venir de una sola dirección,
   * la del servidor del frontend, y entre todos los visitantes compartirían un único cupo.
   */
  INTERNAL_API_KEY: z.preprocess(blankIsMissing, z.string().min(32, "INTERNAL_API_KEY debe tener al menos 32 caracteres").optional()),

  /** Cuenta de Cloudinary para las fotos de las canchas. Sin las tres, subir fotos responde que no está configurado. */
  CLOUDINARY_CLOUD_NAME: z.preprocess(blankIsMissing, z.string().regex(/^[\w-]+$/, "CLOUDINARY_CLOUD_NAME inválido").optional()),
  CLOUDINARY_API_KEY: z.preprocess(blankIsMissing, z.string().optional()),
  CLOUDINARY_API_SECRET: z.preprocess(blankIsMissing, z.string().optional()),

  /**
   * Correo de salida (SMTP) para el código de recuperación de contraseña. Con Gmail: SMTP_USER es la dirección
   * y SMTP_PASS una «contraseña de aplicación» (no la contraseña normal). Sin usuario y contraseña, pedir el código
   * responde que el envío no está configurado.
   */
  SMTP_HOST: z.preprocess(blankIsMissing, z.string().default("smtp.gmail.com")),
  SMTP_PORT: z.preprocess(blankIsMissing, z.coerce.number().int().default(465)),
  SMTP_USER: z.preprocess(blankIsMissing, z.string().email("SMTP_USER debe ser un correo").optional()),
  SMTP_PASS: z.preprocess(blankIsMissing, z.string().optional()),

  /**
   * Mercado Pago, para la mensualidad. MP_ACCESS_TOKEN es el «Access Token» de la aplicación (en pruebas empieza
   * por TEST-) y MP_WEBHOOK_SECRET la «clave secreta» de Webhooks. Sin ellos, suscribirse responde que no está
   * configurado y los avisos de Mercado Pago se rechazan.
   */
  MP_ACCESS_TOKEN: z.preprocess(blankIsMissing, z.string().optional()),
  MP_WEBHOOK_SECRET: z.preprocess(blankIsMissing, z.string().optional()),

  /** Correos de quienes administran CanchaYa (ven todos los establecimientos y registran pagos manuales), separados por coma. */
  PLATFORM_ADMIN_EMAILS: z.preprocess(
    blankIsMissing,
    z
      .string()
      .optional()
      .transform((v) => (v ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
  ),

  /** Activa /_debug/ip, el diagnóstico para medir los saltos de proxy. Quítalo cuando termines de medir. */
  IP_DEBUG_TOKEN: z.preprocess(blankIsMissing, z.string().min(16, "IP_DEBUG_TOKEN debe tener al menos 16 caracteres").optional()),
});
