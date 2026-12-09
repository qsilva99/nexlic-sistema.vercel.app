import { detectarPortalProposta, getPortalFeeConfig } from "../data/seed";
import { diffLocalDays, todayLocalISO } from "./dates";
import { newId } from "./ids";
import type { PriceBankDataset } from "./priceBank";
import { expandSingleTermSynonyms, normalizeRadarText } from "./radarCompatibility";
import { getSupabaseClient } from "./supabaseClient";
import {
  calculateTaxBreakdownAndNetMargin,
  resolveEffectiveTaxConfig,
} from "./taxEngine";
import {
  buildAiLearnedPreferences,
  computeLearnedScoreAdjustment,
  readRadarTriageFeedback,
} from "./aiTriageLearning";
import type {
  ActiveRole,
  AiLearnedPreferences,
  CatalogProduct,
  CompanyProfile,
  CompanyTaxConfig,
  ComplianceDoc,
  GlobalParams,
  InventoryItem,
  PortalFee,
  RadarAdherenceScore,
  RadarKeyword,
  RadarOpportunity,
  Supplier,
} from "../types";

export interface RadarAdherenceContext {
  activeRole?: ActiveRole;
  company?: Partial<CompanyProfile> | null;
  globalParams?: Partial<GlobalParams> | null;
  taxConfig?: CompanyTaxConfig;
  catalogProducts?: CatalogProduct[];
  inventory?: InventoryItem[];
  suppliers?: Supplier[];
  activeKeywords?: RadarKeyword[];
  expandSynonyms?: boolean;
  complianceDocs?: ComplianceDoc[];
  priceBankDataset?: PriceBankDataset | null;
  portalFees?: PortalFee[];
  referenceDate?: string;
  learnedPreferences?: AiLearnedPreferences | null;
}

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";

function cacheStorageKey(empresaId: string): string {
  return `nexlic_radar_adherence_cache_${empresaId || DEFAULT_EMPRESA_ID}`;
}

export function getOpportunityKey(op: RadarOpportunity): string {
  return String(op.numeroControlePNCP || op.id || "")
    .trim()
    .toUpperCase();
}

function stableFnv1aHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function buildAdherenceCacheHash(ctx: RadarAdherenceContext): string {
  const taxCfg =
    ctx.taxConfig || resolveEffectiveTaxConfig(ctx.company, ctx.globalParams);
  const catalogSig = (ctx.catalogProducts || []).map((c) => ({
    id: c.id,
    n: c.nome,
    d: c.descricaoTecnica?.slice(0, 80),
    k: c.palavrasChave,
    cm: c.catmat,
    cs: c.catser,
    ncm: c.ncm,
    custo: c.custoAquisicaoReferencia,
    venda: c.precoVendaSugerido,
    st: c.status,
    at: c.atualizadoEm,
  }));
  const invSig = (ctx.inventory || []).map((i) => ({
    id: i.id,
    s: i.sku,
    n: i.nome,
    q: i.quantidadeAtual,
    c: i.custoMedioUnitario,
  }));
  const pbSig = (ctx.priceBankDataset?.records || []).slice(0, 80).map((r) => ({
    id: r.id,
    p: r.productId,
    v: r.precoUnitario,
    t: r.sourceType,
    d: r.dataColeta,
  }));
  const docsSig = (ctx.complianceDocs || []).map((d) => ({
    id: d.id,
    n: d.nome,
    v: d.validade,
    o: d.obrigatorioFixo,
  }));
  const taxSig = {
    regime: taxCfg.regime,
    anexo: taxCfg.simplesAnexo,
    faixa: taxCfg.simplesFaixa,
    uf: taxCfg.ufOrigem,
    simplesRate: taxCfg.tabelaAliquotas.simplesNacional[taxCfg.simplesAnexo]?.[taxCfg.simplesFaixa],
    lp: taxCfg.tabelaAliquotas.lucroPresumido,
    lr: taxCfg.tabelaAliquotas.lucroReal,
    iss: taxCfg.tabelaAliquotas.issPadraoPerc,
    com: taxCfg.tabelaAliquotas.comissaoPadraoPerc,
    at: taxCfg.atualizadoEm || "",
  };
  const kwSig = (ctx.activeKeywords || [])
    .filter((k) => k.ativo)
    .map((k) => k.termo);

  return stableFnv1aHash(
    JSON.stringify({
      catalogSig,
      invSig,
      pbSig,
      docsSig,
      taxSig,
      kwSig,
      expandSynonyms: Boolean(ctx.expandSynonyms),
      learnedAt: ctx.learnedPreferences?.updatedAt || "",
      learnedDecisions: ctx.learnedPreferences?.totalDecisions || 0,
      today: ctx.referenceDate || todayLocalISO(),
    })
  );
}

