import { publishNotificationsBatch } from "../services/notificationHub";
import type {
  FinancialRecord,
  LogisticsDelivery,
  Supplier,
  SupplierScorecardEntry,
  SupplierScorecardWeights,
  Tender,
  WarrantyServiceTicket,
} from "../types";

export const DEFAULT_SCORECARD_WEIGHTS: SupplierScorecardWeights = {
  pesoPreco: 35,
  pesoPrazo: 25,
  pesoQualidade: 25,
  pesoResposta: 15,
  notaMinimaAlerta: 65,
  alertaQuedaPts: 12,
};

const WEIGHTS_STORAGE_KEY = "nexlic_supplier_scorecard_weights_v1";
const SNAPSHOT_STORAGE_KEY = "nexlic_supplier_scorecard_snapshot_v1";

export function loadScorecardWeights(): SupplierScorecardWeights {
  try {
    if (typeof localStorage === "undefined") return DEFAULT_SCORECARD_WEIGHTS;
    const raw = localStorage.getItem(WEIGHTS_STORAGE_KEY);
    if (!raw) return DEFAULT_SCORECARD_WEIGHTS;
    const parsed = JSON.parse(raw) as Partial<SupplierScorecardWeights>;
    return {
      pesoPreco: Number(parsed.pesoPreco) || DEFAULT_SCORECARD_WEIGHTS.pesoPreco,
      pesoPrazo: Number(parsed.pesoPrazo) || DEFAULT_SCORECARD_WEIGHTS.pesoPrazo,
      pesoQualidade: Number(parsed.pesoQualidade) || DEFAULT_SCORECARD_WEIGHTS.pesoQualidade,
      pesoResposta: Number(parsed.pesoResposta) || DEFAULT_SCORECARD_WEIGHTS.pesoResposta,
      notaMinimaAlerta: Number(parsed.notaMinimaAlerta) || DEFAULT_SCORECARD_WEIGHTS.notaMinimaAlerta,
      alertaQuedaPts: Number(parsed.alertaQuedaPts) || DEFAULT_SCORECARD_WEIGHTS.alertaQuedaPts,
    };
  } catch {
    return DEFAULT_SCORECARD_WEIGHTS;
  }
}

export function saveScorecardWeights(weights: SupplierScorecardWeights): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(WEIGHTS_STORAGE_KEY, JSON.stringify(weights));
  } catch {
    // ignore storage quota errors
  }
}

