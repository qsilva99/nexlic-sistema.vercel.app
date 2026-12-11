import { Router, type Response } from "express";
import { requireAuth } from "../middleware/auth.ts";
import {
  aggregateOrganCompetitiveIntelligence,
  classifyCategory,
  detectPortalFromPNCP,
  mergeAndRankUasgResults,
  normalizeUasgCode,
  parsePncpControlParts,
  PNCP_HOMOLOGATED_CACHE_TTL_MS,
  PNCP_ORGAN_INTEL_CACHE_TTL_MS,
  pncpHomologatedCache,
  pncpOrganIntelligenceCache,
  rememberUasgSightings,
  sanitizeHttpUrl,
  searchLocalUasgSightings,
  UASG_CACHE_TTL_MS,
  uasgLookupCache,
  uasgSearchCache,
  type UasgDirectoryItem,
} from "../services/pncp.ts";
import { addLocalDays, diffLocalDays, parseLocalDate, todayLocalISO, toCompactYmd, toLocalISO } from "../../src/lib/dates.ts";
import { classifyExpiringContractWindow, normalizeTextKey } from "../../src/lib/etapa2Intelligence.ts";
import type {
  AtaCaronaDetail,
  ExpiringThirdPartyContract,
  PcaPlannedItem,
} from "../../src/types.ts";
import type { AuthenticatedRequest } from "../types.ts";

export class UpstreamHttpError extends Error {
  readonly upstreamStatus: number;
  readonly retryAfterSeconds?: number;
  readonly isTimeout: boolean;

  constructor(
    message: string,
    upstreamStatus: number,
    options?: { retryAfterSeconds?: number; isTimeout?: boolean }
  ) {
    super(message);
    this.name = "UpstreamHttpError";
    this.upstreamStatus = upstreamStatus;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.isTimeout = Boolean(options?.isTimeout);
  }
}

export interface MappedUpstreamProxyResult {
  status: 404 | 429 | 502 | 504;
  code?: "UPSTREAM_DENIED" | "UPSTREAM_RATE_LIMITED" | "UPSTREAM_TIMEOUT" | "UPSTREAM_ERROR";
  retryAfterSeconds?: number;
  error: string;
}

export function parseRetryAfterHeader(rawHeader: string | null | undefined, fallbackSec = 5): number {
  const clean = String(rawHeader || "").trim();
  if (!clean) return fallbackSec;
  const numeric = Number(clean);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.min(120, Math.ceil(numeric));
  }
  const parsedDate = Date.parse(clean);
  if (!Number.isNaN(parsedDate)) {
    const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
    if (diffSec > 0) return Math.min(120, diffSec);
  }
  return fallbackSec;
}

export async function parseUpstreamJsonSafe<T = unknown>(
  resp: Pick<globalThis.Response, "text" | "headers">
): Promise<{ ok: true; data: T } | { ok: false; rawPreview: string; isHtml: boolean }> {
  let rawText = "";
  try {
    rawText = await resp.text();
  } catch {
    return { ok: false, rawPreview: "", isHtml: false };
  }
  const trimmed = String(rawText || "").trim();
  const contentType = String(resp.headers?.get?.("content-type") || "").toLowerCase();
  const looksHtml =
    contentType.includes("text/html") ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed) ||
    trimmed.startsWith("<");
  if (!trimmed) {
    return { ok: false, rawPreview: "", isHtml: looksHtml };
  }
  if (looksHtml && !contentType.includes("application/json")) {
    return { ok: false, rawPreview: trimmed.slice(0, 200), isHtml: true };
  }
  try {
    const parsed = JSON.parse(trimmed) as T;
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, rawPreview: trimmed.slice(0, 200), isHtml: looksHtml };
  }
}

export function mapUpstreamErrorToProxyResponse(
  errOrStatus: unknown,
  serviceLabel = "PNCP"
): MappedUpstreamProxyResult {
  if (errOrStatus instanceof UpstreamHttpError) {
    if (errOrStatus.isTimeout || errOrStatus.upstreamStatus === 504 || errOrStatus.upstreamStatus === 408) {
      return {
        status: 504,
        code: "UPSTREAM_TIMEOUT",
        error: `Tempo limite excedido ao consultar ${serviceLabel}. Tente novamente.`,
      };
    }
    if (errOrStatus.upstreamStatus === 401 || errOrStatus.upstreamStatus === 403) {
      return {
        status: 502,
        code: "UPSTREAM_DENIED",
        error: `${serviceLabel} recusou a consulta pública no momento (upstream ${errOrStatus.upstreamStatus}).`,
      };
    }
    if (errOrStatus.upstreamStatus === 404) {
      return {
        status: 404,
        error: `Registro não encontrado em ${serviceLabel}.`,
      };
    }
    if (errOrStatus.upstreamStatus === 429) {
      return {
        status: 429,
        code: "UPSTREAM_RATE_LIMITED",
        retryAfterSeconds: errOrStatus.retryAfterSeconds || 5,
        error: `${serviceLabel} limitou temporariamente a frequência de consultas. Aguarde alguns segundos.`,
      };
    }
    return {
      status: 502,
      code: "UPSTREAM_ERROR",
      error: errOrStatus.message || `Falha ao consultar ${serviceLabel} (HTTP ${errOrStatus.upstreamStatus}).`,
    };
  }

  if (typeof errOrStatus === "number") {
    return mapUpstreamErrorToProxyResponse(
      new UpstreamHttpError(`${serviceLabel} retornou status ${errOrStatus}`, errOrStatus),
      serviceLabel
    );
  }

  const errObj = errOrStatus as { name?: unknown; message?: unknown } | null;
  const errName = String(errObj?.name || "");
  const errMsg = String(errObj?.message || "");
  if (
    errName === "AbortError" ||
    errName === "TimeoutError" ||
    /timeout|timed out|aborted/i.test(errMsg)
  ) {
    return {
      status: 504,
      code: "UPSTREAM_TIMEOUT",
      error: `Tempo limite excedido ao consultar ${serviceLabel}. Tente novamente.`,
    };
  }

  return {
    status: 502,
    code: "UPSTREAM_ERROR",
    error: errMsg || `Falha ao consultar ${serviceLabel}.`,
  };
}

function sendMappedUpstreamError(
  res: Response,
  errOrStatus: unknown,
  serviceLabel: string,
  extraBody: Record<string, unknown> = {}
): void {
  const mapped = mapUpstreamErrorToProxyResponse(errOrStatus, serviceLabel);
  if (mapped.status === 429 && mapped.retryAfterSeconds) {
    res.setHeader("Retry-After", String(mapped.retryAfterSeconds));
  }
  res.status(mapped.status).json({
    ...extraBody,
    error: mapped.error,
    ...(mapped.code ? { code: mapped.code } : {}),
  });
}

