import { randomBytes, randomInt } from "node:crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import type { User } from "../../generated/prisma/client";
import { AppError } from "../../middlewares/errorHandler";
import { BILLING } from "../../config/billing";
import { mailer } from "../../config/mail";
import { isPlatformAdmin } from "../admin/platformAdmin";
import { PASSWORD_RESET } from "../../config/passwordReset";
import { RESERVED_SLUGS, slugify } from "../../utils/slug";
import { publicEstablishment } from "../establishments/establishments.service";
import { changePasswordSchema, forgotSchema, loginSchema, registerSchema, resetSchema } from "./auth.schemas";
import { resetEmail } from "./resetEmail";

/** Para comparar contra algo cuando el correo no existe, y así tardar lo mismo: no se delata qué correos hay. */
const DUMMY_HASH = bcrypt.hashSync("000000", 10);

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
  const slug = await freeSlug(slugify(input.establishmentName));

  try {
    const { establishment, user } = await prisma.$transaction(async (tx) => {
      const establishment = await tx.establishment.create({
        data: {
          name: input.establishmentName,
          slug,
          phone: input.phone,
          trialEndsAt: new Date(Date.now() + BILLING.trialDays * 24 * 60 * 60 * 1000),
        },
      });
      const user = await tx.user.create({
        data: {
          establishmentId: establishment.id,
          name: input.name,
          email: input.email,
          passwordHash,
          role: "OWNER",
        },
      });
      return { establishment, user };
    });

    return {
      token: signToken(user),
      user: publicUser(user),
      establishment: publicEstablishment(establishment),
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
  return {
    user: { ...publicUser(user), isPlatformAdmin: isPlatformAdmin(user.email) },
    establishment: publicEstablishment(user.establishment),
  };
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

const RESET_ERROR = "El código no es correcto o ya venció. Pide uno nuevo.";

/**
 * Manda al correo un código de 6 dígitos para poner una contraseña nueva. Responde lo mismo exista o no el correo,
 * para no delatar quién tiene cuenta. Pedir otro código reemplaza al anterior.
 */
export async function requestPasswordReset(input: z.infer<typeof forgotSchema>) {
  if (!mailer.configured()) {
    throw new AppError(503, "Por ahora no podemos enviar correos. Escríbele a soporte de CanchaYa para recuperar tu cuenta.");
  }

  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // Se cifra siempre, exista o no la cuenta, para que la respuesta tarde lo mismo.
  const hash = await bcrypt.hash(code, 10);

  if (user && user.active) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetCodeHash: hash,
        resetCodeExpiresAt: new Date(Date.now() + PASSWORD_RESET.codeMinutes * 60_000),
        resetAttempts: 0,
      },
    });
    // Sin esperar al envío: Gmail tarda, y esa demora delataría que el correo sí existe.
    mailer.send(resetEmail(user.email, user.name, code)).catch((err: unknown) => {
      console.error("No se pudo enviar el código de recuperación", err);
    });
  }
  return { message: "Si ese correo tiene una cuenta, te enviamos un código." };
}

/**
 * Pone la contraseña nueva con el código del correo. Cierra las sesiones abiertas y entrega una nueva. El código
 * sirve una sola vez y deja de servir tras varios intentos fallidos.
 */
export async function resetPassword(input: z.infer<typeof resetSchema>) {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const usable =
    user &&
    user.active &&
    user.resetCodeHash &&
    user.resetCodeExpiresAt &&
    user.resetCodeExpiresAt > new Date() &&
    user.resetAttempts < PASSWORD_RESET.maxAttempts;
  const matches = await bcrypt.compare(input.code, usable ? user.resetCodeHash! : DUMMY_HASH);

  if (!usable || !matches) {
    if (usable) await prisma.user.update({ where: { id: user.id }, data: { resetAttempts: { increment: 1 } } });
    throw new AppError(400, RESET_ERROR);
  }

  // Solo si el código sigue siendo el mismo: dos usos a la vez del mismo código no pasan los dos.
  const { count } = await prisma.user.updateMany({
    where: { id: user.id, resetCodeHash: user.resetCodeHash },
    data: {
      passwordHash: await bcrypt.hash(input.newPassword, 10),
      passwordChangedAt: new Date(),
      resetCodeHash: null,
      resetCodeExpiresAt: null,
      resetAttempts: 0,
    },
  });
  if (count === 0) throw new AppError(400, RESET_ERROR);

  const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  return { token: signToken(updated), user: publicUser(updated) };
}