function normSupplierKey(name: string): string {
  return String(name || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function clamp100(val: number): number {
  return Math.max(0, Math.min(100, Number(val.toFixed(1))));
}

function classifyScore(score: number): SupplierScorecardEntry["classificacao"] {
  if (score >= 85) return "A (Preferencial)";
  if (score >= 70) return "B (Regular)";
  if (score >= 55) return "C (Atenção)";
  return "D (Crítico)";
}

export interface ComputeScorecardParams {
  suppliers: Supplier[];
  tenders: Tender[];
  financialRecords: FinancialRecord[];
  deliveries: LogisticsDelivery[];
  warrantyTickets: WarrantyServiceTicket[];
  weights?: SupplierScorecardWeights;
  previousScores?: Record<string, number>;
}

export function computeSupplierScorecards(params: ComputeScorecardParams): SupplierScorecardEntry[] {
  const w = params.weights || DEFAULT_SCORECARD_WEIGHTS;
  const totalWeight = Math.max(1, w.pesoPreco + w.pesoPrazo + w.pesoQualidade + w.pesoResposta);

  // Market reference prices by product keyword from tenders & suppliers
  const tenderRefByDesc = new Map<string, number>();
  for (const t of params.tenders) {
    for (const it of t.itens || []) {
      const k = normSupplierKey(it.descricao).slice(0, 28);
      if (k && it.valorRef > 0) {
        tenderRefByDesc.set(k, it.valorRef);
      }
    }
  }

  return params.suppliers
    .map((sup) => {
      const supNameKey = normSupplierKey(sup.nomeFantasia || sup.razaoSocial);
      const supRazaoKey = normSupplierKey(sup.razaoSocial);
      const matchesSup = (candidate?: string) => {
        const k = normSupplierKey(candidate || "");
        if (!k) return false;
        return k === supNameKey || k === supRazaoKey || k.includes(supNameKey) || supNameKey.includes(k);
      };

      const historicoPedidos: SupplierScorecardEntry["historicoPedidos"] = [];

      // 1) PREÇO vs MERCADO (produtos + cotações em licitações)
      const diffsPct: number[] = [];
      for (const prod of sup.produtos || []) {
        if (prod.preco <= 0) continue;
        const pKey = normSupplierKey(prod.nome).slice(0, 28);
        const marketRef = tenderRefByDesc.get(pKey);
        if (marketRef && marketRef > 0) {
          diffsPct.push(((marketRef - prod.preco) / marketRef) * 100);
        }
      }
      for (const t of params.tenders) {
        for (const it of t.itens || []) {
          for (const cot of it.cotacoes || []) {
            if (!matchesSup(cot.fornecedor) || cot.precoUnitario <= 0) continue;
            if (it.valorRef > 0) {
              const landed = cot.precoUnitario + (cot.frete || 0);
              diffsPct.push(((it.valorRef - landed) / it.valorRef) * 100);
            }
          }
        }
      }
      const avgSavings =
        diffsPct.length > 0 ? diffsPct.reduce((a, b) => a + b, 0) / diffsPct.length : null;
      const scorePreco =
        avgSavings === null
          ? clamp100(65 + Math.min(20, (sup.produtos?.length || 0) * 3))
          : clamp100(70 + avgSavings * 1.2);

      // 2) PRAZO CUMPRIDO (Entregas ligadas ao CNPJ/fornecedor das compras ou ocorrências)
      const supPurchases = params.financialRecords.filter(
        (fr) => matchesSup(fr.fornecedor) || (sup.cnpj && fr.fornecedorCnpj === sup.cnpj)
      );
      let onTimeCount = 0;
      let deliveryCount = 0;

      for (const fr of supPurchases) {
        historicoPedidos.push({
          id: fr.id,
          data: fr.dataRegistro || fr.dataEmissao || "",
          referencia: fr.numeroNfCompra || fr.numeroPregao || fr.id,
          tipo: "Compra/NF",
          resumo: `${fr.itensCobertos || "Compra"} (${fr.numeroPregao || "Avulso"})`,
          status: fr.statusRecebimento || "Registrado",
        });

        const linkedDeliv = params.deliveries.find(
          (d) => (fr.licitacaoId && d.licitacaoId === fr.licitacaoId) || (fr.numeroPregao && d.numeroPregao === fr.numeroPregao)
        );
        if (linkedDeliv) {
          deliveryCount += 1;
          const late = linkedDeliv.status === "Atrasada" || linkedDeliv.status === "Devolvida / Recusada";
          if (!late) onTimeCount += 1;
          historicoPedidos.push({
            id: linkedDeliv.id,
            data: linkedDeliv.dataEfetivaEntrega || linkedDeliv.prazoPrevistoEntrega || linkedDeliv.criadoEm,
            referencia: linkedDeliv.numeroEmpenho || linkedDeliv.numeroNfe || linkedDeliv.id,
            tipo: "Entrega",
            resumo: `${linkedDeliv.orgao} — ${linkedDeliv.status}`,
            status: linkedDeliv.status,
          });
        }
      }

      const lateIncidents = (sup.ocorrencias || []).filter((o) =>
        `${o.tipo} ${o.observacao}`.toLowerCase().includes("atras")
      ).length;
      const taxaPrazo =
        deliveryCount > 0
          ? (onTimeCount / deliveryCount) * 100
          : supPurchases.length > 0
            ? Math.max(40, 92 - lateIncidents * 15)
            : null;
      const scorePrazo =
        taxaPrazo !== null
          ? clamp100(taxaPrazo - lateIncidents * 8)
          : clamp100(75 + ((sup.avaliacao || 4) - 3) * 8 - lateIncidents * 12);

      // 3) DEVOLUÇÕES & QUALIDADE (WarrantyServiceTicket + ocorrências)
      const tickets = params.warrantyTickets.filter((tk) => matchesSup(tk.fornecedor));
      for (const tk of tickets) {
        historicoPedidos.push({
          id: tk.id,
          data: tk.dataAbertura,
          referencia: tk.numeroNf || tk.numeroPregao || tk.id,
          tipo: "Garantia/Devolução",
          resumo: `${tk.tipo}: ${tk.itemDescricao} (${tk.status})`,
          status: tk.status,
        });
      }
      for (const oc of sup.ocorrencias || []) {
        historicoPedidos.push({
          id: oc.id,
          data: oc.data,
          referencia: oc.edital || oc.id,
          tipo: "Ocorrência",
          resumo: `${oc.tipo}: ${oc.observacao}`,
          status: "Registrada",
        });
      }
      const returnsCount = tickets.filter((tk) => tk.tipo === "Devolução" || tk.tipo === "Defeito").length;
      const qualityPenalty = returnsCount * 14 + tickets.length * 5 + (sup.ocorrencias?.length || 0) * 10;
      const scoreQualidade = clamp100(96 - qualityPenalty);

      // 4) RESPOSTA A COTAÇÕES (RFQs)
      let rfqsEnviadas = 0;
      let rfqsRespondidas = 0;
      for (const t of params.tenders) {
        for (const req of t.quoteRequests || []) {
          if (req.supplierId === sup.id || matchesSup(req.supplierName)) {
            rfqsEnviadas += 1;
            if (req.status === "Respondido") rfqsRespondidas += 1;
            historicoPedidos.push({
              id: req.id,
              data: req.enviadoEm,
              referencia: t.numeroPregao,
              tipo: "Cotação RFQ",
              resumo: `${req.itemNumeros.length} item(ns) • Canal ${req.canal.toUpperCase()}`,
              status: req.status,
            });
          }
        }
      }
      const taxaResposta = rfqsEnviadas > 0 ? (rfqsRespondidas / rfqsEnviadas) * 100 : null;
      const scoreResposta =
        taxaResposta !== null ? clamp100(40 + taxaResposta * 0.6) : clamp100(70);

      const scoreTotal = clamp100(
        (scorePreco * w.pesoPreco +
          scorePrazo * w.pesoPrazo +
          scoreQualidade * w.pesoQualidade +
          scoreResposta * w.pesoResposta) /
          totalWeight
      );

      const prev = params.previousScores?.[sup.id];
      const deltaAnterior = typeof prev === "number" ? Number((scoreTotal - prev).toFixed(1)) : null;
      const droppedSignificantly = deltaAnterior !== null && deltaAnterior <= -Math.abs(w.alertaQuedaPts);
      const belowFloor = scoreTotal < w.notaMinimaAlerta;
      const alertaQueda = belowFloor || droppedSignificantly;
      const motivoAlerta = belowFloor
        ? `Nota ${scoreTotal} abaixo do mínimo configurado (${w.notaMinimaAlerta}).`
        : droppedSignificantly
          ? `Queda de ${Math.abs(deltaAnterior!).toFixed(1)} pts no scorecard.`
          : undefined;

      historicoPedidos.sort((a, b) => String(b.data || "").localeCompare(String(a.data || "")));

      return {
        supplierId: sup.id,
        supplierName: sup.nomeFantasia || sup.razaoSocial,
        cnpj: sup.cnpj || "-",
        categoria: sup.categoria || "Geral",
        scoreTotal,
        scorePreco,
        scorePrazo,
        scoreQualidade,
        scoreResposta,
        classificacao: classifyScore(scoreTotal),
        deltaAnterior,
        alertaQueda,
        motivoAlerta,
        metricas: {
          itensCotados: diffsPct.length,
          economiaMediaVsMercadoPerc: avgSavings !== null ? Number(avgSavings.toFixed(1)) : null,
          pedidosAnalisados: supPurchases.length + deliveryCount,
          taxaPrazoCumpridoPerc: taxaPrazo !== null ? Number(taxaPrazo.toFixed(1)) : null,
          chamadosQualidadeDevolucoes: tickets.length,
          ocorrenciasCount: sup.ocorrencias?.length || 0,
          rfqsEnviadas,
          rfqsRespondidas,
          taxaRespostaPerc: taxaResposta !== null ? Number(taxaResposta.toFixed(1)) : null,
        },
        historicoPedidos: historicoPedidos.slice(0, 20),
      };
    })
    .sort((a, b) => b.scoreTotal - a.scoreTotal);
}

export async function evaluateAndNotifyScoreDrops(
  empresaId: string,
  entries: SupplierScorecardEntry[]
): Promise<void> {
  const prevRaw =
    typeof localStorage !== "undefined" ? localStorage.getItem(SNAPSHOT_STORAGE_KEY) : null;
  const prevScores: Record<string, number> = prevRaw ? JSON.parse(prevRaw) : {};
  const inputs = entries
    .filter((e) => e.alertaQueda)
    .map((e) => ({
      dedupKey: `supplier-score-drop:${e.supplierId}:${Math.round(e.scoreTotal)}`,
      modulo: "Fornecedores",
      severidade: (e.scoreTotal < 55 ? "critical" : "warning") as "critical" | "warning",
      titulo: `Scorecard em queda: ${e.supplierName} (${e.scoreTotal.toFixed(0)}/100)`,
      mensagem:
        e.motivoAlerta ||
        `Fornecedor ${e.supplierName} atingiu classificação ${e.classificacao}. Revise entregas, devoluções e cotações.`,
      dados: { supplierId: e.supplierId, scoreTotal: e.scoreTotal },
    }));

  if (inputs.length > 0) {
    await publishNotificationsBatch(empresaId, inputs);
  }

  if (typeof localStorage !== "undefined" && entries.length > 0) {
    const nextMap: Record<string, number> = { ...prevScores };
    for (const e of entries) {
      nextMap[e.supplierId] = e.scoreTotal;
    }
    try {
      localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(nextMap));
    } catch {
      // ignore quota errors
    }
  }
}
