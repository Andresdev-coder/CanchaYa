import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import type { Role } from "../generated/prisma/client";
import { SESSION_COOKIE, readCookie } from "../utils/sessionCookie";
import { AppError } from "./errorHandler";

/** Métodos que no cambian nada: no necesitan la protección contra peticiones de otros sitios. */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

type TokenPayload = { sub: string; establishmentId: string; role: Role; iat?: number };

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  // La web usa la cookie; el encabezado Bearer sigue sirviendo para otros clientes y para las pruebas.
  const header = req.headers.authorization;
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : null;
  const cookie = bearer ? null : readCookie(req, SESSION_COOKIE);
  const token = bearer ?? cookie;
  if (!token) throw new AppError(401, "Token requerido");

  // El navegador manda la cookie sola, incluso desde otro sitio. Un formulario de otro sitio no puede poner
  // cabeceras propias: exigir X-CanchaYa en lo que cambia datos bloquea esas peticiones falsas.
  if (cookie && !SAFE_METHODS.has(req.method) && req.get("x-canchaya") !== "1") {
    throw new AppError(403, "Solicitud no permitida");
  }

  let payload: TokenPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as TokenPayload;
  } catch {
    throw new AppError(401, "Token inválido o expirado");
  }

  // El token solo prueba quién eres; el estado real se consulta en la base.
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { establishmentId: true, role: true, active: true, passwordChangedAt: true },
  });
  if (!user || !user.active) throw new AppError(401, "Tu sesión ya no es válida");

  // Un token emitido antes del último cambio de contraseña ya no sirve.
  if (
    user.passwordChangedAt &&
    payload.iat !== undefined &&
    payload.iat < Math.floor(user.passwordChangedAt.getTime() / 1000)
  ) {
    throw new AppError(401, "Tu contraseña cambió: inicia sesión de nuevo");
  }

  req.user = { id: payload.sub, establishmentId: user.establishmentId, role: user.role };
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw new AppError(403, "No tienes permiso para esta acción");
    }
    next();
  };
}