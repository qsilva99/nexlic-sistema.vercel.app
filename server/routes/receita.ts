import { Router } from "express";
import { requireAuth } from "../middleware/auth.ts";
import {
  mapUpstreamErrorToProxyResponse,
  parseRetryAfterHeader,
  parseUpstreamJsonSafe,
  UpstreamHttpError,
} from "./pncp.ts";
import type { AuthenticatedRequest } from "../types.ts";

export interface ReceitaCnpjPayload {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  situacaoCadastral: string;
  dataAbertura: string;
  cnaePrincipal: string;
  naturezaJuridica: string;
  porte: string;
  simplesNacional: boolean | null;
  mei: boolean | null;
  logradouro: string;
  numero: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  telefone: string;
  email: string;
  capitalSocial: number;
  cnaesSecundarios: Array<{ codigo: string; descricao: string }>;
  socios: Array<{ nome: string; qualificacao?: string }>;
  consultadoEm: string;
  fonte: string;
  cached?: boolean;
}

const RECEITA_CACHE_TTL_MS = 20 * 60 * 1000;
const RECEITA_CACHE_MAX_ENTRIES = 200;
const receitaCnpjCache = new Map<string, { expiresAt: number; payload: ReceitaCnpjPayload }>();

export function clearReceitaCnpjCache(): void {
  receitaCnpjCache.clear();
}

export function normalizeCnpjInput(rawCnpj: string): string {
  return String(rawCnpj || "")
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase();
}

export function formatCnpjDisplay(rawCnpj: string): string {
  const clean = normalizeCnpjInput(rawCnpj);
  if (clean.length !== 14) return rawCnpj || "";
  return clean.replace(
    /^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9A-Z]{2})$/,
    "$1.$2.$3/$4-$5"
  );
}

function mapSocios(rawQsa: unknown): Array<{ nome: string; qualificacao?: string }> {
  if (!Array.isArray(rawQsa)) return [];
  return rawQsa
    .map((item): { nome: string; qualificacao?: string } | null => {
      const rec = (item as Record<string, unknown>) || {};
      const nome = String(rec.nome_socio || rec.nome || "").trim();
      const qual = String(
        rec.qualificacao_socio ||
          (rec.qualificacao_socio && typeof rec.qualificacao_socio === "object"
            ? (rec.qualificacao_socio as Record<string, unknown>).descricao
            : "") ||
          rec.qual ||
          ""
      ).trim();
      return nome ? { nome, qualificacao: qual || undefined } : null;
    })
    .filter((x): x is { nome: string; qualificacao?: string } => x !== null);
}

function mapCnaesSecundarios(rawCnaes: unknown): Array<{ codigo: string; descricao: string }> {
  if (!Array.isArray(rawCnaes)) return [];
  return rawCnaes
    .map((c) => {
      const rec = (c as Record<string, unknown>) || {};
      const codigo = String(rec.codigo ?? rec.code ?? rec.id ?? "").trim();
      const descricao = String(rec.descricao ?? rec.text ?? "").trim();
      return codigo || descricao ? { codigo, descricao } : null;
    })
    .filter((x): x is { codigo: string; descricao: string } => x !== null)
    .slice(0, 25);
}

function setCachedReceita(cnpj: string, payload: ReceitaCnpjPayload): void {
  if (receitaCnpjCache.size >= RECEITA_CACHE_MAX_ENTRIES && !receitaCnpjCache.has(cnpj)) {
    const oldestKey = receitaCnpjCache.keys().next().value;
    if (oldestKey !== undefined) receitaCnpjCache.delete(oldestKey);
  }
  receitaCnpjCache.set(cnpj, {
    expiresAt: Date.now() + RECEITA_CACHE_TTL_MS,
    payload,
  });
}

type ProviderFetchResult =
  | { kind: "ok"; data: Record<string, unknown> }
  | { kind: "not_found" }
  | { kind: "failure"; error: UpstreamHttpError };