function tokenize(raw?: string): string[] {
  return normalizeRadarText(raw)
    .split(/[\s/-]+/)
    .filter((tok) => tok.length >= 4);
}

function findMatchingCatalogCandidates(
  op: RadarOpportunity,
  catalogProducts: CatalogProduct[]
): Array<{ product: CatalogProduct; matchScore: number }> {
  const hay = normalizeRadarText(
    `${op.objeto} ${op.informacaoComplementar || ""} ${op.categoria}`
  );
  if (!hay) return [];

  const scored: Array<{ product: CatalogProduct; matchScore: number }> = [];
  for (const prod of catalogProducts) {
    if (prod.status === "Descontinuado") continue;
    const nameNorm = normalizeRadarText(prod.nome);
    const catmat = normalizeRadarText(prod.catmat);
    const catser = normalizeRadarText(prod.catser);
    const ncm = normalizeRadarText(prod.ncm);
    const kwHits = (prod.palavrasChave || []).filter((k) => {
      const kn = normalizeRadarText(k);
      return kn.length >= 3 && hay.includes(kn);
    });
    const tokens = tokenize(`${prod.nome} ${prod.descricaoTecnica || ""}`);
    const uniqueTokens = Array.from(new Set(tokens));
    const tokenHits = uniqueTokens.filter((t) => hay.includes(t));

    let matchScore = 0;
    if (nameNorm.length >= 5 && hay.includes(nameNorm)) matchScore += 3;
    if (catmat.length >= 4 && hay.includes(catmat)) matchScore += 3;
    if (catser.length >= 4 && hay.includes(catser)) matchScore += 3;
    if (ncm.length >= 4 && hay.includes(ncm)) matchScore += 2;
    matchScore += kwHits.length * 1.5;
    matchScore += Math.min(4, tokenHits.length) * 0.9;

    if (matchScore >= 1.8) {
      scored.push({ product: prod, matchScore });
    }
  }

  scored.sort((a, b) => b.matchScore - a.matchScore);
  return scored;
}

