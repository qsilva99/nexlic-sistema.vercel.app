import { Router } from "express";
import { requireAuth } from "../middleware/auth.ts";
import {
  listAllExternalConnectors,
  portalTransparenciaConnector,
} from "../connectors/index.ts";
import type { AuthenticatedRequest } from "../types.ts";

export function createConnectorsRouter(): Router {
  const router = Router();

  router.get("/connectors", requireAuth, (_req: AuthenticatedRequest, res) => {
    res.json({
      connectors: listAllExternalConnectors(),
      checkedAt: new Date().toISOString(),
    });
  });

  router.post(
    "/connectors/compliance-sanctions",
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const cnpj = String(req.body?.cnpj || "").replace(/\D/g, "");
      if (cnpj.length !== 14) {
        res.status(400).json({
          error: "Informe um CNPJ válido com 14 dígitos para verificação no CEIS/CNEP.",
        });
        return;
      }

      const result = await portalTransparenciaConnector.checkCompanySanctions(cnpj);
      res.json(result);
    }
  );

  return router;
}
