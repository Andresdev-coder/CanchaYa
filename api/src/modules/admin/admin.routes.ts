import { Router, type NextFunction, type Request, type Response } from "express";
import { prisma } from "../../config/prisma";
import { authenticate } from "../../middlewares/auth";
import { AppError } from "../../middlewares/errorHandler";
import { idParam } from "../../middlewares/params";
import { manualPaymentSchema } from "../billing/billing.schemas";
import { recordManualPayment } from "../billing/billing.service";
import * as service from "./admin.service";
import { isPlatformAdmin } from "./platformAdmin";


/** Solo quienes administran CanchaYa. Responde 404, como si la ruta no existiera, a cualquier otra persona. */
async function requirePlatformAdmin(req: Request, _res: Response, next: NextFunction) {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } });
  if (!user || !isPlatformAdmin(user.email)) throw new AppError(404, "Ruta no encontrada");
  next();
}

export const adminRouter = Router();
adminRouter.use(authenticate, requirePlatformAdmin);

adminRouter.get("/establishments", async (_req, res) => {
  res.json(await service.listEstablishments());
});

adminRouter.post("/establishments/:id/payments", async (req, res) => {
  const id = idParam.parse(req.params.id);
  const data = manualPaymentSchema.parse(req.body);
  res.status(201).json(await recordManualPayment(id, data));
});
