import crypto from "crypto";
import { Router } from "express";
import { requireAuth } from "../middleware/auth.ts";
import { resolveAuthorizedEmpresaId } from "../services/tenant.ts";
import { sanitizeHttpUrl } from "../services/pncp.ts";
import { parseUpstreamJsonSafe } from "./pncp.ts";
import { addLocalDays, todayLocalISO, toLocalISO } from "../../src/lib/dates.ts";
import {
  buildGazetteDedupKey,
  deduplicateGazetteMatches,
  parseDouOpenDataXml,
} from "../../src/lib/etapa2Intelligence.ts";
import type { DouConnectorStatus, GazetteSearchMatch } from "../../src/types.ts";
import type { AuthenticatedRequest } from "../types.ts";

const GAZETTE_CACHE_TTL_MS = 30 * 60 * 1000;
const gazetteSearchCache = new Map<
  string,
  { expiresAt: number; payload: { matches: GazetteSearchMatch[]; totalFound: number; queridodiarioTotal: number; douStatus: DouConnectorStatus; sourceLabel: string } }
>();

const DOU_MANUAL_PORTAL_URL = "https://www.in.gov.br/leiturajornal";
const DOU_OPEN_DATA_DOC_URL = "https://www.gov.br/imprensanacional/pt-br/acesso-a-informacao/dados-abertos";

function validateSafeGovBrFeedUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  const clean = String(rawUrl || "").trim();
  if (!clean) {
    return { ok: false, reason: "Variável DOU_OPEN_DATA_FEED_URL não configurada." };
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return { ok: false, reason: "DOU_OPEN_DATA_FEED_URL inválida." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "DOU_OPEN_DATA_FEED_URL deve usar HTTPS." };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return { ok: false, reason: "Host privado/local não permitido para feed DOU." };
  }
  const isOfficialGov =
    host === "in.gov.br" ||
    host.endsWith(".in.gov.br") ||
    host === "dados.gov.br" ||
    host.endsWith(".dados.gov.br") ||
    host === "imprensanacional.gov.br" ||
    host.endsWith(".imprensanacional.gov.br");
  if (!isOfficialGov) {
    return {
      ok: false,
      reason: "Somente domínios oficiais da Imprensa Nacional / Dados Abertos (.in.gov.br / .dados.gov.br) são aceitos.",
    };
  }
  return { ok: true, url: parsed };
}

function getDouConnectorStatus(): DouConnectorStatus {
  const envUrl = String(process.env.DOU_OPEN_DATA_FEED_URL || "").trim();
  const check = validateSafeGovBrFeedUrl(envUrl);
  if (check.ok) {
    return {
      configured: true,
      mode: "open_data_xml",
      portalManualUrl: DOU_MANUAL_PORTAL_URL,
      documentationUrl: DOU_OPEN_DATA_DOC_URL,
      message: "Conector XML de Dados Abertos da Imprensa Nacional / DOU ativo.",
    };
  }
  return {
    configured: false,
    mode: "pluggable_notice",
    portalManualUrl: DOU_MANUAL_PORTAL_URL,
    documentationUrl: DOU_OPEN_DATA_DOC_URL,
    message:
      "Imprensa Nacional / DOU não possui API REST pública gratuita de busca em tempo real (somente pacotes XML diários via INLabs/Dados Abertos). Configure DOU_OPEN_DATA_FEED_URL no servidor ou importe o XML diário oficial nesta tela — sem scraping proibido.",
  };
}

