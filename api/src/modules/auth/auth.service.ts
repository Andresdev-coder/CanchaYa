import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import type { User } from "../../generated/prisma/client";
import { AppError } from "../../middlewares/errorHandler";
import { generateRecoveryCode, normalizeRecoveryCode } from "../../utils/recovery";
import { RESERVED_SLUGS, slugify } from "../../utils/slug";
import { publicEstablishment } from "../establishments/establishments.service";
import { changePasswordSchema, loginSchema, newRecoveryCodeSchema, recoverSchema, registerSchema } from "./auth.schemas";

/** Un código nuevo y su versión cifrada. En la base solo se guarda la cifrada: el código se muestra una sola vez. */
async function newRecoveryCode() {
  const code = generateRecoveryCode();
  return { code, hash: await bcrypt.hash(normalizeRecoveryCode(code), 10) };
}

/** Para comparar contra algo cuando el correo no existe, y así tardar lo mismo: no se delata qué correos hay. */
const DUMMY_HASH = bcrypt.hashSync("no-es-un-codigo-de-nadie", 10);

function signToken(user: Pick<User, "id" | "establishmentId" | "role">) {
  return jwt.sign({ establishmentId: user.establishmentId, role: user.role }, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: "7d",
  });
}

function publicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    establishmentId: user.establishmentId,
    // Solo el dueño usa código de recuperación: a un empleado le restablece la contraseña el dueño.
    hasRecoveryCode: user.recoveryCodeHash !== null,
  };
}

/** Busca una dirección web libre: primero la del nombre, y si no, con un sufijo corto. */
async function freeSlug(base: string) {
  const taken = async (slug: string) =>
    RESERVED_SLUGS.has(slug) ||
    (await prisma.establishment.findUnique({ where: { slug }, select: { id: true } })) !== null;

  if (!(await taken(base))) return base;
  for (let i = 0; i < 5; i++) {
    const candidate = `${base}-${randomBytes(2).toString("hex")}`;
    if (!(await taken(candidate))) return candidate;
  }
  throw new AppError(409, "No pudimos generar una dirección para tu establecimiento. Prueba con otro nombre.");
}

export async function register(input: z.infer<typeof registerSchema>) {
  const exists = await prisma.user.findUnique({ where: { email: input.email } });
  if (exists) throw new AppError(409, "Ese correo ya está registrado");

  const passwordHash = await bcrypt.hash(input.password, 10);
  const recovery = await newRecoveryCode();
  const slug = await freeSlug(slugify(input.establishmentName));

  try {
    const { establishment, user } = await prisma.$transaction(async (tx) => {
      const establishment = await tx.establishment.create({
        data: { name: input.establishmentName, slug, phone: input.phone },
      });
      const user = await tx.user.create({
        data: {
          establishmentId: establishment.id,
          name: input.name,
          email: input.email,
          passwordHash,
          role: "OWNER",
          recoveryCodeHash: recovery.hash,
        },
      });
      return { establishment, user };
    });

    return {
      token: signToken(user),
      user: publicUser(user),
      establishment: publicEstablishment(establishment),
      // Se muestra una sola vez, al terminar el registro, para que el dueño lo guarde.
      recoveryCode: recovery.code,
    };
  } catch (err) {
    // Dos registros simultáneos pudieron elegir el mismo correo o la misma dirección.
    if (typeof err === "object" && err && "code" in err && err.code === "P2002") {
      throw new AppError(409, "Ese correo o esa dirección ya están en uso. Intenta de nuevo.");
    }
    throw err;
  }
}

export async function login(input: z.infer<typeof loginSchema>) {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const valid = user && user.active && (await bcrypt.compare(input.password, user.passwordHash));
  if (!user || !valid) throw new AppError(401, "Correo o contraseña incorrectos");

  return { token: signToken(user), user: publicUser(user) };
}

export async function me(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { establishment: true } });
  if (!user) throw new AppError(404, "Usuario no encontrado");
  return { user: publicUser(user), establishment: publicEstablishment(user.establishment) };
}

/** Cambia la contraseña de quien tiene la sesión abierta. Las sesiones anteriores dejan de servir y se entrega una nueva. */
export async function changePassword(userId: string, input: z.infer<typeof changePasswordSchema>) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  // 400 y no 401: un 401 le diría a la aplicación que la sesión venció y cerraría la sesión.
  if (!(await bcrypt.compare(input.currentPassword, user.passwordHash))) {
    throw new AppError(400, "La contraseña actual no es correcta");
  }
  if (input.currentPassword === input.newPassword) {
    throw new AppError(400, "La contraseña nueva debe ser distinta de la actual");
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await bcrypt.hash(input.newPassword, 10), passwordChangedAt: new Date() },
  });
  return { token: signToken(updated) };
}

/** Crea un código de recuperación nuevo para el dueño, y el anterior deja de servir. Pide su contraseña. */
export async function createRecoveryCode(userId: string, input: z.infer<typeof newRecoveryCodeSchema>) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  // 400 y no 401: un 401 le diría a la aplicación que la sesión venció y cerraría la sesión.
  if (!(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new AppError(400, "La contraseña no es correcta");
  }
  const recovery = await newRecoveryCode();
  await prisma.user.update({ where: { id: userId }, data: { recoveryCodeHash: recovery.hash } });
  return { recoveryCode: recovery.code };
}

/**
 * Recupera la cuenta del dueño con su código: pone la contraseña nueva, cierra las sesiones abiertas y entrega un
 * código nuevo, porque cada código sirve una sola vez. El mismo error para cualquier dato equivocado, para no
 * delatar qué correos existen.
 */
export async function recover(input: z.infer<typeof recoverSchema>) {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const usable = user && user.active && user.role === "OWNER" && user.recoveryCodeHash;
  const matches = await bcrypt.compare(normalizeRecoveryCode(input.code), usable ? user.recoveryCodeHash! : DUMMY_HASH);
  // 400 y no 401, como al cambiar la contraseña: aquí no hay sesión que cerrar.
  if (!usable || !matches) throw new AppError(400, "El correo o el código de recuperación no son correctos");

  const recovery = await newRecoveryCode();
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await bcrypt.hash(input.newPassword, 10),
      passwordChangedAt: new Date(),
      recoveryCodeHash: recovery.hash,
    },
  });
  return { token: signToken(updated), user: publicUser(updated), recoveryCode: recovery.code };
}