function estimateOpportunityNetMargin(
  op: RadarOpportunity,
  ctx: RadarAdherenceContext,
  matchedCatalog: Array<{ product: CatalogProduct; matchScore: number }>,
  taxConfig: CompanyTaxConfig
): { estimatedNetMarginPerc: number | null; note: string } {
  const hay = normalizeRadarText(`${op.objeto} ${op.informacaoComplementar || ""}`);
  const isService =
    /(servico|manutencao|locacao|limpeza|vigilancia|consultoria|treinamento|suporte)/.test(hay) &&
    !/(aquisicao|compra|fornecimento de material|equipamento)/.test(hay);

  let costRef = 0;
  let saleRef = 0;

  if (matchedCatalog.length > 0) {
    const top = matchedCatalog[0].product;
    costRef = Number(top.custoAquisicaoReferencia) || 0;
    saleRef = Number(top.precoVendaSugerido) || 0;
  }

  // Try PriceBank records if catalog lacks cost or sale reference
  const pb = ctx.priceBankDataset;
  if (pb && pb.records.length > 0 && (costRef <= 0 || saleRef <= 0)) {
    const opTokens = tokenize(op.objeto).slice(0, 6);
    const matchingPb = pb.records.filter((rec) => {
      const rName = normalizeRadarText(rec.productName);
      return opTokens.some((tok) => rName.includes(tok));
    });
    if (matchingPb.length > 0) {
      const costRecs = matchingPb.filter(
        (r) => r.sourceType === "cotado" || r.sourceType === "comprado"
      );
      const saleRecs = matchingPb.filter(
        (r) => r.sourceType === "homologado" || r.sourceType === "estimado" || r.sourceType === "contratado"
      );
      if (costRef <= 0 && costRecs.length > 0) {
        costRef =
          costRecs.reduce((acc, r) => acc + (Number(r.precoUnitario) || 0), 0) /
          costRecs.length;
      }
      if (saleRef <= 0 && saleRecs.length > 0) {
        saleRef =
          saleRecs.reduce((acc, r) => acc + (Number(r.precoUnitario) || 0), 0) /
          saleRecs.length;
      }
    }
  }

  // Fallback to Inventory/Supplier cost match
  if (costRef <= 0 && (ctx.inventory || []).length > 0) {
    for (const inv of ctx.inventory || []) {
      const tokens = tokenize(inv.nome);
      if (tokens.some((t) => hay.includes(t)) && inv.custoMedioUnitario > 0) {
        costRef = Number(inv.custoMedioUnitario);
        if (saleRef <= 0 && (inv.precoBaseVenda || 0) > 0) {
          saleRef = Number(inv.precoBaseVenda);
        }
        break;
      }
    }
  }

  if (costRef <= 0 && (ctx.suppliers || []).length > 0) {
    for (const sup of ctx.suppliers || []) {
      for (const prod of sup.produtos || []) {
        const tokens = tokenize(prod.nome);
        if (tokens.some((t) => hay.includes(t)) && prod.preco > 0) {
          costRef = Number(prod.preco);
          break;
        }
      }
      if (costRef > 0) break;
    }
  }

  if (costRef <= 0) {
    return {
      estimatedNetMarginPerc: null,
      note: "Sem histórico de custo no Catálogo/Banco de Preços para simular margem líquida.",
    };
  }

  const detectedPortal = detectarPortalProposta(op);
  const fee = getPortalFeeConfig(detectedPortal, ctx.portalFees || []);
  const targetMargin = Number(ctx.globalParams?.defaultMargem ?? 15);
  const fixedOps = Number(
    ctx.globalParams?.custoFixoPerc ?? ctx.company?.custoFixoPerc ?? 0
  );

  // When saleRef is not available, estimate net margin at a competitive reference price (cost * 1.32)
  const simulatedBid = saleRef > 0 ? saleRef : costRef * 1.32;
  const breakdown = calculateTaxBreakdownAndNetMargin({
    custoUnitario: costRef,
    qtd: 1,
    tipoOperacao: isService ? "servico" : "mercadoria",
    ufDestino: op.uf || taxConfig.ufOrigem,
    margemLiquidaAlvoPerc: targetMargin,
    despesaOperacionalPerc: fixedOps,
    portalFeeConfig: fee,
    lanceUnitario: simulatedBid,
    taxConfig,
  });

  const pct = Number(breakdown.margemLiquidaRealPerc.toFixed(1));
  if (ctx.activeRole === "tecnico") {
    return {
      estimatedNetMarginPerc: pct,
      note:
        pct >= 12
          ? "Viabilidade tributária estimada positiva para a UF."
          : pct > 0
            ? "Viabilidade tributária moderada para a UF."
            : "Atenção: operação com margem líquida negativa estimada.",
    };
  }

  return {
    estimatedNetMarginPerc: pct,
    note: `Margem líquida est. ${pct.toFixed(1)}% (${taxConfig.ufOrigem}→${op.uf || taxConfig.ufOrigem}, carga ${breakdown.cargaTributariaEfetivaPerc.toFixed(1)}%).`,
  };
}

