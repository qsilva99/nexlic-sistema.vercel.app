import type { SupabaseClient } from "@supabase/supabase-js";

export const pncpHomologatedCache = new Map<string, { expiresAt: number; payload: unknown }>();
export const PNCP_HOMOLOGATED_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export const uasgLookupCache = new Map<string, { expiresAt: number; payload: unknown }>();
export const uasgSearchCache = new Map<string, { expiresAt: number; payload: unknown }>();
export const UASG_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function classifyCategory(
  text: string
): "Material de Escritório" | "Material de Limpeza" | "Eletrônicos / Informática" {
  const lower = (text || "").toLowerCase();
  if (
    lower.includes("limpeza") ||
    lower.includes("higiene") ||
    lower.includes("higien") ||
    lower.includes("detergente") ||
    lower.includes("sanitár") ||
    lower.includes("sanitar")
  ) {
    return "Material de Limpeza";
  }
  if (
    lower.includes("informática") ||
    lower.includes("informatica") ||
    lower.includes("eletrôn") ||
    lower.includes("computador") ||
    lower.includes("ssd") ||
    lower.includes("monitor") ||
    lower.includes("webcam") ||
    lower.includes("impressora")
  ) {
    return "Eletrônicos / Informática";
  }
  return "Material de Escritório";
}

export function sanitizeHttpUrl(raw?: string): string | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function parsePncpControlParts(
  numeroControle?: string,
  fallbackCnpj?: unknown,
  fallbackAno?: unknown,
  fallbackSeq?: unknown
): { cnpj: string; ano: number; seq: number } {
  const raw = String(numeroControle || "").trim();
  const match = raw.match(/^(\d{14})-\d+-0*(\d+)\/(\d{4})$/);
  if (match) {
    return {
      cnpj: match[1],
      seq: Math.max(1, Number(match[2]) || 1),
      ano: Number(match[3]) || new Date().getFullYear(),
    };
  }
  const cleanCnpj = String(fallbackCnpj || "").replace(/\D/g, "");
  const ano = Number(fallbackAno) || new Date().getFullYear();
  const seq = Math.max(1, Number(fallbackSeq) || 1);
  return { cnpj: cleanCnpj, ano, seq };
}

export function detectPortalFromPNCP(item: Record<string, unknown>): string {
  const unidadeOrgao = (item.unidadeOrgao as Record<string, unknown>) || {};
  const ufUpper = String(unidadeOrgao.ufSigla || item.uf || "")
    .toUpperCase()
    .trim();
  const combined = `${item.sistemaOrigemNome || ""} ${item.usuarioNome || ""} ${
    item.objetoCompra || ""
  } ${item.informacaoComplementar || ""} ${item.linkSistemaOrigem || ""}`
    .toUpperCase()
    .trim();

  if (combined.includes("LICITANET")) return "Licitanet";
  if (combined.includes("BLL") || combined.includes("BOLSA DE LICITA")) return "BLL Compras";
  if (combined.includes("BNC") || combined.includes("BOLSA NACIONAL")) return "BNC";
  if (
    combined.includes("PORTAL DE COMPRAS PUBLICAS") ||
    combined.includes("PORTAL DE COMPRAS PÚBLICAS") ||
    combined.includes("PORTALDECOMPRASPUBLICAS")
  ) {
    return "Portal de Compras Públicas";
  }
  if (
    combined.includes("LICITACOES-E") ||
    combined.includes("LICITAÇÕES-E") ||
    combined.includes("BANCO DO BRASIL")
  ) {
    return "Licitações-e (BB)";
  }
  if (
    combined.includes("COMPRASNET BA") ||
    combined.includes("COMPRASNET.BA") ||
    (ufUpper === "BA" && combined.includes("COMPRASNET"))
  ) {
    return "ComprasNet BA";
  }
  if (combined.includes("COMPRAS.GOV") || combined.includes("COMPRASNET")) {
    return "Compras.gov.br";
  }
  return "PNCP";
}

export const pncpOrganIntelligenceCache = new Map<
  string,
  { expiresAt: number; payload: unknown }
>();
export const PNCP_ORGAN_INTEL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface OrganIntelTopWinner {
  nome: string;
  cnpj: string;
  wins: number;
  avgDiscountPerc: number;
  totalHomologado: number;
}

export interface OrganIntelSampleRecord {
  numeroControlePNCP: string;
  objeto: string;
  vencedorNome: string;
  vencedorCnpj: string;
  valorEstimado: number;
  valorHomologado: number;
  descontoPerc: number;
  data: string;
  similarObjeto: boolean;
}

