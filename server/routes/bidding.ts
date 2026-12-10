import crypto from "crypto";
import { Router } from "express";
import { requireAuth } from "../middleware/auth.ts";
import { resolveAuthorizedEmpresaId } from "../services/tenant.ts";
import type { AuthenticatedRequest } from "../types.ts";

export interface BidFloorValidationResult {
  valid: boolean;
  travaRespeitada: boolean;
  error?: string;
}

export function validateBidAgainstFloor(params: {
  valorExecutado: number;
  floorUnitPrice?: number;
  enforceFloor?: boolean;
}): BidFloorValidationResult {
  const { valorExecutado, floorUnitPrice, enforceFloor = true } = params;
  if (!Number.isFinite(valorExecutado) || valorExecutado <= 0) {
    return {
      valid: false,
      travaRespeitada: false,
      error: "Informe um valor de lance unitário válido maior que zero.",
    };
  }
  const hasFloor =
    typeof floorUnitPrice === "number" &&
    Number.isFinite(floorUnitPrice) &&
    floorUnitPrice > 0;
  const travaRespeitada = !hasFloor || valorExecutado >= floorUnitPrice - 0.0001;
  if (enforceFloor && hasFloor && !travaRespeitada) {
    return {
      valid: false,
      travaRespeitada: false,
      error: `Lance de R$ ${valorExecutado.toFixed(
        2
      )} bloqueado pela trava de piso mínimo de rentabilidade (piso R$ ${floorUnitPrice.toFixed(
        2
      )}).`,
    };
  }
  return { valid: true, travaRespeitada };
}

