import { addLocalDays, diffLocalDays, todayLocalISO, toLocalISO } from "./dates";
import { newId } from "./ids";
import { getSupabaseClient } from "./supabaseClient";
import { publishNotificationsBatch } from "../services/notificationHub";
import type {
  ArpContract,
  ContractEmpenhoRecord,
  EmpenhoAlertItem,
  EmpenhoCashflowForecastRow,
  EmpenhoFlowStageEvent,
  EmpenhoStageKey,
  OrganPaymentDelayStats,
} from "../types";

export const EMPENHO_STAGES: ReadonlyArray<{
  key: EmpenhoStageKey;
  label: string;
  shortLabel: string;
  order: number;
}> = [
  { key: "nota_empenho", label: "Nota de Empenho", shortLabel: "1. Empenho", order: 1 },
  { key: "ordem_fornecimento", label: "Ordem de Fornecimento", shortLabel: "2. OF", order: 2 },
  { key: "entrega", label: "Entrega", shortLabel: "3. Entrega", order: 3 },
  { key: "atesto", label: "Atesto", shortLabel: "4. Atesto", order: 4 },
  { key: "pagamento", label: "Pagamento", shortLabel: "5. Pagamento", order: 5 },
];

const STAGE_ORDER_MAP: Record<EmpenhoStageKey, number> = {
  nota_empenho: 1,
  ordem_fornecimento: 2,
  entrega: 3,
  atesto: 4,
  pagamento: 5,
};

export function normalizeOrgaoKey(orgao: string, cnpj?: string): string {
  const digits = String(cnpj || "").replace(/\D/g, "");
  if (digits.length >= 14) return digits;
  return String(orgao || "")
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

export function getStageEvent(
  record: ContractEmpenhoRecord,
  etapa: EmpenhoStageKey
): EmpenhoFlowStageEvent | undefined {
  return [...(record.eventos || [])]
    .filter((e) => e.etapa === etapa)
    .sort((a, b) => a.dataEvento.localeCompare(b.dataEvento))
    .pop();
}

export function computeRealDelayAfterAtesto(
  record: Pick<ContractEmpenhoRecord, "eventos">
): number | null {
  const atesto = record.eventos.find((e) => e.etapa === "atesto");
  const pagamento = record.eventos.find((e) => e.etapa === "pagamento");
  if (!atesto?.dataEvento || !pagamento?.dataEvento) return null;
  const diff = diffLocalDays(pagamento.dataEvento, atesto.dataEvento);
  return diff === null ? null : Math.max(0, diff);
}

export function createEmpenhoFlowRecord(params: {
  contratoId: string;
  licitacaoId?: string;
  numeroEmpenho: string;
  orgao: string;
  cnpjOrgao?: string;
  valorEmpenhado: number;
  prazoPagamentoContratoDias?: number;
  dataNotaEmpenho?: string;
  responsavelNome: string;
  observacao?: string;
}): ContractEmpenhoRecord {
  const nowIso = new Date().toISOString();
  const dataEvento = toLocalISO(params.dataNotaEmpenho || todayLocalISO()) || todayLocalISO();
  return {
    id: newId("emp"),
    contratoId: params.contratoId,
    licitacaoId: params.licitacaoId,
    numeroEmpenho: params.numeroEmpenho.trim(),
    orgao: params.orgao.trim(),
    cnpjOrgao: params.cnpjOrgao?.trim() || undefined,
    valorEmpenhado: Math.max(0, Number(params.valorEmpenhado) || 0),
    prazoPagamentoContratoDias: Math.max(1, Number(params.prazoPagamentoContratoDias ?? 30) || 30),
    etapaAtual: "nota_empenho",
    eventos: [
      {
        id: newId("ev"),
        etapa: "nota_empenho",
        dataEvento,
        responsavelNome: params.responsavelNome.trim() || "Equipe NEXLIC",
        observacao: params.observacao?.trim() || undefined,
        registradoEm: nowIso,
      },
    ],
    diasAtrasoReal: null,
    criadoEm: nowIso,
    atualizadoEm: nowIso,
  };
}

export function advanceEmpenhoStage(
  record: ContractEmpenhoRecord,
  input: {
    etapa: EmpenhoStageKey;
    dataEvento: string;
    responsavelNome: string;
    observacao?: string;
  }
): ContractEmpenhoRecord {
  const cleanDate = toLocalISO(input.dataEvento) || todayLocalISO();
  const nowIso = new Date().toISOString();
  const existingWithoutSameStage = (record.eventos || []).filter(
    (e) => e.etapa !== input.etapa
  );
  const newEvent: EmpenhoFlowStageEvent = {
    id: newId("ev"),
    etapa: input.etapa,
    dataEvento: cleanDate,
    responsavelNome: input.responsavelNome.trim() || "Equipe NEXLIC",
    observacao: input.observacao?.trim() || undefined,
    registradoEm: nowIso,
  };
  const nextEventos = [...existingWithoutSameStage, newEvent].sort(
    (a, b) => STAGE_ORDER_MAP[a.etapa] - STAGE_ORDER_MAP[b.etapa]
  );

  let highestStage: EmpenhoStageKey = record.etapaAtual;
  for (const ev of nextEventos) {
    if (STAGE_ORDER_MAP[ev.etapa] >= STAGE_ORDER_MAP[highestStage]) {
      highestStage = ev.etapa;
    }
  }

  const nextRecord: ContractEmpenhoRecord = {
    ...record,
    etapaAtual: highestStage,
    eventos: nextEventos,
    atualizadoEm: nowIso,
  };
  nextRecord.diasAtrasoReal = computeRealDelayAfterAtesto(nextRecord);
  return nextRecord;
}

export function computeMedianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Number(sorted[mid].toFixed(1));
  return Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(1));
}

