import type { KanbanStageId, Tender, TenderStatus } from "../types";

export interface KanbanStageDefinition {
  id: KanbanStageId;
  label: string;
  shortLabel: string;
  pesoProbabilidade: number; // 0..1
  badgeClass: string;
  headerBgClass: string;
  defaultTenderStatus: TenderStatus;
}

export const KANBAN_STAGES: KanbanStageDefinition[] = [
  {
    id: "prospeccao",
    label: "1. Prospecção / Radar",
    shortLabel: "Prospecção",
    pesoProbabilidade: 0.15,
    badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
    headerBgClass: "bg-slate-50 border-slate-200",
    defaultTenderStatus: "Em Cotação",
  },
  {
    id: "analise_cotacao",
    label: "2. Em Análise & Cotação",
    shortLabel: "Análise/Cotação",
    pesoProbabilidade: 0.3,
    badgeClass: "bg-blue-50 text-blue-800 border-blue-200",
    headerBgClass: "bg-blue-50/70 border-blue-200",
    defaultTenderStatus: "Em Cotação",
  },
  {
    id: "aguardando_aprovacao",
    label: "3. Aguardando Aprovação",
    shortLabel: "Aprovação",
    pesoProbabilidade: 0.5,
    badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
    headerBgClass: "bg-amber-50/70 border-amber-200",
    defaultTenderStatus: "Aguardando Aprovação Financeira",
  },
  {
    id: "aprovado_disputa",
    label: "4. Aprovado p/ Disputa",
    shortLabel: "Aprovado",
    pesoProbabilidade: 0.7,
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    headerBgClass: "bg-indigo-50/70 border-indigo-200",
    defaultTenderStatus: "Aprovado para Disputa",
  },
  {
    id: "em_disputa",
    label: "5. Em Disputa / Aguardando",
    shortLabel: "Em Disputa",
    pesoProbabilidade: 0.85,
    badgeClass: "bg-cyan-50 text-cyan-900 border-cyan-200",
    headerBgClass: "bg-cyan-50/70 border-cyan-200",
    defaultTenderStatus: "Aprovado para Disputa",
  },
  {
    id: "vencida",
    label: "6. Vencida / Homologada",
    shortLabel: "Vencida",
    pesoProbabilidade: 1,
    badgeClass: "bg-emerald-50 text-emerald-900 border-emerald-200",
    headerBgClass: "bg-emerald-50/70 border-emerald-200",
    defaultTenderStatus: "Aprovado para Disputa",
  },
  {
    id: "perdida",
    label: "7. Perdida / Cancelada",
    shortLabel: "Perdida",
    pesoProbabilidade: 0,
    badgeClass: "bg-rose-50 text-rose-900 border-rose-200",
    headerBgClass: "bg-rose-50/70 border-rose-200",
    defaultTenderStatus: "Ajuste Solicitado",
  },
];

export const KANBAN_STAGE_MAP: Record<KanbanStageId, KanbanStageDefinition> = KANBAN_STAGES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<KanbanStageId, KanbanStageDefinition>
);

export function resolveTenderKanbanStage(tender: Tender): KanbanStageId {
  if (tender.kanbanStage && KANBAN_STAGE_MAP[tender.kanbanStage]) {
    return tender.kanbanStage;
  }
  const res = (tender.resultado || "").toLowerCase();
  if (/ganho|venc|homolog|adjudic/.test(res)) return "vencida";
  if (/perd|fracass|desclass|inabilit|cancel|revog|deserta/.test(res)) return "perdida";
  if (tender.status === "Aguardando Aprovação Financeira") return "aguardando_aprovacao";
  if (tender.status === "Aprovado para Disputa") {
    if ((tender.historicoLances?.length || 0) > 0 || (tender.executedPortalBids?.length || 0) > 0) {
      return "em_disputa";
    }
    return "aprovado_disputa";
  }
  const hasItemsCost = (tender.itens || []).some((it) => Number(it.custoFornecedor) > 0);
  if (hasItemsCost || (tender.quoteRequests?.length || 0) > 0) {
    return "analise_cotacao";
  }
  return "prospeccao";
}

export interface KanbanStageMetric {
  stage: KanbanStageDefinition;
  count: number;
  valorBruto: number;
  valorPonderado: number;
  tenders: Tender[];
}

export function computeKanbanStageMetrics(tenders: Tender[]): {
  stages: KanbanStageMetric[];
  totalBruto: number;
  totalPonderado: number;
} {
  const grouped = new Map<KanbanStageId, Tender[]>();
  for (const s of KANBAN_STAGES) grouped.set(s.id, []);

  for (const t of tenders) {
    const st = resolveTenderKanbanStage(t);
    grouped.get(st)?.push(t);
  }

  let totalBruto = 0;
  let totalPonderado = 0;

  const stages: KanbanStageMetric[] = KANBAN_STAGES.map((stage) => {
    const list = grouped.get(stage.id) || [];
    const valorBruto = list.reduce((acc, t) => {
      const base =
        stage.id === "vencida" && Number(t.valorFinalVencedor) > 0
          ? Number(t.valorFinalVencedor)
          : Number(t.valorEstimado) || 0;
      return acc + base;
    }, 0);
    const valorPonderado = valorBruto * stage.pesoProbabilidade;
    totalBruto += valorBruto;
    totalPonderado += valorPonderado;
    return {
      stage,
      count: list.length,
      valorBruto,
      valorPonderado,
      tenders: list,
    };
  });

  return { stages, totalBruto, totalPonderado };
}