async function fetchProviderJson(
  url: string,
  label: string,
  fetchImpl: typeof fetch,
  timeoutMs = 5500
): Promise<ProviderFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "NEXLIC-SaaS/1.0",
      },
      signal: controller.signal,
    });

    if (resp.status === 404) {
      return { kind: "not_found" };
    }
    if (!resp.ok) {
      return {
        kind: "failure",
        error: new UpstreamHttpError(`${label} retornou status ${resp.status}`, resp.status, {
          retryAfterSeconds: parseRetryAfterHeader(resp.headers?.get?.("retry-after"), 5),
        }),
      };
    }

    const parsed = await parseUpstreamJsonSafe<Record<string, unknown>>(resp);
    if (!parsed.ok || !parsed.data || typeof parsed.data !== "object" || Array.isArray(parsed.data)) {
      return {
        kind: "failure",
        error: new UpstreamHttpError(
          parsed.ok === false && parsed.isHtml
            ? `${label} respondeu com página HTML em vez de JSON.`
            : `${label} retornou payload inválido (não-JSON).`,
          502
        ),
      };
    }

    return { kind: "ok", data: parsed.data };
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || err.name === "TimeoutError" || /aborted|timeout/i.test(err.message));
    return {
      kind: "failure",
      error: new UpstreamHttpError(
        isAbort
          ? `Tempo limite excedido ao consultar ${label}.`
          : err instanceof Error
            ? `Falha de rede em ${label}: ${err.message}`
            : `Falha de rede em ${label}.`,
        isAbort ? 504 : 502,
        { isTimeout: isAbort }
      ),
    };
  } finally {
    clearTimeout(timer);
  }
}

function mapBrasilApiOrMinhaReceita(
  d: Record<string, unknown>,
  cnpj: string,
  providerName: string,
  consultadoEm: string,
  timestampLabel: string
): ReceitaCnpjPayload | null {
  const razaoSocial = String(d.razao_social || "").trim();
  if (!razaoSocial) return null;

  const cnaeNum = String(d.cnae_fiscal || "").trim();
  const cnaeDesc = String(d.cnae_fiscal_descricao || "").trim();
  const cnaePrincipal = cnaeNum && cnaeDesc ? `${cnaeNum} - ${cnaeDesc}` : cnaeNum || cnaeDesc;

  return {
    cnpj: formatCnpjDisplay(cnpj),
    razaoSocial,
    nomeFantasia: String(d.nome_fantasia || razaoSocial).trim(),
    situacaoCadastral: String(d.descricao_situacao_cadastral || "DESCONHECIDA").trim(),
    dataAbertura: String(d.data_inicio_atividade || "").trim(),
    cnaePrincipal,
    naturezaJuridica: String(d.natureza_juridica || "").trim(),
    porte: String(d.porte || d.descricao_porte || "").trim(),
    simplesNacional: typeof d.opcao_pelo_simples === "boolean" ? d.opcao_pelo_simples : null,
    mei: typeof d.opcao_pelo_mei === "boolean" ? d.opcao_pelo_mei : null,
    logradouro: String(d.logradouro || "").trim(),
    numero: String(d.numero || "").trim(),
    bairro: String(d.bairro || "").trim(),
    municipio: String(d.municipio || "").trim(),
    uf: String(d.uf || "").trim().toUpperCase(),
    cep: String(d.cep || "").trim(),
    telefone: String(d.ddd_telefone_1 || "").trim(),
    email: String(d.email || "").trim(),
    capitalSocial: Number(d.capital_social || 0) || 0,
    cnaesSecundarios: mapCnaesSecundarios(d.cnaes_secundarios),
    socios: mapSocios(d.qsa),
    consultadoEm,
    fonte: `Receita Federal (via ${providerName}) — consultado em ${timestampLabel}`,
  };
}

