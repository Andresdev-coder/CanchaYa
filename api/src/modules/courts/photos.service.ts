import { z } from "zod";
import { cloudinary, transformed } from "../../config/cloudinary";
import { PHOTOS } from "../../config/photos";
import { prisma } from "../../config/prisma";
import type { CourtPhoto } from "../../generated/prisma/client";
import { AppError } from "../../middlewares/errorHandler";
import { addPhotoSchema, reorderPhotosSchema } from "./photos.schemas";

const isUnique = (err: unknown) =>
  typeof err === "object" && err !== null && "code" in err && err.code === "P2002";

function requireConfig() {
  const cfg = cloudinary.config();
  if (!cfg) throw new AppError(503, "Las fotos todavía no están disponibles: falta configurar el servicio de imágenes");
  return cfg;
}

/** Cada cancha tiene su carpeta. Una foto de otra carpeta no se puede agregar: sería de otro establecimiento. */
const folderOf = (establishmentId: string, courtId: string) => `${PHOTOS.rootFolder}/${establishmentId}/${courtId}`;

async function getOwnedCourt(establishmentId: string, courtId: string) {
  const court = await prisma.court.findFirst({ where: { id: courtId, establishmentId }, select: { id: true } });
  if (!court) throw new AppError(404, "Cancha no encontrada");
  return court;
}

function assertRoom(count: number) {
  if (count >= PHOTOS.maxPerCourt) {
    throw new AppError(409, `Cada cancha puede tener hasta ${PHOTOS.maxPerCourt} fotos. Borra una para agregar otra.`);
  }
}

/** Para la zona del dueño: una miniatura para la lista. */
export function ownerPhoto(p: CourtPhoto) {
  return { id: p.id, url: transformed(p.url, "c_fill,w_480,h_360,g_auto,f_auto,q_auto") };
}

/** Para la página pública: una versión grande, horizontal, y una miniatura. */
export function publicPhoto(p: CourtPhoto) {
  return {
    url: transformed(p.url, "c_fill,w_1200,h_675,g_auto,f_auto,q_auto"),
    thumbUrl: transformed(p.url, "c_fill,w_160,h_120,g_auto,f_auto,q_auto"),
  };
}

const photosOf = (courtId: string) => prisma.courtPhoto.findMany({ where: { courtId }, orderBy: { sortOrder: "asc" } });

export async function list(establishmentId: string, courtId: string) {
  await getOwnedCourt(establishmentId, courtId);
  return (await photosOf(courtId)).map(ownerPhoto);
}

/**
 * El permiso firmado para que el navegador suba una foto directo a Cloudinary. La firma fija la carpeta y los
 * formatos, y vence en una hora: el secreto nunca sale del servidor.
 */
export async function uploadSignature(establishmentId: string, courtId: string, now = new Date()) {
  const cfg = requireConfig();
  await getOwnedCourt(establishmentId, courtId);
  assertRoom(await prisma.courtPhoto.count({ where: { courtId } }));

  const params = {
    folder: folderOf(establishmentId, courtId),
    allowed_formats: PHOTOS.allowedFormats,
    timestamp: Math.floor(now.getTime() / 1000),
  };
  return {
    cloudName: cfg.cloudName,
    apiKey: cfg.apiKey,
    folder: params.folder,
    allowedFormats: params.allowed_formats,
    timestamp: params.timestamp,
    signature: cloudinary.sign(params, cfg.apiSecret),
  };
}

/** Registra una foto ya subida. Sus datos se consultan a Cloudinary: no se confía en lo que diga el navegador. */
export async function add(establishmentId: string, courtId: string, input: z.infer<typeof addPhotoSchema>) {
  const cfg = requireConfig();
  await getOwnedCourt(establishmentId, courtId);
  if (!input.publicId.startsWith(`${folderOf(establishmentId, courtId)}/`)) {
    throw new AppError(400, "Esa foto no se subió para esta cancha");
  }

  const existing = await prisma.courtPhoto.findMany({ where: { courtId }, select: { sortOrder: true } });
  assertRoom(existing.length);

  const image = await cloudinary.getImage(cfg, input.publicId);
  if (!image) throw new AppError(400, "No encontramos la foto. Intenta subirla de nuevo.");

  try {
    await prisma.courtPhoto.create({
      data: {
        establishmentId,
        courtId,
        publicId: input.publicId,
        url: image.url,
        width: image.width,
        height: image.height,
        sortOrder: Math.max(-1, ...existing.map((p) => p.sortOrder)) + 1,
      },
    });
  } catch (err) {
    if (isUnique(err)) throw new AppError(409, "Esa foto ya está agregada");
    throw err;
  }
  return (await photosOf(courtId)).map(ownerPhoto);
}

/** Quita la foto de la cancha y la borra de Cloudinary. */
export async function remove(establishmentId: string, courtId: string, photoId: string) {
  const cfg = cloudinary.config();
  const photo = await prisma.courtPhoto.findFirst({ where: { id: photoId, courtId, establishmentId } });
  if (!photo) throw new AppError(404, "Foto no encontrada");

  await prisma.courtPhoto.delete({ where: { id: photo.id } });
  // Si Cloudinary falla, la foto ya no se muestra; queda un archivo huérfano allá, que no le cuesta nada al dueño.
  if (cfg) {
    try {
      await cloudinary.destroy(cfg, photo.publicId);
    } catch (err) {
      console.error(err);
    }
  }
  return (await photosOf(courtId)).map(ownerPhoto);
}

/** Cambia el orden. La primera foto es la que se ve al elegir la cancha. */
export async function reorder(establishmentId: string, courtId: string, input: z.infer<typeof reorderPhotosSchema>) {
  await getOwnedCourt(establishmentId, courtId);
  const current = await photosOf(courtId);
  const same =
    input.ids.length === current.length && new Set(input.ids).size === current.length && current.every((p) => input.ids.includes(p.id));
  if (!same) throw new AppError(400, "La lista debe tener todas las fotos de la cancha, una sola vez");

  await prisma.$transaction(
    input.ids.map((id, index) => prisma.courtPhoto.update({ where: { id }, data: { sortOrder: index } })),
  );
  return (await photosOf(courtId)).map(ownerPhoto);
}
