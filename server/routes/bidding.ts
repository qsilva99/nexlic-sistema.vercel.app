import crypto from "crypto";
import { Router } from "express";
import { requireAuth } from "../middleware/auth.ts";
import { resolveAuthorizedEmpresaId } from "../services/tenant.ts";
import { parseUpstreamJsonSafe } from "./pncp.ts";
import { addLocalDays, todayLocalISO, toCompactYmd } from "../../src/lib/dates.ts";
import { computeBidEstimatorStats, normalizeTextKey } from "../../src/lib/etapa2Intelligence.ts";
import type { BidEstimatorResult, BidEstimatorSamplePoint } from "../../src/types.ts";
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

  const ESTIMATOR_CACHE_TTL_MS = 15 * 60 * 1000;
  const estimatorResultCache = new Map<string, { expiresAt: number; result: BidEstimatorResult }>();
  const pncpPoolCache = new Map<
    string,
    { expiresAt: number; rows: Array<Record<string, unknown>> }
  >();

  async function fetchPncpPoolForEstimator(uf: string): Promise<Array<Record<string, unknown>>> {
    const key = uf || "ALL";
    const cached = pncpPoolCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.rows;
    }

    const today = todayLocalISO();
    const dataFinal = toCompactYmd(today);
    const dataInicial = toCompactYmd(addLocalDays(today, -180));
    const ufParam = uf ? `&uf=${encodeURIComponent(uf)}` : "";

    const contratosUrl = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=1&tamanhoPagina=50${ufParam}`;
    const atasUrl = `https://pncp.gov.br/api/consulta/v1/atas?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=1&tamanhoPagina=50${ufParam}`;

    const fetchList = async (url: string, tag: "pncp_contrato" | "pncp_ata") => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const resp = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!resp.ok) return [] as Array<Record<string, unknown>>;
        const parsed = await parseUpstreamJsonSafe<{ data?: Array<Record<string, unknown>> }>(resp);
        if (!parsed.ok) return [] as Array<Record<string, unknown>>;
        const list = Array.isArray(parsed.data?.data) ? parsed.data.data : [];
        return list.map((row) => ({ ...row, _sourceTag: tag }));
      } catch {
        return [] as Array<Record<string, unknown>>;
      } finally {
        clearTimeout(timer);
      }
    };

    const [cRes, aRes] = await Promise.all([
      fetchList(contratosUrl, "pncp_contrato"),
      fetchList(atasUrl, "pncp_ata"),
    ]);

    const combined = [...cRes, ...aRes];
    pncpPoolCache.set(key, {
      expiresAt: Date.now() + ESTIMATOR_CACHE_TTL_MS,
      rows: combined,
    });
    return combined;
  }

  // Estimador de Lance Vencedor (Mediana, P25–P75, tendência e classificação qualitativa)
  router.post(
    "/bidding/estimate-winning-bid",
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const tenant = await resolveAuthorizedEmpresaId(req, body.empresaId ?? req.query.empresaId);
        if (!tenant.ok) {
          res.status(tenant.status).json({ error: tenant.error });
          return;
        }

        const itemDescricao = String(body.itemDescricao || "").trim().slice(0, 300);
        if (itemDescricao.length < 2) {
          res.status(400).json({
            error: "Informe a descrição do item (mín. 2 caracteres) para estimar o lance vencedor.",
          });
          return;
        }

        const orgao = String(body.orgao || "").trim().slice(0, 200);
        const ufRaw = String(body.uf || "").trim().toUpperCase();
        const uf = /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "";
        const isTecnico = req.authUser?.role === "tecnico";
        const floorUnitPrice =
          !isTecnico && body.floorUnitPrice !== undefined && Number(body.floorUnitPrice) > 0
            ? Number(body.floorUnitPrice)
            : undefined;
        const referenceUnitPrice =
          body.referenceUnitPrice !== undefined && Number(body.referenceUnitPrice) > 0
            ? Number(body.referenceUnitPrice)
            : undefined;
        const targetBid =
          body.targetBid !== undefined && Number(body.targetBid) > 0
            ? Number(body.targetBid)
            : undefined;
        const quantidade = Math.max(1, Number(body.quantidade) || 1);
        const forceRefresh = body.refresh === true;

        const cacheKey = JSON.stringify({
          empresaId: tenant.empresaId,
          role: isTecnico ? "tecnico" : "fin_admin",
          item: normalizeTextKey(itemDescricao),
          orgao: normalizeTextKey(orgao),
          uf,
          floor: floorUnitPrice ? Number(floorUnitPrice.toFixed(2)) : null,
          ref: referenceUnitPrice ? Number(referenceUnitPrice.toFixed(2)) : null,
          target: targetBid ? Number(targetBid.toFixed(2)) : null,
          qtd: quantidade,
        });

        const cachedEntry = estimatorResultCache.get(cacheKey);
        if (!forceRefresh && cachedEntry && cachedEntry.expiresAt > Date.now()) {
          res.json({
            ok: true,
            ...cachedEntry.result,
            cached: true,
          });
          return;
        }

        const tokens = normalizeTextKey(itemDescricao)
          .split(/\s+/)
          .filter((t) => t.length >= 3 && !["para", "com", "sem", "tipo", "item", "lote", "unidade"].includes(t))
          .slice(0, 6);

        const samples: BidEstimatorSamplePoint[] = [];

        // 1. Consulta precos_observados (RBAC estrito: técnico nunca lê tipo_preco = 'comprado')
        if (req.supabaseClient) {
          try {
            let obsQuery = req.supabaseClient
              .from("precos_observados")
              .select("id, produto_nome, tipo_preco, valor_unitario, quantidade, data_coleta, uf, fornecedor_ou_orgao")
              .eq("empresa_id", tenant.empresaId)
              .order("data_coleta", { ascending: false })
              .limit(120);

            if (isTecnico) {
              obsQuery = obsQuery.neq("tipo_preco", "comprado");
            } else {
              obsQuery = obsQuery.in("tipo_preco", ["homologado", "contratado", "cotado", "estimado"]);
            }

            const { data: obsRows } = await obsQuery;
            if (Array.isArray(obsRows)) {
              for (const raw of obsRows) {
                const r = raw as Record<string, unknown>;
                const unitPrice = Number(r.valor_unitario) || 0;
                if (unitPrice <= 0) continue;
                const prodNorm = normalizeTextKey(String(r.produto_nome || ""));
                const orgNorm = normalizeTextKey(String(r.fornecedor_ou_orgao || ""));
                const rowUf = String(r.uf || "").toUpperCase();

                const tokenHits = tokens.filter((tk) => prodNorm.includes(tk)).length;
                if (tokens.length > 0 && tokenHits === 0) continue;
                if (uf && rowUf && rowUf !== "BR" && rowUf !== uf && tokenHits < 2) continue;

                samples.push({
                  id: `obs-${String(r.id || samples.length)}`,
                  precoUnitario: unitPrice,
                  quantidade: Number(r.quantidade) || 1,
                  dataReferencia: String(r.data_coleta || todayLocalISO()).slice(0, 10),
                  orgao: String(r.fornecedor_ou_orgao || "Banco de Preços NEXLIC"),
                  uf: rowUf || uf || "BR",
                  fonte: "precos_observados",
                  descricao: String(r.produto_nome || itemDescricao),
                });

                // Se órgão especificado coincidir, reforça peso no recorte sem inflar artificialmente demais
                if (orgao && orgNorm.includes(normalizeTextKey(orgao).slice(0, 14))) {
                  // já incluído com fidelidade no pool
                }
              }
            }
          } catch {
            // Falha não-bloqueante ao ler precos_observados
          }
        }

        // 2. Consulta contratações e atas homologadas no PNCP
        const pncpRows = await fetchPncpPoolForEstimator(uf);
        const orgaoKey = normalizeTextKey(orgao);
        for (let i = 0; i < pncpRows.length; i += 1) {
          const row = pncpRows[i];
          const objetoRaw = String(row.objetoContrato || row.objetoContratacao || row.objeto || "");
          const objetoNorm = normalizeTextKey(objetoRaw);
          if (!objetoNorm) continue;

          const matchedTokens = tokens.filter((tk) => objetoNorm.includes(tk)).length;
          const orgObj = (row.orgaoEntidade as Record<string, unknown>) || {};
          const unidObj = (row.unidadeOrgao as Record<string, unknown>) || {};
          const rowOrgao = String(orgObj.razaoSocial || unidObj.nomeUnidade || row.nomeOrgao || "");
          const sameOrgao = Boolean(orgaoKey && normalizeTextKey(rowOrgao).includes(orgaoKey.slice(0, 12)));

          if (tokens.length > 0 && matchedTokens === 0 && !sameOrgao) continue;

          const rawVal = Number(row.valorGlobal ?? row.valorHomologado ?? row.valorTotalHomologado ?? row.valorInicial ?? 0) || 0;
          if (rawVal <= 0) continue;

          // Quando valor global refere-se a objeto semelhante, converte defensivamente pela quantidade do item se plausível
          let unitEstimate = rawVal;
          if (quantidade > 1 && referenceUnitPrice && rawVal > referenceUnitPrice * 1.8) {
            unitEstimate = rawVal / quantidade;
          }
          // Evita distorções extremas (10x acima ou abaixo da referência do edital quando informada)
          if (referenceUnitPrice && (unitEstimate > referenceUnitPrice * 3.5 || unitEstimate < referenceUnitPrice * 0.15)) {
            continue;
          }

          samples.push({
            id: `pncp-${String(row.numeroControlePNCP || i)}`,
            precoUnitario: Number(unitEstimate.toFixed(2)),
            dataReferencia: String(
              row.dataAssinatura || row.dataVigenciaInicio || row.dataPublicacaoPncp || todayLocalISO()
            ).slice(0, 10),
            orgao: rowOrgao || "Órgão PNCP",
            uf: String(unidObj.ufSigla || row.uf || uf || "BR").toUpperCase(),
            fonte: row._sourceTag === "pncp_ata" ? "pncp_ata" : "pncp_contrato",
            descricao: objetoRaw.slice(0, 160),
          });
        }

        const result = computeBidEstimatorStats({
          cacheKey,
          itemDescricao,
          orgao: orgao || undefined,
          uf: uf || undefined,
          samples,
          floorUnitPrice,
          referenceUnitPrice,
          targetBid,
          cached: false,
        });

        estimatorResultCache.set(cacheKey, {
          expiresAt: Date.now() + ESTIMATOR_CACHE_TTL_MS,
          result,
        });

        // Grava histórico/cache no Supabase quando tabela 014 existir (melhor esforço, não bloqueante)
        if (req.supabaseClient) {
          void req.supabaseClient
            .from("estimador_lance_cache")
            .upsert(
              {
                id: `est-${crypto.createHash("sha1").update(cacheKey).digest("hex").slice(0, 24)}`,
                empresa_id: tenant.empresaId,
                cache_key: cacheKey.slice(0, 240),
                item_descricao: itemDescricao,
                orgao: orgao || "",
                uf: uf || "",
                sample_size: result.sampleSize,
                mediana: result.median,
                p25: result.p25,
                p75: result.p75,
                tendencia: result.trend,
                chance_qualitativa: result.qualitativeChance,
                payload_json: result,
                expires_at: new Date(Date.now() + ESTIMATOR_CACHE_TTL_MS).toISOString(),
              },
              { onConflict: "empresa_id,cache_key" }
            )
            .then(() => undefined, () => undefined);
        }

        res.json({
          ok: true,
          ...result,
        });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : "Erro interno ao calcular estimativa de lance vencedor.",
        });
      }
    }
  );

  return router;
}