export interface OrganCompetitiveIntelligenceResult {
  orgao: string;
  cnpjOrgao: string;
  uasg: string;
  sampleSize: number;
  smallSampleWarning: boolean;
  avgDiscountPerc: number;
  medianDiscountPerc: number;
  similarObjectSampleSize: number;
  similarObjectAvgDiscountPerc: number;
  topWinners: OrganIntelTopWinner[];
  recentSamples: OrganIntelSampleRecord[];
  consultedAt: string;
}

const STOPWORDS_PT = new Set([
  "para",
  "com",
  "sem",
  "dos",
  "das",
  "pelo",
  "pela",
  "aquisicao",
  "contratacao",
  "registro",
  "preco",
  "precos",
  "eventual",
  "fornecimento",
  "servicos",
  "servico",
  "material",
  "materiais",
  "equipamento",
  "equipamentos",
  "unidade",
  "lote",
  "item",
  "orgao",
]);

function normalizeTextTokens(raw: string): string[] {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS_PT.has(w));
}

function isSimilarObjectText(targetTokens: string[], candidateObjeto: string): boolean {
  if (targetTokens.length === 0) return false;
  const hay = normalizeTextTokens(candidateObjeto);
  if (hay.length === 0) return false;
  const haySet = new Set(hay);
  let hits = 0;
  for (const tk of targetTokens) {
    if (haySet.has(tk)) hits += 1;
  }
  return hits >= Math.min(2, targetTokens.length);
}

