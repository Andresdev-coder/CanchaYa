import { Router } from "express";
import { authenticate } from "../../middlewares/auth";
import type { RateLimiters } from "../../middlewares/rateLimit";
import { changePasswordSchema, forgotSchema, loginSchema, registerSchema, resetSchema } from "./auth.schemas";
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

  // ¿Olvidaste tu contraseña? Manda un código al correo. Sin sesión.
  router.post("/forgot", limiters.forgotByAccount, limiters.forgotByIp, async (req, res) => {
    const data = forgotSchema.parse(req.body);
    res.json(await service.requestPasswordReset(data));
  });

  // Correo, código y contraseña nueva. Deja la sesión abierta.
  router.post("/reset", limiters.resetByAccount, limiters.resetByIp, async (req, res) => {
    const data = resetSchema.parse(req.body);
    const result = await service.resetPassword(data);
    setSessionCookie(res, result.token);
    res.json(result);
  });

  return router;
}
