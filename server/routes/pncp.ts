import { Router, type Response } from "express";
import { requireAuth } from "../middleware/auth.ts";
import {
  classifyCategory,
  detectPortalFromPNCP,
  parsePncpControlParts,
  PNCP_HOMOLOGATED_CACHE_TTL_MS,
  pncpHomologatedCache,
  sanitizeHttpUrl,
  UASG_CACHE_TTL_MS,
  uasgLookupCache,
} from "../services/pncp.ts";
import { addLocalDays, parseLocalDate, todayLocalISO, toCompactYmd } from "../../src/lib/dates.ts";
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

  // Lookup UASG in Compras.gov.br Dados Abertos API (statusUasg obrigatório, cache 24h)
  router.get("/uasg/:codigo", requireAuth, async (req: AuthenticatedRequest, res) => {
    const codigoRaw = String(req.params.codigo || "").replace(/\D/g, "");
    if (!/^\d{1,10}$/.test(codigoRaw)) {
      res.status(400).json({ error: "Informe um código UASG numérico válido (apenas dígitos)." });
      return;
    }

    const cacheKey = codigoRaw;
    const cached = uasgLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      return;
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
        const json = (await upstream.json()) as {
          resultado?: Array<Record<string, unknown>>;
          data?: Array<Record<string, unknown>>;
        };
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
      let rows = await fetchUasgWithStatus(true, codigoRaw);
      if (rows.length === 0) {
        const unpadded = codigoRaw.replace(/^0+/, "");
        if (unpadded && unpadded !== codigoRaw) {
          rows = await fetchUasgWithStatus(true, unpadded);
        }
      }
      if (rows.length === 0) {
        rows = await fetchUasgWithStatus(false, codigoRaw);
      }

      if (rows.length === 0) {
        res.status(404).json({ error: "UASG não localizada" });
        return;
      }

      const row = rows[0];
      const cnpjRaw = String(row.cnpjCpfUasg || row.cnpjOrgao || row.cnpj || "").replace(/\D/g, "");
      const payload = {
        codigo: String(row.codigoUasg || codigoRaw),
        nome: String(row.nomeUasg || row.uasg || "Unidade Gestora"),
        orgaoNome: String(row.nomeOrgao || row.orgao || ""),
        cnpj: /^\d{14}$/.test(cnpjRaw) ? cnpjRaw : "",
        municipio: String(row.nomeMunicipioIbge || row.nomeMunicipio || row.municipio || ""),
        uf: String(row.siglaUf || row.uf || "").toUpperCase(),
        ativo: row.statusUasg !== false,
      };
      uasgLookupCache.set(cacheKey, {
        expiresAt: Date.now() + UASG_CACHE_TTL_MS,
        payload,
      });
      res.json({ ...payload, cached: false });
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
          const payload = (await upstream.json()) as {
            data?: Array<Record<string, unknown>>;
            totalPaginas?: number;
            totalRegistros?: number;
          };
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
      let settled = await Promise.allSettled(
        modCodes.map((code) => fetchModalidade(code, effectivePageSize, true))
      );
      if (settled.every((r) => r.status === "rejected") && cnpjOrgaoFilter) {
        settled = await Promise.allSettled(
          modCodes.map((code) => fetchModalidade(code, effectivePageSize, false))
        );
      }
      if (settled.every((r) => r.status === "rejected") && effectivePageSize > 25) {
        effectivePageSize = 25;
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
            !cnpjOrgaoFilter || item.cnpjOrgao === cnpjOrgaoFilter || matchUasg;
          return matchPortal && matchNiche && matchKw && matchOrgao && matchUasg && matchCnpj;
        });

      res.json({
        source: "live",
        apiSource: "API Oficial PNCP (pncp.gov.br)",
        consultedAt: new Date().toISOString(),
        opportunities: mapped,
        page,
        pageSize: effectivePageSize,
        totalPages: maxTotalPages,
        totalRecords: sumTotalRecords || mapped.length,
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
      const rawItems = await upstream.json();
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
      const rawFiles = await upstream.json();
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

      const compra = (await compraRes.json()) as Record<string, unknown>;
      const orgaoEntidade = (compra.orgaoEntidade as Record<string, unknown>) || {};
      const unidadeOrgao = (compra.unidadeOrgao as Record<string, unknown>) || {};
      const rawItems = itensRes && itensRes.ok ? await itensRes.json() : [];
      const itemsList = Array.isArray(rawItems)
        ? rawItems
        : Array.isArray((rawItems as { data?: unknown[] })?.data)
          ? (rawItems as { data: unknown[] }).data
          : [];
      const rawFiles = filesRes && filesRes.ok ? await filesRes.json() : [];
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

    const cacheKey = JSON.stringify({ keyword, uf, cidade, orgao, tipo, dataInicial, dataFinal, page });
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
        const json = (await upstream.json()) as {
          data?: Array<Record<string, unknown>>;
          totalPaginas?: number;
          totalRegistros?: number;
        };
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
        cnpjVencedor: string;
        razaoSocialVencedor: string;
        orgao: string;
        uf: string;
        municipio: string;
        objeto: string;
        dataPublicacao: string;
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
          const objeto = String(
            r.objetoContrato || r.objetoContratacao || r.objetoCompra || r.objeto || ""
          );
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
            const hay = norm(`${objeto} ${orgaoNome} ${razaoVencedor} ${cnpjVencedor}`);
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
            cnpjVencedor,
            razaoSocialVencedor: razaoVencedor,
            orgao: orgaoNome,
            uf: ufSigla,
            municipio: municipioNome,
            objeto,
            dataPublicacao: String(
              r.dataPublicacaoPncp || r.dataAssinatura || r.vigenciaInicio || ""
            ).slice(0, 10),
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

  return router;
}
