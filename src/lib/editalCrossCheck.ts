import { ensureMandatoryComplianceDocs, getComplianceDocSemaphore } from "../data/seed";
import { normalizeRadarText } from "./radarCompatibility";
import { parseLocalDateEndOfDay, toLocalISO } from "./dates";
import type {
  ComplianceDoc,
  EditalPortalDivergenceRow,
  InventoryItem,
  OfferAnalysisItem,
  Supplier,
  TenderRequirementCategory,
} from "../types";

export interface RequirementMatchInput {
  categoria: TenderRequirementCategory;
  titulo: string;
  descricao: string;
  obrigatorio: boolean;
  documentoSugeridoId?: string;
  clausulaOuPagina?: string;
}

export interface RequirementCrossCheckResult {
  req: RequirementMatchInput;
  status: "ok" | "expiring" | "missing";
  label: string;
  matchedDoc?: ComplianceDoc;
}

export interface ItemCrossCheckResult {
  item: OfferAnalysisItem;
  matchedInventory?: {
    id: string;
    nome: string;
    sku: string;
    disponivel: number;
    unidade: string;
    custoUnitario: number;
  };
  matchedSupplier?: {
    supplierId: string;
    supplierName: string;
    productName: string;
    precoReferencia: number;
  };
}

export interface EditalReadinessSummary {
  docsEvaluation: RequirementCrossCheckResult[];
  docsOk: number;
  docsExpiring: number;
  docsMissing: number;
  docsTotal: number;
  mandatoryPendingCount: number;
  readinessPercent: number;
  itemsEvaluation: ItemCrossCheckResult[];
  itemsWithStockCount: number;
  itemsWithSupplierCount: number;
}

export function matchComplianceDocForRequirement(
  req: RequirementMatchInput,
  vaultDocs: ComplianceDoc[]
): ComplianceDoc | undefined {
  if (req.documentoSugeridoId) {
    const direct = vaultDocs.find((d) => d.id === req.documentoSugeridoId);
    if (direct) return direct;
  }

  const target = normalizeRadarText(`${req.titulo} ${req.descricao}`);
  if (target.includes("fgts") || target.includes("crf")) {
    return vaultDocs.find((d) => d.id === "fixed-doc-fgts");
  }
  if (target.includes("trabalhista") || target.includes("cndt")) {
    return vaultDocs.find((d) => d.id === "fixed-doc-cndt");
  }
  if (
    target.includes("federal") ||
    target.includes("pgfn") ||
    target.includes("receita") ||
    target.includes("inss")
  ) {
    return vaultDocs.find((d) => d.id === "fixed-doc-federal");
  }
  if (target.includes("estadual") || target.includes("icms") || target.includes("sefaz")) {
    return vaultDocs.find((d) => d.id === "fixed-doc-estadual-ba");
  }
  if (target.includes("municipal") || target.includes("iss") || target.includes("mobiliaria")) {
    return vaultDocs.find((d) => d.id === "fixed-doc-municipal");
  }
  if (
    target.includes("contrato social") ||
    target.includes("cartao cnpj") ||
    target.includes("ato constitutivo") ||
    req.categoria === "Habilitação Jurídica"
  ) {
    return vaultDocs.find((d) => d.id === "fixed-doc-contrato-cnpj");
  }

  const words = target.split(" ").filter((w) => w.length > 3);
  return vaultDocs.find((d) => {
    const dn = normalizeRadarText(`${d.nome} ${d.orgaoEmissor}`);
    const hits = words.filter((w) => dn.includes(w));
    return hits.length >= 2;
  });
}

