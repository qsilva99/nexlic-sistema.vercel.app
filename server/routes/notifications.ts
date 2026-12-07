import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth.ts";
import {
  dispatchExternalAlertIdempotent,
  getExternalAlertChannelStatus,
  sendTestExternalAlert,
} from "../services/externalAlerts.ts";
import type { AuthenticatedRequest } from "../types.ts";

export function createNotificationsRouter(): Router {
  const router = Router();

  router.get("/notifications/external-status", requireAuth, (_req, res) => {
    const status = getExternalAlertChannelStatus();
    res.json({ ok: true, ...status });
  });

  router.post(
    "/notifications/test-external",
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res) => {
      const empresaId =
        req.authUser?.empresaId || "00000000-0000-0000-0000-000000000001";
      const actorName = req.authUser?.nome || "Administrador";
      const result = await sendTestExternalAlert(empresaId, actorName);
      res.status(result.configured ? (result.ok ? 200 : 502) : 200).json(result);
    }
  );

  router.post(
    "/notifications/dispatch-critical",
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const dedupKey = String(body.dedupKey || "").trim();
      const title = String(body.title || "").trim();
      const message = String(body.message || "").trim();
      const modulo = String(body.modulo || "sistema").trim().slice(0, 60);
      const numeroPregao = String(body.numeroPregao || "").trim().slice(0, 80);

      if (!dedupKey || !title || !message) {
        res.status(400).json({
          error: "Informe dedupKey, title e message para disparo externo.",
        });
        return;
      }

      const empresaId =
        req.authUser?.empresaId || "00000000-0000-0000-0000-000000000001";
      const result = await dispatchExternalAlertIdempotent({
        empresaId,
        dedupKey,
        severity: "CRITICO",
        modulo,
        title,
        message,
        numeroPregao: numeroPregao || undefined,
      });
      res.json(result);
    }
  );

  router.post(
    "/notifications/dispatch-daily-digest",
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const dateIso = String(body.dateIso || "").trim();
      const title = String(body.title || "").trim();
      const message = String(body.message || "").trim();

      if (!dateIso || !title || !message) {
        res.status(400).json({
          error: "Informe dateIso, title e message para envio do resumo diário.",
        });
        return;
      }

      const empresaId =
        req.authUser?.empresaId || "00000000-0000-0000-0000-000000000001";
      const roleTag = req.authUser?.role === "tecnico" ? "tecnico" : "gestao";
      const forceManual = body.manual === true;

      const dedupKey = forceManual
        ? `daily-digest-manual:${dateIso}:${roleTag}:${Date.now()}`
        : `daily-digest:${dateIso}:${roleTag}`;

      const result = await dispatchExternalAlertIdempotent({
        empresaId,
        dedupKey,
        severity: "IMPORTANTE",
        modulo: "Resumo Diário",
        title,
        message,
      });
      res.json(result);
    }
  );

  return router;
}
