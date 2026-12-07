import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth";
import type { RateLimiters } from "../../middlewares/rateLimit";
import { changePasswordSchema, loginSchema, newRecoveryCodeSchema, recoverSchema, registerSchema } from "./auth.schemas";
import * as service from "./auth.service";
import { clearSessionCookie, setSessionCookie } from "../../utils/sessionCookie";

export function authRouter(limiters: RateLimiters) {
  const router = Router();

  router.post("/register", limiters.registerGlobal, limiters.registerByIp, async (req, res) => {
    const data = registerSchema.parse(req.body);
    const result = await service.register(data);
    setSessionCookie(res, result.token);
    res.status(201).json(result);
  });

  router.post("/login", limiters.loginByAccount, limiters.loginByIp, async (req, res) => {
    const data = loginSchema.parse(req.body);
    const result = await service.login(data);
    setSessionCookie(res, result.token);
    res.json(result);
  });

  // Borra la cookie de la sesión. No pide sesión: cerrar una que ya venció también debe funcionar.
  router.post("/logout", (_req, res) => {
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get("/me", authenticate, async (req, res) => {
    res.json(await service.me(req.user!.id));
  });

  // Después de cambiarla, las sesiones anteriores dejan de servir; la respuesta trae una sesión nueva.
  router.post("/change-password", authenticate, limiters.changePassword, async (req, res) => {
    const data = changePasswordSchema.parse(req.body);
    const result = await service.changePassword(req.user!.id, data);
    setSessionCookie(res, result.token);
    res.json(result);
  });

  // Sin sesión: correo, código de recuperación y contraseña nueva. Los mismos límites que al ingresar.
  router.post("/recover", limiters.recoverByAccount, limiters.recoverByIp, async (req, res) => {
    const data = recoverSchema.parse(req.body);
    const result = await service.recover(data);
    setSessionCookie(res, result.token);
    res.json(result);
  });

  // Un código nuevo reemplaza al anterior. Solo el dueño tiene código.
  router.post("/recovery-code", authenticate, requireRole("OWNER"), limiters.changePassword, async (req, res) => {
    const data = newRecoveryCodeSchema.parse(req.body);
    res.json(await service.createRecoveryCode(req.user!.id, data));
  });

  return router;
}