export function evaluateEditalCrossCheck(
  exigencias: RequirementMatchInput[],
  itens: OfferAnalysisItem[],
  complianceDocs: ComplianceDoc[],
  inventory: InventoryItem[],
  suppliers: Supplier[],
  sessionDateIso?: string
): EditalReadinessSummary {
  const vaultDocs = ensureMandatoryComplianceDocs(complianceDocs);
  const sessionDateStr = sessionDateIso ? toLocalISO(sessionDateIso) : "";
  const sessionEndDate = sessionDateStr ? parseLocalDateEndOfDay(sessionDateStr) : null;
  const sessionTimeMs = sessionEndDate ? sessionEndDate.getTime() : Date.now();

  const docsEvaluation: RequirementCrossCheckResult[] = exigencias.map((req) => {
    const doc = matchComplianceDocForRequirement(req, vaultDocs);
    const sem = doc ? getComplianceDocSemaphore(doc) : null;
    if (!doc || !sem?.hasFile) {
      return {
        req,
        status: "missing",
        label: "Pendente no Cofre",
        matchedDoc: doc,
      };
    }

    if (doc.validade) {
      const valEnd = parseLocalDateEndOfDay(toLocalISO(doc.validade));
      const valMs = valEnd ? valEnd.getTime() : NaN;
      if (Number.isFinite(valMs) && (valMs < Date.now() || valMs < sessionTimeMs)) {
        return {
          req,
          status: "expiring",
          label: "Vence antes/na sessão",
          matchedDoc: doc,
        };
      }
    }

    return {
      req,
      status: "ok",
      label: "Atende (Válido)",
      matchedDoc: doc,
    };
  });

  const docsOk = docsEvaluation.filter((d) => d.status === "ok").length;
  const docsExpiring = docsEvaluation.filter((d) => d.status === "expiring").length;
  const docsMissing = docsEvaluation.filter((d) => d.status === "missing").length;
  const docsTotal = docsEvaluation.length;
  const mandatoryPendingCount = docsEvaluation.filter(
    (d) => d.req.obrigatorio && d.status !== "ok"
  ).length;
  const readinessPercent = docsTotal > 0 ? Math.round((docsOk / docsTotal) * 100) : 0;

  const itemsEvaluation: ItemCrossCheckResult[] = itens.map((item) => {
    const descNorm = normalizeRadarText(item.descricao);
    const descTokens = descNorm.split(" ").filter((t) => t.length >= 4);

    let matchedInv: ItemCrossCheckResult["matchedInventory"];
    for (const inv of inventory) {
      const invNorm = normalizeRadarText(inv.nome);
      const skuNorm = normalizeRadarText(inv.sku);
      const invTokens = invNorm.split(" ").filter((t) => t.length >= 4);
      const hits = invTokens.filter((t) => descNorm.includes(t));
      const matched =
        (invNorm.length >= 5 && descNorm.includes(invNorm)) ||
        (skuNorm.length >= 4 && descNorm.includes(skuNorm)) ||
        hits.length >= 2 ||
        (invTokens.length === 1 && hits.length === 1 && invTokens[0].length >= 5) ||
        (descTokens.length === 1 && invNorm.includes(descTokens[0]));

      if (matched) {
        const reserved = (inv.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
        const disponivel = Math.max(0, (Number(inv.quantidadeAtual) || 0) - reserved);
        matchedInv = {
          id: inv.id,
          nome: inv.nome,
          sku: inv.sku,
          disponivel,
          unidade: inv.unidade,
          custoUnitario: Number(inv.custoMedioUnitario) || 0,
        };
        break;
      }
    }

    let matchedSup: ItemCrossCheckResult["matchedSupplier"];
    for (const sup of suppliers) {
      for (const prod of sup.produtos || []) {
        const prodNorm = normalizeRadarText(prod.nome);
        const prodTokens = prodNorm.split(" ").filter((t) => t.length >= 4);
        const hits = prodTokens.filter((t) => descNorm.includes(t));
        const matched =
          (prodNorm.length >= 5 && descNorm.includes(prodNorm)) ||
          hits.length >= 2 ||
          (prodTokens.length === 1 && hits.length === 1 && prodTokens[0].length >= 5);
        if (matched) {
          matchedSup = {
            supplierId: sup.id,
            supplierName: sup.nomeFantasia || sup.razaoSocial,
            productName: prod.nome,
            precoReferencia: Number(prod.preco) || 0,
          };
          break;
        }
      }
      if (matchedSup) break;
    }

    return {
      item,
      matchedInventory: matchedInv,
      matchedSupplier: matchedSup,
    };
  });

  const itemsWithStockCount = itemsEvaluation.filter((i) => Boolean(i.matchedInventory)).length;
  const itemsWithSupplierCount = itemsEvaluation.filter((i) => Boolean(i.matchedSupplier)).length;

  return {
    docsEvaluation,
    docsOk,
    docsExpiring,
    docsMissing,
    docsTotal,
    mandatoryPendingCount,
    readinessPercent,
    itemsEvaluation,
    itemsWithStockCount,
    itemsWithSupplierCount,
  };
}

export interface PortalComparisonInputItem {
  itemNumero?: number;
  descricao: string;
  unidade?: string;
  qtd?: number;
}

function tokenizeCompare(text: string): string[] {
  return normalizeRadarText(text)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
}

function extractNumbersAndUnits(text: string): string[] {
  const norm = normalizeRadarText(text);
  const matches = norm.match(/\b\d+(?:[.,]\d+)?\s*(?:w|v|va|mah|ah|gb|tb|mb|kg|g|ml|l|mm|cm|m|pol|hz|rpm|un|cx|pct)?\b/g);
  return matches ? Array.from(new Set(matches.map((m) => m.trim()))) : [];
}

/**
 * Compara a descrição oficial do Edital/TR contra a descrição resumida publicada no Portal (PNCP / Compras.gov).
 * Nota 1 = Idênticas | 2 = Pequena diferença de redação | 3 = Divergência relevante | 4 = Alta divergência | 5 = Produto/escopo diferente.
 * Regra de ouro: quando nota >= 3, orientar cotação exclusivamente pela descrição oficial do Edital.
 */
export function compareEditalVsPortalDescriptions(
  editalItems: PortalComparisonInputItem[],
  portalItems: PortalComparisonInputItem[]
): EditalPortalDivergenceRow[] {
  if (!editalItems.length && !portalItems.length) return [];

  const rows: EditalPortalDivergenceRow[] = [];
  const usedPortalIndices = new Set<number>();

  editalItems.forEach((edItem, idx) => {
    const num = Number(edItem.itemNumero) || idx + 1;
    let portalIdx = portalItems.findIndex(
      (p, pIdx) => !usedPortalIndices.has(pIdx) && Number(p.itemNumero) === num
    );
    if (portalIdx === -1 && idx < portalItems.length && !usedPortalIndices.has(idx)) {
      portalIdx = idx;
    }

    const portalItem = portalIdx >= 0 ? portalItems[portalIdx] : undefined;
    if (portalIdx >= 0) usedPortalIndices.add(portalIdx);

    const descEdital = `${edItem.descricao || ""}${edItem.unidade ? ` (${edItem.unidade})` : ""}`.trim();
    const descPortal = portalItem
      ? `${portalItem.descricao || ""}${portalItem.unidade ? ` (${portalItem.unidade})` : ""}`.trim()
      : "Item não localizado na listagem publicada no Portal";

    if (!portalItem) {
      rows.push({
        itemNumero: num,
        descricaoEdital: descEdital,
        descricaoPortal: descPortal,
        notaDivergencia: 4,
        alertaRegraOuro: true,
        diferencas: ["Item presente no Edital/TR sem correspondência direta no Portal."],
        recomendacao: "Regra de ouro: cote pela descrição do Edital e confirme numeração de lote/item no portal.",
      });
      return;
    }

    const edTokens = tokenizeCompare(edItem.descricao);
    const ptTokens = tokenizeCompare(portalItem.descricao);
    const edSet = new Set(edTokens);
    const ptSet = new Set(ptTokens);
    const intersection = Array.from(edSet).filter((t) => ptSet.has(t));
    const unionCount = new Set([...edTokens, ...ptTokens]).size || 1;
    const jaccard = intersection.length / unionCount;
    const containment = edSet.size > 0 ? intersection.length / edSet.size : 0;
    const similarity = Math.max(jaccard, containment * 0.85);

    const diferencas: string[] = [];
    const edSpecs = extractNumbersAndUnits(edItem.descricao);
    const ptSpecs = extractNumbersAndUnits(portalItem.descricao);
    const missingSpecs = edSpecs.filter((s) => s.length >= 2 && !ptSpecs.includes(s));
    if (missingSpecs.length > 0) {
      diferencas.push(`Especificações técnicas do Edital ausentes/distintas no Portal: ${missingSpecs.slice(0, 4).join(", ")}`);
    }

    const edUn = normalizeRadarText(edItem.unidade || "");
    const ptUn = normalizeRadarText(portalItem.unidade || "");
    const unitMismatch = Boolean(edUn && ptUn && edUn !== ptUn);
    if (unitMismatch) {
      diferencas.push(`Unidade diverge: Edital "${edItem.unidade}" × Portal "${portalItem.unidade}"`);
    }

    const qtyMismatch =
      Number(edItem.qtd) > 0 &&
      Number(portalItem.qtd) > 0 &&
      Number(edItem.qtd) !== Number(portalItem.qtd);
    if (qtyMismatch) {
      diferencas.push(`Quantidade diverge: Edital ${edItem.qtd} × Portal ${portalItem.qtd}`);
    }

    if (edTokens.length >= ptTokens.length + 6) {
      diferencas.push("Descrição no Portal está truncada/genérica em relação ao Termo de Referência.");
    }

    let nota: 1 | 2 | 3 | 4 | 5 = 1;
    if (similarity >= 0.88 && !unitMismatch && !qtyMismatch && missingSpecs.length === 0) {
      nota = 1;
    } else if (similarity >= 0.65 && !unitMismatch && !qtyMismatch && missingSpecs.length <= 1) {
      nota = 2;
    } else if (similarity >= 0.42 && !unitMismatch) {
      nota = 3;
    } else if (similarity >= 0.22) {
      nota = 4;
    } else {
      nota = 5;
    }

    if (qtyMismatch && nota < 4) nota = 4;
    if (unitMismatch && nota < 3) nota = 3;
    if (missingSpecs.length >= 2 && nota < 3) nota = 3;

    if (diferencas.length === 0 && nota > 1) {
      diferencas.push("Redação complementar ou abreviações diferentes entre o PDF do Edital e o Portal.");
    }

    const alertaRegraOuro = nota >= 3;
    const recomendacao = alertaRegraOuro
      ? "Regra de ouro: cote pela descrição do Edital/TR — divergência crítica pode causar desclassificação por especificação ou unidade errada."
      : nota === 2
        ? "Pequena variação textual; confirme apenas detalhes de marca/unidade no Termo de Referência."
        : "Descrições compatíveis entre Edital e Portal.";

    rows.push({
      itemNumero: num,
      descricaoEdital: descEdital,
      descricaoPortal: descPortal,
      notaDivergencia: nota,
      alertaRegraOuro,
      diferencas,
      recomendacao,
    });
  });

  // Items present only on Portal
  portalItems.forEach((pItem, pIdx) => {
    if (usedPortalIndices.has(pIdx)) return;
    const num = Number(pItem.itemNumero) || rows.length + 1;
    rows.push({
      itemNumero: num,
      descricaoEdital: "Item não localizado na leitura atual do Edital/TR",
      descricaoPortal: `${pItem.descricao || ""}${pItem.unidade ? ` (${pItem.unidade})` : ""}`.trim(),
      notaDivergencia: 5,
      alertaRegraOuro: true,
      diferencas: ["Item publicado no Portal sem correspondência direta extraída do Edital."],
      recomendacao: "Regra de ouro: cote pela descrição do Edital e confira o anexo do TR antes de lançar proposta.",
    });
  });

  return rows.sort((a, b) => a.itemNumero - b.itemNumero);
}