export function createPncpRouter(): Router {
  const router = Router();

  // Autocomplete search for UASGs by name, CNPJ, code, UF or municipality (SIASG + local Radar cache, 24h TTL)
  router.get("/uasg/search", requireAuth, async (req: AuthenticatedRequest, res) => {
    const q = String(req.query.q || "").trim();
    const ufRaw = String(req.query.uf || "TODOS").trim().toUpperCase();
    const uf = /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "";
    const municipio = String(req.query.municipio || "").trim();
    const cnpjParam = String(req.query.cnpj || "").replace(/\D/g, "");
    const qDigits = q.replace(/\D/g, "");
    const hasLetters = /[a-zA-ZÀ-ÿ]/.test(q);
    const effectiveCnpj =
      /^\d{14}$/.test(cnpjParam) ? cnpjParam : !hasLetters && /^\d{14}$/.test(qDigits) ? qDigits : "";

    if (!q && !uf && !municipio && !effectiveCnpj) {
      res.json({ items: [], cached: false, source: "empty" });
      return;
    }

    const cacheKey = JSON.stringify({ q: q.toLowerCase(), uf, municipio: municipio.toLowerCase(), effectiveCnpj });
    const cached = uasgSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      return;
    }

    const mapSiasgRow = (row: Record<string, unknown>): UasgDirectoryItem | null => {
      const { digits, stripped } = normalizeUasgCode(String(row.codigoUasg || ""));
      if (!digits) return null;
      const cnpjRaw = String(row.cnpjCpfUasg || row.cnpjOrgao || row.cnpj || "").replace(/\D/g, "");
      return {
        codigo: digits,
        codigoSemZeros: stripped,
        nome: String(row.nomeUasg || row.uasg || "Unidade Gestora").trim(),
        orgaoNome: String(row.nomeOrgao || row.orgao || "").trim(),
        cnpj: /^\d{14}$/.test(cnpjRaw) ? cnpjRaw : "",
        municipio: String(row.nomeMunicipioIbge || row.nomeMunicipio || row.municipio || "").trim(),
        uf: String(row.siglaUf || row.uf || "").toUpperCase().trim(),
        ativo: row.statusUasg !== false,
        fonte: "siasg",
      };
    };

    const fetchSiasgSearch = async (): Promise<UasgDirectoryItem[]> => {
      const queries: string[] = [];
      const ufParam = uf ? `&siglaUf=${encodeURIComponent(uf)}` : "";

      if (effectiveCnpj) {
        queries.push(
          `https://dadosabertos.compras.gov.br/modulo-uasg/1_consultarUasg?pagina=1&cnpjCpfUasg=${encodeURIComponent(
            effectiveCnpj
          )}&statusUasg=true${ufParam}`
        );
      } else if (!hasLetters && qDigits.length >= 2) {
        const { digits, padded6 } = normalizeUasgCode(qDigits);
        for (const cand of Array.from(new Set([digits, padded6].filter(Boolean)))) {
          queries.push(
            `https://dadosabertos.compras.gov.br/modulo-uasg/1_consultarUasg?pagina=1&codigoUasg=${encodeURIComponent(
              cand
            )}&statusUasg=true`
          );
        }
      } else if (q.length >= 2) {
        queries.push(
          `https://dadosabertos.compras.gov.br/modulo-uasg/1_consultarUasg?pagina=1&nomeUasg=${encodeURIComponent(
            q.toUpperCase()
          )}&statusUasg=true${ufParam}`
        );
      } else if (uf) {
        queries.push(
          `https://dadosabertos.compras.gov.br/modulo-uasg/1_consultarUasg?pagina=1${ufParam}&statusUasg=true`
        );
      }

      if (queries.length === 0) return [];
      const collected: UasgDirectoryItem[] = [];
      for (const url of queries.slice(0, 2)) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6500);
        try {
          const upstream = await fetch(url, {
            headers: { Accept: "application/json" },
            signal: controller.signal,
          });
          if (!upstream.ok || upstream.status === 204) continue;
          const parsedJson = await parseUpstreamJsonSafe<{
            resultado?: Array<Record<string, unknown>>;
            data?: Array<Record<string, unknown>>;
          }>(upstream);
          if (!parsedJson.ok || !parsedJson.data || typeof parsedJson.data !== "object") continue;
          const json = parsedJson.data;
          const rows = Array.isArray(json.resultado)
            ? json.resultado
            : Array.isArray(json.data)
              ? json.data
              : [];
          for (const row of rows) {
            const mapped = mapSiasgRow(row);
            if (mapped) collected.push(mapped);
          }
          if (collected.length >= 20) break;
        } catch {
          // Non-fatal: fallback to local/Radar sightings
        } finally {
          clearTimeout(timer);
        }
      }
      return collected;
    };

    try {
      const [siasgItems, localItems] = await Promise.all([
        fetchSiasgSearch(),
        searchLocalUasgSightings({
          q,
          uf: uf || "TODOS",
          municipio,
          cnpj: effectiveCnpj,
          supabaseClient: req.supabaseClient,
          empresaId: req.authUser?.empresaId,
        }),
      ]);

      if (siasgItems.length > 0) {
        void rememberUasgSightings(siasgItems, req.supabaseClient, req.authUser?.empresaId);
      }

      const items = mergeAndRankUasgResults(siasgItems, localItems, q, municipio);
      const payload = {
        items,
        source: siasgItems.length > 0 ? "siasg+local" : "local",
        cached: false,
      };
      uasgSearchCache.set(cacheKey, {
        expiresAt: Date.now() + UASG_CACHE_TTL_MS,
        payload,
      });
      res.json(payload);
    } catch (error) {
      sendMappedUpstreamError(res, error, "Compras.gov.br (SIASG)");
    }
  });

  // Lookup UASG in Compras.gov.br Dados Abertos API (statusUasg obrigatório, cache 24h + local sightings fallback)
  router.get("/uasg/:codigo", requireAuth, async (req: AuthenticatedRequest, res) => {
    const { digits: codigoRaw, stripped, padded6 } = normalizeUasgCode(String(req.params.codigo || ""));
    if (!/^\d{1,10}$/.test(codigoRaw)) {
      res.status(400).json({ error: "Informe um código UASG numérico válido (apenas dígitos)." });
      return;
    }

    const candidates = Array.from(
      new Set([codigoRaw, padded6, stripped].filter((v) => Boolean(v)))
    );

    const cacheKeysToCheck = Array.from(
      new Set([codigoRaw, padded6, stripped].filter((v) => Boolean(v)))
    );
    for (const key of cacheKeysToCheck) {
      const cached = uasgLookupCache.get(key);
      if (cached && cached.expiresAt > Date.now()) {
        res.json({
          ...(cached.payload as Record<string, unknown>),
          uasg: cached.payload,
          cached: true,
        });
        return;
      }
    }

    const fetchUasgWithStatus = async (statusUasg: boolean, codigoQuery: string) => {
      const url = `https://dadosabertos.compras.gov.br/modulo-uasg/1_consultarUasg?pagina=1&codigoUasg=${encodeURIComponent(
        codigoQuery
      )}&statusUasg=${statusUasg ? "true" : "false"}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const upstream = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (upstream.status === 404 || upstream.status === 204) {
          return [];
        }
        if (!upstream.ok) {
          throw new UpstreamHttpError(
            `Compras.gov.br retornou status ${upstream.status}`,
            upstream.status,
            { retryAfterSeconds: parseRetryAfterHeader(upstream.headers.get("retry-after"), 5) }
          );
        }
        const parsedJson = await parseUpstreamJsonSafe<{
          resultado?: Array<Record<string, unknown>>;
          data?: Array<Record<string, unknown>>;
        }>(upstream);
        if (!parsedJson.ok || !parsedJson.data || typeof parsedJson.data !== "object") {
          throw new UpstreamHttpError("Compras.gov.br retornou resposta inválida (não-JSON).", 502);
        }
        const json = parsedJson.data;
        const rows = Array.isArray(json.resultado)
          ? json.resultado
          : Array.isArray(json.data)
            ? json.data
            : [];
        return rows;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let rows: Array<Record<string, unknown>> = [];
      let upstreamFailed: unknown = null;
      try {
        for (const candidate of candidates) {
          rows = await fetchUasgWithStatus(true, candidate);
          if (rows.length > 0) break;
        }
        if (rows.length === 0) {
          for (const candidate of candidates) {
            rows = await fetchUasgWithStatus(false, candidate);
            if (rows.length > 0) break;
          }
        }
      } catch (err) {
        upstreamFailed = err;
      }

      if (rows.length === 0) {
        const localMatches = await searchLocalUasgSightings({
          q: codigoRaw,
          supabaseClient: req.supabaseClient,
          empresaId: req.authUser?.empresaId,
        });
        const exactLocal = localMatches.find(
          (m) => m.codigo === codigoRaw || (stripped && m.codigoSemZeros === stripped)
        );
        if (exactLocal) {
          const payload = {
            codigo: exactLocal.codigo,
            nome: exactLocal.nome,
            orgaoNome: exactLocal.orgaoNome,
            cnpj: exactLocal.cnpj,
            municipio: exactLocal.municipio,
            uf: exactLocal.uf,
            ativo: exactLocal.ativo,
          };
          const cacheEntry = { expiresAt: Date.now() + UASG_CACHE_TTL_MS, payload };
          for (const key of cacheKeysToCheck) {
            if (key) uasgLookupCache.set(key, cacheEntry);
          }
          res.json({ ...payload, uasg: payload, cached: false, source: exactLocal.fonte });
          return;
        }
        if (upstreamFailed) throw upstreamFailed;
        res.status(404).json({
          error: `UASG ${codigoRaw} não localizada no Compras.gov.br (SIASG).`,
        });
        return;
      }

      const row = rows[0];
      const cnpjRaw = String(row.cnpjCpfUasg || row.cnpjOrgao || row.cnpj || "").replace(/\D/g, "");
      const canonicalCode = String(row.codigoUasg || padded6 || codigoRaw).trim();
      const payload = {
        codigo: canonicalCode,
        nome: String(row.nomeUasg || row.uasg || "Unidade Gestora"),
        orgaoNome: String(row.nomeOrgao || row.orgao || ""),
        cnpj: /^\d{14}$/.test(cnpjRaw) ? cnpjRaw : "",
        municipio: String(row.nomeMunicipioIbge || row.nomeMunicipio || row.municipio || ""),
        uf: String(row.siglaUf || row.uf || "").toUpperCase(),
        ativo: row.statusUasg !== false,
      };
      const cacheEntry = {
        expiresAt: Date.now() + UASG_CACHE_TTL_MS,
        payload,
      };
      for (const key of new Set([...cacheKeysToCheck, canonicalCode, canonicalCode.replace(/^0+/, "")])) {
        if (key) uasgLookupCache.set(key, cacheEntry);
      }
      void rememberUasgSightings(
        [{ ...payload, fonte: "siasg" }],
        req.supabaseClient,
        req.authUser?.empresaId
      );
      res.json({ ...payload, uasg: payload, cached: false, source: "siasg" });
    } catch (error) {
      sendMappedUpstreamError(res, error, "Compras.gov.br (SIASG)");
    }
  });

  // Server-side proxy for PNCP Public API
  router.get("/pncp/opportunities", requireAuth, async (req: AuthenticatedRequest, res) => {
    const rawMin = String(req.query.minValue ?? "").trim();
    const rawMax = String(req.query.maxValue ?? "").trim();
    const minVal = rawMin !== "" && Number.isFinite(Number(rawMin)) && Number(rawMin) > 0 ? Number(rawMin) : null;
    const maxVal = rawMax !== "" && Number.isFinite(Number(rawMax)) && Number(rawMax) > 0 ? Number(rawMax) : null;
    const ufRaw = String(req.query.uf || "TODOS").trim().toUpperCase();
    const ufFilter = ufRaw === "TODOS" || /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "TODOS";
    const ibgeRaw = String(req.query.codigoMunicipioIbge || "").replace(/\D/g, "");
    const ibgeFilter = /^\d{7}$/.test(ibgeRaw) ? ibgeRaw : "";
    const modRaw = String(req.query.modalidade || "8").trim().toUpperCase();
    const portalFilter = String(req.query.portal || "TODOS");
    const nicheFilter = String(req.query.niche || "TODOS");
    const keyword = String(req.query.keyword || "").trim().toLowerCase();
    const orgaoFilter = String(req.query.orgao || "").trim().toLowerCase();
    const uasgFilter = String(req.query.uasg || "").replace(/\D/g, "");
    const uasgNormalized = uasgFilter.replace(/^0+/, "");
    const cnpjOrgaoRaw = String(req.query.cnpjOrgao || "").replace(/\D/g, "");
    const cnpjOrgaoFilter = /^\d{14}$/.test(cnpjOrgaoRaw) ? cnpjOrgaoRaw : "";
    const page = Math.max(1, Math.floor(Number(req.query.pagina) || 1));
    const requestedSize = Math.floor(Number(req.query.tamanhoPagina) || 50);
    const pageSize = requestedSize === 25 ? 25 : Math.min(50, Math.max(10, requestedSize));

    const parseYyyyMmDdToIso = (raw: unknown): string | null => {
      const clean = String(raw || "").replace(/[^0-9]/g, "");
      if (clean.length !== 8) return null;
      const iso = `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
      return parseLocalDate(iso) ? iso : null;
    };

    try {
      const todayIso = todayLocalISO();
      const sevenDaysAgoIso = addLocalDays(todayIso, -7);
      const startIso = parseYyyyMmDdToIso(req.query.dataInicial) || sevenDaysAgoIso;
      const endIso = parseYyyyMmDdToIso(req.query.dataFinal) || todayIso;
      const minDateIso = startIso <= endIso ? startIso : endIso;
      const maxDateIso = startIso <= endIso ? endIso : startIso;
      const fmtDate = (iso: string) => toCompactYmd(iso);
      const minDate = minDateIso;
      const maxDate = maxDateIso;
      const ufParam = ufFilter && ufFilter !== "TODOS" ? `&uf=${encodeURIComponent(ufFilter)}` : "";
      const ibgeParam = ibgeFilter ? `&codigoMunicipioIbge=${encodeURIComponent(ibgeFilter)}` : "";
      const modCodes = modRaw === "TODOS" ? ["8", "6"] : [/^\d+$/.test(modRaw) ? modRaw : "8"];

      const fetchModalidade = async (code: string, sizeToUse: number, useCnpj = true) => {
        const cnpjParam = useCnpj && cnpjOrgaoFilter ? `&cnpj=${encodeURIComponent(cnpjOrgaoFilter)}` : "";
        const apiUrl = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmtDate(
          minDate
        )}&dataFinal=${fmtDate(maxDate)}&codigoModalidadeContratacao=${encodeURIComponent(
          code
        )}${ufParam}${ibgeParam}${cnpjParam}&pagina=${page}&tamanhoPagina=${sizeToUse}`;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 7000);
        try {
          const upstream = await fetch(apiUrl, {
            headers: { Accept: "application/json" },
            signal: controller.signal,
          });
          if (upstream.status === 204 || upstream.status === 404) {
            return { rows: [], totalPaginas: 1, totalRegistros: 0 };
          }
          if (!upstream.ok) {
            throw new UpstreamHttpError(
              `PNCP retornou status ${upstream.status}`,
              upstream.status,
              { retryAfterSeconds: parseRetryAfterHeader(upstream.headers.get("retry-after"), 5) }
            );
          }
          const parsedPayload = await parseUpstreamJsonSafe<{
            data?: Array<Record<string, unknown>>;
            totalPaginas?: number;
            totalRegistros?: number;
          }>(upstream);
          if (!parsedPayload.ok) {
            throw new UpstreamHttpError("PNCP retornou resposta inválida (não-JSON).", 502);
          }
          const payload = parsedPayload.data || {};
          return {
            rows: Array.isArray(payload.data) ? payload.data : [],
            totalPaginas: Number(payload.totalPaginas) || 1,
            totalRegistros:
              Number(payload.totalRegistros) || (Array.isArray(payload.data) ? payload.data.length : 0),
          };
        } finally {
          clearTimeout(timeout);
        }
      };

      let effectivePageSize = pageSize;
      let usedCnpjFilter = Boolean(cnpjOrgaoFilter);
      let settled = await Promise.allSettled(
        modCodes.map((code) => fetchModalidade(code, effectivePageSize, true))
      );
      const totalRowsInSettled = settled.reduce(
        (acc, r) => (r.status === "fulfilled" ? acc + r.value.rows.length : acc),
        0
      );
      if (
        cnpjOrgaoFilter &&
        (settled.every((r) => r.status === "rejected") ||
          (page === 1 && Boolean(uasgFilter) && totalRowsInSettled === 0))
      ) {
        usedCnpjFilter = false;
        settled = await Promise.allSettled(
          modCodes.map((code) => fetchModalidade(code, effectivePageSize, false))
        );
      }
      if (settled.every((r) => r.status === "rejected") && effectivePageSize > 25) {
        effectivePageSize = 25;
        usedCnpjFilter = false;
        settled = await Promise.allSettled(
          modCodes.map((code) => fetchModalidade(code, 25, false))
        );
      }

      const combinedRows: Array<Record<string, unknown>> = [];
      const seenKeys = new Set<string>();
      let maxTotalPages = 1;
      let sumTotalRecords = 0;

      for (const result of settled) {
        if (result.status === "fulfilled") {
          maxTotalPages = Math.max(maxTotalPages, result.value.totalPaginas || 1);
          sumTotalRecords += result.value.totalRegistros || 0;
          for (const row of result.value.rows) {
            const key = String(
              row.numeroControlePNCP || `${row.anoCompra}-${row.sequencialCompra}-${row.objetoCompra}`
            );
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              combinedRows.push(row);
            }
          }
        }
      }

      if (settled.every((r) => r.status === "rejected")) {
        const firstReason = settled[0]?.status === "rejected" ? settled[0].reason : null;
        throw firstReason || new Error("PNCP indisponível no momento");
      }

      const mapped = combinedRows
        .filter((c) => {
          const val = Number(c.valorTotalEstimado) || 0;
          if (minVal !== null && val < minVal) return false;
          if (maxVal !== null && val > maxVal) return false;
          return true;
        })
        .map((c, idx) => {
          const orgaoEntidade = (c.orgaoEntidade as Record<string, unknown>) || {};
          const unidadeOrgao = (c.unidadeOrgao as Record<string, unknown>) || {};
          const obj = String(c.objetoCompra || "Aquisição de materiais.");
          const cat = classifyCategory(obj);
          const portalDetected = detectPortalFromPNCP(c);
          const numeroControle = String(c.numeroControlePNCP || "");
          const parsedParts = parsePncpControlParts(
            numeroControle,
            orgaoEntidade.cnpj,
            c.anoCompra,
            Number(c.sequencialCompra) || idx + 1
          );
          const exactPncpUrl =
            parsedParts.cnpj.length === 14
              ? `https://pncp.gov.br/app/editais/${parsedParts.cnpj}/${parsedParts.ano}/${parsedParts.seq}`
              : "https://pncp.gov.br/app/editais";
          const linkSistemaOrigem = sanitizeHttpUrl(String(c.linkSistemaOrigem || "")) || undefined;
          const amparoObj =
            typeof c.amparoLegal === "object" && c.amparoLegal !== null
              ? (c.amparoLegal as Record<string, unknown>)
              : null;
          const fontesList = Array.isArray(c.fontesOrcamentarias)
            ? (c.fontesOrcamentarias as Array<Record<string, unknown>>)
            : [];

          return {
            id: numeroControle || `pncp-${idx}`,
            numeroControlePNCP:
              numeroControle || `${parsedParts.cnpj}-1-${parsedParts.seq}/${parsedParts.ano}`,
            cnpjOrgao: parsedParts.cnpj,
            anoCompra: parsedParts.ano,
            sequencialCompra: parsedParts.seq,
            orgao: String(orgaoEntidade.razaoSocial || "Órgão Público"),
            uf: String(unidadeOrgao.ufSigla || (ufFilter !== "TODOS" ? ufFilter : "BR")),
            municipio: String(unidadeOrgao.municipioNome || "Município"),
            unidadeCodigo: String(unidadeOrgao.codigoUnidade || ""),
            unidadeNome: String(unidadeOrgao.nomeUnidade || ""),
            portal: portalDetected,
            modalidade: String(c.modalidadeNome || "Dispensa Eletrônica"),
            amparoLegal: amparoObj
              ? String(amparoObj.nome || amparoObj.descricao || "")
              : String(c.amparoLegalNome || ""),
            tipoInstrumento: String(c.tipoInstrumentoConvocatorioNome || ""),
            modoDisputa: String(c.modoDisputaNome || ""),
            srp: c.srp === true,
            fonteOrcamentaria: String(
              fontesList[0]?.nome || c.fonteOrcamentariaNome || ""
            ),
            situacaoCompra: String(c.situacaoCompraNome || ""),
            sistemaOrigemNome: String(c.sistemaOrigemNome || c.usuarioNome || ""),
            objeto: obj,
            informacaoComplementar: String(c.informacaoComplementar || ""),
            categoria: cat,
            valorEstimado: Number(c.valorTotalEstimado) || 0,
            valorHomologado:
              c.valorTotalHomologado != null && Number.isFinite(Number(c.valorTotalHomologado))
                ? Number(c.valorTotalHomologado)
                : undefined,
            dataPublicacaoPncp: c.dataPublicacaoPncp ? String(c.dataPublicacaoPncp) : undefined,
            dataAberturaProposta: c.dataAberturaProposta ? String(c.dataAberturaProposta) : undefined,
            dataEncerramento: c.dataEncerramentoProposta
              ? String(c.dataEncerramentoProposta)
              : new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
            linkPncp: exactPncpUrl,
            linkSistemaOrigem,
            itensSugeridos: [],
          };
        })
        .filter((item) => {
          const matchPortal = portalFilter === "TODOS" || item.portal === portalFilter;
          const matchNiche = nicheFilter === "TODOS" || item.categoria === nicheFilter;
          const matchKw = !keyword || item.objeto.toLowerCase().includes(keyword);
          const matchOrgao =
            !orgaoFilter ||
            item.orgao.toLowerCase().includes(orgaoFilter) ||
            item.cnpjOrgao.toLowerCase().includes(orgaoFilter) ||
            (item.unidadeNome || "").toLowerCase().includes(orgaoFilter);
          const itemUasgDigits = String(item.unidadeCodigo || "").replace(/\D/g, "");
          const itemUasgNorm = itemUasgDigits.replace(/^0+/, "");
          const matchUasg =
            !uasgFilter ||
            (itemUasgDigits !== "" &&
              (itemUasgDigits === uasgFilter ||
                (uasgNormalized !== "" && itemUasgNorm === uasgNormalized)));
          const matchCnpj =
            !usedCnpjFilter || !cnpjOrgaoFilter || item.cnpjOrgao === cnpjOrgaoFilter || matchUasg;
          return matchPortal && matchNiche && matchKw && matchOrgao && matchUasg && matchCnpj;
        });

      const observedUnits = mapped
        .filter((it) => Boolean(it.unidadeCodigo))
        .map((it) => ({
          codigo: it.unidadeCodigo,
          nome: it.unidadeNome || it.orgao,
          orgaoNome: it.orgao,
          cnpj: it.cnpjOrgao,
          uf: it.uf,
          municipio: it.municipio,
          fonte: "radar" as const,
        }));
      if (observedUnits.length > 0) {
        void rememberUasgSightings(observedUnits, req.supabaseClient, req.authUser?.empresaId);
      }

      res.json({
        source: "live",
        apiSource: "API Oficial PNCP (pncp.gov.br)",
        consultedAt: new Date().toISOString(),
        opportunities: mapped,
        page,
        pageSize: effectivePageSize,
        totalPages: maxTotalPages,
        totalRecords: sumTotalRecords || mapped.length,
        pagesScanned: 1,
        hasMorePages: page < maxTotalPages,
      });
    } catch (error) {
      sendMappedUpstreamError(res, error, "PNCP", {
        source: "unavailable",
        opportunities: [],
      });
    }
  });

  // Server-side proxy for PNCP contract items
  router.get("/pncp/items", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.query.cnpj || "").replace(/\D/g, "");
    const ano = String(req.query.ano || "").replace(/\D/g, "");
    const rawSeq = String(req.query.sequencial || "").replace(/\D/g, "");

    if (!/^\d{14}$/.test(cnpj) || !/^\d{4}$/.test(ano) || !/^\d+$/.test(rawSeq)) {
      res.status(400).json({ error: "Parâmetros cnpj (14 dígitos), ano e sequencial numéricos são obrigatórios." });
      return;
    }

    const sequencial = String(Math.max(1, Number(rawSeq)));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const endpoint = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/itens?pagina=1&tamanhoPagina=200`;
      const upstream = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (upstream.status === 204 || upstream.status === 404 || upstream.status === 400) {
        res.status(200).json({ items: [], unavailable: true });
        return;
      }
      if (!upstream.ok) {
        sendMappedUpstreamError(
          res,
          new UpstreamHttpError(`PNCP retornou status ${upstream.status}`, upstream.status, {
            retryAfterSeconds: parseRetryAfterHeader(upstream.headers.get("retry-after"), 5),
          }),
          "PNCP (Itens)",
          { items: [], unavailable: true }
        );
        return;
      }
      const parsedItems = await parseUpstreamJsonSafe<unknown>(upstream);
      const rawItems = parsedItems.ok ? parsedItems.data : [];
      const list = Array.isArray(rawItems)
        ? rawItems
        : Array.isArray((rawItems as { data?: unknown[] })?.data)
          ? (rawItems as { data: unknown[] }).data
          : [];
      const items = list.map((it, idx) => {
        const rec = (it as Record<string, unknown>) || {};
        const qtd = Number(rec.quantidade) || 1;
        const unit = Number(rec.valorUnitarioEstimado) || 0;
        const total = Number(rec.valorTotal) || unit * qtd;
        return {
          numeroItem: Number(rec.numeroItem) || idx + 1,
          descricao: String(rec.descricao || `Item ${idx + 1}`),
          materialOuServicoNome: String(rec.materialOuServicoNome || ""),
          quantidade: qtd,
          unidadeMedida: String(rec.unidadeMedida || "UN"),
          valorUnitarioEstimado: unit,
          valorTotal: total,
          situacaoCompraItemNome: String(rec.situacaoCompraItemNome || ""),
          criterioJulgamentoNome: String(rec.criterioJulgamentoNome || ""),
          ncm: String(rec.ncmNbsCodigo || rec.ncm || ""),
        };
      });
      res.status(200).json({ items, ...(items.length === 0 ? { unavailable: true } : {}) });
    } catch (error) {
      clearTimeout(timeout);
      sendMappedUpstreamError(res, error, "PNCP (Itens)", { items: [], unavailable: true });
    }
  });

  // Server-side proxy for PNCP document attachments
  router.get("/pncp/files", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.query.cnpj || "").replace(/\D/g, "");
    const ano = String(req.query.ano || "").replace(/\D/g, "");
    const rawSeq = String(req.query.sequencial || "").replace(/\D/g, "");

    if (!/^\d{14}$/.test(cnpj) || !/^\d{4}$/.test(ano) || !/^\d+$/.test(rawSeq)) {
      res.status(400).json({ error: "Parâmetros cnpj (14 dígitos), ano e sequencial numéricos são obrigatórios." });
      return;
    }

    const sequencial = String(Math.max(1, Number(rawSeq)));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const endpoint = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos`;
      const upstream = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (upstream.status === 204 || upstream.status === 404 || upstream.status === 400) {
        res.status(200).json({ files: [], items: [], unavailable: true });
        return;
      }
      if (!upstream.ok) {
        sendMappedUpstreamError(
          res,
          new UpstreamHttpError(`PNCP retornou status ${upstream.status}`, upstream.status, {
            retryAfterSeconds: parseRetryAfterHeader(upstream.headers.get("retry-after"), 5),
          }),
          "PNCP (Anexos)",
          { files: [], items: [], unavailable: true }
        );
        return;
      }
      const parsedFiles = await parseUpstreamJsonSafe<unknown>(upstream);
      const rawFiles = parsedFiles.ok ? parsedFiles.data : [];
      const list = Array.isArray(rawFiles) ? rawFiles : [];
      const files = list.map((f, idx) => {
        const rec = (f as Record<string, unknown>) || {};
        const seqDoc = Number(rec.sequencialDocumento) || idx + 1;
        const fallbackDownload = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos/${seqDoc}`;
        const safeUrl = sanitizeHttpUrl(String(rec.url || rec.uri || "")) || fallbackDownload;
        return {
          sequencialDocumento: seqDoc,
          titulo: String(rec.titulo || rec.nomeArquivo || `Documento ${seqDoc}`),
          tipoDocumentoNome: String(rec.tipoDocumentoNome || "Anexo PNCP"),
          dataPublicacaoPncp: rec.dataPublicacaoPncp ? String(rec.dataPublicacaoPncp) : undefined,
          downloadUrl: safeUrl,
        };
      });
      res.status(200).json({ files, ...(files.length === 0 ? { unavailable: true } : {}) });
    } catch (error) {
      clearTimeout(timeout);
      sendMappedUpstreamError(res, error, "PNCP (Anexos)", { files: [], items: [], unavailable: true });
    }
  });

  // SSRF-safe summary of a specific PNCP purchase (metadata + items + files)
  router.get("/pncp/purchase-summary", requireAuth, async (req: AuthenticatedRequest, res) => {
    const rawQuery = String(req.query.numeroControle || req.query.q || "").trim();
    const urlMatch = rawQuery.match(/\/editais\/(\d{14})\/(\d{4})\/(\d+)/i);
    const rawControl = urlMatch ? "" : rawQuery;
    const rawCnpj = String(urlMatch?.[1] || req.query.cnpj || "").replace(/\D/g, "");
    const rawAno = String(urlMatch?.[2] || req.query.ano || "").replace(/\D/g, "");
    const rawSeq = String(urlMatch?.[3] || req.query.sequencial || "").replace(/\D/g, "");

    const parsed = parsePncpControlParts(rawControl, rawCnpj, rawAno, rawSeq);
    if (!/^\d{14}$/.test(parsed.cnpj) || parsed.ano < 2020 || parsed.ano > 2100 || parsed.seq < 1) {
      res.status(400).json({
        error:
          "Informe um Número de Controle PNCP válido (ex: 00000000000191-1-000123/2025) ou cnpj/ano/sequencial válidos.",
      });
      return;
    }

    const baseCompraUrl = `https://pncp.gov.br/api/consulta/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}`;
    const itensUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens?pagina=1&tamanhoPagina=200`;
    const filesUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/arquivos`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const [compraRes, itensRes, filesRes] = await Promise.all([
        fetch(baseCompraUrl, { headers: { Accept: "application/json" }, signal: controller.signal }),
        fetch(itensUrl, { headers: { Accept: "application/json" }, signal: controller.signal }).catch(
          () => null
        ),
        fetch(filesUrl, { headers: { Accept: "application/json" }, signal: controller.signal }).catch(
          () => null
        ),
      ]);
      clearTimeout(timeout);

      if (!compraRes.ok) {
        sendMappedUpstreamError(
          res,
          new UpstreamHttpError(
            `Contratação não localizada no PNCP (status ${compraRes.status}).`,
            compraRes.status,
            { retryAfterSeconds: parseRetryAfterHeader(compraRes.headers.get("retry-after"), 5) }
          ),
          "PNCP"
        );
        return;
      }

      const parsedCompra = await parseUpstreamJsonSafe<Record<string, unknown>>(compraRes);
      if (!parsedCompra.ok || !parsedCompra.data || typeof parsedCompra.data !== "object") {
        sendMappedUpstreamError(
          res,
          new UpstreamHttpError("PNCP retornou resposta inválida ao consultar a contratação.", 502),
          "PNCP"
        );
        return;
      }
      const compra = parsedCompra.data;
      const orgaoEntidade = (compra.orgaoEntidade as Record<string, unknown>) || {};
      const unidadeOrgao = (compra.unidadeOrgao as Record<string, unknown>) || {};
      const parsedItens = itensRes && itensRes.ok ? await parseUpstreamJsonSafe<unknown>(itensRes) : null;
      const rawItems = parsedItens && parsedItens.ok ? parsedItens.data : [];
      const itemsList = Array.isArray(rawItems)
        ? rawItems
        : Array.isArray((rawItems as { data?: unknown[] })?.data)
          ? (rawItems as { data: unknown[] }).data
          : [];
      const parsedArquivos = filesRes && filesRes.ok ? await parseUpstreamJsonSafe<unknown>(filesRes) : null;
      const rawFiles = parsedArquivos && parsedArquivos.ok ? parsedArquivos.data : [];
      const filesList = Array.isArray(rawFiles) ? rawFiles : [];

      res.json({
        numeroControlePNCP: String(
          compra.numeroControlePNCP || `${parsed.cnpj}-1-${parsed.seq}/${parsed.ano}`
        ),
        cnpjOrgao: parsed.cnpj,
        anoCompra: parsed.ano,
        sequencialCompra: parsed.seq,
        orgao: String(orgaoEntidade.razaoSocial || "Órgão Público"),
        uf: String(unidadeOrgao.ufSigla || ""),
        municipio: String(unidadeOrgao.municipioNome || ""),
        unidadeNome: String(unidadeOrgao.nomeUnidade || ""),
        portal: detectPortalFromPNCP(compra),
        modalidade: String(compra.modalidadeNome || "Dispensa / Pregão"),
        criterioJulgamento: String(compra.criterioJulgamentoNome || "Menor Preço"),
        objeto: String(compra.objetoCompra || ""),
        informacaoComplementar: String(compra.informacaoComplementar || ""),
        valorEstimado: Number(compra.valorTotalEstimado) || 0,
        dataPublicacaoPncp: compra.dataPublicacaoPncp ? String(compra.dataPublicacaoPncp) : undefined,
        dataAberturaProposta: compra.dataAberturaProposta ? String(compra.dataAberturaProposta) : undefined,
        dataEncerramentoProposta: compra.dataEncerramentoProposta
          ? String(compra.dataEncerramentoProposta)
          : undefined,
        linkPncp: `https://pncp.gov.br/app/editais/${parsed.cnpj}/${parsed.ano}/${parsed.seq}`,
        linkSistemaOrigem: sanitizeHttpUrl(String(compra.linkSistemaOrigem || "")) || undefined,
        itens: itemsList.map((it, idx) => {
          const rec = (it as Record<string, unknown>) || {};
          const qtd = Number(rec.quantidade) || 1;
          const unit = Number(rec.valorUnitarioEstimado) || 0;
          return {
            numero: Number(rec.numeroItem) || idx + 1,
            descricao: String(rec.descricao || `Item ${idx + 1}`),
            unidade: String(rec.unidadeMedida || "UN"),
            qtd,
            valorUnitarioEstimado: unit,
            valorTotalEstimado: Number(rec.valorTotal) || unit * qtd,
          };
        }),
        arquivos: filesList.map((f, idx) => {
          const rec = (f as Record<string, unknown>) || {};
          const seqDoc = Number(rec.sequencialDocumento) || idx + 1;
          return {
            titulo: String(rec.titulo || rec.nomeArquivo || `Anexo ${seqDoc}`),
            tipoDocumentoNome: String(rec.tipoDocumentoNome || "Edital / Anexo"),
            downloadUrl:
              sanitizeHttpUrl(String(rec.url || rec.uri || "")) ||
              `https://pncp.gov.br/api/pncp/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/arquivos/${seqDoc}`,
          };
        }),
      });
    } catch (error) {
      clearTimeout(timeout);
      sendMappedUpstreamError(res, error, "PNCP");
    }
  });

  // PNCP Consulta v1: Concorrentes e Preços Homologados (Contratos + Atas, cache 24h, 50/página)
  router.get("/pncp/homologated-prices", requireAuth, async (req: AuthenticatedRequest, res) => {
    const keyword = String(req.query.keyword || "").trim();
    const ufRaw = String(req.query.uf || "TODOS").trim().toUpperCase();
    const uf = ufRaw === "TODOS" || /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "TODOS";
    const cidade = String(req.query.cidade || "").trim();
    const orgao = String(req.query.orgao || "").trim();
    const tipoRaw = String(req.query.tipo || "todos").trim().toLowerCase();
    const tipo = tipoRaw === "contratos" || tipoRaw === "atas" ? tipoRaw : "todos";
    const somenteVigentes =
      String(req.query.somenteVigentes || "").toLowerCase() === "true" ||
      String(req.query.somenteVigentes || "") === "1";
    const page = Math.max(1, Math.floor(Number(req.query.pagina) || 1));
    const pageSize = 50;

    const todayIso = todayLocalISO();
    const defaultStartIso = addLocalDays(todayIso, -365);
    const parseCompactDateIso = (raw: unknown, fallbackIso: string): string => {
      const digits = String(raw || "").replace(/\D/g, "");
      if (digits.length === 8) {
        const iso = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
        if (parseLocalDate(iso)) return iso;
      }
      return fallbackIso;
    };
    const startIso = parseCompactDateIso(req.query.dataInicial, defaultStartIso);
    const endIso = parseCompactDateIso(req.query.dataFinal, todayIso);
    const minIso = startIso <= endIso ? startIso : endIso;
    const maxIso = startIso <= endIso ? endIso : startIso;
    const dataInicial = toCompactYmd(minIso);
    const dataFinal = toCompactYmd(maxIso);

    const cacheKey = JSON.stringify({
      keyword,
      uf,
      cidade,
      orgao,
      tipo,
      somenteVigentes,
      dataInicial,
      dataFinal,
      page,
    });
    const cached = pncpHomologatedCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      return;
    }

    const norm = (s: string) =>
      String(s || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

    const fetchPncpConsultEndpoint = async (kind: "contratos" | "atas") => {
      const basePath =
        kind === "contratos"
          ? "https://pncp.gov.br/api/consulta/v1/contratos"
          : "https://pncp.gov.br/api/consulta/v1/atas";
      const ufQuery = uf !== "TODOS" ? `&uf=${encodeURIComponent(uf)}` : "";
      const url = `${basePath}?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=${page}&tamanhoPagina=${pageSize}${ufQuery}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const upstream = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (upstream.status === 204 || upstream.status === 404) {
          return { rows: [] as Array<Record<string, unknown>>, totalPaginas: 1, totalRegistros: 0 };
        }
        if (!upstream.ok) {
          throw new UpstreamHttpError(
            `PNCP ${kind} retornou status ${upstream.status}`,
            upstream.status,
            { retryAfterSeconds: parseRetryAfterHeader(upstream.headers.get("retry-after"), 5) }
          );
        }
        const parsedJson = await parseUpstreamJsonSafe<{
          data?: Array<Record<string, unknown>>;
          totalPaginas?: number;
          totalRegistros?: number;
        }>(upstream);
        if (!parsedJson.ok) {
          throw new UpstreamHttpError(`PNCP ${kind} retornou resposta não-JSON.`, 502);
        }
        const json = parsedJson.data || {};
        const rows = Array.isArray(json.data) ? json.data : [];
        return {
          rows,
          totalPaginas: Number(json.totalPaginas) || 1,
          totalRegistros: Number(json.totalRegistros) || rows.length,
        };
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const targets: Array<"contratos" | "atas"> =
        tipo === "contratos"
          ? ["contratos"]
          : tipo === "atas"
            ? ["atas"]
            : ["contratos", "atas"];

      const settled = await Promise.allSettled(targets.map((t) => fetchPncpConsultEndpoint(t)));
      const allRejected = settled.every((r) => r.status === "rejected");
      if (allRejected) {
        const firstErr = settled[0]?.status === "rejected" ? settled[0].reason : null;
        sendMappedUpstreamError(res, firstErr, "PNCP (Contratos e Atas)", { records: [] });
        return;
      }

      const kwTokens = norm(keyword)
        .split(/\s+/)
        .filter((t) => t.length >= 2);
      const cidadeNorm = norm(cidade);
      const orgaoNorm = norm(orgao);

      const mappedRecords: Array<{
        id: string;
        tipo: "contrato" | "ata";
        numeroControlePNCP: string;
        numeroAta?: string;
        cnpjVencedor: string;
        razaoSocialVencedor: string;
        orgao: string;
        unidadeCodigo?: string;
        uf: string;
        municipio: string;
        objeto: string;
        dataPublicacao: string;
        vigenciaInicio?: string;
        vigenciaFim?: string;
        situacao?: string;
        valorEstimado: number;
        valorHomologado: number;
        descontoPerc: number;
        linkPncp: string;
      }> = [];

      let maxTotalPages = 1;
      let totalUpstreamRecords = 0;

      settled.forEach((resItem, idx) => {
        if (resItem.status !== "fulfilled") return;
        const kind: "contrato" | "ata" = targets[idx] === "atas" ? "ata" : "contrato";
        maxTotalPages = Math.max(maxTotalPages, resItem.value.totalPaginas);
        totalUpstreamRecords += resItem.value.totalRegistros;

        for (const r of resItem.value.rows) {
          const orgaoObj = (r.orgaoEntidade as Record<string, unknown>) || {};
          const unidObj = (r.unidadeOrgao as Record<string, unknown>) || {};
          const orgaoNome = String(
            orgaoObj.razaoSocial || r.nomeOrgao || unidObj.nomeUnidade || "Órgão Público"
          );
          const ufSigla = String(unidObj.ufSigla || r.uf || "").toUpperCase();
          const municipioNome = String(unidObj.municipioNome || r.municipio || "");
          const unidadeCodigo = String(unidObj.codigoUnidade || r.codigoUnidade || "").trim();
          const objeto = String(
            r.objetoContrato || r.objetoContratacao || r.objetoCompra || r.objeto || ""
          );
          const numeroAta = String(
            r.numeroAta || r.numeroRegistroPreco || r.numeroContratoEmpenho || ""
          ).trim();
          const vigenciaInicio = String(
            r.vigenciaInicio || r.dataVigenciaInicio || r.dataAssinatura || ""
          ).slice(0, 10);
          const vigenciaFim = String(r.vigenciaFim || r.dataVigenciaFim || "").slice(0, 10);
          const situacao = String(r.situacaoAta || r.situacao || r.statusAta || "").trim();
          const canceladoOuEncerrado =
            Boolean(r.cancelado) ||
            /cancelad|revogad|anulad|encerrad|suspens/i.test(situacao);
          if (somenteVigentes) {
            if (canceladoOuEncerrado) continue;
            if (vigenciaFim && /^\d{4}-\d{2}-\d{2}$/.test(vigenciaFim) && vigenciaFim < todayIso) {
              continue;
            }
          }

          const cnpjVencedor = String(
            r.niFornecedor || r.cnpjFornecedor || r.cpfCnpjFornecedor || ""
          ).trim();
          const razaoVencedor = String(
            r.nomeRazaoSocialFornecedor || r.nomeFornecedor || "Fornecedor não informado"
          ).trim();
          const valorHomologado =
            Number(r.valorGlobal ?? r.valorInicial ?? r.valorTotalHomologado ?? 0) || 0;
          const valorEstimado =
            Number(r.valorEstimado ?? r.valorTotalEstimado ?? r.valorInicial ?? valorHomologado) ||
            0;
          const descontoPerc =
            valorEstimado > 0 && valorHomologado > 0 && valorEstimado >= valorHomologado
              ? Number((((valorEstimado - valorHomologado) / valorEstimado) * 100).toFixed(2))
              : 0;
          const numeroControlePNCP = String(
            r.numeroControlePNCP ||
              r.numeroControlePncp ||
              r.numeroControlePNCPCompra ||
              `${kind}-${r.anoContrato || r.anoAta || "0"}-${r.sequencialContrato || r.sequencialAta || Math.random().toString(36).slice(2, 6)}`
          );

          if (uf !== "TODOS" && ufSigla && ufSigla !== uf) continue;
          if (cidadeNorm && !norm(municipioNome).includes(cidadeNorm)) continue;
          if (orgaoNorm && !norm(orgaoNome).includes(orgaoNorm)) continue;
          if (kwTokens.length > 0) {
            const hay = norm(
              `${objeto} ${orgaoNome} ${razaoVencedor} ${cnpjVencedor} ${numeroAta} ${numeroControlePNCP}`
            );
            if (!kwTokens.every((tk) => hay.includes(tk))) continue;
          }

          const cnpjOrg = String(orgaoObj.cnpj || "").replace(/\D/g, "");
          const anoRef = String(r.anoCompra || r.anoContrato || r.anoAta || "");
          const seqRef = String(r.sequencialCompra || r.sequencialContrato || r.sequencialAta || "");
          const linkPncp =
            cnpjOrg && anoRef && seqRef
              ? `https://pncp.gov.br/app/editais/${cnpjOrg}/${anoRef}/${seqRef}`
              : "https://pncp.gov.br/app/contratos";

          mappedRecords.push({
            id: `${kind}-${numeroControlePNCP}`,
            tipo: kind,
            numeroControlePNCP,
            ...(numeroAta ? { numeroAta } : {}),
            cnpjVencedor,
            razaoSocialVencedor: razaoVencedor,
            orgao: orgaoNome,
            ...(unidadeCodigo ? { unidadeCodigo } : {}),
            uf: ufSigla,
            municipio: municipioNome,
            objeto,
            dataPublicacao: String(
              r.dataPublicacaoPncp || r.dataAssinatura || r.vigenciaInicio || ""
            ).slice(0, 10),
            ...(vigenciaInicio ? { vigenciaInicio } : {}),
            ...(vigenciaFim ? { vigenciaFim } : {}),
            ...(situacao ? { situacao } : {}),
            valorEstimado,
            valorHomologado,
            descontoPerc,
            linkPncp,
          });
        }
      });

      const validPrices = mappedRecords
        .map((rec) => rec.valorHomologado)
        .filter((v) => v > 0)
        .sort((a, b) => a - b);
      const minPrice = validPrices[0] || 0;
      const maxPrice = validPrices[validPrices.length - 1] || 0;
      const medianPrice =
        validPrices.length === 0
          ? 0
          : validPrices.length % 2 === 1
            ? validPrices[(validPrices.length - 1) / 2]
            : (validPrices[validPrices.length / 2 - 1] + validPrices[validPrices.length / 2]) / 2;
      const discountRows = mappedRecords.filter((r) => r.descontoPerc > 0);
      const avgDiscountPerc =
        discountRows.length > 0
          ? Number(
              (
                discountRows.reduce((acc, r) => acc + r.descontoPerc, 0) / discountRows.length
              ).toFixed(2)
            )
          : 0;

      const supMap = new Map<
        string,
        {
          cnpj: string;
          razaoSocial: string;
          winsCount: number;
          totalValorHomologado: number;
          discounts: number[];
        }
      >();
      for (const rec of mappedRecords) {
        const key = (rec.cnpjVencedor || rec.razaoSocialVencedor).toUpperCase();
        if (!key) continue;
        const cur = supMap.get(key) || {
          cnpj: rec.cnpjVencedor,
          razaoSocial: rec.razaoSocialVencedor,
          winsCount: 0,
          totalValorHomologado: 0,
          discounts: [],
        };
        cur.winsCount += 1;
        cur.totalValorHomologado += rec.valorHomologado;
        if (rec.descontoPerc > 0) cur.discounts.push(rec.descontoPerc);
        supMap.set(key, cur);
      }

      const topSuppliers = Array.from(supMap.values())
        .sort((a, b) => b.winsCount - a.winsCount || b.totalValorHomologado - a.totalValorHomologado)
        .slice(0, 10)
        .map((s) => ({
          cnpj: s.cnpj,
          razaoSocial: s.razaoSocial,
          winsCount: s.winsCount,
          totalValorHomologado: Number(s.totalValorHomologado.toFixed(2)),
          avgDiscountPerc:
            s.discounts.length > 0
              ? Number(
                  (s.discounts.reduce((acc, d) => acc + d, 0) / s.discounts.length).toFixed(2)
                )
              : 0,
        }));

      const payload = {
        source: "API Oficial PNCP — Consulta de Contratos e Atas (v1)",
        consultedAt: new Date().toISOString(),
        cached: false,
        page,
        pageSize,
        totalPages: maxTotalPages,
        totalRecords: totalUpstreamRecords || mappedRecords.length,
        records: mappedRecords.slice(0, pageSize),
        summary: {
          totalRecords: mappedRecords.length,
          minPrice,
          medianPrice,
          maxPrice,
          avgDiscountPerc,
          topSuppliers,
        },
      };

      pncpHomologatedCache.set(cacheKey, {
        expiresAt: Date.now() + PNCP_HOMOLOGATED_CACHE_TTL_MS,
        payload,
      });

      res.json(payload);
    } catch (error) {
      sendMappedUpstreamError(res, error, "PNCP", { records: [] });
    }
  });

  // Consulta dedicada de Atas de Registro de Preços Vigentes no PNCP (v1/atas)
  router.get("/pncp/atas-vigentes", requireAuth, async (req: AuthenticatedRequest, res) => {
    const keyword = String(req.query.keyword || req.query.q || "").trim();
    const ufRaw = String(req.query.uf || "TODOS").trim().toUpperCase();
    const uf = ufRaw === "TODOS" || /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "TODOS";
    const cidade = String(req.query.cidade || req.query.municipio || "").trim();
    const orgao = String(req.query.orgao || "").trim();
    const cnpjOrgaoFilter = String(req.query.cnpjOrgao || "").replace(/\D/g, "");
    const somenteVigentes =
      String(req.query.somenteVigentes ?? "true").toLowerCase() !== "false" &&
      String(req.query.somenteVigentes ?? "1") !== "0";
    const page = Math.max(1, Math.floor(Number(req.query.pagina) || 1));
    const pageSize = Math.min(50, Math.max(10, Math.floor(Number(req.query.tamanhoPagina) || 50)));

    const todayIso = todayLocalISO();
    const defaultStartIso = addLocalDays(todayIso, -365);
    const parseCompactDateIso = (raw: unknown, fallbackIso: string): string => {
      const digits = String(raw || "").replace(/\D/g, "");
      if (digits.length === 8) {
        const iso = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
        if (parseLocalDate(iso)) return iso;
      }
      return fallbackIso;
    };
    const startIso = parseCompactDateIso(req.query.dataInicial, defaultStartIso);
    const endIso = parseCompactDateIso(req.query.dataFinal, todayIso);
    const minIso = startIso <= endIso ? startIso : endIso;
    const maxIso = startIso <= endIso ? endIso : startIso;
    const dataInicial = toCompactYmd(minIso);
    const dataFinal = toCompactYmd(maxIso);

    const cacheKey = JSON.stringify({
      route: "atas-vigentes",
      keyword,
      uf,
      cidade,
      orgao,
      cnpjOrgaoFilter,
      somenteVigentes,
      dataInicial,
      dataFinal,
      page,
      pageSize,
    });
    const cached = pncpHomologatedCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      return;
    }

    const norm = (s: string) =>
      String(s || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

    const ufQuery = uf !== "TODOS" ? `&uf=${encodeURIComponent(uf)}` : "";
    const cnpjQuery = /^\d{14}$/.test(cnpjOrgaoFilter)
      ? `&cnpj=${encodeURIComponent(cnpjOrgaoFilter)}`
      : "";
    const url = `https://pncp.gov.br/api/consulta/v1/atas?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=${page}&tamanhoPagina=${pageSize}${ufQuery}${cnpjQuery}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const upstream = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (upstream.status === 204 || upstream.status === 404) {
        const emptyPayload = {
          source: "API Oficial PNCP — Atas de Registro de Preços (v1)",
          consultedAt: new Date().toISOString(),
          cached: false,
          page,
          pageSize,
          totalPages: 1,
          totalRecords: 0,
          atas: [],
          records: [],
          summary: {
            totalRecords: 0,
            vigentesCount: 0,
            minPrice: 0,
            medianPrice: 0,
            maxPrice: 0,
          },
        };
        res.json(emptyPayload);
        return;
      }

      if (!upstream.ok) {
        sendMappedUpstreamError(
          res,
          new UpstreamHttpError(`PNCP Atas retornou status ${upstream.status}`, upstream.status, {
            retryAfterSeconds: parseRetryAfterHeader(upstream.headers.get("retry-after"), 5),
          }),
          "PNCP (Atas Vigentes)",
          { atas: [], records: [] }
        );
        return;
      }

      const parsedAtasJson = await parseUpstreamJsonSafe<{
        data?: Array<Record<string, unknown>>;
        totalPaginas?: number;
        totalRegistros?: number;
      }>(upstream);
      if (!parsedAtasJson.ok) {
        sendMappedUpstreamError(
          res,
          new UpstreamHttpError("PNCP Atas retornou resposta inválida (não-JSON).", 502),
          "PNCP (Atas Vigentes)",
          { atas: [], records: [] }
        );
        return;
      }
      const json = parsedAtasJson.data || {};
      const rawRows = Array.isArray(json.data) ? json.data : [];

      const kwTokens = norm(keyword)
        .split(/\s+/)
        .filter((t) => t.length >= 2);
      const cidadeNorm = norm(cidade);
      const orgaoNorm = norm(orgao);

      const atas = rawRows
        .map((r, idx) => {
          const orgaoObj = (r.orgaoEntidade as Record<string, unknown>) || {};
          const unidObj = (r.unidadeOrgao as Record<string, unknown>) || {};
          const cnpjOrg = String(orgaoObj.cnpj || r.cnpjOrgao || "").replace(/\D/g, "");
          const orgaoNome = String(
            orgaoObj.razaoSocial || r.nomeOrgao || unidObj.nomeUnidade || "Órgão Público"
          );
          const ufSigla = String(unidObj.ufSigla || r.uf || "").toUpperCase();
          const municipioNome = String(unidObj.municipioNome || r.municipio || "");
          const unidadeCodigo = String(unidObj.codigoUnidade || r.codigoUnidade || "").trim();
          const objeto = String(
            r.objetoContratacao || r.objetoCompra || r.objetoContrato || r.objeto || ""
          );
          const numeroAta = String(
            r.numeroAta || r.numeroRegistroPreco || r.numeroAtaRegistroPreco || ""
          ).trim();
          const vigenciaInicio = String(
            r.vigenciaInicio || r.dataVigenciaInicio || r.dataAssinatura || ""
          ).slice(0, 10);
          const vigenciaFim = String(r.vigenciaFim || r.dataVigenciaFim || "").slice(0, 10);
          const situacao = String(r.situacaoAta || r.situacao || r.statusAta || "").trim();
          const canceladoOuEncerrado =
            Boolean(r.cancelado) ||
            /cancelad|revogad|anulad|encerrad|suspens/i.test(situacao);
          const expirada = Boolean(
            vigenciaFim && /^\d{4}-\d{2}-\d{2}$/.test(vigenciaFim) && vigenciaFim < todayIso
          );
          const vigente = !canceladoOuEncerrado && !expirada;

          const cnpjVencedor = String(
            r.niFornecedor || r.cnpjFornecedor || r.cpfCnpjFornecedor || ""
          ).trim();
          const razaoSocialVencedor = String(
            r.nomeRazaoSocialFornecedor || r.nomeFornecedor || "Fornecedor não informado"
          ).trim();
          const valorHomologado =
            Number(r.valorGlobal ?? r.valorInicial ?? r.valorTotalHomologado ?? 0) || 0;
          const valorEstimado =
            Number(r.valorEstimado ?? r.valorTotalEstimado ?? r.valorInicial ?? valorHomologado) || 0;
          const descontoPerc =
            valorEstimado > 0 && valorHomologado > 0 && valorEstimado >= valorHomologado
              ? Number((((valorEstimado - valorHomologado) / valorEstimado) * 100).toFixed(2))
              : 0;
          const numeroControlePNCP = String(
            r.numeroControlePNCPAta ||
              r.numeroControlePNCP ||
              r.numeroControlePNCPCompra ||
              `ata-${r.anoAta || "0"}-${r.sequencialAta || idx + 1}`
          );

          const anoRef = String(r.anoCompra || r.anoAta || "");
          const seqRef = String(r.sequencialCompra || r.sequencialAta || "");
          const linkPncp =
            cnpjOrg.length === 14 && anoRef && seqRef
              ? `https://pncp.gov.br/app/atas/${cnpjOrg}/${anoRef}/${seqRef}`
              : "https://pncp.gov.br/app/atas";

          return {
            id: `ata-${numeroControlePNCP}`,
            tipo: "ata" as const,
            numeroControlePNCP,
            numeroAta,
            cnpjOrgao: cnpjOrg,
            orgao: orgaoNome,
            ...(unidadeCodigo ? { unidadeCodigo } : {}),
            uf: ufSigla,
            municipio: municipioNome,
            objeto,
            cnpjVencedor,
            razaoSocialVencedor,
            dataPublicacao: String(
              r.dataPublicacaoPncp || r.dataAssinatura || vigenciaInicio || ""
            ).slice(0, 10),
            vigenciaInicio,
            vigenciaFim,
            situacao: situacao || (vigente ? "Vigente" : "Encerrada"),
            vigente,
            valorEstimado,
            valorHomologado,
            descontoPerc,
            linkPncp,
          };
        })
        .filter((item) => {
          if (somenteVigentes && !item.vigente) return false;
          if (uf !== "TODOS" && item.uf && item.uf !== uf) return false;
          if (/^\d{14}$/.test(cnpjOrgaoFilter) && item.cnpjOrgao && item.cnpjOrgao !== cnpjOrgaoFilter) {
            return false;
          }
          if (cidadeNorm && !norm(item.municipio).includes(cidadeNorm)) return false;
          if (orgaoNorm && !norm(item.orgao).includes(orgaoNorm)) return false;
          if (kwTokens.length > 0) {
            const hay = norm(
              `${item.objeto} ${item.orgao} ${item.razaoSocialVencedor} ${item.cnpjVencedor} ${item.numeroAta} ${item.numeroControlePNCP}`
            );
            if (!kwTokens.every((tk) => hay.includes(tk))) return false;
          }
          return true;
        });

      const validPrices = atas
        .map((a) => a.valorHomologado)
        .filter((v) => v > 0)
        .sort((a, b) => a - b);
      const minPrice = validPrices[0] || 0;
      const maxPrice = validPrices[validPrices.length - 1] || 0;
      const medianPrice =
        validPrices.length === 0
          ? 0
          : validPrices.length % 2 === 1
            ? validPrices[(validPrices.length - 1) / 2]
            : (validPrices[validPrices.length / 2 - 1] + validPrices[validPrices.length / 2]) / 2;

      const payload = {
        source: "API Oficial PNCP — Atas de Registro de Preços Vigentes (v1)",
        consultedAt: new Date().toISOString(),
        cached: false,
        page,
        pageSize,
        totalPages: Number(json.totalPaginas) || 1,
        totalRecords: Number(json.totalRegistros) || atas.length,
        atas,
        records: atas,
        summary: {
          totalRecords: atas.length,
          vigentesCount: atas.filter((a) => a.vigente).length,
          minPrice,
          medianPrice,
          maxPrice,
        },
      };

      pncpHomologatedCache.set(cacheKey, {
        expiresAt: Date.now() + PNCP_HOMOLOGATED_CACHE_TTL_MS,
        payload,
      });

      res.json(payload);
    } catch (error) {
      clearTimeout(timer);
      sendMappedUpstreamError(res, error, "PNCP (Atas Vigentes)", { atas: [], records: [] });
    }
  });

  // Inteligência Competitiva por Órgão/UASG (cache 24h, limite de concorrência contra 429)
  router.get("/pncp/organ-intelligence", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpjOrgao = String(req.query.cnpjOrgao || "").replace(/\D/g, "");
    const orgao = String(req.query.orgao || "").trim();
    const uasg = String(req.query.uasg || "").replace(/\D/g, "");
    const ufRaw = String(req.query.uf || "").trim().toUpperCase();
    const uf = /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "";
    const objeto = String(req.query.objeto || "").trim();

    if (cnpjOrgao.length !== 14 && orgao.length < 3 && uasg.length < 4) {
      res.status(400).json({
        error: "Informe CNPJ do órgão (14 dígitos), nome do órgão ou código UASG para análise.",
      });
      return;
    }

    const cacheKey = JSON.stringify({
      cnpjOrgao,
      orgao: orgao.toLowerCase(),
      uasg,
      uf,
      objeto: objeto.slice(0, 80).toLowerCase(),
    });
    const cached = pncpOrganIntelligenceCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      return;
    }

    const todayIso = todayLocalISO();
    const dataInicial = toCompactYmd(addLocalDays(todayIso, -365));
    const dataFinal = toCompactYmd(todayIso);

    const norm = (s: string) =>
      String(s || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

    const orgaoTokens = norm(orgao)
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !["municipio", "prefeitura", "secretaria", "estado"].includes(t));

    const matchesOrgan = (row: Record<string, unknown>): boolean => {
      const orgObj = (row.orgaoEntidade as Record<string, unknown>) || {};
      const unidObj = (row.unidadeOrgao as Record<string, unknown>) || {};
      const rowCnpj = String(orgObj.cnpj || row.cnpjOrgao || "").replace(/\D/g, "");
      const rowUasg = String(unidObj.codigoUnidade || row.codigoUnidadeCompradora || "").replace(/\D/g, "");
      const rowName = norm(String(orgObj.razaoSocial || unidObj.nomeUnidade || row.nomeOrgao || ""));

      if (cnpjOrgao.length === 14 && rowCnpj === cnpjOrgao) return true;
      if (uasg.length >= 4 && rowUasg === uasg) return true;
      if (orgaoTokens.length > 0 && rowName) {
        return orgaoTokens.every((tk) => rowName.includes(tk));
      }
      return false;
    };

    const fetchJsonWithTimeout = async (url: string, timeoutMs = 8000): Promise<Record<string, unknown> | unknown[]> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resp = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (resp.status === 204 || resp.status === 404) return {};
        if (!resp.ok) {
          throw new UpstreamHttpError(`PNCP retornou status ${resp.status}`, resp.status, {
            retryAfterSeconds: parseRetryAfterHeader(resp.headers.get("retry-after"), 5),
          });
        }
        const parsedIntel = await parseUpstreamJsonSafe<Record<string, unknown> | unknown[]>(resp);
        if (!parsedIntel.ok) {
          throw new UpstreamHttpError("PNCP retornou resposta inválida (não-JSON).", 502);
        }
        return parsedIntel.data;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const ufQuery = uf ? `&uf=${encodeURIComponent(uf)}` : "";
      const contractsUrl = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=1&tamanhoPagina=50${ufQuery}`;
      const comprasUrl =
        cnpjOrgao.length === 14
          ? `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${dataInicial}&dataFinal=${dataFinal}&cnpj=${cnpjOrgao}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=15`
          : null;

      const [contractsRes, comprasRes] = await Promise.allSettled([
        fetchJsonWithTimeout(contractsUrl, 8500),
        comprasUrl ? fetchJsonWithTimeout(comprasUrl, 8500) : Promise.resolve({ data: [] }),
      ]);

      if (contractsRes.status === "rejected" && (!comprasUrl || comprasRes.status === "rejected")) {
        sendMappedUpstreamError(res, contractsRes.reason, "PNCP (Inteligência do Órgão)");
        return;
      }

      const rawContracts =
        contractsRes.status === "fulfilled" &&
        contractsRes.value &&
        !Array.isArray(contractsRes.value) &&
        Array.isArray((contractsRes.value as Record<string, unknown>).data)
          ? ((contractsRes.value as Record<string, unknown>).data as Array<Record<string, unknown>>)
          : [];
      const matchedContracts = rawContracts.filter(matchesOrgan);

      const rawCompras =
        comprasRes.status === "fulfilled" &&
        comprasRes.value &&
        !Array.isArray(comprasRes.value) &&
        Array.isArray((comprasRes.value as Record<string, unknown>).data)
          ? ((comprasRes.value as Record<string, unknown>).data as Array<Record<string, unknown>>)
          : [];

      const comprasSubset = rawCompras.filter(matchesOrgan).slice(0, 6);
      const comprasComResultados: Array<{
        numeroControlePNCP: string;
        objeto: string;
        data: string;
        valorEstimadoTotal: number;
        resultados: Array<Record<string, unknown>>;
      }> = [];

      // Limita concorrência a 3 chamadas por vez para evitar 429 do PNCP
      for (let i = 0; i < comprasSubset.length; i += 3) {
        const batch = comprasSubset.slice(i, i + 3);
        const settled = await Promise.allSettled(
          batch.map(async (compra) => {
            const orgObj = (compra.orgaoEntidade as Record<string, unknown>) || {};
            const parsed = parsePncpControlParts(
              String(compra.numeroControlePNCP || ""),
              orgObj.cnpj,
              compra.anoCompra,
              compra.sequencialCompra
            );
            if (parsed.cnpj.length !== 14) return null;
            const resUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/resultados`;
            const data = await fetchJsonWithTimeout(resUrl, 6000);
            const list = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
            if (list.length === 0) return null;
            return {
              numeroControlePNCP: String(compra.numeroControlePNCP || `${parsed.cnpj}-${parsed.ano}-${parsed.seq}`),
              objeto: String(compra.objetoCompra || ""),
              data: String(compra.dataPublicacaoPncp || "").slice(0, 10),
              valorEstimadoTotal: Number(compra.valorTotalEstimado ?? 0) || 0,
              resultados: list,
            };
          })
        );
        for (const item of settled) {
          if (item.status === "fulfilled" && item.value) {
            comprasComResultados.push(item.value);
          }
        }
      }

      const aggregated = aggregateOrganCompetitiveIntelligence({
        orgaoNome: orgao,
        cnpjOrgao,
        uasg,
        targetObjeto: objeto,
        contracts: matchedContracts,
        comprasComResultados,
      });

      const payload = {
        ...aggregated,
        source: "API Oficial PNCP (Contratos + Resultados Homologados)",
        cached: false,
      };

      pncpOrganIntelligenceCache.set(cacheKey, {
        expiresAt: Date.now() + PNCP_ORGAN_INTEL_CACHE_TTL_MS,
        payload,
      });

      res.json(payload);
    } catch (error) {
      sendMappedUpstreamError(res, error, "PNCP (Inteligência do Órgão)");
    }
  });

  router.get("/pncp/supplier-dossier", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.query.cnpj || "").replace(/\D/g, "");
    const ufRaw = String(req.query.uf || "").trim().toUpperCase();
    const uf = /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "";
    const forceRefresh = req.query.refresh === "1";

    if (cnpj.length !== 14) {
      res.status(400).json({
        error: "Informe um CNPJ válido com 14 dígitos para consultar contratos e itens no PNCP.",
      });
      return;
    }

    try {
      const payload = await fetchPncpSupplierDossier({ cnpj, uf, forceRefresh });
      res.json(payload);
    } catch (error) {
      sendMappedUpstreamError(res, error, "PNCP (Dossiê do Fornecedor)");
    }
  });

  const expiringContractsCache = new Map<
    string,
    {
      expiresAt: number;
      payload: {
        contracts: ExpiringThirdPartyContract[];
        totalScanned: number;
        d90Count: number;
        d120Count: number;
        d180Count: number;
        source: string;
      };
    }
  >();

  // Feature 8: Radar de Contratos de Terceiros Vencendo (D-180 / D-120 / D-90)
  router.get("/pncp/expiring-contracts", requireAuth, async (req: AuthenticatedRequest, res) => {
    const keyword = String(req.query.keyword || "").trim().slice(0, 120);
    const orgao = String(req.query.orgao || "").trim().slice(0, 120);
    const ufRaw = String(req.query.uf || "").trim().toUpperCase();
    const uf = /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "";
    const maxDaysAhead = Math.min(365, Math.max(15, Number(req.query.maxDaysAhead) || 180));
    const includeExpired = req.query.includeExpired === "true";
    const pagina = Math.min(20, Math.max(1, Number(req.query.pagina) || 1));
    const forceRefresh = req.query.refresh === "1";

    const cacheKey = JSON.stringify({
      keyword: normalizeTextKey(keyword),
      orgao: normalizeTextKey(orgao),
      uf,
      maxDaysAhead,
      includeExpired,
      pagina,
    });

    const cached = expiringContractsCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      res.json({
        ok: true,
        cached: true,
        consultedAt: new Date().toISOString(),
        ...cached.payload,
      });
      return;
    }

    const today = todayLocalISO();
    // Contratos costumam ter vigência de 12 ou 24 meses; consultamos duas janelas recentes de assinatura/publicação
    const win1End = toCompactYmd(today);
    const win1Start = toCompactYmd(addLocalDays(today, -364));
    const win2End = toCompactYmd(addLocalDays(today, -365));
    const win2Start = toCompactYmd(addLocalDays(today, -729));
    const ufParam = uf ? `&uf=${encodeURIComponent(uf)}` : "";

    const fetchContractsPage = async (dataInicial: string, dataFinal: string) => {
      const url = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=${pagina}&tamanhoPagina=50${ufParam}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (resp.status === 204 || resp.status === 404) return [] as Array<Record<string, unknown>>;
        if (!resp.ok) {
          throw new UpstreamHttpError(`PNCP retornou status ${resp.status}`, resp.status, {
            retryAfterSeconds: parseRetryAfterHeader(resp.headers.get("retry-after"), 5),
          });
        }
        const parsed = await parseUpstreamJsonSafe<{ data?: Array<Record<string, unknown>> }>(resp);
        if (!parsed.ok) {
          throw new UpstreamHttpError("PNCP retornou resposta inválida (não-JSON) em contratos.", 502);
        }
        return Array.isArray(parsed.data?.data) ? parsed.data.data : [];
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const settled = await Promise.allSettled([
        fetchContractsPage(win1Start, win1End),
        fetchContractsPage(win2Start, win2End),
      ]);

      const rejected = settled.filter((s) => s.status === "rejected");
      if (rejected.length === settled.length) {
        const firstErr = rejected[0] as PromiseRejectedResult;
        sendMappedUpstreamError(res, firstErr.reason, "PNCP (Contratos Vencendo)");
        return;
      }

      const combinedRows = settled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
      const kwTokens = normalizeTextKey(keyword)
        .split(/\s+/)
        .filter((t) => t.length >= 2);
      const orgTokens = normalizeTextKey(orgao)
        .split(/\s+/)
        .filter((t) => t.length >= 3);

      const seen = new Set<string>();
      const contracts: ExpiringThirdPartyContract[] = [];

      for (let i = 0; i < combinedRows.length; i += 1) {
        const row = combinedRows[i];
        const orgObj = (row.orgaoEntidade as Record<string, unknown>) || {};
        const unidObj = (row.unidadeOrgao as Record<string, unknown>) || {};
        const cnpjOrg = String(orgObj.cnpj || row.cnpjOrgao || "").replace(/\D/g, "");
        const ano = String(row.anoContrato || "");
        const seq = String(row.sequencialContrato || "");
        const ctrlId = String(
          row.numeroControlePNCP || `${cnpjOrg}-${ano}-${seq}-${row.numeroContratoEmpenho || i}`
        );
        if (!ctrlId || seen.has(ctrlId)) continue;
        seen.add(ctrlId);

        const vigFim = toLocalISO(String(row.dataVigenciaFim || "")) || "";
        if (!vigFim) continue;

        const { diasRestantes, alertWindow } = classifyExpiringContractWindow(vigFim, today);
        if (diasRestantes === null) continue;
        if (!includeExpired && diasRestantes < 0) continue;
        if (diasRestantes > maxDaysAhead) continue;

        const rowUf = String(unidObj.ufSigla || row.uf || "").toUpperCase();
        if (uf && rowUf && rowUf !== uf) continue;

        const orgaoNome = String(orgObj.razaoSocial || unidObj.nomeUnidade || row.nomeOrgao || "Órgão Público");
        const objeto = String(row.objetoContrato || row.objeto || "Contrato PNCP");
        const fornecedorNome = String(row.nomeRazaoSocialFornecedor || "Fornecedor não informado");
        const fornecedorCnpj = String(row.niFornecedor || row.cnpjFornecedor || "").replace(/\D/g, "");

        if (kwTokens.length > 0) {
          const hay = normalizeTextKey(`${objeto} ${fornecedorNome} ${row.numeroContratoEmpenho || ""}`);
          if (!kwTokens.every((tk) => hay.includes(tk))) continue;
        }
        if (orgTokens.length > 0) {
          const hayOrg = normalizeTextKey(`${orgaoNome} ${unidObj.nomeUnidade || ""}`);
          if (!orgTokens.every((tk) => hayOrg.includes(tk))) continue;
        }

        const linkPncp =
          cnpjOrg.length === 14 && ano && seq
            ? `https://pncp.gov.br/app/contratos/${cnpjOrg}/${ano}/${seq}`
            : "https://pncp.gov.br/app/contratos";

        contracts.push({
          id: ctrlId,
          numeroControlePNCP: ctrlId,
          numeroContrato: String(row.numeroContratoEmpenho || row.numeroContrato || ctrlId),
          orgao: orgaoNome,
          cnpjOrgao: cnpjOrg,
          uasg: unidObj.codigoUnidade ? String(unidObj.codigoUnidade) : undefined,
          uf: rowUf || uf || "BR",
          municipio: unidObj.municipioNome ? String(unidObj.municipioNome) : undefined,
          fornecedorNome,
          fornecedorCnpj,
          objeto,
          valorGlobal: Number(row.valorGlobal ?? row.valorInicial ?? 0) || 0,
          dataAssinatura: toLocalISO(String(row.dataAssinatura || row.dataPublicacaoPncp || "")) || "",
          dataVigenciaInicio: toLocalISO(String(row.dataVigenciaInicio || "")) || "",
          dataVigenciaFim: vigFim,
          diasRestantes,
          alertWindow,
          linkPncp,
        });
      }

      contracts.sort((a, b) => (a.diasRestantes ?? 9999) - (b.diasRestantes ?? 9999));

      const payload = {
        contracts: contracts.slice(0, 80),
        totalScanned: combinedRows.length,
        d90Count: contracts.filter((c) => c.alertWindow === "D-90").length,
        d120Count: contracts.filter((c) => c.alertWindow === "D-120").length,
        d180Count: contracts.filter((c) => c.alertWindow === "D-180").length,
        source: "API Oficial PNCP (/v1/contratos)",
      };

      expiringContractsCache.set(cacheKey, {
        expiresAt: Date.now() + 30 * 60 * 1000,
        payload,
      });

      res.json({
        ok: true,
        cached: false,
        consultedAt: new Date().toISOString(),
        ...payload,
      });
    } catch (error) {
      sendMappedUpstreamError(res, error, "PNCP (Contratos Vencendo)");
    }
  });

  const pcaCache = new Map<
    string,
    { expiresAt: number; payload: { items: PcaPlannedItem[]; totalFound: number; source: string; warning?: string } }
  >();

  // Feature 9: Radar de PCA (Plano de Contratações Anual - PNCP)
  router.get("/pncp/pca", requireAuth, async (req: AuthenticatedRequest, res) => {
    const keyword = String(req.query.keyword || "").trim().slice(0, 120);
    const orgao = String(req.query.orgao || "").trim().slice(0, 120);
    const cnpjOrgao = String(req.query.cnpjOrgao || "").replace(/\D/g, "");
    const uasg = String(req.query.uasg || "").replace(/\D/g, "").slice(0, 12);
    const ufRaw = String(req.query.uf || "").trim().toUpperCase();
    const uf = /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "";
    const anoPca = Math.min(2030, Math.max(2023, Number(req.query.anoPca) || Number(todayLocalISO().slice(0, 4)) + 1));
    const pagina = Math.min(15, Math.max(1, Number(req.query.pagina) || 1));
    const forceRefresh = req.query.refresh === "1";

    const cacheKey = JSON.stringify({
      keyword: normalizeTextKey(keyword),
      orgao: normalizeTextKey(orgao),
      cnpjOrgao,
      uasg,
      uf,
      anoPca,
      pagina,
    });

    const cached = pcaCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      res.json({
        ok: true,
        cached: true,
        consultedAt: new Date().toISOString(),
        ...cached.payload,
      });
      return;
    }

    const fetchPcaEndpoint = async (url: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (resp.status === 204 || resp.status === 404) return { ok: true as const, rows: [] as Array<Record<string, unknown>> };
        if (!resp.ok) {
          throw new UpstreamHttpError(`PNCP PCA retornou status ${resp.status}`, resp.status, {
            retryAfterSeconds: parseRetryAfterHeader(resp.headers.get("retry-after"), 5),
          });
        }
        const parsed = await parseUpstreamJsonSafe<Record<string, unknown> | Array<Record<string, unknown>>>(resp);
        if (!parsed.ok) {
          throw new UpstreamHttpError("PNCP PCA retornou resposta inválida (não-JSON).", 502);
        }
        const raw = parsed.data;
        const rows = Array.isArray(raw)
          ? raw
          : Array.isArray((raw as Record<string, unknown>)?.data)
            ? ((raw as Record<string, unknown>).data as Array<Record<string, unknown>>)
            : [];
        return { ok: true as const, rows };
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const today = todayLocalISO();
      const dataFinal = toCompactYmd(today);
      const dataInicio = toCompactYmd(addLocalDays(today, -90));
      const ufParam = uf ? `&uf=${encodeURIComponent(uf)}` : "";

      const candidateUrls: string[] = [];
      if (cnpjOrgao.length === 14) {
        candidateUrls.push(
          `https://pncp.gov.br/api/consulta/v1/orgaos/${cnpjOrgao}/pca/${anoPca}/consolidado/unidades?pagina=${pagina}&tamanhoPagina=50`,
          `https://pncp.gov.br/api/consulta/v1/orgaos/${cnpjOrgao}/pca/${anoPca}/consolidado`
        );
      }
      candidateUrls.push(
        `https://pncp.gov.br/api/consulta/v1/pca/atualizacao?dataInicio=${dataInicio}&dataFinal=${dataFinal}&pagina=${pagina}&tamanhoPagina=50${ufParam}`
      );

      let fetchedRows: Array<Record<string, unknown>> = [];
      let lastError: unknown = null;
      let anySuccess = false;

      for (const url of candidateUrls) {
        try {
          const r = await fetchPcaEndpoint(url);
          anySuccess = true;
          if (r.rows.length > 0) {
            fetchedRows = fetchedRows.concat(r.rows);
            break;
          }
        } catch (err) {
          lastError = err;
        }
      }

      if (!anySuccess && lastError) {
        sendMappedUpstreamError(res, lastError, "PNCP (PCA - Plano de Contratações Anual)");
        return;
      }

      const kwTokens = normalizeTextKey(keyword).split(/\s+/).filter((t) => t.length >= 2);
      const orgTokens = normalizeTextKey(orgao).split(/\s+/).filter((t) => t.length >= 3);

      const items: PcaPlannedItem[] = [];
      const seen = new Set<string>();

      const pushNormalized = (
        row: Record<string, unknown>,
        itemDetail?: Record<string, unknown>,
        idx = 0
      ) => {
        const orgObj = (row.orgaoEntidade as Record<string, unknown>) || {};
        const unidObj = (row.unidadeOrgao as Record<string, unknown>) || {};
        const rowCnpj = String(orgObj.cnpj || row.cnpj || row.cnpjOrgao || "").replace(/\D/g, "");
        const rowOrgao = String(
          orgObj.razaoSocial || row.orgaoEntidadeRazaoSocial || row.razaoSocial || row.nomeOrgao || "Órgão PNCP"
        ).trim();
        const rowUasg = String(unidObj.codigoUnidade || row.codigoUnidade || row.uasg || "").trim();
        const nomeUnidade = String(unidObj.nomeUnidade || row.nomeUnidade || rowOrgao).trim();
        const rowUf = String(unidObj.ufSigla || row.uf || "").trim().toUpperCase();
        const municipio = String(unidObj.municipioNome || row.municipio || "").trim();
        const rowAno = Number(row.anoPca || anoPca) || anoPca;
        const seq = String(row.sequencialPca || row.sequencial || "");
        const baseCtrl = String(
          row.numeroControlePNCP || row.idPcaPncp || `${rowCnpj || "org"}-${rowAno}-${seq || idx}`
        );
        const itemNum = itemDetail?.numeroItem ? `-${String(itemDetail.numeroItem)}` : `-${idx}`;
        const id = `${baseCtrl}${itemNum}`;
        if (seen.has(id)) return;
        seen.add(id);

        const descricao = String(
          itemDetail?.descricao ||
            itemDetail?.classificacaoSuperiorNome ||
            row.descricao ||
            row.objeto ||
            `Plano de Contratações Anual ${rowAno} — ${nomeUnidade}`
        ).trim();
        const categoria = String(
          itemDetail?.categoriaItemPcaNome ||
            row.categoriaItemPcaNome ||
            row.categoria ||
            row.esfera ||
            "Item Planejado PCA"
        ).trim();
        const valorEstimado =
          Number(
            itemDetail?.valorTotal ??
              itemDetail?.valorOrcamentoExercicio ??
              row.valorTotal ??
              row.valorTotalEstimado ??
              0
          ) || 0;
        const quantidade = Number(itemDetail?.quantidade ?? row.quantidade ?? 1) || 1;
        const dataDesejada =
          toLocalISO(String(itemDetail?.dataDesejada || row.dataDesejada || row.dataAtualizacao || "")) ||
          "";

        let periodoPrevisto = `Exercício ${rowAno}`;
        if (dataDesejada) {
          const month = Number(dataDesejada.slice(5, 7));
          const trim = month >= 1 && month <= 12 ? `${Math.ceil(month / 3)}º Trim/${dataDesejada.slice(0, 4)}` : rowAno;
          periodoPrevisto = `${trim} (${dataDesejada})`;
        }

        if (uf && rowUf && rowUf !== uf) return;
        if (uasg && rowUasg && !rowUasg.includes(uasg)) return;
        if (kwTokens.length > 0) {
          const hay = normalizeTextKey(`${descricao} ${categoria} ${rowOrgao} ${nomeUnidade}`);
          if (!kwTokens.every((tk) => hay.includes(tk))) return;
        }
        if (orgTokens.length > 0) {
          const hayOrg = normalizeTextKey(`${rowOrgao} ${nomeUnidade}`);
          if (!orgTokens.every((tk) => hayOrg.includes(tk))) return;
        }

        const linkPncp =
          rowCnpj.length === 14 && seq
            ? `https://pncp.gov.br/app/pca/${rowCnpj}/${rowAno}/${seq}`
            : `https://pncp.gov.br/app/pca`;

        items.push({
          id,
          anoPca: rowAno,
          numeroControlePca: baseCtrl,
          orgao: rowOrgao,
          cnpjOrgao: rowCnpj,
          uasg: rowUasg,
          nomeUnidade,
          uf: rowUf || uf || "BR",
          municipio,
          descricao,
          categoria,
          valorEstimado,
          quantidade,
          dataDesejada,
          periodoPrevisto,
          linkPncp,
        });
      };

      for (let i = 0; i < fetchedRows.length; i += 1) {
        const row = fetchedRows[i];
        const nested = Array.isArray(row.itens)
          ? (row.itens as Array<Record<string, unknown>>)
          : Array.isArray(row.itensPlano)
            ? (row.itensPlano as Array<Record<string, unknown>>)
            : [];
        if (nested.length > 0) {
          for (let j = 0; j < nested.length; j += 1) {
            pushNormalized(row, nested[j], i * 100 + j);
          }
        } else {
          pushNormalized(row, undefined, i);
        }
      }

      const payload = {
        items: items.slice(0, 80),
        totalFound: items.length,
        source: "API Oficial PNCP (PCA - Plano de Contratações Anual)",
        ...(items.length === 0
          ? {
              warning:
                "Nenhum item do PCA retornado para esta combinação de filtros. Experimente limpar palavras-chave ou informar o CNPJ de um órgão específico.",
            }
          : {}),
      };

      pcaCache.set(cacheKey, {
        expiresAt: Date.now() + 6 * 60 * 60 * 1000,
        payload,
      });

      res.json({
        ok: true,
        cached: false,
        consultedAt: new Date().toISOString(),
        ...payload,
      });
    } catch (error) {
      sendMappedUpstreamError(res, error, "PNCP (PCA)");
    }
  });

  // Feature 10: Detalhes de Saldo, Vigência e Contato Gerenciador para Adesão a Ata (Carona)
  router.get("/pncp/ata-carona-details", requireAuth, async (req: AuthenticatedRequest, res) => {
    const numeroControle = String(req.query.numeroControlePNCP || "").trim();
    const orgaoHint = String(req.query.orgao || "").trim();
    const ufHint = String(req.query.uf || "").trim().toUpperCase();
    const uasgHint = String(req.query.uasg || "").trim();
    const municipioHint = String(req.query.municipio || "").trim();
    const vigenciaFimHint = toLocalISO(String(req.query.vigenciaFim || "")) || "";
    const numeroAtaHint = String(req.query.numeroAta || "").trim();

    const parsedAta = parsePncpControlParts(
      numeroControle,
      req.query.cnpj,
      req.query.ano,
      req.query.seq
    );

    if (parsedAta.cnpj.length !== 14) {
      res.status(400).json({
        error: "Informe o número de controle PNCP ou CNPJ (14 dígitos) da Ata para consultar saldo e órgão gerenciador.",
      });
      return;
    }

    const fetchSafe = async (url: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const resp = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!resp.ok) return null;
        const parsed = await parseUpstreamJsonSafe<unknown>(resp);
        return parsed.ok ? parsed.data : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const compraCnpj = parsedAta.cnpj;
      const compraAno = parsedAta.ano || todayLocalISO().slice(0, 4);
      const compraSeq = parsedAta.seq || "1";

      const [compraMeta, compraItens] = await Promise.all([
        fetchSafe(`https://pncp.gov.br/api/consulta/v1/orgaos/${compraCnpj}/compras/${compraAno}/${compraSeq}`),
        fetchSafe(`https://pncp.gov.br/api/pncp/v1/orgaos/${compraCnpj}/compras/${compraAno}/${compraSeq}/itens?pagina=1&tamanhoPagina=30`),
      ]);

      const metaObj =
        compraMeta && typeof compraMeta === "object" && !Array.isArray(compraMeta)
          ? (compraMeta as Record<string, unknown>)
          : {};
      const orgObj = (metaObj.orgaoEntidade as Record<string, unknown>) || {};
      const unidObj = (metaObj.unidadeOrgao as Record<string, unknown>) || {};

      const rawItens = Array.isArray(compraItens)
        ? (compraItens as Array<Record<string, unknown>>)
        : compraItens &&
            typeof compraItens === "object" &&
            Array.isArray((compraItens as Record<string, unknown>).data)
          ? ((compraItens as Record<string, unknown>).data as Array<Record<string, unknown>>)
          : [];

      const itensResumo = rawItens.slice(0, 25).map((it, idx) => {
        const qtdReg = Number(it.quantidade ?? it.quantidadeHomologada ?? 0) || 0;
        const qtdEmp = Number(it.quantidadeEmpenhada ?? it.quantidadeUtilizada ?? 0) || 0;
        const saldo = Math.max(0, qtdReg - qtdEmp);
        const valUnit =
          Number(it.valorUnitarioHomologado ?? it.valorUnitarioEstimado ?? 0) || 0;
        return {
          numero: Number(it.numeroItem ?? idx + 1) || idx + 1,
          descricao: String(it.descricao || "Item da Ata").slice(0, 180),
          unidade: String(it.unidadeMedida || "UN"),
          quantidadeRegistrada: qtdReg,
          quantidadeEmpenhada: qtdEmp > 0 ? qtdEmp : undefined,
          saldoEstimado: saldo,
          valorUnitarioHomologado: valUnit,
        };
      });

      const saldoTotal =
        itensResumo.length > 0
          ? itensResumo.reduce((acc, it) => acc + it.saldoEstimado, 0)
          : null;

      const today = todayLocalISO();
      const diasRestantes = vigenciaFimHint ? diffLocalDays(vigenciaFimHint, today) : null;

      const detail: AtaCaronaDetail = {
        numeroControlePNCP: numeroControle || `${compraCnpj}-${compraAno}-${compraSeq}`,
        numeroAta: numeroAtaHint || `ARP ${compraSeq}/${compraAno}`,
        saldoDisponivelEstimado: saldoTotal,
        saldoTexto:
          saldoTotal !== null
            ? `${saldoTotal.toLocaleString("pt-BR")} unid. estimadas (${itensResumo.length} item(ns) no PNCP — confirmar saldo de carona diretamente com o gerenciador)`
            : "Saldo itemizado não divulgado automaticamente por este endpoint do PNCP; preencha ou confirme com o órgão gerenciador antes de gerar a solicitação.",
        unidadeMedida: itensResumo[0]?.unidade || "UN",
        vigenciaFim: vigenciaFimHint || undefined,
        diasRestantes,
        contatoGerenciador: {
          orgao: String(orgObj.razaoSocial || orgaoHint || "Órgão Gerenciador"),
          cnpjOrgao: compraCnpj,
          uasg: String(unidObj.codigoUnidade || uasgHint || ""),
          unidadeNome: String(unidObj.nomeUnidade || orgaoHint || ""),
          email: metaObj.usuarioEmail ? String(metaObj.usuarioEmail) : undefined,
          telefone: metaObj.telefone ? String(metaObj.telefone) : undefined,
          municipioUf: [unidObj.municipioNome || municipioHint, unidObj.ufSigla || ufHint]
            .filter(Boolean)
            .join("/"),
        },
        itensResumo,
        sourceNote:
          "Dados consultados na API pública do PNCP. Saldo exato para adesão não participante depende de confirmação do órgão gerenciador e validação jurídica prévia.",
      };

      res.json({ ok: true, detail });
    } catch (error) {
      sendMappedUpstreamError(res, error, "PNCP (Detalhes da Ata para Adesão)");
    }
  });

  return router;
}