export function aggregateOrganCompetitiveIntelligence(params: {
  orgaoNome?: string;
  cnpjOrgao?: string;
  uasg?: string;
  targetObjeto?: string;
  contracts?: Array<Record<string, unknown>>;
  comprasComResultados?: Array<{
    numeroControlePNCP: string;
    objeto: string;
    data: string;
    valorEstimadoTotal: number;
    resultados: Array<Record<string, unknown>>;
  }>;
}): OrganCompetitiveIntelligenceResult {
  const targetTokens = normalizeTextTokens(params.targetObjeto || "");
  const samplesByKey = new Map<string, OrganIntelSampleRecord>();

  for (const c of params.contracts || []) {
    const numero = String(
      c.numeroControlePNCP ||
        c.numeroControlePncp ||
        c.numeroControlePNCPCompra ||
        `ct-${c.anoContrato || "0"}-${c.sequencialContrato || ""}`
    ).trim();
    const objeto = String(c.objetoContrato || c.objetoContratacao || c.objeto || "").trim();
    const vencedorNome = String(
      c.nomeRazaoSocialFornecedor || c.nomeFornecedor || "Fornecedor não informado"
    ).trim();
    const vencedorCnpj = String(c.niFornecedor || c.cnpjFornecedor || "").replace(/\D/g, "");
    const valorHomologado = Number(c.valorGlobal ?? c.valorInicial ?? 0) || 0;
    const valorEstimado =
      Number(c.valorEstimado ?? c.valorTotalEstimado ?? c.valorInicial ?? valorHomologado) || 0;
    const descontoPerc =
      valorEstimado > 0 && valorHomologado > 0 && valorEstimado >= valorHomologado
        ? Number((((valorEstimado - valorHomologado) / valorEstimado) * 100).toFixed(2))
        : 0;
    const data = String(c.dataPublicacaoPncp || c.dataAssinatura || "").slice(0, 10);

    if (!vencedorNome && valorHomologado <= 0) continue;
    samplesByKey.set(`contract:${numero}`, {
      numeroControlePNCP: numero,
      objeto,
      vencedorNome,
      vencedorCnpj,
      valorEstimado,
      valorHomologado,
      descontoPerc,
      data,
      similarObjeto: isSimilarObjectText(targetTokens, objeto),
    });
  }

  for (const comp of params.comprasComResultados || []) {
    const resList = Array.isArray(comp.resultados) ? comp.resultados : [];
    if (resList.length === 0) continue;

    // Agrupa resultados da mesma compra por vencedor principal para não inflar sampleSize artificialmente
    let totalHomologadoCompra = 0;
    const winnerTotals = new Map<string, { nome: string; cnpj: string; total: number }>();

    for (const r of resList) {
      const nome = String(
        r.nomeRazaoSocialFornecedor || r.nomeFornecedor || r.razaoSocialFornecedor || ""
      ).trim();
      const cnpj = String(r.niFornecedor || r.cnpjFornecedor || "").replace(/\D/g, "");
      const val =
        Number(r.valorTotalHomologado ?? r.valorUnitarioHomologado ?? r.valorHomologado ?? 0) || 0;
      totalHomologadoCompra += val;
      const wKey = cnpj || nome.toUpperCase() || "DESCONHECIDO";
      const cur = winnerTotals.get(wKey) || { nome: nome || "Licitante Vencedor", cnpj, total: 0 };
      cur.total += val;
      winnerTotals.set(wKey, cur);
    }

    const topWinnerInCompra = Array.from(winnerTotals.values()).sort(
      (a, b) => b.total - a.total
    )[0];
    const valorEst = Number(comp.valorEstimadoTotal) || 0;
    const descontoPerc =
      valorEst > 0 && totalHomologadoCompra > 0 && valorEst >= totalHomologadoCompra
        ? Number((((valorEst - totalHomologadoCompra) / valorEst) * 100).toFixed(2))
        : 0;

    samplesByKey.set(`compra:${comp.numeroControlePNCP}`, {
      numeroControlePNCP: comp.numeroControlePNCP,
      objeto: comp.objeto,
      vencedorNome: topWinnerInCompra?.nome || "Vencedor PNCP",
      vencedorCnpj: topWinnerInCompra?.cnpj || "",
      valorEstimado: valorEst,
      valorHomologado: Number(totalHomologadoCompra.toFixed(2)),
      descontoPerc,
      data: comp.data,
      similarObjeto: isSimilarObjectText(targetTokens, comp.objeto),
    });
  }

  const samples = Array.from(samplesByKey.values()).sort((a, b) =>
    (b.data || "").localeCompare(a.data || "")
  );
  const sampleSize = samples.length;

  const discounts = samples
    .map((s) => s.descontoPerc)
    .filter((d) => Number.isFinite(d) && d > 0)
    .sort((a, b) => a - b);

  const avgDiscountPerc =
    discounts.length > 0
      ? Number((discounts.reduce((acc, d) => acc + d, 0) / discounts.length).toFixed(2))
      : 0;

  const medianDiscountPerc =
    discounts.length === 0
      ? 0
      : discounts.length % 2 === 1
        ? discounts[(discounts.length - 1) / 2]
        : Number(
            (
              (discounts[discounts.length / 2 - 1] + discounts[discounts.length / 2]) /
              2
            ).toFixed(2)
          );

  const similarDiscounts = samples
    .filter((s) => s.similarObjeto && s.descontoPerc > 0)
    .map((s) => s.descontoPerc);
  const similarObjectSampleSize = samples.filter((s) => s.similarObjeto).length;
  const similarObjectAvgDiscountPerc =
    similarDiscounts.length > 0
      ? Number(
          (
            similarDiscounts.reduce((acc, d) => acc + d, 0) / similarDiscounts.length
          ).toFixed(2)
        )
      : 0;

  const winnersMap = new Map<
    string,
    { nome: string; cnpj: string; wins: number; totalHomologado: number; discounts: number[] }
  >();
  for (const s of samples) {
    const wKey = (s.vencedorCnpj || s.vencedorNome).toUpperCase().trim();
    if (!wKey) continue;
    const cur = winnersMap.get(wKey) || {
      nome: s.vencedorNome,
      cnpj: s.vencedorCnpj,
      wins: 0,
      totalHomologado: 0,
      discounts: [],
    };
    cur.wins += 1;
    cur.totalHomologado += s.valorHomologado;
    if (s.descontoPerc > 0) cur.discounts.push(s.descontoPerc);
    winnersMap.set(wKey, cur);
  }

  const topWinners: OrganIntelTopWinner[] = Array.from(winnersMap.values())
    .sort((a, b) => b.wins - a.wins || b.totalHomologado - a.totalHomologado)
    .slice(0, 5)
    .map((w) => ({
      nome: w.nome,
      cnpj: w.cnpj,
      wins: w.wins,
      totalHomologado: Number(w.totalHomologado.toFixed(2)),
      avgDiscountPerc:
        w.discounts.length > 0
          ? Number(
              (w.discounts.reduce((acc, d) => acc + d, 0) / w.discounts.length).toFixed(2)
            )
          : 0,
    }));

  return {
    orgao: params.orgaoNome || "",
    cnpjOrgao: String(params.cnpjOrgao || "").replace(/\D/g, ""),
    uasg: String(params.uasg || "").replace(/\D/g, ""),
    sampleSize,
    smallSampleWarning: sampleSize < 5,
    avgDiscountPerc,
    medianDiscountPerc,
    similarObjectSampleSize,
    similarObjectAvgDiscountPerc,
    topWinners,
    recentSamples: samples.slice(0, 6),
    consultedAt: new Date().toISOString(),
  };
}

