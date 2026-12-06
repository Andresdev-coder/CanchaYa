import { createHash } from "node:crypto";
import { env } from "./env";

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface CloudinaryImage {
  url: string;
  width: number;
  height: number;
}

const API = "https://api.cloudinary.com/v1_1";

/**
 * Lo poco que CanchaYa necesita de Cloudinary, sin su SDK. Es un objeto para que las pruebas puedan reemplazar
 * cada función y no dependan de la red ni de una cuenta real.
 */
export const cloudinary = {
  /** La cuenta configurada, o null si falta alguna de las tres variables. */
  config(): CloudinaryConfig | null {
    const { CLOUDINARY_CLOUD_NAME: cloudName, CLOUDINARY_API_KEY: apiKey, CLOUDINARY_API_SECRET: apiSecret } = env;
    return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
  },

  /** La firma de Cloudinary: SHA-1 de los parámetros ordenados, unidos con "&", seguidos del secreto. */
  sign(params: Record<string, string | number>, apiSecret: string) {
    const text = Object.keys(params)
      .sort()
      .map((key) => `${key}=${params[key]}`)
      .join("&");
    return createHash("sha1").update(text + apiSecret).digest("hex");
  },

  /** Los datos de una imagen subida, o null si no existe. Así el servidor no confía en lo que diga el navegador. */
  async getImage(cfg: CloudinaryConfig, publicId: string): Promise<CloudinaryImage | null> {
    const path = publicId.split("/").map(encodeURIComponent).join("/");
    const res = await fetch(`${API}/${cfg.cloudName}/resources/image/upload/${path}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.apiSecret}`).toString("base64")}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Cloudinary respondió ${res.status} al consultar una imagen`);
    const body = (await res.json()) as { secure_url: string; width: number; height: number };
    return { url: body.secure_url, width: body.width, height: body.height };
  },

  /** Borra una imagen de Cloudinary. */
  async destroy(cfg: CloudinaryConfig, publicId: string): Promise<void> {
    const timestamp = Math.floor(Date.now() / 1000);
    const form = new URLSearchParams({
      public_id: publicId,
      timestamp: String(timestamp),
      api_key: cfg.apiKey,
      signature: cloudinary.sign({ public_id: publicId, timestamp }, cfg.apiSecret),
    });
    const res = await fetch(`${API}/${cfg.cloudName}/image/destroy`, { method: "POST", body: form });
    if (!res.ok) throw new Error(`Cloudinary respondió ${res.status} al borrar una imagen`);
  },
};

/**
 * Una versión achicada y optimizada de la imagen: Cloudinary la genera al pedirla, con el formato que mejor
 * soporte cada navegador. `url` es la dirección original que entregó Cloudinary al subirla.
 */
export function transformed(url: string, transformation: string) {
  return url.replace("/image/upload/", `/image/upload/${transformation}/`);
}