function mapCnpjWs(
  d: Record<string, unknown>,
  cnpj: string,
  consultadoEm: string,
  timestampLabel: string
): ReceitaCnpjPayload | null {
  const razaoSocial = String(d.razao_social || "").trim();
  if (!razaoSocial) return null;

  const est = (d.estabelecimento as Record<string, unknown>) || {};
  const atvPrincipal = (est.atividade_principal as Record<string, unknown>) || {};
  const atvId = String(atvPrincipal.subclasse || atvPrincipal.id || "").trim();
  const atvDesc = String(atvPrincipal.descricao || "").trim();
  const cnaePrincipal = atvId && atvDesc ? `${atvId} - ${atvDesc}` : atvId || atvDesc;

  const nat = (d.natureza_juridica as Record<string, unknown>) || {};
  const porteObj = (d.porte as Record<string, unknown>) || {};
  const simplesObj = (d.simples as Record<string, unknown>) || {};
  const cidadeObj = (est.cidade as Record<string, unknown>) || {};
  const estadoObj = (est.estado as Record<string, unknown>) || {};

  const parseSimNao = (val: unknown): boolean | null => {
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
      if (/^sim$/i.test(val.trim())) return true;
      if (/^n[ãa]o$/i.test(val.trim())) return false;
    }
    return null;
  };

  const tipoLogr = String(est.tipo_logradouro || "").trim();
  const logradouroNome = String(est.logradouro || "").trim();
  const logradouro = [tipoLogr, logradouroNome].filter(Boolean).join(" ").trim();
  const ddd1 = String(est.ddd1 || "").trim();
  const tel1 = String(est.telefone1 || "").trim();
  const telefone = ddd1 && tel1 ? `(${ddd1}) ${tel1}` : tel1;

  const rawSocios = Array.isArray(d.socios)
    ? d.socios.map((s) => {
        const rec = (s as Record<string, unknown>) || {};
        const qualObj = (rec.qualificacao_socio as Record<string, unknown>) || {};
        return {
          nome: String(rec.nome || "").trim(),
          qualificacao_socio: String(qualObj.descricao || "").trim(),
        };
      })
    : [];

  return {
    cnpj: formatCnpjDisplay(cnpj),
    razaoSocial,
    nomeFantasia: String(est.nome_fantasia || razaoSocial).trim(),
    situacaoCadastral: String(est.situacao_cadastral || "DESCONHECIDA").trim(),
    dataAbertura: String(est.data_inicio_atividade || "").trim(),
    cnaePrincipal,
    naturezaJuridica: String(nat.descricao || "").trim(),
    porte: String(porteObj.descricao || "").trim(),
    simplesNacional: parseSimNao(simplesObj.simples),
    mei: parseSimNao(simplesObj.mei),
    logradouro,
    numero: String(est.numero || "").trim(),
    bairro: String(est.bairro || "").trim(),
    municipio: String(cidadeObj.nome || "").trim(),
    uf: String(estadoObj.sigla || "").trim().toUpperCase(),
    cep: String(est.cep || "").trim(),
    telefone,
    email: String(est.email || "").trim(),
    capitalSocial: Number(d.capital_social || 0) || 0,
    cnaesSecundarios: mapCnaesSecundarios(est.atividades_secundarias),
    socios: mapSocios(rawSocios),
    consultadoEm,
    fonte: `Receita Federal (via CNPJ.ws) — consultado em ${timestampLabel}`,
  };
}