export interface ConversionGroupStat {
  chave: string;
  total: number;
  vencidas: number;
  perdidas: number;
  emAndamento: number;
  taxaConversaoPerc: number; // vencidas / (vencidas + perdidas) * 100
  valorVencido: number;
}

export function inferTenderModality(tender: Tender): string {
  const txt = `${tender.numeroPregao || ""} ${tender.criterioJulgamento || ""} ${tender.objeto || ""}`.toLowerCase();
  if (/\bdispensa\b|\bdi\s*\d/.test(txt)) return "Dispensa Eletrônica";
  if (/inexig/.test(txt)) return "Inexigibilidade";
  if (/concorr[eê]ncia/.test(txt)) return "Concorrência";
  if (/tomada de pre[cç]o/.test(txt)) return "Tomada de Preços";
  if (/ades[aã]o|carona/.test(txt)) return "Adesão / Carona ARP";
  if (/srp|registro de pre[cç]os/.test(txt)) return "Pregão SRP";
  return "Pregão Eletrônico";
}

function buildConversionBy(
  tenders: Tender[],
  selector: (t: Tender) => string
): ConversionGroupStat[] {
  const map = new Map<string, ConversionGroupStat>();

  for (const t of tenders) {
    const key = selector(t).trim() || "Não informado";
    const stage = resolveTenderKanbanStage(t);
    const cur = map.get(key) || {
      chave: key,
      total: 0,
      vencidas: 0,
      perdidas: 0,
      emAndamento: 0,
      taxaConversaoPerc: 0,
      valorVencido: 0,
    };
    cur.total += 1;
    if (stage === "vencida") {
      cur.vencidas += 1;
      cur.valorVencido +=
        Number(t.valorFinalVencedor) > 0
          ? Number(t.valorFinalVencedor)
          : Number(t.valorEstimado) || 0;
    } else if (stage === "perdida") {
      cur.perdidas += 1;
    } else {
      cur.emAndamento += 1;
    }
    map.set(key, cur);
  }

  return Array.from(map.values())
    .map((item) => {
      const decididas = item.vencidas + item.perdidas;
      return {
        ...item,
        taxaConversaoPerc: decididas > 0 ? (item.vencidas / decididas) * 100 : 0,
      };
    })
    .sort((a, b) => b.taxaConversaoPerc - a.taxaConversaoPerc || b.total - a.total);
}

export function computeKanbanConversionStats(tenders: Tender[]): {
  overallTaxaConversaoPerc: number;
  totalDecididas: number;
  totalVencidas: number;
  totalPerdidas: number;
  porOrgao: ConversionGroupStat[];
  porModalidade: ConversionGroupStat[];
} {
  let totalVencidas = 0;
  let totalPerdidas = 0;
  for (const t of tenders) {
    const st = resolveTenderKanbanStage(t);
    if (st === "vencida") totalVencidas++;
    else if (st === "perdida") totalPerdidas++;
  }
  const totalDecididas = totalVencidas + totalPerdidas;
  return {
    overallTaxaConversaoPerc:
      totalDecididas > 0 ? (totalVencidas / totalDecididas) * 100 : 0,
    totalDecididas,
    totalVencidas,
    totalPerdidas,
    porOrgao: buildConversionBy(tenders, (t) => t.orgao),
    porModalidade: buildConversionBy(tenders, (t) => inferTenderModality(t)),
  };
}

export function validateKanbanTransition(
  targetStage: KanbanStageId,
  motivoPerda?: string
): { ok: boolean; error?: string } {
  if (targetStage === "perdida") {
    const clean = String(motivoPerda || "").trim();
    if (clean.length < 3) {
      return {
        ok: false,
        error: "Informe o motivo obrigatório da perda/cancelamento (mínimo 3 caracteres).",
      };
    }
  }
  return { ok: true };
}

export function buildKanbanTransitionPatch(
  tender: Tender,
  targetStage: KanbanStageId,
  motivoPerda?: string
): {
  patch: Partial<Tender>;
  fromStage: KanbanStageId;
  toStage: KanbanStageId;
  auditSummary: string;
} {
  const fromStage = resolveTenderKanbanStage(tender);
  const stageDef = KANBAN_STAGE_MAP[targetStage];
  const nowIso = new Date().toISOString();

  let nextResultado = tender.resultado;
  if (targetStage === "vencida") {
    if (!/ganho|venc|homolog|adjudic/i.test(tender.resultado || "")) {
      nextResultado = "Ganho / Homologado";
    }
  } else if (targetStage === "perdida") {
    nextResultado = "Perdida";
  } else if (/perd|ganho|venc|homolog/i.test(tender.resultado || "")) {
    nextResultado = "Em Andamento";
  }

  const cleanMotivo = targetStage === "perdida" ? String(motivoPerda || "").trim() : undefined;

  const patch: Partial<Tender> = {
    kanbanStage: targetStage,
    status: stageDef.defaultTenderStatus,
    resultado: nextResultado,
    motivoPerda: cleanMotivo ?? (targetStage === "perdida" ? tender.motivoPerda : undefined),
    kanbanAtualizadoEm: nowIso,
  };

  const fromLabel = KANBAN_STAGE_MAP[fromStage]?.shortLabel || fromStage;
  const toLabel = stageDef.shortLabel;
  const auditSummary =
    targetStage === "perdida"
      ? `Moveu ${tender.numeroPregao} no Funil Kanban de "${fromLabel}" para "${toLabel}". Motivo: ${cleanMotivo}`
      : `Moveu ${tender.numeroPregao} no Funil Kanban de "${fromLabel}" para "${toLabel}".`;

  return {
    patch,
    fromStage,
    toStage: targetStage,
    auditSummary,
  };
}