export function collectAllEmpenhoFlowRecords(
  arpContracts: ArpContract[]
): ContractEmpenhoRecord[] {
  const list: ContractEmpenhoRecord[] = [];
  for (const contract of arpContracts) {
    for (const emp of contract.empenhosFluxo || []) {
      list.push(emp);
    }
  }
  return list;
}

export function computeOrganDelayStats(
  records: ContractEmpenhoRecord[]
): Record<string, OrganPaymentDelayStats> {
  const grouped = new Map<string, { orgaoNome: string; delays: number[] }>();

  for (const rec of records) {
    const delay =
      rec.diasAtrasoReal !== undefined && rec.diasAtrasoReal !== null
        ? Number(rec.diasAtrasoReal)
        : computeRealDelayAfterAtesto(rec);
    if (delay === null || !Number.isFinite(delay)) continue;
    const key = normalizeOrgaoKey(rec.orgao, rec.cnpjOrgao);
    if (!key) continue;
    const bucket = grouped.get(key) || { orgaoNome: rec.orgao, delays: [] };
    bucket.delays.push(Math.max(0, delay));
    grouped.set(key, bucket);
  }

  const out: Record<string, OrganPaymentDelayStats> = {};
  for (const [key, bucket] of grouped.entries()) {
    const sum = bucket.delays.reduce((a, b) => a + b, 0);
    out[key] = {
      orgaoKey: key,
      orgaoNome: bucket.orgaoNome,
      amostrasCount: bucket.delays.length,
      medianaDiasAposAtesto: computeMedianNumber(bucket.delays),
      mediaDiasAposAtesto: Number((sum / bucket.delays.length).toFixed(1)),
      minDias: Math.min(...bucket.delays),
      maxDias: Math.max(...bucket.delays),
    };
  }
  return out;
}