export function createBiddingRouter(): Router {
  const router = Router();

  // Lista histórico de lances e comunicações com o pregoeiro de uma licitação (auditado por empresa_id)
  router.get(
    "/bidding/:tenderId/session-logs",
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const tenderId = String(req.params.tenderId || "").trim().slice(0, 140);
        if (!tenderId) {
          res.status(400).json({ error: "Identificador da licitação (tenderId) obrigatório." });
          return;
        }

        const tenant = await resolveAuthorizedEmpresaId(req, req.query.empresaId);
        if (!tenant.ok) {
          res.status(tenant.status).json({ error: tenant.error });
          return;
        }

        if (!req.supabaseClient) {
          res.status(503).json({ error: "Cliente Supabase autenticado indisponível." });
          return;
        }

        const tipoFilterRaw = String(req.query.tipo || "").trim();
        const tipoFilter =
          tipoFilterRaw === "bid_execution" || tipoFilterRaw === "pregoeiro_chat"
            ? tipoFilterRaw
            : null;
        const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));

        let query = req.supabaseClient
          .from("tender_portal_bidding_logs")
          .select(
            "id, empresa_id, licitacao_id, tipo_registro, item_numero, portal, payload_json, autor_id, autor_nome, criado_em"
          )
          .eq("empresa_id", tenant.empresaId)
          .eq("licitacao_id", tenderId)
          .order("criado_em", { ascending: false })
          .limit(limit);

        if (tipoFilter) {
          query = query.eq("tipo_registro", tipoFilter);
        }

        const { data, error } = await query;
        if (error) {
          res.status(503).json({
            error: `Falha ao consultar logs da sessão no Supabase: ${error.message}`,
          });
          return;
        }

        const rows = Array.isArray(data) ? data : [];
        const logs = rows.map((r) => {
          const rec = r as Record<string, unknown>;
          return {
            id: String(rec.id || ""),
            empresaId: String(rec.empresa_id || tenant.empresaId),
            tenderId: String(rec.licitacao_id || tenderId),
            tipoRegistro: String(rec.tipo_registro || "bid_execution"),
            itemNumero:
              rec.item_numero !== null && rec.item_numero !== undefined
                ? Number(rec.item_numero)
                : null,
            portal: String(rec.portal || ""),
            payload:
              rec.payload_json && typeof rec.payload_json === "object"
                ? (rec.payload_json as Record<string, unknown>)
                : {},
            autorId: String(rec.autor_id || ""),
            autorNome: String(rec.autor_nome || "Operador"),
            criadoEm: String(rec.criado_em || ""),
          };
        });

        res.json({
          ok: true,
          tenderId,
          empresaId: tenant.empresaId,
          total: logs.length,
          logs,
          bidLogs: logs.filter((l) => l.tipoRegistro === "bid_execution"),
          pregoeiroChat: logs.filter((l) => l.tipoRegistro === "pregoeiro_chat"),
        });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : "Erro interno ao listar logs da sala de lances.",
        });
      }
    }
  );

  // Registra execução de lance (com trava de piso) ou mensagem/retorno do Pregoeiro
  router.post(
    "/bidding/:tenderId/session-logs",
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const tenderId = String(req.params.tenderId || "").trim().slice(0, 140);
        if (!tenderId) {
          res.status(400).json({ error: "Identificador da licitação (tenderId) obrigatório." });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const tenant = await resolveAuthorizedEmpresaId(req, body.empresaId ?? req.query.empresaId);
        if (!tenant.ok) {
          res.status(tenant.status).json({ error: tenant.error });
          return;
        }

        if (!req.supabaseClient) {
          res.status(503).json({ error: "Cliente Supabase autenticado indisponível." });
          return;
        }

        const tipoRaw = String(body.tipoRegistro || body.tipo_registro || "").trim();
        if (tipoRaw !== "bid_execution" && tipoRaw !== "pregoeiro_chat") {
          res.status(400).json({
            error: "Informe tipoRegistro válido: 'bid_execution' ou 'pregoeiro_chat'.",
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const actorId = req.authUser?.sub || "";
        const actorName = req.authUser?.nome || "Operador";
        const portal = String(body.portal || "Portal de Disputa").trim().slice(0, 120);

        if (tipoRaw === "bid_execution") {
          const itemNumero = Math.floor(Number(body.itemNumero ?? body.item_numero ?? 0));
          if (!Number.isInteger(itemNumero) || itemNumero < 1) {
            res.status(400).json({
              error: "Informe um número de item válido (>= 1) para registrar o lance.",
            });
            return;
          }

          const valorExecutado = Number(body.valorExecutado ?? body.valor_executado ?? 0);
          const rawFloor = body.floorUnitPrice ?? body.valorPiso ?? body.pisoMinimo;
          const floorUnitPrice =
            rawFloor !== undefined && rawFloor !== null && rawFloor !== ""
              ? Number(rawFloor)
              : undefined;
          const enforceFloor =
            body.enforceFloor !== false && body.travaPisoAtiva !== false;

          const floorCheck = validateBidAgainstFloor({
            valorExecutado,
            floorUnitPrice,
            enforceFloor,
          });
          if (!floorCheck.valid) {
            res.status(400).json({
              error: floorCheck.error,
              code: floorUnitPrice && floorUnitPrice > 0 ? "FLOOR_PRICE_VIOLATION" : "INVALID_BID_AMOUNT",
              floorUnitPrice,
              valorExecutado,
            });
            return;
          }

          const logId =
            typeof body.id === "string" && body.id.trim()
              ? body.id.trim().slice(0, 120)
              : `bidlog-${crypto.randomUUID()}`;

          const payloadJson = {
            ...(body.payload && typeof body.payload === "object"
              ? (body.payload as Record<string, unknown>)
              : {}),
            id: logId,
            tenderId,
            itemNumero,
            portal,
            valorExecutado: Number(valorExecutado.toFixed(4)),
            ...(floorUnitPrice !== undefined && Number.isFinite(floorUnitPrice)
              ? { floorUnitPrice: Number(floorUnitPrice.toFixed(4)) }
              : {}),
            travaRespeitada: floorCheck.travaRespeitada,
            modoExecucao: String(body.modoExecucao || "assistido_manual").slice(0, 40),
            status: String(body.status || "enviado").slice(0, 40),
            observacao: body.observacao ? String(body.observacao).slice(0, 500) : undefined,
            executadoPor: actorName,
            executadoEm: nowIso,
          };

          const { data, error } = await req.supabaseClient
            .from("tender_portal_bidding_logs")
            .insert({
              id: logId,
              empresa_id: tenant.empresaId,
              licitacao_id: tenderId,
              tipo_registro: "bid_execution",
              item_numero: itemNumero,
              portal,
              payload_json: payloadJson,
              autor_id: actorId,
              autor_nome: actorName,
              criado_em: nowIso,
            })
            .select(
              "id, empresa_id, licitacao_id, tipo_registro, item_numero, portal, payload_json, autor_id, autor_nome, criado_em"
            )
            .single();

          if (error) {
            res.status(503).json({
              error: `Falha ao registrar log de lance no Supabase: ${error.message}`,
            });
            return;
          }

          res.status(201).json({
            ok: true,
            entry: data,
          });
          return;
        }

        // pregoeiro_chat: atualização de retorno do Pregoeiro ou novo registro de envio
        const targetLogId = String(body.logId || body.id || "").trim().slice(0, 120);
        const retornoPregoeiro = String(body.retornoPregoeiro || "").trim().slice(0, 4000);
        const mensagemEnviada = String(body.mensagemEnviada || "").trim().slice(0, 4000);

        if (targetLogId && retornoPregoeiro && !mensagemEnviada) {
          const { data: existing, error: fetchErr } = await req.supabaseClient
            .from("tender_portal_bidding_logs")
            .select("id, empresa_id, licitacao_id, tipo_registro, portal, payload_json, autor_id, autor_nome, criado_em")
            .eq("empresa_id", tenant.empresaId)
            .eq("licitacao_id", tenderId)
            .eq("id", targetLogId)
            .eq("tipo_registro", "pregoeiro_chat")
            .maybeSingle();

          if (fetchErr) {
            res.status(503).json({ error: `Falha ao localizar mensagem do chat: ${fetchErr.message}` });
            return;
          }
          if (!existing) {
            res.status(404).json({ error: "Mensagem do Pregoeiro não encontrada nesta licitação." });
            return;
          }

          const prevPayload =
            existing.payload_json && typeof existing.payload_json === "object"
              ? (existing.payload_json as Record<string, unknown>)
              : {};
          const mergedPayload = {
            ...prevPayload,
            retornoPregoeiro,
            retornoRegistradoEm: nowIso,
            retornoRegistradoPor: actorName,
          };

          const { data: updated, error: updErr } = await req.supabaseClient
            .from("tender_portal_bidding_logs")
            .update({ payload_json: mergedPayload })
            .eq("empresa_id", tenant.empresaId)
            .eq("licitacao_id", tenderId)
            .eq("id", targetLogId)
            .select(
              "id, empresa_id, licitacao_id, tipo_registro, item_numero, portal, payload_json, autor_id, autor_nome, criado_em"
            )
            .single();

          if (updErr) {
            res.status(503).json({ error: `Falha ao salvar retorno do Pregoeiro: ${updErr.message}` });
            return;
          }

          res.json({ ok: true, entry: updated });
          return;
        }

        if (!mensagemEnviada) {
          res.status(400).json({
            error: "Informe mensagemEnviada para registrar a comunicação com o Pregoeiro.",
          });
          return;
        }

        const msgId = targetLogId || `pgmsg-${crypto.randomUUID()}`;
        const itemNumRaw = body.itemNumero ?? body.item_numero;
        const itemNumero =
          itemNumRaw !== undefined && itemNumRaw !== null && Number(itemNumRaw) > 0
            ? Math.floor(Number(itemNumRaw))
            : null;

        const payloadJson = {
          ...(body.payload && typeof body.payload === "object"
            ? (body.payload as Record<string, unknown>)
            : {}),
          id: msgId,
          tenderId,
          templateTipo: String(body.templateTipo || "envio_anexo").slice(0, 60),
          portal,
          mensagemEnviada,
          enviadoPor: actorName,
          enviadoEm: nowIso,
          ...(retornoPregoeiro
            ? {
                retornoPregoeiro,
                retornoRegistradoEm: nowIso,
              }
            : {}),
        };

        const { data, error } = await req.supabaseClient
          .from("tender_portal_bidding_logs")
          .insert({
            id: msgId,
            empresa_id: tenant.empresaId,
            licitacao_id: tenderId,
            tipo_registro: "pregoeiro_chat",
            item_numero: itemNumero,
            portal,
            payload_json: payloadJson,
            autor_id: actorId,
            autor_nome: actorName,
            criado_em: nowIso,
          })
          .select(
            "id, empresa_id, licitacao_id, tipo_registro, item_numero, portal, payload_json, autor_id, autor_nome, criado_em"
          )
          .single();

        if (error) {
          res.status(503).json({
            error: `Falha ao registrar chat com o Pregoeiro: ${error.message}`,
          });
          return;
        }

        res.status(201).json({ ok: true, entry: data });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : "Erro interno ao salvar log da sala de lances.",
        });
      }
    }
  );

  return router;
}
