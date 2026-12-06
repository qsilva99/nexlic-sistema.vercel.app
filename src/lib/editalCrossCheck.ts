import { ensureMandatoryComplianceDocs, getComplianceDocSemaphore } from "../data/seed";
import { normalizeRadarText } from "./radarCompatibility";
import { parseLocalDateEndOfDay, toLocalISO } from "./dates";
import type {
  ComplianceDoc,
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