export function buildCashflowForecasts(
  records: ContractEmpenhoRecord[],
  organStats: Record<string, OrganPaymentDelayStats>,
  referenceDate: string = todayLocalISO()
): EmpenhoCashflowForecastRow[] {
  const rows: EmpenhoCashflowForecastRow[] = [];

  for (const rec of records) {
    if (rec.etapaAtual === "pagamento") continue;
    const atestoEv = getStageEvent(rec, "atesto");
    const entregaEv = getStageEvent(rec, "entrega");
    const ofEv = getStageEvent(rec, "ordem_fornecimento");
    const neEv = getStageEvent(rec, "nota_empenho");

    let baseAtestoDate = referenceDate;
    if (atestoEv?.dataEvento) {
      baseAtestoDate = atestoEv.dataEvento;
    } else if (entregaEv?.dataEvento) {
      baseAtestoDate = addLocalDays(entregaEv.dataEvento, 5) || referenceDate;
    } else if (ofEv?.dataEvento) {
      baseAtestoDate = addLocalDays(ofEv.dataEvento, 12) || referenceDate;
    } else if (neEv?.dataEvento) {
      baseAtestoDate = addLocalDays(neEv.dataEvento, 20) || referenceDate;
    }

    const prazoContrato = Math.max(1, Number(rec.prazoPagamentoContratoDias) || 30);
    const key = normalizeOrgaoKey(rec.orgao, rec.cnpjOrgao);
    const stat = key ? organStats[key] : undefined;
    const medianaOrgaoDias = stat ? stat.medianaDiasAposAtesto : null;

    const previsaoContratoData = addLocalDays(baseAtestoDate, prazoContrato);
    const histDays = medianaOrgaoDias !== null ? Math.round(medianaOrgaoDias) : prazoContrato;
    const previsaoHistoricoData = addLocalDays(baseAtestoDate, histDays);

    const diferencaDias =
      diffLocalDays(previsaoHistoricoData, previsaoContratoData) ?? 0;

    const diffHojeContrato = diffLocalDays(previsaoContratoData, referenceDate);
    const diffHojeHistorico = diffLocalDays(previsaoHistoricoData, referenceDate);

    rows.push({
      empenhoId: rec.id,
      contratoId: rec.contratoId,
      numeroEmpenho: rec.numeroEmpenho,
      orgao: rec.orgao,
      valorEmpenhado: rec.valorEmpenhado,
      etapaAtual: rec.etapaAtual,
      dataBaseAtestoOuPrevisao: baseAtestoDate,
      previsaoContratoData,
      previsaoHistoricoData,
      prazoContratoDias: prazoContrato,
      medianaOrgaoDias,
      diferencaDias,
      atrasadoPeloHistorico: diffHojeHistorico !== null && diffHojeHistorico < 0,
      atrasadoPeloContrato: diffHojeContrato !== null && diffHojeContrato < 0,
    });
  }

  return rows.sort((a, b) =>
    a.previsaoHistoricoData.localeCompare(b.previsaoHistoricoData)
  );
}