function mapReceitaWs(
  rw: Record<string, unknown>,
  cnpj: string,
  consultadoEm: string,
  timestampLabel: string
): ReceitaCnpjPayload | { error: UpstreamHttpError } {
  if (rw.status === "ERROR") {
    const msg = String(rw.message || "CNPJ não localizado na Receita Federal.");
    const isRateLimit = /too many|limite|aguarde|muitas requisi/i.test(msg);
    const isInvalid = /inv[aá]lido/i.test(msg);
    return {
      error: new UpstreamHttpError(msg, isRateLimit ? 429 : isInvalid ? 400 : 404, {
        retryAfterSeconds: isRateLimit ? 20 : undefined,
      }),
    };
  }

  const razaoSocial = String(rw.nome || "").trim();
  if (!razaoSocial) {
    return {
      error: new UpstreamHttpError("ReceitaWS retornou registro vazio para este CNPJ.", 502),
    };
  }

  const atividades = Array.isArray(rw.atividade_principal)
    ? (rw.atividade_principal[0] as Record<string, unknown>)
    : undefined;
  const simples = rw.simples as Record<string, unknown> | undefined;
  const simei = rw.simei as Record<string, unknown> | undefined;

  return {
    cnpj: String(rw.cnpj || formatCnpjDisplay(cnpj)),
    razaoSocial,
    nomeFantasia: String(rw.fantasia || razaoSocial).trim(),
    situacaoCadastral: String(rw.situacao || "ATIVA").trim(),
    dataAbertura: String(rw.abertura || "").trim(),
    cnaePrincipal: atividades
      ? `${String(atividades.code || "").trim()} - ${String(atividades.text || "").trim()}`.trim()
      : "",
    naturezaJuridica: String(rw.natureza_juridica || "").trim(),
    porte: String(rw.porte || "").trim(),
    simplesNacional: typeof simples?.optante === "boolean" ? simples.optante : null,
    mei: typeof simei?.optante === "boolean" ? simei.optante : null,
    logradouro: String(rw.logradouro || "").trim(),
    numero: String(rw.numero || "").trim(),
    bairro: String(rw.bairro || "").trim(),
    municipio: String(rw.municipio || "").trim(),
    uf: String(rw.uf || "").trim().toUpperCase(),
    cep: String(rw.cep || "").trim(),
    telefone: String(rw.telefone || "").trim(),
    email: String(rw.email || "").trim(),
    capitalSocial:
      Number(String(rw.capital_social || "0").replace(/[^\d.,]/g, "").replace(",", ".")) || 0,
    cnaesSecundarios: mapCnaesSecundarios(rw.atividades_secundarias),
    socios: mapSocios(rw.qsa),
    consultadoEm,
    fonte: `Receita Federal (via ReceitaWS) — consultado em ${timestampLabel}`,
  };
}

