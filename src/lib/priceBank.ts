import * as XLSX from "xlsx";
import { todayLocalISO, toLocalISO } from "./dates";
import type {
  ActiveRole,
  ArpContract,
  FinancialRecord,
  HomologatedAta,
  InventoryItem,
  OfferAnalysisRecord,
  PncpHomologatedRecord,
  PriceBankAuditEntry,
  PriceBankProduct,
  PriceBankRecord,
  PriceBankState,
  PriceSourceType,
  RadarOpportunity,
  Supplier,
  Tender,
} from "../types";

export const PRICE_BANK_STORAGE_KEY = "nexlic_price_bank_state_v1";

export const PRICE_SOURCE_LABELS: Record<PriceSourceType, string> = {
  cotado: "Cotado (Fornecedores)",
  estimado: "Estimado (Editais)",
  homologado: "Homologado (PNCP / Atas)",
  comprado: "Comprado (NFs / Estoque)",
  contratado: "Contratado (ARPs / Ganhos)",
};

export const PRICE_SOURCE_BADGE_CLASS: Record<PriceSourceType, string> = {
  cotado: "bg-sky-50 text-sky-800 border-sky-200",
  estimado: "bg-amber-50 text-amber-800 border-amber-200",
  homologado: "bg-emerald-50 text-emerald-800 border-emerald-200",
  comprado: "bg-indigo-50 text-indigo-800 border-indigo-200",
  contratado: "bg-teal-50 text-teal-800 border-teal-200",
};

export function createEmptyPriceBankState(): PriceBankState {
  return {
    customRecords: [],
    productOverrides: {},
    validatedProductIds: [],
    auditTrail: [],
  };
}

export function loadPriceBankStateLocal(): PriceBankState {
  try {
    const raw = localStorage.getItem(PRICE_BANK_STORAGE_KEY);
    if (!raw) return createEmptyPriceBankState();
    const parsed = JSON.parse(raw) as Partial<PriceBankState>;
    return {
      customRecords: Array.isArray(parsed.customRecords) ? parsed.customRecords : [],
      productOverrides:
        parsed.productOverrides && typeof parsed.productOverrides === "object"
          ? parsed.productOverrides
          : {},
      validatedProductIds: Array.isArray(parsed.validatedProductIds)
        ? parsed.validatedProductIds
        : [],
      auditTrail: Array.isArray(parsed.auditTrail) ? parsed.auditTrail : [],
    };
  } catch {
    return createEmptyPriceBankState();
  }
}

