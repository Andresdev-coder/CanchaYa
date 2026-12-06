import { z } from "zod";
import { prisma } from "../../config/prisma";
import type { Establishment } from "../../generated/prisma/client";
import { updateEstablishmentSchema } from "./establishments.schemas";

/** Lo que el jugador ve del lugar: dónde queda, cómo es y qué pasa si cancela. */
export function placeInfo(e: Establishment) {
  return {
    address: e.address,
    mapsUrl: e.mapsUrl,
    description: e.description,
    amenities: e.amenities,
    cancellationPolicy: e.cancellationPolicy,
  };
}

export function publicEstablishment(e: Establishment) {
  return {
    id: e.id,
    slug: e.slug,
    name: e.name,
    city: e.city,
    phone: e.phone,
    timezone: e.timezone,
    paymentInstructions: e.paymentInstructions,
    ...placeInfo(e),
  };
}

export async function get(establishmentId: string) {
  return publicEstablishment(await prisma.establishment.findUniqueOrThrow({ where: { id: establishmentId } }));
}

export async function update(establishmentId: string, input: z.infer<typeof updateEstablishmentSchema>) {
  const updated = await prisma.establishment.update({ where: { id: establishmentId }, data: input });
  return publicEstablishment(updated);
}