function sanitizeExcerptHtml(raw: string): string {
  return String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function createGazettesRouter(): Router {
  const router = Router();

  // Busca em Diários Oficiais: Querido Diário (API oficial OKBR) + conector plugável DOU XML
  router.get("/gazettes/search", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const tenant = await resolveAuthorizedEmpresaId(req, req.query.empresaId);
      if (!tenant.ok) {
        res.status(tenant.status).json({ error: tenant.error });
        return;
      }

      const rawQuery = String(req.query.querystring || req.query.keywords || "").trim().slice(0, 200);
      const rawUf = String(req.query.uf || "").trim().toUpperCase();
      const uf = /^[A-Z]{2}$/.test(rawUf) ? rawUf : "";
      const territoryIds = String(req.query.territory_ids || "")
        .split(",")
        .map((id) => id.replace(/\D/g, ""))
        .filter((id) => id.length === 7)
        .slice(0, 10);

      const today = todayLocalISO();
      const since = toLocalISO(String(req.query.since || "")) || addLocalDays(today, -30);
      const until = toLocalISO(String(req.query.until || "")) || today;
      const size = Math.min(50, Math.max(5, Number(req.query.size) || 20));
      const includeDou = req.query.includeDou !== "false";
      const forceRefresh = req.query.refresh === "1";

      if (!rawQuery && territoryIds.length === 0) {
        res.status(400).json({
          error: "Informe ao menos uma palavra-chave (ou código IBGE do município) para pesquisar nos Diários Oficiais.",
        });
        return;
      }

      const termsList = rawQuery
        .split(/[,;]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const effectiveQueryString = termsList.join(" ");

      const cacheKey = JSON.stringify({
        q: effectiveQueryString.toLowerCase(),
        uf,
        territoryIds,
        since,
        until,
        size,
        includeDou,
      });

      let basePayload: {
        matches: GazetteSearchMatch[];
        totalFound: number;
        queridodiarioTotal: number;
        douStatus: DouConnectorStatus;
        sourceLabel: string;
      } | null = null;
      let servedFromCache = false;

      const cached = gazetteSearchCache.get(cacheKey);
      if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
        basePayload = cached.payload;
        servedFromCache = true;
      }

      if (!basePayload) {
        const douStatus = getDouConnectorStatus();
        const collected: GazetteSearchMatch[] = [];
        let qdTotal = 0;

        // 1. Consulta oficial Querido Diário (Open Knowledge Brasil)
        const qdParams = new URLSearchParams({
          size: String(size),
          published_since: since,
          published_until: until,
          sort_by: "descending_date",
          excerpt_size: "380",
          number_of_excerpts: "2",
        });
        if (effectiveQueryString) {
          qdParams.set("querystring", effectiveQueryString);
        }
        for (const tid of territoryIds) {
          qdParams.append("territory_ids", tid);
        }

        const qdUrl = `https://api.queridodiario.ok.org.br/gazettes?${qdParams.toString()}`;
        const qdController = new AbortController();
        const qdTimer = setTimeout(() => qdController.abort(), 9500);
        let qdFailedReason = "";

        try {
          const resp = await fetch(qdUrl, {
            headers: {
              Accept: "application/json",
              "User-Agent": "NEXLIC-Enterprise/5.3 (+licitacoes)",
            },
            signal: qdController.signal,
          });
          if (resp.ok) {
            const parsed = await parseUpstreamJsonSafe<{
              total_gazettes?: number;
              gazettes?: Array<Record<string, unknown>>;
            }>(resp);
            if (parsed.ok) {
              qdTotal = Number(parsed.data?.total_gazettes ?? 0) || 0;
              const rows = Array.isArray(parsed.data?.gazettes) ? parsed.data.gazettes : [];
              for (let idx = 0; idx < rows.length; idx += 1) {
                const g = rows[idx];
                const stateCode = String(g.state_code || "").trim().toUpperCase();
                if (uf && stateCode && stateCode !== uf) {
                  continue;
                }
                const territoryName = String(g.territory_name || "Município").trim();
                const territoryId = String(g.territory_id || "").replace(/\D/g, "");
                const dateIso = toLocalISO(String(g.date || "")) || today;
                const edition = g.edition !== undefined && g.edition !== null ? String(g.edition) : "";
                const officialUrl =
                  sanitizeHttpUrl(String(g.url || g.txt_url || "")) ||
                  "https://queridodiario.ok.org.br/";
                const rawExcerpts = Array.isArray(g.excerpts)
                  ? g.excerpts.map((e) => sanitizeExcerptHtml(String(e || ""))).filter(Boolean)
                  : [];
                const snippet =
                  rawExcerpts.join(" … ").slice(0, 500) ||
                  `Publicação oficial de ${territoryName}/${stateCode || "BR"} (${dateIso}).`;

                const dedupKey = buildGazetteDedupKey({
                  fonte: "querido_diario",
                  codigoIbge: territoryId,
                  uf: stateCode,
                  dataPublicacao: dateIso,
                  edicao: edition,
                  urlOficial: officialUrl,
                  trecho: snippet,
                });

                collected.push({
                  id: `qd-${crypto.createHash("sha1").update(dedupKey).digest("hex").slice(0, 16)}`,
                  fonte: "querido_diario",
                  fonteNome: "Querido Diário (OKBR)",
                  dedupKey,
                  termoBusca: effectiveQueryString,
                  titulo: `${territoryName}${stateCode ? `/${stateCode}` : ""}${edition ? ` • Edição ${edition}` : ""}`,
                  trecho: snippet,
                  municipio: territoryName,
                  uf: stateCode || "BR",
                  codigoIbge: territoryId || undefined,
                  dataPublicacao: dateIso,
                  edicao: edition || undefined,
                  isExtraEdition: Boolean(g.is_extra_edition),
                  urlOficial: officialUrl,
                  lido: false,
                  criadoEm: new Date().toISOString(),
                });
              }
            } else {
              qdFailedReason = "Resposta não-JSON do Querido Diário.";
            }
          } else {
            qdFailedReason = `Querido Diário retornou HTTP ${resp.status}`;
          }
        } catch (err) {
          qdFailedReason =
            err instanceof Error ? err.message : "Timeout ou falha de rede ao consultar Querido Diário.";
        } finally {
          clearTimeout(qdTimer);
        }

        // 2. Conector plugável DOU (somente se DOU_OPEN_DATA_FEED_URL oficial configurada)
        if (includeDou && douStatus.configured) {
          const check = validateSafeGovBrFeedUrl(String(process.env.DOU_OPEN_DATA_FEED_URL || ""));
          if (check.ok) {
            const douController = new AbortController();
            const douTimer = setTimeout(() => douController.abort(), 8000);
            try {
              const douResp = await fetch(check.url.toString(), {
                headers: { Accept: "application/xml, text/xml, */*" },
                signal: douController.signal,
              });
              if (douResp.ok) {
                const xmlText = await douResp.text();
                const douMatches = parseDouOpenDataXml(xmlText, termsList, uf);
                collected.push(...douMatches);
              }
            } catch {
              // Falha silenciosa no feed secundário para não derrubar busca municipal
            } finally {
              clearTimeout(douTimer);
            }
          }
        }

        if (collected.length === 0 && qdFailedReason && !douStatus.configured) {
          res.status(502).json({
            error: `Não foi possível consultar o Querido Diário no momento (${qdFailedReason}).`,
            douStatus,
          });
          return;
        }

        const deduped = deduplicateGazetteMatches(collected);
        basePayload = {
          matches: deduped,
          totalFound: deduped.length,
          queridodiarioTotal: qdTotal,
          douStatus,
          sourceLabel: douStatus.configured
            ? "Querido Diário (OKBR) + Imprensa Nacional (XML Dados Abertos)"
            : "Querido Diário (API Oficial OKBR)",
        };
        gazetteSearchCache.set(cacheKey, {
          expiresAt: Date.now() + GAZETTE_CACHE_TTL_MS,
          payload: basePayload,
        });
      }

      // Hidrata status lido/não lido da empresa no Supabase (se tabela existir)
      const readByDedup = new Map<string, { lido: boolean; lidoEm?: string; lidoPor?: string }>();
      if (req.supabaseClient && basePayload.matches.length > 0) {
        try {
          const keys = basePayload.matches.map((m) => m.dedupKey).slice(0, 100);
          const { data } = await req.supabaseClient
            .from("diarios_oficiais_monitoramentos")
            .select("dedup_key, lido, lido_em, lido_por")
            .eq("empresa_id", tenant.empresaId)
            .in("dedup_key", keys);
          if (Array.isArray(data)) {
            for (const row of data) {
              const r = row as Record<string, unknown>;
              readByDedup.set(String(r.dedup_key || ""), {
                lido: Boolean(r.lido),
                lidoEm: r.lido_em ? String(r.lido_em) : undefined,
                lidoPor: r.lido_por ? String(r.lido_por) : undefined,
              });
            }
          }
        } catch {
          // Tabela da migração 014 pode ainda não existir no banco
        }
      }

      const matchesWithReadState = basePayload.matches.map((m) => {
        const saved = readByDedup.get(m.dedupKey);
        return saved
          ? {
              ...m,
              empresaId: tenant.empresaId,
              lido: saved.lido,
              lidoEm: saved.lidoEm,
              lidoPor: saved.lidoPor,
            }
          : { ...m, empresaId: tenant.empresaId };
      });

      res.json({
        ok: true,
        cached: servedFromCache,
        consultedAt: new Date().toISOString(),
        ...basePayload,
        matches: matchesWithReadState,
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : "Erro interno ao consultar Diários Oficiais.",
      });
    }
  });

  // Importação direta de XML oficial de dados abertos da Imprensa Nacional / DOU
  router.post("/gazettes/dou-xml", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const tenant = await resolveAuthorizedEmpresaId(req, body.empresaId ?? req.query.empresaId);
      if (!tenant.ok) {
        res.status(tenant.status).json({ error: tenant.error });
        return;
      }

      const xmlContent = String(body.xmlContent || "");
      if (!xmlContent.trim() || !xmlContent.includes("<")) {
        res.status(400).json({ error: "Envie um conteúdo XML válido do DOU (Dados Abertos)." });
        return;
      }
      const keywords = Array.isArray(body.keywords)
        ? body.keywords.map((k) => String(k || "").trim()).filter(Boolean)
        : String(body.keywords || "")
            .split(/[,;]+/)
            .map((k) => k.trim())
            .filter(Boolean);
      const uf = String(body.uf || "").trim().toUpperCase();

      const matches = parseDouOpenDataXml(xmlContent, keywords, uf).map((m) => ({
        ...m,
        empresaId: tenant.empresaId,
      }));

      res.json({
        ok: true,
        matches,
        totalFound: matches.length,
        sourceLabel: "Imprensa Nacional / DOU (XML Importado pelo Usuário)",
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Falha ao processar XML oficial do DOU.",
      });
    }
  });

  // Lista monitoramentos / alertas persistidos em diarios_oficiais_monitoramentos
  router.get("/gazettes/alerts", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const tenant = await resolveAuthorizedEmpresaId(req, req.query.empresaId);
      if (!tenant.ok) {
        res.status(tenant.status).json({ error: tenant.error });
        return;
      }
      if (!req.supabaseClient) {
        res.json({ ok: true, items: [] });
        return;
      }

      const { data, error } = await req.supabaseClient
        .from("diarios_oficiais_monitoramentos")
        .select("*")
        .eq("empresa_id", tenant.empresaId)
        .order("data_publicacao", { ascending: false })
        .limit(150);

      if (error) {
        const msg = error.message || "";
        if (msg.includes("does not exist") || msg.includes("42P01") || msg.includes("schema cache")) {
          res.json({ ok: true, items: [], migrationPending: true });
          return;
        }
        res.status(503).json({ error: `Erro ao consultar monitoramentos: ${error.message}` });
        return;
      }

      const items: GazetteSearchMatch[] = (data || []).map((row) => {
        const r = row as Record<string, unknown>;
        return {
          id: String(r.id || ""),
          empresaId: String(r.empresa_id || tenant.empresaId),
          fonte: String(r.fonte || "querido_diario") === "dou_plugavel" ? "dou_plugavel" : "querido_diario",
          fonteNome:
            String(r.fonte || "") === "dou_plugavel"
              ? "Imprensa Nacional / DOU"
              : "Querido Diário (OKBR)",
          dedupKey: String(r.dedup_key || ""),
          termoBusca: String(r.termo_busca || ""),
          titulo: String(r.titulo || ""),
          trecho: String(r.trecho || ""),
          municipio: String(r.municipio || ""),
          uf: String(r.uf || ""),
          codigoIbge: r.codigo_ibge ? String(r.codigo_ibge) : undefined,
          dataPublicacao: String(r.data_publicacao || "").slice(0, 10),
          edicao: r.edicao ? String(r.edicao) : undefined,
          urlOficial: String(r.url_oficial || ""),
          lido: Boolean(r.lido),
          lidoEm: r.lido_em ? String(r.lido_em) : undefined,
          lidoPor: r.lido_por ? String(r.lido_por) : undefined,
          criadoEm: String(r.criado_em || ""),
        };
      });

      res.json({ ok: true, items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Erro ao listar alertas de Diários Oficiais.",
      });
    }
  });

  // Marca ocorrência de Diário Oficial como lida/não lida com persistência e deduplicação
  router.post("/gazettes/mark-read", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const tenant = await resolveAuthorizedEmpresaId(req, body.empresaId ?? req.query.empresaId);
      if (!tenant.ok) {
        res.status(tenant.status).json({ error: tenant.error });
        return;
      }

      const match = body.match as Partial<GazetteSearchMatch> | undefined;
      if (!match || !match.dedupKey) {
        res.status(400).json({ error: "Dados do item de Diário Oficial (dedupKey) obrigatórios." });
        return;
      }

      const lido = body.lido !== false;
      const nowIso = new Date().toISOString();
      const actorName = req.authUser?.nome || "Equipe NEXLIC";
      const safeUrl = sanitizeHttpUrl(String(match.urlOficial || "")) || "https://queridodiario.ok.org.br/";

      if (!req.supabaseClient) {
        res.json({ ok: true, lido, lidoEm: lido ? nowIso : undefined, lidoPor: lido ? actorName : undefined });
        return;
      }

      const payload = {
        id: match.id || `gaz-${crypto.randomUUID()}`,
        empresa_id: tenant.empresaId,
        fonte: match.fonte === "dou_plugavel" ? "dou_plugavel" : "querido_diario",
        dedup_key: String(match.dedupKey).slice(0, 240),
        termo_busca: String(match.termoBusca || "").slice(0, 200),
        titulo: String(match.titulo || "Publicação Oficial").slice(0, 300),
        trecho: String(match.trecho || "").slice(0, 2000),
        municipio: String(match.municipio || "").slice(0, 120),
        uf: String(match.uf || "").slice(0, 4),
        codigo_ibge: String(match.codigoIbge || "").slice(0, 12),
        data_publicacao: toLocalISO(String(match.dataPublicacao || "")) || todayLocalISO(),
        edicao: String(match.edicao || "").slice(0, 40),
        url_oficial: safeUrl,
        lido,
        lido_em: lido ? nowIso : null,
        lido_por: lido ? actorName : null,
      };

      const { error } = await req.supabaseClient
        .from("diarios_oficiais_monitoramentos")
        .upsert(payload, { onConflict: "empresa_id,dedup_key" });

      if (error) {
        const msg = error.message || "";
        if (msg.includes("does not exist") || msg.includes("42P01") || msg.includes("schema cache")) {
          res.json({ ok: true, localOnly: true, lido, lidoEm: lido ? nowIso : undefined, lidoPor: actorName });
          return;
        }
        res.status(503).json({ error: `Falha ao atualizar leitura do Diário Oficial: ${error.message}` });
        return;
      }

      res.json({
        ok: true,
        lido,
        lidoEm: lido ? nowIso : undefined,
        lidoPor: lido ? actorName : undefined,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Erro ao atualizar leitura.",
      });
    }
  });

  return router;
}