export function persistPriceBankStateLocal(state: PriceBankState): void {
  try {
    localStorage.setItem(PRICE_BANK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function normalizePriceText(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizePriceText(raw: string): string[] {
  return normalizePriceText(raw)
    .split(" ")
    .filter((w) => w.length >= 3);
}

function jaccardSimilarity(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let inter = 0;
  for (const tk of setA) {
    if (setB.has(tk)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function stableProductSlug(input: string): string {
  const norm = normalizePriceText(input).slice(0, 64).replace(/\s+/g, "-");
  let hash = 0;
  for (let i = 0; i < norm.length; i++) {
    hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
  }
  return `pb-prod-${norm.slice(0, 24) || "item"}-${hash.toString(36)}`;
}

function safeDateYmd(raw?: string | null): string {
  if (raw) {
    const parsed = toLocalISO(raw);
    if (parsed) return parsed;
  }
  return todayLocalISO();
}

export interface PriceBankSourceStats {
  sourceType: PriceSourceType;
  label: string;
  count: number;
  outlierCount: number;
  min: number;
  max: number;
  mean: number;
  median: number;
  variationPerc: number;
}

export interface PriceBankTimePoint {
  date: string;
  avgPrice: number;
  minPrice: number;
  maxPrice: number;
  count: number;
  sourceType?: PriceSourceType;
}

export interface PriceBankBreakdownRow {
  label: string;
  count: number;
  avgPrice: number;
  minPrice: number;
  maxPrice: number;
}

export interface PriceBankStatsSummary {
  totalRecords: number;
  totalProducts: number;
  pendingValidationProducts: number;
  outliersCount: number;
  min: number;
  max: number;
  mean: number;
  median: number;
  variationPerc: number;
  bySource: Record<PriceSourceType, PriceBankSourceStats>;
  timeSeries: PriceBankTimePoint[];
  byUf: PriceBankBreakdownRow[];
  bySupplier: PriceBankBreakdownRow[];
  byOrgan: PriceBankBreakdownRow[];
}

export interface PriceBankDataset {
  products: PriceBankProduct[];
  records: PriceBankRecord[];
  stats: PriceBankStatsSummary;
  hiddenSourcesForRole: PriceSourceType[];
}

export interface BuildPriceBankInput {
  activeRole: ActiveRole;
  suppliers: Supplier[];
  tenders: Tender[];
  offerAnalyses?: OfferAnalysisRecord[];
  homologatedAtas?: HomologatedAta[];
  pncpHomologated?: PncpHomologatedRecord[];
  radarOpportunities?: RadarOpportunity[];
  financialRecords?: FinancialRecord[];
  inventory?: InventoryItem[];
  arpContracts?: ArpContract[];
  state?: PriceBankState;
}

function inferBrandAndModel(rawDesc: string, explicitBrandModel = ""): { brand: string; model: string } {
  const cleaned = String(explicitBrandModel || "").trim();
  if (cleaned) {
    const parts = cleaned.split(/[\s/|,-]+/).filter(Boolean);
    return {
      brand: parts[0] || "",
      model: parts.slice(1).join(" "),
    };
  }
  const marcaMatch = rawDesc.match(/(?:marca|fab\.?|fabricante)\s*[:\-]\s*([A-Za-z0-9À-ÿ\-]+)/i);
  const modeloMatch = rawDesc.match(/(?:modelo|mod\.?|ref\.?)\s*[:\-]\s*([A-Za-z0-9À-ÿ\-/]+)/i);
  return {
    brand: marcaMatch ? marcaMatch[1] : "",
    model: modeloMatch ? modeloMatch[1] : "",
  };
}

function calcMedian(sortedAsc: number[]): number {
  if (sortedAsc.length === 0) return 0;
  const mid = Math.floor(sortedAsc.length / 2);
  if (sortedAsc.length % 2 === 1) return sortedAsc[mid];
  return (sortedAsc[mid - 1] + sortedAsc[mid]) / 2;
}

function calcQuartile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = (sortedAsc.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo];
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * (idx - lo);
}

/**
 * Flags statistical outliers using IQR (Q1 - 1.5*IQR / Q3 + 1.5*IQR) or MAD fallback,
 * grouped by (productId + sourceType). Never auto-excludes records.
 */
export function flagPriceOutliers(records: PriceBankRecord[]): PriceBankRecord[] {
  const buckets = new Map<string, number[]>();
  for (const rec of records) {
    if (!(rec.precoUnitario > 0)) continue;
    const key = `${rec.productId}::${rec.sourceType}`;
    const list = buckets.get(key) || [];
    list.push(rec.precoUnitario);
    buckets.set(key, list);
  }

  const boundsByBucket = new Map<
    string,
    { low: number; high: number; median: number; active: boolean }
  >();

  for (const [key, values] of buckets.entries()) {
    if (values.length < 4) {
      boundsByBucket.set(key, { low: 0, high: Number.POSITIVE_INFINITY, median: values[0] || 0, active: false });
      continue;
    }
    const sorted = [...values].sort((a, b) => a - b);
    const q1 = calcQuartile(sorted, 0.25);
    const q3 = calcQuartile(sorted, 0.75);
    const iqr = q3 - q1;
    const median = calcMedian(sorted);
    if (iqr > 0) {
      boundsByBucket.set(key, {
        low: Math.max(0, q1 - 1.5 * iqr),
        high: q3 + 1.5 * iqr,
        median,
        active: true,
      });
    } else {
      // Fallback when most prices are identical: flag > 60% divergence from median
      boundsByBucket.set(key, {
        low: median * 0.4,
        high: median * 1.6,
        median,
        active: true,
      });
    }
  }

  return records.map((rec) => {
    if (!(rec.precoUnitario > 0)) return rec;
    const b = boundsByBucket.get(`${rec.productId}::${rec.sourceType}`);
    if (!b || !b.active) {
      return { ...rec, isOutlier: false, outlierReason: undefined };
    }
    if (rec.precoUnitario < b.low) {
      return {
        ...rec,
        isOutlier: true,
        outlierReason: `Abaixo da faixa esperada (IQR/Mediana R$ ${b.median.toFixed(2)})`,
      };
    }
    if (rec.precoUnitario > b.high) {
      return {
        ...rec,
        isOutlier: true,
        outlierReason: `Acima da faixa esperada (IQR/Mediana R$ ${b.median.toFixed(2)})`,
      };
    }
    return { ...rec, isOutlier: false, outlierReason: undefined };
  });
}

export function computeStatsForRecords(
  records: PriceBankRecord[],
  products: PriceBankProduct[] = []
): PriceBankStatsSummary {
  const sources: PriceSourceType[] = [
    "cotado",
    "estimado",
    "homologado",
    "comprado",
    "contratado",
  ];

  const calcBucketStats = (list: PriceBankRecord[]) => {
    const valid = list.filter((r) => r.precoUnitario > 0);
    const prices = valid.map((r) => r.precoUnitario).sort((a, b) => a - b);
    const count = valid.length;
    const min = count > 0 ? prices[0] : 0;
    const max = count > 0 ? prices[count - 1] : 0;
    const mean = count > 0 ? prices.reduce((acc, v) => acc + v, 0) / count : 0;
    const median = calcMedian(prices);
    const orderedByDate = [...valid].sort((a, b) => a.dataColeta.localeCompare(b.dataColeta));
    const firstP = orderedByDate[0]?.precoUnitario || 0;
    const lastP = orderedByDate[orderedByDate.length - 1]?.precoUnitario || 0;
    const variationPerc =
      orderedByDate.length >= 2 && firstP > 0
        ? ((lastP - firstP) / firstP) * 100
        : min > 0 && max > min
          ? ((max - min) / min) * 100
          : 0;
    return {
      count,
      outlierCount: valid.filter((r) => r.isOutlier).length,
      min,
      max,
      mean,
      median,
      variationPerc,
    };
  };

  const overall = calcBucketStats(records);
  const bySource = {} as Record<PriceSourceType, PriceBankSourceStats>;
  for (const s of sources) {
    const sub = records.filter((r) => r.sourceType === s);
    const st = calcBucketStats(sub);
    bySource[s] = {
      sourceType: s,
      label: PRICE_SOURCE_LABELS[s],
      ...st,
    };
  }

  // Time series by month (YYYY-MM)
  const monthBuckets = new Map<string, number[]>();
  for (const rec of records) {
    if (!(rec.precoUnitario > 0)) continue;
    const ym = (rec.dataColeta || todayLocalISO()).slice(0, 7);
    const arr = monthBuckets.get(ym) || [];
    arr.push(rec.precoUnitario);
    monthBuckets.set(ym, arr);
  }
  const timeSeries: PriceBankTimePoint[] = [...monthBuckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, vals]) => {
      const sorted = [...vals].sort((a, b) => a - b);
      return {
        date,
        avgPrice: vals.reduce((s, v) => s + v, 0) / vals.length,
        minPrice: sorted[0] || 0,
        maxPrice: sorted[sorted.length - 1] || 0,
        count: vals.length,
      };
    });

  const buildBreakdown = (extractor: (r: PriceBankRecord) => string): PriceBankBreakdownRow[] => {
    const map = new Map<string, number[]>();
    for (const r of records) {
      if (!(r.precoUnitario > 0)) continue;
      const key = extractor(r).trim();
      if (!key) continue;
      const arr = map.get(key) || [];
      arr.push(r.precoUnitario);
      map.set(key, arr);
    }
    return [...map.entries()]
      .map(([label, vals]) => {
        const sorted = [...vals].sort((a, b) => a - b);
        return {
          label,
          count: vals.length,
          avgPrice: vals.reduce((s, v) => s + v, 0) / vals.length,
          minPrice: sorted[0] || 0,
          maxPrice: sorted[sorted.length - 1] || 0,
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);
  };

  return {
    totalRecords: records.length,
    totalProducts: products.length,
    pendingValidationProducts: products.filter((p) => p.needsHumanValidation).length,
    outliersCount: overall.outlierCount,
    min: overall.min,
    max: overall.max,
    mean: overall.mean,
    median: overall.median,
    variationPerc: overall.variationPerc,
    bySource,
    timeSeries,
    byUf: buildBreakdown((r) => r.uf || "BR"),
    bySupplier: buildBreakdown((r) =>
      r.sourceType === "cotado" || r.sourceType === "comprado" ? r.fornecedorOuOrgao : ""
    ),
    byOrgan: buildBreakdown((r) =>
      r.sourceType === "estimado" || r.sourceType === "homologado" || r.sourceType === "contratado"
        ? r.fornecedorOuOrgao
        : ""
    ),
  };
}

export function buildConsolidatedPriceBank(input: BuildPriceBankInput): PriceBankDataset {
  const {
    activeRole,
    suppliers,
    tenders,
    offerAnalyses = [],
    homologatedAtas = [],
    pncpHomologated = [],
    radarOpportunities = [],
    financialRecords = [],
    inventory = [],
    arpContracts = [],
    state = createEmptyPriceBankState(),
  } = input;

  const isTecnico = activeRole === "tecnico";
  const hiddenSourcesForRole: PriceSourceType[] = isTecnico ? ["comprado"] : [];

  const productMap = new Map<string, PriceBankProduct>();
  const validatedSet = new Set(state.validatedProductIds || []);
  const rawRecords: PriceBankRecord[] = [];

  const registerProductAndRecord = (
    prodCandidate: {
      nome: string;
      descricaoDetalhada?: string;
      categoria?: string;
      marca?: string;
      modelo?: string;
      unidade?: string;
      sku?: string;
      ean?: string;
      especificacoesTecnicas?: string;
    },
    recInput: Omit<PriceBankRecord, "productId" | "productName">
  ) => {
    if (!(recInput.precoUnitario > 0)) return;
    const nome = String(prodCandidate.nome || "Item sem nome").trim();
    const unidade = String(prodCandidate.unidade || recInput.unidade || "UN").trim().toUpperCase();
    const marca = String(prodCandidate.marca || "").trim();
    const modelo = String(prodCandidate.modelo || "").trim();
    const sku = String(prodCandidate.sku || "").trim();
    const ean = String(prodCandidate.ean || "").trim();
    const desc = String(prodCandidate.descricaoDetalhada || nome).trim();
    const specs = String(prodCandidate.especificacoesTecnicas || "").trim();

    let matchedProductId: string | null = null;
    const normNome = normalizePriceText(nome);
    const normMarca = normalizePriceText(marca);
    const normModelo = normalizePriceText(modelo);
    const candidateTokens = tokenizePriceText(`${nome} ${desc}`);

    let ambiguousCandidateReason: string | undefined;

    for (const existing of productMap.values()) {
      // Exact unambiguous SKU or EAN match
      if (ean && existing.ean && ean === existing.ean) {
        matchedProductId = existing.id;
        break;
      }
      if (sku && existing.sku && sku.toLowerCase() === existing.sku.toLowerCase()) {
        matchedProductId = existing.id;
        break;
      }

      // Strict unequivocal product equivalence (name + unit + brand + model must agree)
      const existingNorm = normalizePriceText(existing.nome);
      const unitMatches = normalizePriceText(existing.unidade) === normalizePriceText(unidade);
      const brandCompatible =
        (!normMarca && !normalizePriceText(existing.marca)) ||
        (normMarca !== "" && normMarca === normalizePriceText(existing.marca));
      const modelCompatible =
        (!normModelo && !normalizePriceText(existing.modelo)) ||
        (normModelo !== "" && normModelo === normalizePriceText(existing.modelo));

      if (existingNorm === normNome && unitMatches && brandCompatible && modelCompatible) {
        matchedProductId = existing.id;
        break;
      }

      // Check high textual similarity where brand/model/unit diverge -> NEVER auto-merge!
      const sim = jaccardSimilarity(candidateTokens, tokenizePriceText(`${existing.nome} ${existing.descricaoDetalhada}`));
      if (sim >= 0.65 && (!unitMatches || !brandCompatible || !modelCompatible)) {
        ambiguousCandidateReason = `Semelhante a "${existing.nome}", porém diverge em unidade (${unidade} vs ${existing.unidade}), marca (${marca || "n/d"} vs ${existing.marca || "n/d"}) ou modelo — validação humana obrigatória.`;
      }
    }

    let productId = matchedProductId;
    if (!productId) {
      const slugKey = `${nome}|${unidade}|${marca}|${modelo}|${sku || ean}`;
      productId = stableProductSlug(slugKey);
      let finalProd: PriceBankProduct = {
        id: productId,
        nome,
        descricaoDetalhada: desc,
        categoria: String(prodCandidate.categoria || "Geral"),
        marca,
        modelo,
        unidade,
        sku,
        ean,
        especificacoesTecnicas: specs,
        needsHumanValidation: Boolean(ambiguousCandidateReason) && !validatedSet.has(productId),
        validationReason: validatedSet.has(productId) ? undefined : ambiguousCandidateReason,
        criadoEm: recInput.dataColeta || todayLocalISO(),
      };
      const override = state.productOverrides?.[productId];
      if (override) {
        finalProd = { ...finalProd, ...override };
        if (validatedSet.has(productId)) {
          finalProd.needsHumanValidation = false;
          finalProd.validationReason = undefined;
        }
      }
      productMap.set(productId, finalProd);
    }

    const chosenProd = productMap.get(productId)!;
    rawRecords.push({
      ...recInput,
      productId: chosenProd.id,
      productName: chosenProd.nome,
      unidade: recInput.unidade || chosenProd.unidade,
    });
  };

  // 1. COTADO: Catálogo de Fornecedores + Cotações de Itens + Solicitações RFQ
  for (const sup of suppliers) {
    const supName = sup.nomeFantasia || sup.razaoSocial;
    const [cidadePart = "", ufPart = ""] = String(sup.cidadeUf || "").split("/").map((s) => s.trim());
    for (const prod of sup.produtos || []) {
      const { brand, model } = inferBrandAndModel(prod.nome);
      registerProductAndRecord(
        {
          nome: prod.nome,
          descricaoDetalhada: prod.nome,
          categoria: prod.categoria || sup.categoria,
          marca: brand,
          modelo: model,
          unidade: prod.unidade || "UN",
          sku: prod.sku || "",
        },
        {
          id: `pb-sup-${sup.id}-${prod.id}`,
          sourceType: "cotado",
          fornecedorOuOrgao: supName,
          cnpjParte: sup.cnpj,
          precoUnitario: Number(prod.preco) || 0,
          quantidade: 1,
          unidade: prod.unidade || "UN",
          dataColeta: safeDateYmd(prod.dataCotacao),
          uf: ufPart.toUpperCase().slice(0, 2) || "BR",
          municipio: cidadePart,
          origemReferencia: `Catálogo Fornecedor • ${supName}`,
          origemLink: prod.link,
          condicoesPagamento: "A combinar",
          prazoEntrega: prod.prazoEntrega || sup.prazoEntrega || "A combinar",
          freteUnitario: 0,
          impostoPerc: 0,
          custosExtras: 0,
          status: "Ativo no Catálogo",
        }
      );
    }
  }

  // 2. ESTIMADO + COTADO (itens/cotações/RFQ) + CONTRATADO (vencidos) dentro de Tenders
  for (const t of tenders) {
    const tDate = safeDateYmd(t.dataSessao);
    const isWon =
      t.resultado === "Vencida" ||
      t.resultado === "Ganho / Homologado" ||
      Number(t.valorFinalVencedor) > 0;

    for (const it of t.itens || []) {
      const { brand, model } = inferBrandAndModel(it.descricao, it.marcaModelo);
      if (Number(it.valorRef) > 0) {
        registerProductAndRecord(
          {
            nome: it.termoBusca || it.descricao.slice(0, 90),
            descricaoDetalhada: it.descricao,
            categoria: t.categoria || "Licitação",
            marca: brand,
            modelo: model,
            unidade: it.unidade,
            especificacoesTecnicas: it.marcaModelo ? `Ref.: ${it.marcaModelo}` : "",
          },
          {
            id: `pb-est-${t.id}-${it.id}`,
            sourceType: "estimado",
            fornecedorOuOrgao: t.orgao,
            precoUnitario: Number(it.valorRef) || 0,
            quantidade: Number(it.qtd) || 1,
            unidade: it.unidade || "UN",
            dataColeta: tDate,
            uf: "BR",
            municipio: "",
            origemReferencia: `Edital ${t.numeroPregao} (${t.portal})`,
            origemLink: t.linkDisputa,
            condicoesPagamento: "Conforme edital",
            prazoEntrega: t.empenho?.prazoEntregaDias ? `${t.empenho.prazoEntregaDias} dias` : "Conforme TR",
            freteUnitario: 0,
            impostoPerc: isTecnico ? 0 : Number(it.impostoPerc) || 0,
            custosExtras: 0,
            status: t.status,
          }
        );
      }

      for (const q of it.cotacoes || []) {
        if (Number(q.precoUnitario) > 0) {
          registerProductAndRecord(
            {
              nome: it.termoBusca || it.descricao.slice(0, 90),
              descricaoDetalhada: it.descricao,
              categoria: t.categoria || "Cotação",
              marca: brand,
              modelo: model,
              unidade: it.unidade,
            },
            {
              id: `pb-qt-${t.id}-${it.id}-${q.id}`,
              sourceType: "cotado",
              fornecedorOuOrgao: q.fornecedor,
              precoUnitario: Number(q.precoUnitario) || 0,
              quantidade: Number(it.qtd) || 1,
              unidade: it.unidade || "UN",
              dataColeta: tDate,
              uf: "BR",
              municipio: "",
              origemReferencia: `Cotação ${t.numeroPregao} • Item #${it.numero}`,
              condicoesPagamento: "Cotado p/ disputa",
              prazoEntrega: q.prazoEntrega || "A combinar",
              freteUnitario: Number(q.frete) || 0,
              impostoPerc: 0,
              custosExtras: 0,
              status: "Cotação Vinculada",
            }
          );
        }
      }

      if (isWon && Number(it.meuLanceAtual) > 0) {
        registerProductAndRecord(
          {
            nome: it.termoBusca || it.descricao.slice(0, 90),
            descricaoDetalhada: it.descricao,
            categoria: t.categoria || "Contrato",
            marca: brand,
            modelo: model,
            unidade: it.unidade,
          },
          {
            id: `pb-ctr-t-${t.id}-${it.id}`,
            sourceType: "contratado",
            fornecedorOuOrgao: t.orgao,
            precoUnitario: Number(it.meuLanceAtual) || 0,
            quantidade: Number(it.qtd) || 1,
            unidade: it.unidade || "UN",
            dataColeta: safeDateYmd(t.empenho?.dataRecebimento || tDate),
            uf: "BR",
            municipio: "",
            origemReferencia: `Pregão Vencido ${t.numeroPregao}`,
            condicoesPagamento: "Conforme contrato/empenho",
            prazoEntrega: t.empenho?.prazoEntregaDias ? `${t.empenho.prazoEntregaDias} dias` : "Empenhado",
            freteUnitario: Number(it.frete) || 0,
            impostoPerc: isTecnico ? 0 : Number(it.impostoPerc) || 0,
            custosExtras: 0,
            status: t.resultado || "Vencida",
          }
        );
      }
    }

    for (const rfq of t.quoteRequests || []) {
      for (const [itemId, resp] of Object.entries(rfq.respostas || {})) {
        if (!(Number(resp.precoUnitario) > 0)) continue;
        const item = (t.itens || []).find((i) => i.id === itemId);
        if (!item) continue;
        const { brand, model } = inferBrandAndModel(item.descricao, item.marcaModelo);
        registerProductAndRecord(
          {
            nome: item.termoBusca || item.descricao.slice(0, 90),
            descricaoDetalhada: item.descricao,
            categoria: t.categoria || "RFQ",
            marca: brand,
            modelo: model,
            unidade: item.unidade,
          },
          {
            id: `pb-rfq-${rfq.id}-${itemId}`,
            sourceType: "cotado",
            fornecedorOuOrgao: rfq.supplierName,
            precoUnitario: Number(resp.precoUnitario) || 0,
            quantidade: Number(item.qtd) || 1,
            unidade: item.unidade || "UN",
            dataColeta: safeDateYmd(resp.atualizadoEm || rfq.enviadoEm),
            uf: "BR",
            municipio: "",
            origemReferencia: `RFQ ${t.numeroPregao} • ${rfq.supplierName}`,
            condicoesPagamento: "Via Pedido de Cotação",
            prazoEntrega: resp.prazoEntrega || rfq.prazoResposta || "A combinar",
            freteUnitario: Number(resp.frete) || 0,
            impostoPerc: 0,
            custosExtras: 0,
            status: rfq.status,
            observacao: resp.observacao,
          }
        );
      }
    }
  }

  // 3. ESTIMADO: Análises de Oferta salvas
  for (const oa of offerAnalyses) {
    const dt = safeDateYmd(oa.dataSessao || oa.createdAt);
    for (const it of oa.itens || []) {
      if (!(Number(it.valorUnitarioEstimado) > 0)) continue;
      const { brand, model } = inferBrandAndModel(it.descricao, it.marcaReferencia);
      registerProductAndRecord(
        {
          nome: it.descricao.slice(0, 90),
          descricaoDetalhada: it.descricao,
          categoria: oa.modalidade || "Edital Analisado",
          marca: brand,
          modelo: model,
          unidade: it.unidade,
        },
        {
          id: `pb-oa-${oa.id}-${it.numero}`,
          sourceType: "estimado",
          fornecedorOuOrgao: oa.orgao,
          precoUnitario: Number(it.valorUnitarioEstimado) || 0,
          quantidade: Number(it.qtd) || 1,
          unidade: it.unidade || "UN",
          dataColeta: dt,
          uf: oa.uf || "BR",
          municipio: oa.municipio || "",
          origemReferencia: `Analisador de Ofertas • ${oa.numeroPregao || oa.pncpControl || oa.orgao}`,
          origemLink: oa.pncpUrl,
          condicoesPagamento: oa.condicoesPagamento || "Conforme edital",
          prazoEntrega: oa.prazoEntrega || "Conforme edital",
          freteUnitario: 0,
          impostoPerc: 0,
          custosExtras: 0,
          status: oa.veredito,
        }
      );
    }
  }

  // 4. HOMOLOGADO: Atas homologadas locais + PNCP Homologados + Radar (valorHomologado)
  for (const ha of homologatedAtas) {
    if (!(Number(ha.valorHomologado) > 0)) continue;
    registerProductAndRecord(
      {
        nome: ha.item,
        descricaoDetalhada: ha.item,
        categoria: "Ata Homologada",
        unidade: "UN",
      },
      {
        id: `pb-ha-${ha.id}`,
        sourceType: "homologado",
        fornecedorOuOrgao: ha.orgao,
        precoUnitario: Number(ha.valorHomologado) || 0,
        quantidade: Number(ha.qtd) || 1,
        unidade: "UN",
        dataColeta: safeDateYmd(ha.data),
        uf: ha.uf || "BR",
        municipio: "",
        origemReferencia: `Ata Homologada • ${ha.orgao}`,
        condicoesPagamento: "Homologado",
        prazoEntrega: "Conforme ata",
        freteUnitario: 0,
        impostoPerc: 0,
        custosExtras: 0,
        status: "Homologado",
      }
    );
  }

  for (const pr of pncpHomologated) {
    if (!(Number(pr.valorHomologado) > 0)) continue;
    registerProductAndRecord(
      {
        nome: pr.objeto.slice(0, 90),
        descricaoDetalhada: pr.objeto,
        categoria: pr.tipo === "ata" ? "Ata PNCP" : "Contrato PNCP",
        unidade: "UN",
      },
      {
        id: `pb-pncp-${pr.id}`,
        sourceType: "homologado",
        fornecedorOuOrgao: `${pr.orgao}${pr.razaoSocialVencedor ? ` (Venc.: ${pr.razaoSocialVencedor})` : ""}`,
        cnpjParte: pr.cnpjVencedor,
        precoUnitario: Number(pr.valorHomologado) || 0,
        quantidade: 1,
        unidade: "UN",
        dataColeta: safeDateYmd(pr.dataPublicacao),
        uf: pr.uf || "BR",
        municipio: pr.municipio || "",
        origemReferencia: `PNCP ${pr.tipo.toUpperCase()} • ${pr.numeroControlePNCP}`,
        origemLink: pr.linkPncp,
        condicoesPagamento: "Homologado PNCP",
        prazoEntrega: "Conforme instrumento",
        freteUnitario: 0,
        impostoPerc: 0,
        custosExtras: 0,
        status: `Desconto ${pr.descontoPerc.toFixed(1)}%`,
      }
    );
  }

  for (const rop of radarOpportunities) {
    if (Number(rop.valorHomologado) > 0) {
      registerProductAndRecord(
        {
          nome: rop.objeto.slice(0, 90),
          descricaoDetalhada: rop.objeto,
          categoria: rop.categoria,
          unidade: "UN",
        },
        {
          id: `pb-rad-hom-${rop.id}`,
          sourceType: "homologado",
          fornecedorOuOrgao: rop.orgao,
          cnpjParte: rop.cnpjOrgao,
          precoUnitario: Number(rop.valorHomologado) || 0,
          quantidade: 1,
          unidade: "UN",
          dataColeta: safeDateYmd(rop.dataPublicacaoPncp),
          uf: rop.uf || "BR",
          municipio: rop.municipio || "",
          origemReferencia: `Radar PNCP • ${rop.numeroControlePNCP}`,
          origemLink: rop.linkPncp,
          condicoesPagamento: "Homologado PNCP",
          prazoEntrega: "Conforme edital",
          freteUnitario: 0,
          impostoPerc: 0,
          custosExtras: 0,
          status: rop.situacaoCompra || "Homologado",
        }
      );
    }
  }

  // 5. COMPRADO: NFs de Compra + Entradas de Estoque (RESTRITO: oculto para perfil Técnico)
  if (!isTecnico) {
    for (const fr of financialRecords) {
      const frDate = safeDateYmd(fr.dataEmissao || fr.dataRegistro);
      if (Array.isArray(fr.itensEntrada) && fr.itensEntrada.length > 0) {
        for (const li of fr.itensEntrada) {
          if (!(Number(li.valorUnitario) > 0)) continue;
          registerProductAndRecord(
            {
              nome: li.descricao,
              descricaoDetalhada: li.descricao,
              categoria: fr.categoria || "Compra NF",
              unidade: li.unidade || "UN",
              sku: li.sku || "",
            },
            {
              id: `pb-nf-${fr.id}-${li.id}`,
              sourceType: "comprado",
              fornecedorOuOrgao: fr.fornecedor || "Fornecedor NF",
              cnpjParte: fr.fornecedorCnpj,
              precoUnitario: Number(li.valorUnitario) || 0,
              quantidade: Number(li.qtd) || 1,
              unidade: li.unidade || "UN",
              dataColeta: frDate,
              uf: "BR",
              municipio: "",
              origemReferencia: `NF Compra ${fr.numeroNfCompra || fr.id}`,
              condicoesPagamento: fr.formaPagamentoCompra || "NF Registrada",
              prazoEntrega: fr.prazoPagamentoDias ? `${fr.prazoPagamentoDias} dias` : "Entregue",
              freteUnitario: Number(fr.freteTotal) > 0 ? Number(fr.freteTotal) / Math.max(1, Number(li.qtd) || 1) : 0,
              impostoPerc: 0,
              custosExtras: 0,
              status: fr.statusRecebimento || "NF Entrada",
            }
          );
        }
      }
    }

    for (const inv of inventory) {
      if (Number(inv.custoMedioUnitario) > 0) {
        registerProductAndRecord(
          {
            nome: inv.nome,
            descricaoDetalhada: inv.nome,
            categoria: inv.categoria,
            unidade: inv.unidade,
            sku: inv.sku,
          },
          {
            id: `pb-inv-avg-${inv.id}`,
            sourceType: "comprado",
            fornecedorOuOrgao: inv.fornecedorNome || "Estoque Interno",
            precoUnitario: Number(inv.custoMedioUnitario) || 0,
            quantidade: Number(inv.quantidadeAtual) || 1,
            unidade: inv.unidade || "UN",
            dataColeta: safeDateYmd(inv.ultimaAtualizacao),
            uf: "BR",
            municipio: "",
            origemReferencia: `Estoque Custo Médio • SKU ${inv.sku}`,
            origemLink: inv.linkCompra,
            condicoesPagamento: "Em estoque",
            prazoEntrega: "Pronta entrega",
            freteUnitario: 0,
            impostoPerc: 0,
            custosExtras: 0,
            status: inv.nfCompra ? `NF ${inv.nfCompra}` : "Estoque Atual",
          }
        );
      }
      for (const mv of inv.movimentacoes || []) {
        if (mv.tipo === "entrada" && Number(mv.custoUnitario) > 0) {
          registerProductAndRecord(
            {
              nome: inv.nome,
              descricaoDetalhada: inv.nome,
              categoria: inv.categoria,
              unidade: inv.unidade,
              sku: inv.sku,
            },
            {
              id: `pb-inv-mv-${inv.id}-${mv.id}`,
              sourceType: "comprado",
              fornecedorOuOrgao: inv.fornecedorNome || "Entrada Estoque",
              precoUnitario: Number(mv.custoUnitario) || 0,
              quantidade: Number(mv.qtd) || 1,
              unidade: inv.unidade || "UN",
              dataColeta: safeDateYmd(mv.data),
              uf: "BR",
              municipio: "",
              origemReferencia: `Mov. Estoque • ${mv.nfCompra || mv.motivo}`,
              condicoesPagamento: "Entrada Estoque",
              prazoEntrega: "Entregue",
              freteUnitario: 0,
              impostoPerc: 0,
              custosExtras: 0,
              status: "Entrada Realizada",
            }
          );
        }
      }
    }
  }

  // 6. CONTRATADO: ARPs Vigentes / Encerradas
  for (const arp of arpContracts) {
    const dt = safeDateYmd(arp.dataAssinatura);
    for (const it of arp.itens || []) {
      if (!(Number(it.valorUnitario) > 0)) continue;
      registerProductAndRecord(
        {
          nome: it.descricao.slice(0, 90),
          descricaoDetalhada: it.descricao,
          categoria: arp.categoria || "ARP",
          unidade: it.unidade || "UN",
        },
        {
          id: `pb-arp-${arp.id}-${it.id}`,
          sourceType: "contratado",
          fornecedorOuOrgao: arp.orgao,
          cnpjParte: arp.cnpjOrgao,
          precoUnitario: Number(it.valorUnitario) || 0,
          quantidade: Number(it.qtdRegistrada) || 1,
          unidade: it.unidade || "UN",
          dataColeta: dt,
          uf: "BR",
          municipio: "",
          origemReferencia: `ARP ${arp.numeroAta} (${arp.numeroPregao})`,
          condicoesPagamento: "Registro de Preços",
          prazoEntrega: `Vigência até ${arp.dataVigenciaFim}`,
          freteUnitario: 0,
          impostoPerc: 0,
          custosExtras: 0,
          status: arp.status,
        }
      );
    }
  }

  // 7. Registros manuais / customizados salvos (filtrando 'comprado' se Técnico)
  for (const custom of state.customRecords || []) {
    if (isTecnico && custom.sourceType === "comprado") continue;
    registerProductAndRecord(
      {
        nome: custom.productName,
        descricaoDetalhada: custom.observacao || custom.productName,
        categoria: "Cadastro Manual",
        unidade: custom.unidade,
      },
      custom
    );
  }

  const recordsWithOutliers = flagPriceOutliers(rawRecords).sort((a, b) =>
    b.dataColeta.localeCompare(a.dataColeta)
  );
  const products = [...productMap.values()].sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR")
  );
  const stats = computeStatsForRecords(recordsWithOutliers, products);

  return {
    products,
    records: recordsWithOutliers,
    stats,
    hiddenSourcesForRole,
  };
}

export function createAuditEntry(
  autor: string,
  autorRole: ActiveRole,
  acao: PriceBankAuditEntry["acao"],
  detalhe: string,
  refs?: { recordId?: string; productId?: string }
): PriceBankAuditEntry {
  return {
    id: `pb-aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    autor,
    autorRole,
    acao,
    recordId: refs?.recordId,
    productId: refs?.productId,
    detalhe,
  };
}

export function exportPriceBankToExcel(
  records: PriceBankRecord[],
  stats: PriceBankStatsSummary,
  activeRole: ActiveRole,
  filePrefix = "NEXLIC_Banco_Precos"
): void {
  const isTecnico = activeRole === "tecnico";
  const rows = records
    .filter((r) => !(isTecnico && r.sourceType === "comprado"))
    .map((r) => ({
      Produto: r.productName,
      Fonte: PRICE_SOURCE_LABELS[r.sourceType],
      "Fornecedor / Órgão": r.fornecedorOuOrgao,
      "Preço Unitário (R$)": Number(r.precoUnitario.toFixed(2)),
      Quantidade: r.quantidade,
      Unidade: r.unidade,
      "Data Coleta": r.dataColeta,
      UF: r.uf,
      Município: r.municipio,
      Referência: r.origemReferencia,
      "Cond. Pagamento": r.condicoesPagamento,
      "Prazo Entrega": r.prazoEntrega,
      "Frete Unitário (R$)": Number((r.freteUnitario || 0).toFixed(2)),
      "Custos Extras (R$)": Number((r.custosExtras || 0).toFixed(2)),
      Status: r.status,
      "Outlier Estatístico": r.isOutlier ? `SIM (${r.outlierReason || "Fora da faixa"})` : "Não",
    }));

  const summaryRows = (Object.values(stats.bySource) as PriceBankSourceStats[])
    .filter((s) => !(isTecnico && s.sourceType === "comprado"))
    .map((s) => ({
      Fonte: s.label,
      Registros: s.count,
      "Outliers Sinalizados": s.outlierCount,
      "Mínimo (R$)": Number(s.min.toFixed(2)),
      "Mediana (R$)": Number(s.median.toFixed(2)),
      "Média (R$)": Number(s.mean.toFixed(2)),
      "Máximo (R$)": Number(s.max.toFixed(2)),
      "Variação (%)": Number(s.variationPerc.toFixed(2)),
    }));

  const wb = XLSX.utils.book_new();
  const wsRecords = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Aviso: "Sem registros" }]);
  const wsStats = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsRecords, "Registros de Preços");
  XLSX.utils.book_append_sheet(wb, wsStats, "Estatísticas por Fonte");
  const stamp = todayLocalISO();
  XLSX.writeFile(wb, `${filePrefix}_${stamp}.xlsx`);
}
