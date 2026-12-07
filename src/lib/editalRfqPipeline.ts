import { normalizePriceText, type PriceBankDataset } from "./priceBank";
import type {
  InventoryItem,
  Supplier,
  TenderItem,
} from "../types";

export interface EditalPriceBankCrossCheck {
  itemId: string;
  itemNumero: number;
  catmatCode: string | null;
  semHistorico: boolean;
  referencePrice: number | null;
  sourceLabel: string;
  matchedProductName: string | null;
  supplierCatalogPrice: number | null;
  supplierName: string | null;
  confidence: number;
}

export interface CompatibleSupplierRecommendation {
  supplierId: string;
  supplierName: string;
  score: number;
  matchedProductsCount: number;
  reason: string;
}

const STOPWORDS = new Set([
  "para",
  "com",
  "sem",
  "tipo",
  "caixa",
  "pacote",
  "unidade",
  "unidades",
  "litro",
  "litros",
  "metro",
  "metros",
  "folha",
  "folhas",
  "cor",
  "modelo",
  "marca",
  "conforme",
  "termo",
  "referencia",
  "edital",
  "item",
  "material",
]);

export function extractCatmatCatserCode(raw?: string): string | null {
  const s = String(raw || "");
  const explicitMatch = s.match(/(?:CATMAT|CATSER|BR|NCM)\s*[:#-]?\s*(\d{4,8})/i);
  if (explicitMatch?.[1]) return explicitMatch[1];
  const brMatch = s.match(/\b(\d{6})\b/);
  return brMatch?.[1] || null;
}

function tokenizeSignificant(raw?: string): string[] {
  return normalizePriceText(raw || "")
    .split(" ")
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function overlapScore(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let inter = 0;
  for (const tk of setA) {
    if (setB.has(tk)) inter++;
  }
  if (inter === 0) return 0;
  return inter / Math.min(setA.size, setB.size);
}

export function normalizePipelineItemUnit(raw?: string): string {
  const clean = String(raw || "UN").trim().toUpperCase();
  if (!clean) return "UN";
  if (/^UNID/.test(clean)) return "UN";
  if (/^CAIXA|^CX/.test(clean)) return "CX";
  if (/^PACOT|^PCT/.test(clean)) return "PCT";
  if (/^RESMA/.test(clean)) return "RESMA";
  if (/^LITRO|^LT\b/.test(clean)) return "L";
  return clean.slice(0, 12);
}

export function crossCheckEditalItemsWithPriceBank(params: {
  items: Pick<TenderItem, "id" | "numero" | "descricao" | "termoBusca" | "unidade" | "qtd" | "valorRef">[];
  priceBank?: PriceBankDataset | null;
  suppliers?: Supplier[];
  inventory?: InventoryItem[];
}): Record<string, EditalPriceBankCrossCheck> {
  const result: Record<string, EditalPriceBankCrossCheck> = {};
  const products = params.priceBank?.products || [];
  const priceRecords = params.priceBank?.records || [];
  const suppliers = params.suppliers || [];
  const inventory = params.inventory || [];

  for (const item of params.items) {
    const desc = `${item.descricao || ""} ${item.termoBusca || ""}`.trim();
    const catmatCode = extractCatmatCatserCode(desc);
    const itemTokens = tokenizeSignificant(desc);

    let bestPbScore = 0;
    let bestPbProduct: (typeof products)[number] | null = null;

    for (const prod of products) {
      const prodText = `${prod.nome} ${prod.descricaoDetalhada || ""} ${prod.categoria || ""} ${prod.sku || ""} ${prod.especificacoesTecnicas || ""}`;
      if (catmatCode && prodText.includes(catmatCode)) {
        bestPbScore = 1;
        bestPbProduct = prod;
        break;
      }
      const score = overlapScore(itemTokens, tokenizeSignificant(prodText));
      if (score > bestPbScore) {
        bestPbScore = score;
        bestPbProduct = prod;
      }
    }

    let bestSupScore = 0;
    let bestSupPrice: number | null = null;
    let bestSupName: string | null = null;

    for (const sup of suppliers) {
      for (const sp of sup.produtos || []) {
        const spPrice = Number(sp.preco) || 0;
        if (spPrice <= 0) continue;
        const spTokens = tokenizeSignificant(`${sp.nome} ${sup.categoria || ""}`);
        const score = catmatCode && sp.nome.includes(catmatCode)
          ? 1
          : overlapScore(itemTokens, spTokens);
        if (score >= 0.4 && (score > bestSupScore || (score === bestSupScore && (bestSupPrice === null || spPrice < bestSupPrice)))) {
          bestSupScore = score;
          bestSupPrice = spPrice;
          bestSupName = sup.nomeFantasia || sup.razaoSocial;
        }
      }
    }

    let invCost: number | null = null;
    let invName: string | null = null;
    if (!bestPbProduct || bestPbScore < 0.35) {
      let bestInvScore = 0;
      for (const inv of inventory) {
        const score = overlapScore(itemTokens, tokenizeSignificant(`${inv.nome} ${inv.categoria || ""}`));
        if (score >= 0.45 && score > bestInvScore && Number(inv.custoMedioUnitario) > 0) {
          bestInvScore = score;
          invCost = Number(inv.custoMedioUnitario);
          invName = inv.nome;
        }
      }
    }

    const matchedPbRecords =
      bestPbProduct && bestPbScore >= 0.34
        ? priceRecords.filter(
            (r) =>
              r.productId === bestPbProduct!.id &&
              !r.isOutlier &&
              Number(r.precoUnitario) > 0
          )
        : [];
    const sortedPbPrices = matchedPbRecords
      .map((r) => Number(r.precoUnitario))
      .sort((a, b) => a - b);
    const pbRef =
      sortedPbPrices.length === 0
        ? 0
        : sortedPbPrices.length % 2 === 1
          ? sortedPbPrices[(sortedPbPrices.length - 1) / 2]
          : Number(
              (
                (sortedPbPrices[sortedPbPrices.length / 2 - 1] +
                  sortedPbPrices[sortedPbPrices.length / 2]) /
                2
              ).toFixed(2)
            );

    if (pbRef > 0 && bestPbProduct) {
      result[item.id] = {
        itemId: item.id,
        itemNumero: item.numero,
        catmatCode,
        semHistorico: false,
        referencePrice: pbRef,
        sourceLabel: `Banco de Preços (${matchedPbRecords.length} reg.)`,
        matchedProductName: bestPbProduct.nome,
        supplierCatalogPrice: bestSupPrice,
        supplierName: bestSupName,
        confidence: Math.round(bestPbScore * 100),
      };
    } else if (bestSupPrice && bestSupPrice > 0) {
      result[item.id] = {
        itemId: item.id,
        itemNumero: item.numero,
        catmatCode,
        semHistorico: false,
        referencePrice: bestSupPrice,
        sourceLabel: `Catálogo ${bestSupName || "Fornecedor"}`,
        matchedProductName: item.descricao,
        supplierCatalogPrice: bestSupPrice,
        supplierName: bestSupName,
        confidence: Math.round(bestSupScore * 100),
      };
    } else if (invCost && invCost > 0) {
      result[item.id] = {
        itemId: item.id,
        itemNumero: item.numero,
        catmatCode,
        semHistorico: false,
        referencePrice: invCost,
        sourceLabel: "Último custo em Estoque",
        matchedProductName: invName,
        supplierCatalogPrice: null,
        supplierName: null,
        confidence: 50,
      };
    } else {
      result[item.id] = {
        itemId: item.id,
        itemNumero: item.numero,
        catmatCode,
        semHistorico: true,
        referencePrice: null,
        sourceLabel: "Sem histórico de preço",
        matchedProductName: null,
        supplierCatalogPrice: null,
        supplierName: null,
        confidence: 0,
      };
    }
  }

  return result;
}

export function matchCompatibleSuppliersForEdital(params: {
  items: Pick<TenderItem, "descricao" | "termoBusca">[];
  tenderCategory?: string;
  objeto?: string;
  suppliers: Supplier[];
}): CompatibleSupplierRecommendation[] {
  const normCategory = normalizePriceText(params.tenderCategory || "");
  const allEditalTokens = tokenizeSignificant(
    `${params.objeto || ""} ${params.tenderCategory || ""} ${params.items
      .map((i) => `${i.descricao} ${i.termoBusca || ""}`)
      .join(" ")}`
  );
  const editalTokenSet = new Set(allEditalTokens);

  const recommendations: CompatibleSupplierRecommendation[] = [];

  for (const sup of params.suppliers) {
    const supCatNorm = normalizePriceText(sup.categoria || "");
    const categoryMatch =
      Boolean(normCategory && supCatNorm) &&
      (supCatNorm.includes(normCategory) || normCategory.includes(supCatNorm));

    let productMatchCount = 0;
    const matchedReasons: string[] = [];

    if (categoryMatch) {
      matchedReasons.push(`Categoria (${sup.categoria})`);
    }

    const catTokens = tokenizeSignificant(sup.categoria || "");
    let catOverlap = 0;
    for (const tk of catTokens) {
      if (editalTokenSet.has(tk)) catOverlap++;
    }

    for (const prod of sup.produtos || []) {
      const pTokens = tokenizeSignificant(prod.nome);
      const itemHit = params.items.some((it) => {
        const itTokens = tokenizeSignificant(`${it.descricao} ${it.termoBusca || ""}`);
        return overlapScore(itTokens, pTokens) >= 0.34;
      });
      if (itemHit) {
        productMatchCount++;
      }
    }

    if (productMatchCount > 0) {
      matchedReasons.push(`${productMatchCount} produto(s) no catálogo`);
    } else if (!categoryMatch && catOverlap > 0) {
      matchedReasons.push("Aderência por segmento");
    }

    const score =
      (categoryMatch ? 40 : catOverlap > 0 ? 20 : 0) +
      Math.min(50, productMatchCount * 25) +
      (Number(sup.avaliacao) >= 4 ? 10 : 0);

    if (categoryMatch || productMatchCount > 0 || catOverlap > 0) {
      recommendations.push({
        supplierId: sup.id,
        supplierName: sup.nomeFantasia || sup.razaoSocial,
        score: Math.min(100, score),
        matchedProductsCount: productMatchCount,
        reason: matchedReasons.join(" · ") || sup.categoria || "Compatível",
      });
    }
  }

  return recommendations.sort((a, b) => b.score - a.score);
}