export interface UasgDirectoryItem {
  codigo: string;
  codigoSemZeros: string;
  nome: string;
  orgaoNome: string;
  cnpj: string;
  municipio: string;
  uf: string;
  ativo: boolean;
  fonte: "siasg" | "radar" | "local";
}

export function normalizeUasgCode(raw: string): {
  digits: string;
  stripped: string;
  padded6: string;
} {
  const digits = String(raw || "").replace(/\D/g, "").trim();
  const stripped = digits.replace(/^0+/, "") || (digits ? "0" : "");
  const padded6 = digits && digits.length < 6 ? digits.padStart(6, "0") : digits;
  return { digits, stripped, padded6 };
}

export function matchesUasgNormalized(a?: string, b?: string): boolean {
  const na = normalizeUasgCode(a || "");
  const nb = normalizeUasgCode(b || "");
  if (!na.digits || !nb.digits) return false;
  return na.digits === nb.digits || (Boolean(na.stripped) && na.stripped === nb.stripped);
}

const uasgSightingsCache = new Map<string, { item: UasgDirectoryItem; expiresAt: number }>();
const MAX_UASG_SIGHTINGS_CACHE = 1500;

function normalizeFold(s: string): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export async function rememberUasgSightings(
  units: Array<{
    codigo: string;
    nome?: string;
    orgaoNome?: string;
    cnpj?: string;
    uf?: string;
    municipio?: string;
    ativo?: boolean;
    fonte?: "siasg" | "radar" | "local";
  }>,
  supabaseClient?: SupabaseClient,
  empresaId?: string
): Promise<void> {
  if (!Array.isArray(units) || units.length === 0) return;

  const now = Date.now();
  const dbRows: Array<Record<string, unknown>> = [];
  const safeEmpresa = empresaId || "00000000-0000-0000-0000-000000000001";
  const seenBatch = new Set<string>();

  for (const u of units) {
    const { digits, stripped } = normalizeUasgCode(u.codigo);
    if (!digits) continue;
    const dedupKey = `${safeEmpresa}:${digits}`;
    if (seenBatch.has(dedupKey)) continue;
    seenBatch.add(dedupKey);

    const existing = uasgSightingsCache.get(dedupKey)?.item;
    const item: UasgDirectoryItem = {
      codigo: digits,
      codigoSemZeros: stripped,
      nome: String(u.nome || existing?.nome || "Unidade Compradora").trim(),
      orgaoNome: String(u.orgaoNome || existing?.orgaoNome || "").trim(),
      cnpj: String(u.cnpj || existing?.cnpj || "").replace(/\D/g, ""),
      uf: String(u.uf || existing?.uf || "").toUpperCase().trim(),
      municipio: String(u.municipio || existing?.municipio || "").trim(),
      ativo: u.ativo ?? existing?.ativo ?? true,
      fonte: u.fonte === "siasg" || existing?.fonte === "siasg" ? "siasg" : u.fonte || "radar",
    };

    if (uasgSightingsCache.size >= MAX_UASG_SIGHTINGS_CACHE) {
      const firstKey = uasgSightingsCache.keys().next().value;
      if (firstKey) uasgSightingsCache.delete(firstKey);
    }
    uasgSightingsCache.set(dedupKey, { item, expiresAt: now + UASG_CACHE_TTL_MS });

    dbRows.push({
      id: `${safeEmpresa}-${digits}`,
      empresa_id: safeEmpresa,
      codigo_unidade: digits,
      codigo_sem_zeros: stripped,
      nome_unidade: item.nome,
      orgao_nome: item.orgaoNome,
      cnpj_orgao: item.cnpj,
      uf: item.uf,
      municipio: item.municipio,
      ativo: item.ativo,
      fonte: item.fonte,
      consultado_em: new Date(now).toISOString(),
      atualizado_em: new Date(now).toISOString(),
    });
  }

  if (supabaseClient && dbRows.length > 0) {
    try {
      await supabaseClient
        .from("unidades_compradoras")
        .upsert(dbRows.slice(0, 40), { onConflict: "empresa_id,codigo_unidade" });
    } catch {
      // Best-effort cache persistence; ignore if table not yet migrated
    }
  }
}

