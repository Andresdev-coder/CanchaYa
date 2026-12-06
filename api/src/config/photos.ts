export const PHOTOS = {
  /** Fotos por cancha. */
  maxPerCourt: 5,
  /** Formatos que Cloudinary acepta al subir. HEIC es el de los iPhone. */
  allowedFormats: "jpg,jpeg,png,webp,heic",
  /** Carpeta raíz en Cloudinary. Dentro va una por establecimiento y cancha. */
  rootFolder: "canchaya",
} as const;