export function scoreRadarOpportunityDeterministic(
  op: RadarOpportunity,
  ctx: RadarAdherenceContext,
  overrideCacheHash?: string
): RadarAdherenceScore {
  const taxConfig =
    ctx.taxConfig || resolveEffectiveTaxConfig(ctx.company, ctx.globalParams);
  const refDate = ctx.referenceDate || todayLocalISO();
  const cacheHash = overrideCacheHash || buildAdherenceCacheHash(ctx);
  const motivos: string[] = [];

  // 1) Catálogo / Estoque / Fornecedores / Keywords (0..35)
  const catalogMatches = findMatchingCatalogCandidates(op, ctx.catalogProducts || []);
  const hay = normalizeRadarText(
    `${op.objeto} ${op.informacaoComplementar || ""} ${op.categoria}`
  );
  const invHits = (ctx.inventory || []).filter((i) =>
    tokenize(i.nome).some((t) => hay.includes(t))
  );
  const supHits = (ctx.suppliers || []).filter((s) =>
    (s.produtos || []).some((p) => tokenize(p.nome).some((t) => hay.includes(t)))
  );
  const kwHits = (ctx.activeKeywords || []).filter((k) => {
    if (!k.ativo) return false;
    const kn = normalizeRadarText(k.termo);
    if (!kn) return false;
    if (hay.includes(kn)) return true;
    if (ctx.expandSynonyms) {
      return expandSingleTermSynonyms(k.termo).some((syn) => hay.includes(syn));
    }
    return false;
  });

  let catalogCoverageScore = 0;
  catalogCoverageScore += Math.min(22, catalogMatches.length * 11);
  catalogCoverageScore += Math.min(8, invHits.length * 4);
  catalogCoverageScore += Math.min(5, supHits.length * 2.5 + kwHits.length * 2.5);
  catalogCoverageScore = Math.min(35, Math.round(catalogCoverageScore));

  const matchedItemLabels = [
    ...catalogMatches.slice(0, 3).map((m) => m.product.nome),
    ...invHits.slice(0, 2).map((i) => i.nome),
  ];

  if (matchedItemLabels.length > 0) {
    motivos.push(`Catálogo/Estoque: ${matchedItemLabels.slice(0, 2).join(", ")}`);
  } else {
    motivos.push("Catálogo: nenhum item direto encontrado");
  }

  // 2) Margem Líquida Estimada (0..30)
  const marginEval = estimateOpportunityNetMargin(op, ctx, catalogMatches, taxConfig);
  let netMarginScore = 8;
  if (marginEval.estimatedNetMarginPerc !== null) {
    const m = marginEval.estimatedNetMarginPerc;
    if (m >= 18) netMarginScore = 30;
    else if (m >= 12) netMarginScore = 25;
    else if (m >= 6) netMarginScore = 18;
    else if (m > 0) netMarginScore = 10;
    else netMarginScore = 0;
  }
  motivos.push(marginEval.note);

  // 3) Certidões & Documentação de Habilitação (0..20)
  const docs = ctx.complianceDocs || [];
  const missingOrExpiredDocs: string[] = [];
  let complianceDocsScore = 10;
  if (docs.length > 0) {
    let penalty = 0;
    for (const d of docs) {
      const daysLeft = diffLocalDays(d.validade, refDate);
      const isInvalid = daysLeft === null || daysLeft < 0 || !d.arquivoNome;
      if (isInvalid) {
        missingOrExpiredDocs.push(
          daysLeft !== null && daysLeft < 0
            ? `${d.nome} (vencida)`
            : `${d.nome} (pendente)`
        );
        penalty += d.obrigatorioFixo ? 6 : 2;
      }
    }
    complianceDocsScore = Math.max(0, Math.min(20, 20 - penalty));
  }
  if (missingOrExpiredDocs.length === 0 && docs.length > 0) {
    motivos.push("Certidões: 100% válidas para habilitação");
  } else if (missingOrExpiredDocs.length > 0) {
    motivos.push(
      `Documentação: ${missingOrExpiredDocs.length} pendência(s) (${missingOrExpiredDocs[0]})`
    );
  } else {
    motivos.push("Documentação: certidões ainda não cadastradas");
  }

  // 4) Prazo até encerramento (0..15)
  const daysUntilSession = op.dataEncerramento
    ? diffLocalDays(op.dataEncerramento.slice(0, 10), refDate)
    : null;
  let deadlineScore = 8;
  if (daysUntilSession !== null) {
    if (daysUntilSession < 0) deadlineScore = 0;
    else if (daysUntilSession <= 1) deadlineScore = 5;
    else if (daysUntilSession <= 4) deadlineScore = 11;
    else if (daysUntilSession <= 20) deadlineScore = 15;
    else deadlineScore = 12;
  }

  if (daysUntilSession === null) {
    motivos.push("Prazo de sessão não informado no PNCP");
  } else if (daysUntilSession < 0) {
    motivos.push("Prazo encerrado");
  } else {
    motivos.push(`Prazo: ${daysUntilSession} dia(s) até encerramento`);
  }

  const learnedPrefs =
    ctx.learnedPreferences !== undefined
      ? ctx.learnedPreferences
      : buildAiLearnedPreferences(readRadarTriageFeedback(DEFAULT_EMPRESA_ID));
  const learnedAdj = computeLearnedScoreAdjustment({
    text: `${op.objeto} ${op.informacaoComplementar || ""} ${op.categoria || ""}`,
    uf: op.uf,
    learned: learnedPrefs,
  });
  if (learnedAdj.reasonSummary) {
    motivos.push(learnedAdj.reasonSummary);
  }

  const totalScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        catalogCoverageScore +
          netMarginScore +
          complianceDocsScore +
          deadlineScore +
          learnedAdj.delta
      )
    )
  );

  return {
    opportunityKey: getOpportunityKey(op),
    score: totalScore,
    cacheHash,
    calculadoEm: new Date().toISOString(),
    breakdown: {
      catalogCoverageScore,
      catalogMatchedItems: matchedItemLabels,
      usedAiCatalogMatch: false,
      netMarginScore,
      estimatedNetMarginPerc: marginEval.estimatedNetMarginPerc,
      complianceDocsScore,
      missingOrExpiredDocs,
      deadlineScore,
      daysUntilSession,
      motivos,
    },
  };
}