export function detectEmpenhoFlowAlerts(
  records: ContractEmpenhoRecord[],
  organStats: Record<string, OrganPaymentDelayStats>,
  referenceDate: string = todayLocalISO(),
  thresholds: { semOfDias?: number; semAtestoDias?: number } = {}
): EmpenhoAlertItem[] {
  const semOfDias = thresholds.semOfDias ?? 5;
  const semAtestoDias = thresholds.semAtestoDias ?? 7;
  const alerts: EmpenhoAlertItem[] = [];

  for (const rec of records) {
    if (rec.etapaAtual === "pagamento") continue;

    const neEv = getStageEvent(rec, "nota_empenho");
    const ofEv = getStageEvent(rec, "ordem_fornecimento");
    const entregaEv = getStageEvent(rec, "entrega");
    const atestoEv = getStageEvent(rec, "atesto");

    if (neEv && !ofEv) {
      const days = diffLocalDays(referenceDate, neEv.dataEvento) ?? 0;
      if (days >= semOfDias) {
        alerts.push({
          id: `emp-alert-of-${rec.id}`,
          dedupKey: `empenho-sem-of-${rec.id}`,
          empenhoId: rec.id,
          numeroEmpenho: rec.numeroEmpenho,
          orgao: rec.orgao,
          tipo: "empenho_sem_of",
          severidade: days >= semOfDias * 2 ? "critical" : "warning",
          titulo: `Empenho ${rec.numeroEmpenho} sem Ordem de Fornecimento (${days}d)`,
          mensagem: `${rec.orgao} emitiu a Nota de Empenho em ${neEv.dataEvento} e ainda não há Ordem de Fornecimento registrada.`,
          diasEmAberto: days,
        });
      }
    }

    if (entregaEv && !atestoEv) {
      const days = diffLocalDays(referenceDate, entregaEv.dataEvento) ?? 0;
      if (days >= semAtestoDias) {
        alerts.push({
          id: `emp-alert-atesto-${rec.id}`,
          dedupKey: `entrega-sem-atesto-${rec.id}`,
          empenhoId: rec.id,
          numeroEmpenho: rec.numeroEmpenho,
          orgao: rec.orgao,
          tipo: "entrega_sem_atesto",
          severidade: days >= semAtestoDias * 2 ? "critical" : "warning",
          titulo: `Entrega sem Atesto há ${days}d (${rec.numeroEmpenho})`,
          mensagem: `Entrega concluída em ${entregaEv.dataEvento} para ${rec.orgao} aguarda atesto para iniciar contagem de pagamento.`,
          diasEmAberto: days,
        });
      }
    }

    if (atestoEv) {
      const daysSinceAtesto = diffLocalDays(referenceDate, atestoEv.dataEvento) ?? 0;
      const key = normalizeOrgaoKey(rec.orgao, rec.cnpjOrgao);
      const stat = key ? organStats[key] : undefined;
      const referenceLimit =
        stat !== undefined
          ? stat.medianaDiasAposAtesto
          : rec.prazoPagamentoContratoDias;
      if (daysSinceAtesto > referenceLimit) {
        const excess = Math.round(daysSinceAtesto - referenceLimit);
        alerts.push({
          id: `emp-alert-pag-${rec.id}`,
          dedupKey: `pagamento-acima-historico-${rec.id}-${atestoEv.dataEvento}`,
          empenhoId: rec.id,
          numeroEmpenho: rec.numeroEmpenho,
          orgao: rec.orgao,
          tipo: "pagamento_acima_historico",
          severidade: "critical",
          titulo: `Pagamento acima do ${stat ? "histórico do órgão" : "prazo contratual"} (${rec.numeroEmpenho})`,
          mensagem: `${daysSinceAtesto}d desde o atesto (${excess}d além de ${referenceLimit}d ${stat ? "da mediana real" : "do contrato"}) em ${rec.orgao}.`,
          diasEmAberto: daysSinceAtesto,
        });
      }
    }
  }

  return alerts;
}

export async function syncEmpenhoFlowAlertsToHub(
  empresaId: string,
  alerts: EmpenhoAlertItem[]
): Promise<void> {
  if (alerts.length === 0) return;
  await publishNotificationsBatch(
    empresaId,
    alerts.map((a) => ({
      dedupKey: a.dedupKey,
      modulo: "Empenhos & Recebimentos",
      severidade: a.severidade,
      canal: "in_app",
      titulo: a.titulo,
      mensagem: a.mensagem,
      dados: {
        empenhoId: a.empenhoId,
        numeroEmpenho: a.numeroEmpenho,
        tipo: a.tipo,
        diasEmAberto: a.diasEmAberto,
      },
    }))
  );
}

export async function upsertEmpenhoFlowInSupabase(
  empresaId: string,
  record: ContractEmpenhoRecord
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from("empenhos_contratos").upsert(
      {
        id: record.id,
        empresa_id: empresaId,
        contrato_id: record.contratoId,
        licitacao_id: record.licitacaoId || null,
        numero_empenho: record.numeroEmpenho,
        orgao: record.orgao,
        cnpj_orgao: record.cnpjOrgao || "",
        valor_empenhado: record.valorEmpenhado,
        prazo_pagamento_contrato_dias: record.prazoPagamentoContratoDias,
        etapa_atual: record.etapaAtual,
        dias_atraso_real: record.diasAtrasoReal ?? null,
        dados: { eventos: record.eventos },
        atualizado_em: record.atualizadoEm,
      },
      { onConflict: "id" }
    );

    if (record.eventos.length > 0) {
      const eventRows = record.eventos.map((ev) => ({
        id: ev.id,
        empresa_id: empresaId,
        empenho_id: record.id,
        etapa: ev.etapa,
        data_evento: ev.dataEvento,
        responsavel_nome: ev.responsavelNome,
        observacao: ev.observacao || "",
      }));
      await client.from("empenho_eventos").upsert(eventRows, { onConflict: "id" });
    }
  } catch {
    // Mantém sincronização local no ArpContract se offline/sem RLS
  }
}