export async function fetchReceitaCnpjData(
  rawCnpj: string,
  options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<ReceitaCnpjPayload> {
  const cnpj = normalizeCnpjInput(rawCnpj);
  if (!/^[0-9A-Z]{14}$/.test(cnpj)) {
    throw new UpstreamHttpError("Informe um CNPJ válido com 14 caracteres.", 400);
  }

  const forceRefresh = Boolean(options?.forceRefresh);
  if (!forceRefresh) {
    const cached = receitaCnpjCache.get(cnpj);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.payload, cached: true };
    }
  }

  const fetchImpl = options?.fetchImpl || fetch;
  const timeoutMs = Math.max(1500, options?.timeoutMs ?? 5500);
  const isNumericCnpj = /^\d{14}$/.test(cnpj);

  const nowDate = new Date();
  const consultadoEm = nowDate.toISOString();
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const timestampLabel = `${pad2(nowDate.getDate())}/${pad2(nowDate.getMonth() + 1)} ${pad2(
    nowDate.getHours()
  )}:${pad2(nowDate.getMinutes())}`;

  let notFoundCount = 0;
  let rateLimitFailure: UpstreamHttpError | null = null;
  let lastFailure: UpstreamHttpError | null = null;

  const trackFailure = (err: UpstreamHttpError) => {
    if (err.upstreamStatus === 429) {
      rateLimitFailure = err;
    } else if (err.upstreamStatus === 404) {
      notFoundCount += 1;
    } else {
      lastFailure = err;
    }
  };

  // 1) BrasilAPI
  const brasilRes = await fetchProviderJson(
    `https://brasilapi.com.br/api/cnpj/v1/${cnpj}`,
    "BrasilAPI",
    fetchImpl,
    timeoutMs
  );
  if (brasilRes.kind === "ok") {
    const mapped = mapBrasilApiOrMinhaReceita(
      brasilRes.data,
      cnpj,
      "BrasilAPI",
      consultadoEm,
      timestampLabel
    );
    if (mapped) {
      setCachedReceita(cnpj, mapped);
      return mapped;
    }
  } else if (brasilRes.kind === "not_found") {
    notFoundCount += 1;
  } else {
    trackFailure(brasilRes.error);
  }

  // 2) MinhaReceita
  const minhaRes = await fetchProviderJson(
    `https://minhareceita.org/${cnpj}`,
    "MinhaReceita",
    fetchImpl,
    timeoutMs
  );
  if (minhaRes.kind === "ok") {
    const mapped = mapBrasilApiOrMinhaReceita(
      minhaRes.data,
      cnpj,
      "MinhaReceita",
      consultadoEm,
      timestampLabel
    );
    if (mapped) {
      setCachedReceita(cnpj, mapped);
      return mapped;
    }
  } else if (minhaRes.kind === "not_found") {
    notFoundCount += 1;
  } else {
    trackFailure(minhaRes.error);
  }

  // 3) CNPJ.ws Pública (aceita CNPJ numérico de 14 dígitos)
  if (isNumericCnpj) {
    const cnpjWsRes = await fetchProviderJson(
      `https://publica.cnpj.ws/cnpj/${cnpj}`,
      "CNPJ.ws",
      fetchImpl,
      timeoutMs
    );
    if (cnpjWsRes.kind === "ok") {
      const mapped = mapCnpjWs(cnpjWsRes.data, cnpj, consultadoEm, timestampLabel);
      if (mapped) {
        setCachedReceita(cnpj, mapped);
        return mapped;
      }
    } else if (cnpjWsRes.kind === "not_found") {
      notFoundCount += 1;
    } else {
      trackFailure(cnpjWsRes.error);
    }
  }

  // 4) ReceitaWS (aceita CNPJ numérico de 14 dígitos)
  if (isNumericCnpj) {
    const receitaWsRes = await fetchProviderJson(
      `https://receitaws.com.br/v1/cnpj/${cnpj}`,
      "ReceitaWS",
      fetchImpl,
      timeoutMs
    );
    if (receitaWsRes.kind === "ok") {
      const mappedOrErr = mapReceitaWs(receitaWsRes.data, cnpj, consultadoEm, timestampLabel);
      if ("error" in mappedOrErr) {
        if (mappedOrErr.error.upstreamStatus === 400) {
          throw mappedOrErr.error;
        }
        trackFailure(mappedOrErr.error);
      } else {
        setCachedReceita(cnpj, mappedOrErr);
        return mappedOrErr;
      }
    } else if (receitaWsRes.kind === "not_found") {
      notFoundCount += 1;
    } else {
      trackFailure(receitaWsRes.error);
    }
  }

  if (notFoundCount > 0 && !rateLimitFailure && !lastFailure) {
    throw new UpstreamHttpError(
      "CNPJ não encontrado na base pública da Receita Federal. Confira os 14 caracteres informados.",
      404
    );
  }
  if (rateLimitFailure) {
    throw rateLimitFailure;
  }
  if (lastFailure) {
    throw lastFailure;
  }

  throw new UpstreamHttpError(
    "CNPJ não encontrado na base pública da Receita Federal.",
    404
  );
}

export function createReceitaRouter(): Router {
  const router = Router();

  router.get("/receita/cnpj/:cnpj", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = normalizeCnpjInput(String(req.params.cnpj || ""));
    if (!/^[0-9A-Z]{14}$/.test(cnpj)) {
      res.status(400).json({ error: "Informe um CNPJ válido com 14 caracteres." });
      return;
    }

    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";

    try {
      const data = await fetchReceitaCnpjData(cnpj, { forceRefresh });
      res.json(data);
    } catch (error) {
      const mapped = mapUpstreamErrorToProxyResponse(error, "Receita Federal");
      if (mapped.status === 429 && mapped.retryAfterSeconds) {
        res.setHeader("Retry-After", String(mapped.retryAfterSeconds));
      }
      res.status(mapped.status).json({
        error: mapped.error,
        ...(mapped.code ? { code: mapped.code } : {}),
        ...(mapped.retryAfterSeconds ? { retryAfterSeconds: mapped.retryAfterSeconds } : {}),
      });
    }
  });

  return router;
}