export async function searchLocalUasgSightings(params: {
  q?: string;
  uf?: string;
  municipio?: string;
  cnpj?: string;
  supabaseClient?: SupabaseClient;
  empresaId?: string;
}): Promise<UasgDirectoryItem[]> {
  const qRaw = String(params.q || "").trim();
  const qNorm = normalizeFold(qRaw);
  const qDigits = qRaw.replace(/\D/g, "");
  const qStripped = qDigits.replace(/^0+/, "");
  const ufNorm = String(params.uf || "").toUpperCase().trim();
  const munNorm = normalizeFold(params.municipio || "");
  const cnpjDigits = String(params.cnpj || "").replace(/\D/g, "");
  const safeEmpresa = params.empresaId || "00000000-0000-0000-0000-000000000001";

  const now = Date.now();
  const candidates = new Map<string, UasgDirectoryItem>();

  for (const [key, entry] of uasgSightingsCache.entries()) {
    if (entry.expiresAt <= now) {
      uasgSightingsCache.delete(key);
      continue;
    }
    if (!key.startsWith(`${safeEmpresa}:`)) continue;
    candidates.set(entry.item.codigoSemZeros || entry.item.codigo, entry.item);
  }

  if (params.supabaseClient) {
    try {
      let query = params.supabaseClient
        .from("unidades_compradoras")
        .select("codigo_unidade, codigo_sem_zeros, nome_unidade, orgao_nome, cnpj_orgao, uf, municipio, ativo, fonte")
        .eq("empresa_id", safeEmpresa)
        .limit(80);
      if (ufNorm && ufNorm !== "TODOS") {
        query = query.eq("uf", ufNorm);
      }
      if (cnpjDigits.length === 14) {
        query = query.eq("cnpj_orgao", cnpjDigits);
      }
      const { data } = await query;
      if (Array.isArray(data)) {
        for (const r of data as Array<Record<string, unknown>>) {
          const { digits, stripped } = normalizeUasgCode(String(r.codigo_unidade || ""));
          if (!digits) continue;
          candidates.set(stripped || digits, {
            codigo: digits,
            codigoSemZeros: String(r.codigo_sem_zeros || stripped),
            nome: String(r.nome_unidade || "Unidade Compradora"),
            orgaoNome: String(r.orgao_nome || ""),
            cnpj: String(r.cnpj_orgao || ""),
            uf: String(r.uf || "").toUpperCase(),
            municipio: String(r.municipio || ""),
            ativo: r.ativo !== false,
            fonte: r.fonte === "siasg" ? "siasg" : "local",
          });
        }
      }
    } catch {
      // Ignore missing table
    }
  }

  return Array.from(candidates.values())
    .filter((item) => {
      if (ufNorm && ufNorm !== "TODOS" && item.uf && item.uf !== ufNorm) return false;
      if (munNorm && !normalizeFold(item.municipio).includes(munNorm)) return false;
      if (cnpjDigits.length === 14 && item.cnpj !== cnpjDigits) return false;
      if (!qNorm && !qDigits) return true;
      if (qDigits && qDigits.length >= 2) {
        if (
          item.codigo.includes(qDigits) ||
          (qStripped && item.codigoSemZeros.includes(qStripped)) ||
          item.cnpj.includes(qDigits)
        ) {
          return true;
        }
      }
      const hay = normalizeFold(
        `${item.codigo} ${item.nome} ${item.orgaoNome} ${item.municipio} ${item.uf}`
      );
      return hay.includes(qNorm);
    })
    .slice(0, 25);
}

export function mergeAndRankUasgResults(
  siasgRows: UasgDirectoryItem[],
  localRows: UasgDirectoryItem[],
  q: string,
  municipio?: string
): UasgDirectoryItem[] {
  const munNorm = normalizeFold(municipio || "");
  const qNorm = normalizeFold(q);
  const { digits, stripped } = normalizeUasgCode(q);
  const byKey = new Map<string, UasgDirectoryItem>();

  for (const row of [...siasgRows, ...localRows]) {
    if (munNorm && row.municipio && !normalizeFold(row.municipio).includes(munNorm)) {
      continue;
    }
    const key = row.codigoSemZeros || normalizeUasgCode(row.codigo).stripped || row.codigo;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, row);
    } else if (prev.fonte !== "siasg" && row.fonte === "siasg") {
      byKey.set(key, row);
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => {
      const aExact =
        (digits && (a.codigo === digits || (stripped && a.codigoSemZeros === stripped))) ? 1 : 0;
      const bExact =
        (digits && (b.codigo === digits || (stripped && b.codigoSemZeros === stripped))) ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aStarts = normalizeFold(a.nome).startsWith(qNorm) || normalizeFold(a.orgaoNome).startsWith(qNorm) ? 1 : 0;
      const bStarts = normalizeFold(b.nome).startsWith(qNorm) || normalizeFold(b.orgaoNome).startsWith(qNorm) ? 1 : 0;
      if (aStarts !== bStarts) return bStarts - aStarts;
      if (a.fonte !== b.fonte) return a.fonte === "siasg" ? -1 : 1;
      return a.nome.localeCompare(b.nome);
    })
    .slice(0, 20);
}
