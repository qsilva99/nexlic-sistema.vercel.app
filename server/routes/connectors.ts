import crypto from "crypto";
import { Router } from "express";
import { requireAuth } from "../middleware/auth.ts";
import {
  listAllExternalConnectors,
  portalTransparenciaConnector,
} from "../connectors/index.ts";
import { resolveAuthorizedEmpresaId } from "../services/tenant.ts";
import {
  fetchPncpSupplierDossier,
  mapUpstreamErrorToProxyResponse,
} from "./pncp.ts";
import { fetchReceitaCnpjData, formatCnpjDisplay, normalizeCnpjInput } from "./receita.ts";
import type { AuthenticatedRequest } from "../types.ts";

export function createConnectorsRouter(): Router {
  const router = Router();

  router.get("/connectors", requireAuth, (_req: AuthenticatedRequest, res) => {
    try {
      res.json({
        connectors: listAllExternalConnectors(),
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error ? error.message : "Erro ao listar conectores externos.",
      });
    }
  });

  router.post(
    "/connectors/compliance-sanctions",
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const cnpj = normalizeCnpjInput(String(req.body?.cnpj || ""));
        if (!/^[0-9A-Z]{14}$/.test(cnpj)) {
          res.status(400).json({
            error: "Informe um CNPJ válido com 14 caracteres para verificação no CEIS/CNEP.",
          });
          return;
        }

        const result = await portalTransparenciaConnector.checkCompanySanctions(cnpj);
        res.json(result);
      } catch (error) {
        res.status(502).json({
          error:
            error instanceof Error
              ? error.message
              : "Falha ao consultar sanções no Portal da Transparência.",
        });
      }
    }
  );

  // Dossiê consolidado Raio-X do Licitante (Receita Federal + CGU CEIS/CNEP/CEPIM/CEAF + Certidões TCU/CNJ + PNCP 5 anos)
  router.get(
    "/compliance/cnpj-dossier/:cnpj",
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const cnpj = normalizeCnpjInput(String(req.params.cnpj || ""));
        if (!/^[0-9A-Z]{14}$/.test(cnpj)) {
          res.status(400).json({
            error: "Informe um CNPJ válido com 14 caracteres para consultar o Dossiê Raio-X.",
          });
          return;
        }

        const ufRaw = String(req.query.uf || "").trim().toUpperCase();
        const uf = /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "";
        const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
        const saveHistory = req.query.saveHistory === "1" || req.query.saveHistory === "true";

        const tenant = await resolveAuthorizedEmpresaId(req, req.query.empresaId);
        if (!tenant.ok) {
          res.status(tenant.status).json({ error: tenant.error });
          return;
        }

        const isNumericCnpj = /^\d{14}$/.test(cnpj);
        const [receitaRes, sanctionsRes, pncpRes] = await Promise.allSettled([
          fetchReceitaCnpjData(cnpj, { forceRefresh }),
          portalTransparenciaConnector.checkCompanySanctions(cnpj),
          isNumericCnpj
            ? fetchPncpSupplierDossier({ cnpj, uf, forceRefresh })
            : Promise.resolve({
                cnpj,
                contratosCount: 0,
                valorTotalContratos: 0,
                itensGanhos5AnosCount: 0,
                sessoesPublicasCount: 0,
                partialData: true,
                aviso: "Consulta PNCP de contratos aplica-se a CNPJ numérico padrão.",
                contratos: [],
                itensGanhos: [],
                sessoesPublicas: [],
                consultadoEm: new Date().toISOString(),
                cached: false,
              }),
        ]);

        const receita = receitaRes.status === "fulfilled" ? receitaRes.value : null;
        const sanctions = sanctionsRes.status === "fulfilled" ? sanctionsRes.value : null;
        const pncp = pncpRes.status === "fulfilled" ? pncpRes.value : null;

        const receitaFailed = receitaRes.status === "rejected";
        const pncpFailed = pncpRes.status === "rejected";
        const sanctionsUsable = Boolean(sanctions && sanctions.status !== "error");

        if (!receita && !pncp && !sanctionsUsable) {
          const primaryErr = receitaFailed
            ? receitaRes.reason
            : pncpFailed
              ? pncpRes.reason
              : new Error(sanctions?.mensagem || "Fontes oficiais indisponíveis no momento.");
          const mapped = mapUpstreamErrorToProxyResponse(primaryErr, "Dossiê CNPJ");
          if (mapped.status === 429 && mapped.retryAfterSeconds) {
            res.setHeader("Retry-After", String(mapped.retryAfterSeconds));
          }
          res.status(mapped.status).json({
            error: mapped.error,
            ...(mapped.code ? { code: mapped.code } : {}),
          });
          return;
        }

        const situacaoStr = String(receita?.situacaoCadastral || "Não confirmada");
        const situacaoAtiva = /ativa/i.test(situacaoStr);
        const hasSanction = Boolean(sanctions?.impedimentoEncontrado === true);
        const totalSanctions =
          (sanctions?.registrosCeis?.length || 0) +
          (sanctions?.registrosCnep?.length || 0) +
          (sanctions?.registrosCepim?.length || 0) +
          (sanctions?.registrosCeaf?.length || 0);

        let aptidaoStatus: "apta" | "atencao" | "impedida" | "pendente" = "pendente";
        let aptidaoLabel = "Conferência pendente";
        if (hasSanction || (receita && !situacaoAtiva)) {
          aptidaoStatus = "impedida";
          aptidaoLabel = hasSanction
            ? "Impedimento em Cadastro Federal"
            : `Situação Cadastral: ${situacaoStr}`;
        } else if (sanctions?.status === "ok" && situacaoAtiva) {
          aptidaoStatus = "apta";
          aptidaoLabel = "Apta (Cadastro Ativo e Sem Sanções CGU)";
        } else if (situacaoAtiva) {
          aptidaoStatus = "atencao";
          aptidaoLabel = "Cadastro Ativo · Conferir Certidões";
        }

        const sectionErrors: Partial<Record<"receita" | "sanctions" | "pncp", string>> = {};
        if (receitaRes.status === "rejected") {
          sectionErrors.receita =
            mapUpstreamErrorToProxyResponse(receitaRes.reason, "Receita Federal").error;
        }
        if (sanctionsRes.status === "rejected") {
          sectionErrors.sanctions =
            sanctionsRes.reason instanceof Error
              ? sanctionsRes.reason.message
              : "Falha ao consultar Portal da Transparência.";
        } else if (sanctions?.status === "error") {
          sectionErrors.sanctions = sanctions.mensagem;
        }
        if (pncpRes.status === "rejected") {
          sectionErrors.pncp =
            mapUpstreamErrorToProxyResponse(pncpRes.reason, "PNCP").error;
        }

        const consultadoEm = new Date().toISOString();
        const responsePayload = {
          ok: true,
          cnpj: formatCnpjDisplay(cnpj),
          cnpjLimpo: cnpj,
          empresaId: tenant.empresaId,
          consultadoEm,
          aptidao: {
            status: aptidaoStatus,
            label: aptidaoLabel,
            impedimentoEncontrado: hasSanction,
            situacaoAtiva,
          },
          kpis: {
            contratosPncpCount: pncp?.contratosCount || 0,
            valorTotalContratos: pncp?.valorTotalContratos || 0,
            itensGanhos5AnosCount: pncp?.itensGanhos5AnosCount || 0,
            sessoesPublicasCount: pncp?.sessoesPublicasCount || 0,
            sancoesEncontradas: totalSanctions,
          },
          cadastro: receita,
          sancoes: sanctions,
          pncp: pncp || {
            cnpj,
            contratosCount: 0,
            valorTotalContratos: 0,
            itensGanhos5AnosCount: 0,
            sessoesPublicasCount: 0,
            partialData: true,
            contratos: [],
            itensGanhos: [],
            sessoesPublicas: [],
            consultadoEm,
            cached: false,
          },
          ...(Object.keys(sectionErrors).length > 0 ? { sectionErrors } : {}),
        };

        if (saveHistory && req.supabaseClient) {
          try {
            await req.supabaseClient.from("cnpj_consultas_historico").insert({
              id: `cnpj-${crypto.randomUUID()}`,
              empresa_id: tenant.empresaId,
              cnpj,
              razao_social: receita?.razaoSocial || "",
              nome_fantasia: receita?.nomeFantasia || "",
              uf: receita?.uf || uf,
              situacao: situacaoStr,
              aptidao_status: aptidaoStatus,
              contratos_pncp: pncp?.contratosCount || 0,
              itens_ganhos_5a: pncp?.itensGanhos5AnosCount || 0,
              resumo_json: responsePayload.kpis,
              consultado_por_id: req.authUser?.sub || "",
              consultado_por_nome: req.authUser?.nome || "Usuário",
              consultado_em: consultadoEm,
              atualizado_em: consultadoEm,
            });
          } catch {
            // Persistência em histórico é best-effort
          }
        }

        res.json(responsePayload);
      } catch (error) {
        const mapped = mapUpstreamErrorToProxyResponse(error, "Dossiê CNPJ");
        res.status(mapped.status).json({
          error: mapped.error,
          ...(mapped.code ? { code: mapped.code } : {}),
        });
      }
    }
  );

  return router;
}
