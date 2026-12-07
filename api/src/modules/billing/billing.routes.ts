import { Router } from "express";
import { mercadoPago } from "../../config/mercadopago";
import { authenticate, requireRole } from "../../middlewares/auth";
import { AppError } from "../../middlewares/errorHandler";
import { subscribeSchema } from "./billing.schemas";
import * as service from "./billing.service";

export const billingRouter = Router();

/**
 * Avisos de Mercado Pago. Sin sesión, pero con firma: sin la clave secreta configurada, o con una firma que no
 * coincide, se rechazan. Responde rápido: Mercado Pago reintenta si no recibe 200 en 22 segundos.
 */
billingRouter.post("/webhook", async (req, res) => {
  const secret = mercadoPago.webhookSecret();
  if (!secret) throw new AppError(503, "Los avisos de pago no están configurados");

  const query = req.query as Record<string, unknown>;
  const body = (req.body ?? {}) as { type?: string; data?: { id?: unknown } };
  const dataId = String(query["data.id"] ?? body.data?.id ?? "");
  const type = String(body.type ?? query["type"] ?? query["topic"] ?? "");

  const valid = mercadoPago.verifySignature({
    xSignature: req.get("x-signature"),
    xRequestId: req.get("x-request-id"),
    dataId: query["data.id"] !== undefined ? String(query["data.id"]) : undefined,
    secret,
  });
  if (!valid) throw new AppError(401, "Firma inválida");
  if (!dataId) {
    res.sendStatus(200);
    return;
  }

  await service.handleNotification(type, dataId);
  res.sendStatus(200);
});

billingRouter.use(authenticate);

// El estado del plan lo ven todos (para los avisos); el detalle y los pagos, solo el dueño.
billingRouter.get("/", async (req, res) => {
  const isOwner = req.user!.role === "OWNER";
  if (isOwner && req.query["sync"] === "1") await service.syncPending(req.user!.establishmentId);
  res.json(await service.overview(req.user!.establishmentId, isOwner));
});

billingRouter.post("/subscribe", requireRole("OWNER"), async (req, res) => {
  const data = subscribeSchema.parse(req.body);
  res.json(await service.subscribe(req.user!.establishmentId, data));
});

billingRouter.post("/cancel", requireRole("OWNER"), async (req, res) => {
  res.json(await service.cancel(req.user!.establishmentId));
});
