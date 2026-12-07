import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth";
import type { RateLimiters } from "../../middlewares/rateLimit";
import { changePasswordSchema, loginSchema, newRecoveryCodeSchema, recoverSchema, registerSchema } from "./auth.schemas";
import * as service from "./auth.service";

export function authRouter(limiters: RateLimiters) {
  const router = Router();

  router.post("/register", limiters.registerGlobal, limiters.registerByIp, async (req, res) => {
    const data = registerSchema.parse(req.body);
    res.status(201).json(await service.register(data));
  });

  router.post("/login", limiters.loginByAccount, limiters.loginByIp, async (req, res) => {
    const data = loginSchema.parse(req.body);
    res.json(await service.login(data));
  });

  router.get("/me", authenticate, async (req, res) => {
    res.json(await service.me(req.user!.id));
  });

  // Después de cambiarla, las sesiones anteriores dejan de servir; la respuesta trae una sesión nueva.
  router.post("/change-password", authenticate, limiters.changePassword, async (req, res) => {
    const data = changePasswordSchema.parse(req.body);
    res.json(await service.changePassword(req.user!.id, data));
  });

  // Sin sesión: correo, código de recuperación y contraseña nueva. Los mismos límites que al ingresar.
  router.post("/recover", limiters.recoverByAccount, limiters.recoverByIp, async (req, res) => {
    const data = recoverSchema.parse(req.body);
    res.json(await service.recover(data));
  });

  // Un código nuevo reemplaza al anterior. Solo el dueño tiene código.
  router.post("/recovery-code", authenticate, requireRole("OWNER"), limiters.changePassword, async (req, res) => {
    const data = newRecoveryCodeSchema.parse(req.body);
    res.json(await service.createRecoveryCode(req.user!.id, data));
  });

  return router;
}