export async function runWithConcurrencyLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const safeLimit = Math.max(1, Math.min(limit, items.length || 1));
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: safeLimit }, () => next()));
  return results;
}

export function readRadarAdherenceCache(
  empresaId = DEFAULT_EMPRESA_ID
): Record<string, RadarAdherenceScore> {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(cacheStorageKey(empresaId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, RadarAdherenceScore>)
      : {};
  } catch {
    return {};
  }
}

export function writeRadarAdherenceCache(
  empresaId: string = DEFAULT_EMPRESA_ID,
  map: Record<string, RadarAdherenceScore>
): void {
  try {
    if (typeof localStorage === "undefined") return;
    const entries = Object.entries(map).slice(-300);
    localStorage.setItem(cacheStorageKey(empresaId), JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // non-fatal
  }
}

async function persistScoresInSupabase(
  empresaId: string,
  scores: RadarAdherenceScore[]
): Promise<void> {
  const client = getSupabaseClient();
  if (!client || scores.length === 0) return;
  try {
    const rows = scores.map((s) => ({
      id: newId("rfit"),
      empresa_id: empresaId || DEFAULT_EMPRESA_ID,
      oportunidade_key: s.opportunityKey,
      cache_hash: s.cacheHash,
      score: s.score,
      breakdown: s.breakdown,
      calculado_em: s.calculadoEm,
    }));
    await client
      .from("radar_score_cache")
      .upsert(rows, { onConflict: "empresa_id,oportunidade_key" });
  } catch {
    // non-fatal
  }
}

export type RadarApiFetch = (
  input: string,
  init?: RequestInit & { skipForceLogoutOn401?: boolean }
) => Promise<Response>;

export interface EvaluateRadarBatchOptions {
  opportunities: RadarOpportunity[];
  ctx: RadarAdherenceContext;
  empresaId?: string;
  apiFetch?: RadarApiFetch;
  concurrency?: number;
  maxAiEvaluations?: number;
  signal?: AbortSignal;
  onBatchUpdate?: (scores: Record<string, RadarAdherenceScore>) => void;
}

export async function evaluateRadarOpportunitiesBatched(
  options: EvaluateRadarBatchOptions
): Promise<Record<string, RadarAdherenceScore>> {
  const {
    opportunities,
    ctx,
    empresaId = DEFAULT_EMPRESA_ID,
    apiFetch,
    concurrency = 2,
    maxAiEvaluations = 8,
    signal,
    onBatchUpdate,
  } = options;

  const currentHash = buildAdherenceCacheHash(ctx);
  const cachedAll = readRadarAdherenceCache(empresaId);
  const nextMap: Record<string, RadarAdherenceScore> = {};
  const dirtyToPersist: RadarAdherenceScore[] = [];

  for (const op of opportunities) {
    const key = getOpportunityKey(op);
    if (!key) continue;
    const hit = cachedAll[key];
    if (hit && hit.cacheHash === currentHash) {
      nextMap[key] = hit;
    } else {
      const computed = scoreRadarOpportunityDeterministic(op, ctx, currentHash);
      nextMap[key] = computed;
      dirtyToPersist.push(computed);
    }
  }

  writeRadarAdherenceCache(empresaId, { ...cachedAll, ...nextMap });
  onBatchUpdate?.({ ...nextMap });

  if (dirtyToPersist.length > 0) {
    void persistScoresInSupabase(empresaId, dirtyToPersist);
  }

  const catalog = (ctx.catalogProducts || []).filter((p) => p.status !== "Descontinuado");
  if (!apiFetch || catalog.length === 0 || signal?.aborted) {
    return nextMap;
  }

  // Enrich with AI catalog-match in background without blocking UI, capped at concurrency <= 2
  const aiCandidatesOps = opportunities
    .filter((op) => {
      const key = getOpportunityKey(op);
      const current = nextMap[key];
      return (
        key &&
        current &&
        !current.breakdown.usedAiCatalogMatch &&
        (current.breakdown.daysUntilSession === null || current.breakdown.daysUntilSession >= 0)
      );
    })
    .slice(0, maxAiEvaluations);

  if (aiCandidatesOps.length === 0) {
    return nextMap;
  }

  const candidatePayload = catalog.slice(0, 15).map((p) => ({
    id: p.id,
    codigoInterno: p.codigoInterno,
    nome: p.nome,
    descricaoTecnica: p.descricaoTecnica,
    marca: p.marca,
    modelo: p.modelo,
    unidade: p.unidade,
    ncm: p.ncm,
    catmat: p.catmat,
    catser: p.catser,
  }));

  const safeConcurrency = Math.min(2, Math.max(1, concurrency));
  const aiUpdatedScores: RadarAdherenceScore[] = [];

  await runWithConcurrencyLimit(aiCandidatesOps, safeConcurrency, async (op) => {
    if (signal?.aborted) return;
    const key = getOpportunityKey(op);
    try {
      const res = await apiFetch("/api/ai/catalog-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editalItemDescription: `${op.objeto}${op.informacaoComplementar ? ` | ${op.informacaoComplementar}` : ""}`,
          candidates: candidatePayload,
        }),
        skipForceLogoutOn401: true,
        signal,
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        analises?: Array<{
          productId: string;
          veredito: "Equivalente Técnico" | "Compatível com Ressalvas" | "Incompatível";
          justificativa?: string;
        }>;
      };
      const analises = Array.isArray(json.analises) ? json.analises : [];
      const equivs = analises.filter((a) => a.veredito === "Equivalente Técnico");
      const compat = analises.filter((a) => a.veredito === "Compatível com Ressalvas");

      const current = nextMap[key];
      if (!current) return;

      let aiCatalogBonus = current.breakdown.catalogCoverageScore;
      if (equivs.length > 0) {
        aiCatalogBonus = Math.min(35, Math.max(aiCatalogBonus, 28 + Math.min(7, equivs.length * 3)));
      } else if (compat.length > 0) {
        aiCatalogBonus = Math.min(35, Math.max(aiCatalogBonus, 20 + Math.min(6, compat.length * 2)));
      }

      const matchedNames = [...equivs, ...compat]
        .map((a) => catalog.find((c) => c.id === a.productId)?.nome)
        .filter((n): n is string => Boolean(n));

      const mergedNames = Array.from(
        new Set([...matchedNames, ...current.breakdown.catalogMatchedItems])
      ).slice(0, 4);

      const newMotivos = current.breakdown.motivos.filter(
        (m) => !m.startsWith("Catálogo:") && !m.startsWith("IA Catálogo:")
      );
      if (equivs.length > 0) {
        newMotivos.unshift(
          `IA Catálogo: ${equivs.length} item(ns) equivalente(s) técnico(s) (${matchedNames[0] || "confirmado"})`
        );
      } else if (compat.length > 0) {
        newMotivos.unshift(
          `IA Catálogo: ${compat.length} compatível(is) com ressalvas`
        );
      }

      const newTotal = Math.max(
        0,
        Math.min(
          100,
          Math.round(
            aiCatalogBonus +
              current.breakdown.netMarginScore +
              current.breakdown.complianceDocsScore +
              current.breakdown.deadlineScore
          )
        )
      );

      const updated: RadarAdherenceScore = {
        ...current,
        score: newTotal,
        calculadoEm: new Date().toISOString(),
        breakdown: {
          ...current.breakdown,
          catalogCoverageScore: aiCatalogBonus,
          catalogMatchedItems: mergedNames,
          usedAiCatalogMatch: true,
          motivos: newMotivos,
        },
      };

      nextMap[key] = updated;
      aiUpdatedScores.push(updated);
      writeRadarAdherenceCache(empresaId, { ...readRadarAdherenceCache(empresaId), [key]: updated });
      onBatchUpdate?.({ ...nextMap });
    } catch {
      // Silencioso: mantém o score determinístico calculado localmente
    }
  });

  if (aiUpdatedScores.length > 0) {
    void persistScoresInSupabase(empresaId, aiUpdatedScores);
  }

  return nextMap;
}