const supplierDossierCache = new Map<
  string,
  { expiresAt: number; payload: PncpSupplierDossierPayload }
>();

export interface PncpSupplierDossierPayload {
  cnpj: string;
  contratosCount: number;
  valorTotalContratos: number;
  itensGanhos5AnosCount: number;
  sessoesPublicasCount: number;
  partialData: boolean;
  aviso?: string;
  contratos: Array<{
    id: string;
    numeroContrato: string;
    orgao: string;
    cnpjOrgao: string;
    uf: string;
    objeto: string;
    valorGlobal: number;
    dataAssinatura: string;
    vigenciaInicio: string;
    vigenciaFim: string;
    linkPncp: string;
  }>;
  itensGanhos: Array<{
    id: string;
    contratoNumero: string;
    orgao: string;
    uf: string;
    objeto: string;
    valorHomologado: number;
    dataReferencia: string;
  }>;
  sessoesPublicas: Array<{
    id: string;
    processo: string;
    orgao: string;
    uf: string;
    modalidade: string;
    dataSessao: string;
    valorHomologado: number;
    linkPncp: string;
  }>;
  consultadoEm: string;
  cached: boolean;
}

export async function fetchPncpSupplierDossier(params: {
  cnpj: string;
  uf?: string;
  forceRefresh?: boolean;
}): Promise<PncpSupplierDossierPayload> {
  const cnpj = String(params.cnpj || "").replace(/\D/g, "");
  const ufRaw = String(params.uf || "").trim().toUpperCase();
  const uf = /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "";
  const forceRefresh = Boolean(params.forceRefresh);

  if (cnpj.length !== 14) {
    throw new UpstreamHttpError(
      "Informe um CNPJ válido com 14 dígitos para consultar contratos e itens no PNCP.",
      400
    );
  }

  const cacheKey = `${cnpj}:${uf || "ALL"}`;
  const cached = supplierDossierCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return { ...cached.payload, cached: true };
  }

  const today = todayLocalISO();
  const windows: Array<{ dataInicial: string; dataFinal: string }> = [];
  for (let yr = 0; yr < 5; yr += 1) {
    const endIso = yr === 0 ? today : addLocalDays(today, -(yr * 365));
    const startIso = addLocalDays(endIso, -364);
    windows.push({
      dataInicial: toCompactYmd(startIso),
      dataFinal: toCompactYmd(endIso),
    });
  }

  const fetchWindow = async (win: { dataInicial: string; dataFinal: string }) => {
    const ufParam = uf ? `&uf=${encodeURIComponent(uf)}` : "";
    const urlWithFilter = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${win.dataInicial}&dataFinal=${win.dataFinal}&niFornecedor=${cnpj}&pagina=1&tamanhoPagina=50${ufParam}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      let resp = await fetch(urlWithFilter, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (resp.status === 400) {
        const fallbackUrl = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${win.dataInicial}&dataFinal=${win.dataFinal}&pagina=1&tamanhoPagina=50${ufParam}`;
        resp = await fetch(fallbackUrl, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
      }
      if (resp.status === 204 || resp.status === 404) {
        return { ok: true, rows: [] as Array<Record<string, unknown>> };
      }
      if (!resp.ok) {
        throw new UpstreamHttpError(`PNCP retornou status ${resp.status}`, resp.status, {
          retryAfterSeconds: parseRetryAfterHeader(resp.headers.get("retry-after"), 5),
        });
      }
      const parsedSupplierJson = await parseUpstreamJsonSafe<{
        data?: Array<Record<string, unknown>>;
      }>(resp);
      if (!parsedSupplierJson.ok) {
        throw new UpstreamHttpError("PNCP retornou resposta inválida (não-JSON) no dossiê.", 502);
      }
      const json = parsedSupplierJson.data || {};
      const rawList = Array.isArray(json?.data) ? json.data : [];
      const matched = rawList.filter((row) => {
        const ni = String(
          row.niFornecedor || row.cnpjFornecedor || row.cpfCnpjFornecedor || ""
        ).replace(/\D/g, "");
        return ni === cnpj;
      });
      return { ok: true, rows: matched };
    } finally {
      clearTimeout(timer);
    }
  };

  const settled: Array<PromiseSettledResult<{ ok: boolean; rows: Array<Record<string, unknown>> }>> = [];
  for (let i = 0; i < windows.length; i += 2) {
    const chunk = windows.slice(i, i + 2);
    const resChunk = await Promise.allSettled(chunk.map((w) => fetchWindow(w)));
    settled.push(...resChunk);
  }

  const rejectedCount = settled.filter((s) => s.status === "rejected").length;
  if (rejectedCount === windows.length) {
    const firstErr = settled.find((s) => s.status === "rejected");
    throw firstErr && firstErr.status === "rejected"
      ? firstErr.reason
      : new UpstreamHttpError("PNCP indisponível ao consultar dossiê.", 502);
  }

  const seenIds = new Set<string>();
  const contratos: PncpSupplierDossierPayload["contratos"] = [];
  const itensGanhos: PncpSupplierDossierPayload["itensGanhos"] = [];
  const sessoesMap = new Map<string, PncpSupplierDossierPayload["sessoesPublicas"][number]>();

  for (const s of settled) {
    if (s.status !== "fulfilled") continue;
    for (const row of s.value.rows) {
      const orgObj = (row.orgaoEntidade as Record<string, unknown>) || {};
      const unidObj = (row.unidadeOrgao as Record<string, unknown>) || {};
      const cnpjOrg = String(orgObj.cnpj || row.cnpjOrgao || "").replace(/\D/g, "");
      const ano = String(row.anoContrato || row.anoCompra || "");
      const seq = String(row.sequencialContrato || row.sequencialCompra || "");
      const ctrlId = String(
        row.numeroControlePNCP ||
          row.numeroControlePncpCompra ||
          `${cnpjOrg}-${ano}-${seq}-${row.numeroContratoEmpenho || ""}`
      );
      if (!ctrlId || seenIds.has(ctrlId)) continue;
      seenIds.add(ctrlId);

      const numeroContrato = String(
        row.numeroContratoEmpenho || row.numeroContrato || ctrlId
      );
      const orgaoNome = String(
        orgObj.razaoSocial || unidObj.nomeUnidade || row.nomeOrgao || "Órgão Público"
      );
      const rowUf = String(unidObj.ufSigla || row.uf || "").toUpperCase();
      const objeto = String(row.objetoContrato || row.objetoCompra || "Contrato publicado no PNCP");
      const valorGlobal = Number(row.valorGlobal ?? row.valorInicial ?? 0) || 0;
      const dataAssinatura = String(
        row.dataAssinatura || row.dataPublicacaoPncp || ""
      ).slice(0, 10);
      const vigenciaInicio = String(row.dataVigenciaInicio || "").slice(0, 10);
      const vigenciaFim = String(row.dataVigenciaFim || "").slice(0, 10);
      const linkPncp =
        cnpjOrg.length === 14 && ano && seq
          ? `https://pncp.gov.br/app/contratos/${cnpjOrg}/${ano}/${seq}`
          : "https://pncp.gov.br/app/contratos";

      contratos.push({
        id: ctrlId,
        numeroContrato,
        orgao: orgaoNome,
        cnpjOrgao: cnpjOrg,
        uf: rowUf,
        objeto,
        valorGlobal,
        dataAssinatura,
        vigenciaInicio,
        vigenciaFim,
        linkPncp,
      });

      itensGanhos.push({
        id: `it-${ctrlId}`,
        contratoNumero: numeroContrato,
        orgao: orgaoNome,
        uf: rowUf,
        objeto,
        valorHomologado: valorGlobal,
        dataReferencia: dataAssinatura || vigenciaInicio,
      });

      const compraCtrl = String(
        row.numeroControlePncpCompra ||
          row.processo ||
          `${cnpjOrg}-${row.anoCompra || ano}-${row.sequencialCompra || seq}`
      );
      const existingSess = sessoesMap.get(compraCtrl);
      if (existingSess) {
        existingSess.valorHomologado += valorGlobal;
      } else {
        const parsedCompra = parsePncpControlParts(
          compraCtrl,
          cnpjOrg,
          row.anoCompra || ano,
          row.sequencialCompra || seq
        );
        sessoesMap.set(compraCtrl, {
          id: `sess-${compraCtrl}`,
          processo: String(row.processo || compraCtrl),
          orgao: orgaoNome,
          uf: rowUf,
          modalidade: String(
            (row.tipoContrato as Record<string, unknown>)?.nome ||
              row.modalidadeNome ||
              "Contratação PNCP"
          ),
          dataSessao: dataAssinatura || vigenciaInicio,
          valorHomologado: valorGlobal,
          linkPncp:
            parsedCompra.cnpj.length === 14 && parsedCompra.ano && parsedCompra.seq
              ? `https://pncp.gov.br/app/editais/${parsedCompra.cnpj}/${parsedCompra.ano}/${parsedCompra.seq}`
              : linkPncp,
        });
      }
    }
  }

  contratos.sort((a, b) => b.dataAssinatura.localeCompare(a.dataAssinatura));
  const sessoesPublicas = Array.from(sessoesMap.values()).sort((a, b) =>
    b.dataSessao.localeCompare(a.dataSessao)
  );
  const valorTotalContratos = contratos.reduce((acc, c) => acc + c.valorGlobal, 0);

  const payload: PncpSupplierDossierPayload = {
    cnpj,
    contratosCount: contratos.length,
    valorTotalContratos,
    itensGanhos5AnosCount: itensGanhos.length,
    sessoesPublicasCount: sessoesPublicas.length,
    partialData: rejectedCount > 0,
    aviso:
      rejectedCount > 0
        ? `Consulta parcial: ${windows.length - rejectedCount}/${windows.length} janelas anuais respondidas pelo PNCP.`
        : undefined,
    contratos: contratos.slice(0, 80),
    itensGanhos: itensGanhos.slice(0, 80),
    sessoesPublicas: sessoesPublicas.slice(0, 60),
    consultadoEm: new Date().toISOString(),
    cached: false,
  };

  supplierDossierCache.set(cacheKey, {
    expiresAt: Date.now() + PNCP_ORGAN_INTEL_CACHE_TTL_MS,
    payload,
  });

  return payload;
}
