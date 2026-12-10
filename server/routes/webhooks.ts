import crypto from "crypto";
import { Router, type Request, type Response } from "express";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerConfig, requireAuth, requireFinanceiroOrAdmin } from "../middleware/auth.ts";
import { verifyWebhookSecretConstantTime } from "../middleware/security.ts";
import {
  buildUpdatedLancamentoDados,
  parsePixWebhookPayload,
  resolvePixToleranceBrl,
} from "../services/pixReconciliation.ts";
import { buildAppEndpointUrl, resolveRequestBaseUrl } from "../services/appUrl.ts";
import {
  appendPixWebhookEvent,
  findPixWebhookEventByEndToEndId,
  readPixWebhookEvents,
} from "../services/storage.ts";
import type { AuthenticatedRequest, StoredPixWebhookEvent } from "../types.ts";

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";

interface LancamentoDbRow {
  id: string;
  empresa_id?: string | null;
  dados?: Record<string, unknown> | null;
}

function isUniqueViolationError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as { code?: unknown }).code || "");
  const msg = String((err as { message?: unknown }).message || "").toLowerCase();
  return code === "23505" || msg.includes("duplicate key") || msg.includes("unique constraint");
}

function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as { code?: unknown }).code || "");
  const msg = String((err as { message?: unknown }).message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

export function createWebhooksRouter(): Router {
  const router = Router();

  // Webhook Pix / Cobrança Bancária (público de login, protegido por x-webhook-secret em tempo constante)
  router.post("/webhooks/bank-pix", async (req: Request, res: Response) => {
    const expectedSecret = String(process.env.BANK_WEBHOOK_SECRET || "").trim();
    const providedHeader = String(req.headers["x-webhook-secret"] || "").trim();
    if (!expectedSecret || !verifyWebhookSecretConstantTime(providedHeader, expectedSecret)) {
      res.status(401).json({
        error: !expectedSecret
          ? "Webhook não autorizado: segredo BANK_WEBHOOK_SECRET não configurado."
          : "Cabeçalho x-webhook-secret inválido ou ausente.",
      });
      return;
    }

    const parsedPayload = parsePixWebhookPayload(req.body);
    if (!parsedPayload.ok) {
      res.status(400).json({ error: parsedPayload.error });
      return;
    }

    const { txid, endToEndId, lancamentoId, documentoRef, valor, pagador, evento } = parsedPayload.data;
    const now = new Date();
    const nowIso = now.toISOString();

    try {
      // Idempotência local rápida antes de qualquer mutação
      if (endToEndId) {
        const localDup = findPixWebhookEventByEndToEndId(endToEndId);
        if (localDup) {
          res.status(200).json({
            ok: true,
            duplicate: true,
            event: {
              ...localDup,
              duplicate: true,
              reconciliationStatus: "Duplicado",
              supabaseUpdated: false,
              supabaseMessage: `Evento duplicado ignorado por idempotência (endToEndId: ${endToEndId}).`,
            },
          });
          return;
        }
      }

      let supabaseUpdated = false;
      let supabaseMessage: string | undefined;
      let reconciliationStatus: StoredPixWebhookEvent["reconciliationStatus"] = "Ignorado";
      let expectedAmount: number | undefined;
      let toleranceBrl = resolvePixToleranceBrl(undefined);

      const sbUrl = getSupabaseServerConfig().url;
      const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

      if (sbUrl && serviceRoleKey && (lancamentoId || documentoRef || txid || endToEndId)) {
        try {
          const adminClient = createClient(sbUrl, serviceRoleKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });

          // 1) Localizar lançamento correspondente (sem mutar ainda)
          let matchedRow: LancamentoDbRow | null = null;

          if (lancamentoId) {
            const { data, error } = await adminClient
              .from("financeiro_lancamentos")
              .select("id, empresa_id, dados")
              .eq("id", lancamentoId)
              .maybeSingle();
            if (error && !isMissingRelationError(error)) {
              throw new Error(error.message);
            }
            if (data) {
              matchedRow = data as LancamentoDbRow;
            }
          }

          if (!matchedRow && documentoRef) {
            const { data, error } = await adminClient
              .from("financeiro_lancamentos")
              .select("id, empresa_id, dados")
              .filter("dados->>documentoRef", "eq", documentoRef)
              .filter("dados->>status", "eq", "Pendente")
              .limit(1);
            if (error && !isMissingRelationError(error)) {
              throw new Error(error.message);
            }
            if (Array.isArray(data) && data.length > 0) {
              matchedRow = data[0] as LancamentoDbRow;
            }
          }

          if (!matchedRow && txid) {
            const { data, error } = await adminClient
              .from("financeiro_lancamentos")
              .select("id, empresa_id, dados")
              .filter("dados->>extratoRef", "eq", txid)
              .filter("dados->>status", "eq", "Pendente")
              .limit(1);
            if (error && !isMissingRelationError(error)) {
              throw new Error(error.message);
            }
            if (Array.isArray(data) && data.length > 0) {
              matchedRow = data[0] as LancamentoDbRow;
            }
          }

          const targetEmpresaId = matchedRow?.empresa_id || DEFAULT_EMPRESA_ID;

          // 2) Carregar tolerância configurada da empresa (se disponível)
          try {
            const { data: cfgData } = await adminClient
              .from("empresa_configs")
              .select("bank_webhook_config")
              .eq("empresa_id", targetEmpresaId)
              .maybeSingle();
            const webhookCfg = (cfgData as { bank_webhook_config?: Record<string, unknown> } | null)
              ?.bank_webhook_config;
            toleranceBrl = resolvePixToleranceBrl(webhookCfg?.toleranciaValor);
          } catch {
            toleranceBrl = resolvePixToleranceBrl(undefined);
          }

          const currentDados =
            matchedRow?.dados && typeof matchedRow.dados === "object" ? matchedRow.dados : null;
          if (currentDados) {
            expectedAmount = Number(currentDados.valor) || 0;
          }

          const updatePlan = currentDados
            ? buildUpdatedLancamentoDados(currentDados, {
                receivedAmount: valor,
                endToEndId,
                txid,
                toleranceBrl,
                now,
              })
            : null;

          // 3) Registrar evento em pix_eventos ANTES de atualizar o lançamento (idempotência por UNIQUE end_to_end_id)
          const initialProcessingStatus = !matchedRow
            ? "nao_encontrado"
            : !updatePlan
              ? "ignorado_nao_pendente"
              : updatePlan.evaluation.nextStatus === "Liquidado"
                ? "liquidado"
                : "pendente_conciliacao";

          const pixEventoId = `pix-${crypto.randomUUID().slice(0, 12)}`;
          const { error: pixInsertError } = await adminClient.from("pix_eventos").insert({
            id: pixEventoId,
            empresa_id: targetEmpresaId,
            end_to_end_id: endToEndId || null,
            txid: txid || null,
            lancamento_id: matchedRow?.id || lancamentoId || null,
            documento_ref: documentoRef || null,
            valor,
            pagador,
            evento,
            status_processamento: initialProcessingStatus,
            dados: {
              ...parsedPayload.data,
              expectedAmount: expectedAmount ?? null,
              toleranceBrl,
            },
            received_at: nowIso,
          });

          if (pixInsertError) {
            if (isUniqueViolationError(pixInsertError)) {
              const dupEvent: StoredPixWebhookEvent = {
                id: `pix-dup-${crypto.randomUUID().slice(0, 8)}`,
                receivedAt: nowIso,
                txid,
                endToEndId,
                valor,
                pagador,
                documentoRef,
                lancamentoId: matchedRow?.id || lancamentoId,
                evento,
                supabaseUpdated: false,
                reconciliationStatus: "Duplicado",
                expectedAmount,
                toleranceBrl,
                duplicate: true,
                supabaseMessage: `Evento duplicado ignorado por idempotência em pix_eventos (endToEndId: ${endToEndId}).`,
              };
              res.status(200).json({
                ok: true,
                duplicate: true,
                event: dupEvent,
              });
              return;
            }
            if (!isMissingRelationError(pixInsertError)) {
              throw new Error(`pix_eventos: ${pixInsertError.message}`);
            }
          }

          // 4) Atualizar lançamento SOMENTE se status atual for 'Pendente' (guard otimista no banco)
          if (!matchedRow) {
            reconciliationStatus = "Ignorado";
            supabaseMessage = "Evento registrado; nenhum lançamento Pendente correspondente encontrado.";
          } else if (!updatePlan) {
            const existingStatus = String(currentDados?.status || "Desconhecido");
            reconciliationStatus = "Ignorado";
            supabaseMessage = `Lançamento ${matchedRow.id} está com status '${existingStatus}' e não foi alterado (apenas 'Pendente' é conciliado).`;
          } else {
            const { data: updatedRows, error: updateErr } = await adminClient
              .from("financeiro_lancamentos")
              .update({
                dados: updatePlan.updatedDados,
                atualizado_em: nowIso,
              })
              .eq("id", matchedRow.id)
              .filter("dados->>status", "eq", "Pendente")
              .select("id");

            if (updateErr) {
              throw new Error(updateErr.message);
            }

            const updatedCount = Array.isArray(updatedRows) ? updatedRows.length : 0;
            supabaseUpdated = updatedCount > 0;

            if (updatedCount > 0) {
              reconciliationStatus = updatePlan.evaluation.nextStatus;
              supabaseMessage =
                updatePlan.evaluation.nextStatus === "Liquidado"
                  ? `Lançamento ${matchedRow.id} liquidado automaticamente (valor dentro da tolerância de R$ ${toleranceBrl.toFixed(2)}).`
                  : `Lançamento ${matchedRow.id} marcado como 'Pendente de conciliação': ${updatePlan.evaluation.reason}`;
            } else {
              reconciliationStatus = "Ignorado";
              supabaseMessage = `Lançamento ${matchedRow.id} não estava mais 'Pendente' no momento da atualização.`;
            }
          }
        } catch (sbErr) {
          supabaseMessage =
            sbErr instanceof Error ? sbErr.message : "Falha ao atualizar lançamento no Supabase.";
        }
      } else {
        supabaseMessage =
          "Recebimento registrado no servidor para conciliação no Painel Financeiro (sem Service Role ativo).";
      }

      const stored: StoredPixWebhookEvent = {
        id: `pix-${crypto.randomUUID().slice(0, 8)}`,
        receivedAt: nowIso,
        txid,
        endToEndId,
        valor,
        pagador,
        documentoRef,
        lancamentoId,
        evento,
        supabaseUpdated,
        supabaseMessage,
        reconciliationStatus,
        expectedAmount,
        toleranceBrl,
        duplicate: false,
      };
      appendPixWebhookEvent(stored);

      res.status(200).json({
        ok: true,
        duplicate: false,
        event: stored,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha ao processar webhook bancário.";
      res.status(500).json({ error: msg });
    }
  });

  router.get(
    "/webhooks/bank-pix/status",
    requireAuth,
    requireFinanceiroOrAdmin,
    (req: AuthenticatedRequest, res) => {
      const events = readPixWebhookEvents();
      const appUrl = resolveRequestBaseUrl(req);
      res.json({
        secretConfigured: Boolean(String(process.env.BANK_WEBHOOK_SECRET || "").trim()),
        serviceRoleConfigured: Boolean(String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim()),
        defaultToleranceBrl: resolvePixToleranceBrl(undefined),
        appUrl: appUrl || undefined,
        webhookUrl: buildAppEndpointUrl(req, "/api/webhooks/bank-pix"),
        recentEvents: events.slice(0, 20),
      });
    },
  );

  return router;
}

