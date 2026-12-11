import { diffLocalDays, parseLocalDate, todayLocalISO } from "./dates";
import { publishNotificationsBatch } from "../services/notificationHub";
import type {
  ArpContract,
  ContractAditivoRecord,
  ReajusteCalculationResult,
  ReajusteIndexCode,
  ReajusteSeriesPoint,
} from "../types";

export const LEGAL_REVIEW_NOTICE =
  "Cálculo preliminar de apoio operacional — validar com o jurídico e o fiscal do contrato antes de formalizar aditivo ou apostilamento.";

export const BCB_SGS_SERIES_CODES: Record<ReajusteIndexCode, number> = {
  IPCA: 433,
  "IGP-M": 189,
  INPC: 188,
};

export interface BcbDateChunk {
  dataInicialBR: string; // DD/MM/YYYY
  dataFinalBR: string; // DD/MM/YYYY
  startYmd: string;
  endYmd: string;
}

function toBrDate(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * O serviço BCB SGS restringe consultas de séries diárias/mensais a janelas de até 10 anos por chamada.
 * Esta função divide qualquer intervalo em blocos de no máximo 10 anos.
 */
export function buildBcbSgsDateChunks(startYmd: string, endYmd: string): BcbDateChunk[] {
  const start = parseLocalDate(startYmd);
  const end = parseLocalDate(endYmd);
  if (!start || !end || start.getTime() > end.getTime()) return [];

  const chunks: BcbDateChunk[] = [];
  let cursorYear = Number(startYmd.slice(0, 4));
  let cursorRest = startYmd.slice(4); // -MM-DD
  const endYear = Number(endYmd.slice(0, 4));

  while (cursorYear <= endYear) {
    const chunkStartYmd = `${String(cursorYear).padStart(4, "0")}${cursorRest}`;
    const candidateEndYear = Math.min(endYear, cursorYear + 9);
    const chunkEndYmd =
      candidateEndYear === endYear ? endYmd : `${String(candidateEndYear).padStart(4, "0")}-12-31`;

    chunks.push({
      dataInicialBR: toBrDate(chunkStartYmd),
      dataFinalBR: toBrDate(chunkEndYmd),
      startYmd: chunkStartYmd,
      endYmd: chunkEndYmd,
    });

    if (candidateEndYear >= endYear) break;
    cursorYear = candidateEndYear + 1;
    cursorRest = "-01-01";
  }

  return chunks;
}

export function normalizeMesAnoKey(raw: string): string | null {
  const trimmed = String(raw || "").trim();
  const ym = /^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/.exec(trimmed);
  if (ym) {
    const year = Number(ym[1]);
    const month = Number(ym[2]);
    if (month >= 1 && month <= 12) return `${year}-${String(month).padStart(2, "0")}`;
  }
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (dmy) {
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12) return `${year}-${String(month).padStart(2, "0")}`;
  }
  const my = /^(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (my) {
    const month = Number(my[1]);
    const year = Number(my[2]);
    if (month >= 1 && month <= 12) return `${year}-${String(month).padStart(2, "0")}`;
  }
  return null;
}

function parsePtNumber(raw: string): number | null {
  const cleaned = String(raw || "")
    .trim()
    .replace(/%/g, "")
    .replace(/\s+/g, "");
  if (!cleaned) return null;
  const normalized =
    cleaned.includes(",") && cleaned.includes(".")
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned.includes(",")
        ? cleaned.replace(",", ".")
        : cleaned;
  const val = Number(normalized);
  return Number.isFinite(val) ? val : null;
}

/**
 * Importa séries mensais via CSV (ex.: colunas "data;valor" ou "mes_ano,percentual").
 */
export function parseReadjustmentCsv(
  csvText: string,
  indice: ReajusteIndexCode,
  fonte = "CSV Importado"
): { points: ReajusteSeriesPoint[]; invalidLines: number } {
  const lines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const byMes = new Map<string, ReajusteSeriesPoint>();
  let invalidLines = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const parts = line.includes(";") ? line.split(";") : line.split(",");
    if (parts.length < 2) {
      if (i > 0) invalidLines += 1;
      continue;
    }
    const mesAno = normalizeMesAnoKey(parts[0].replace(/^['"]|['"]$/g, ""));
    const valor = parsePtNumber(parts[1].replace(/^['"]|['"]$/g, ""));
    if (!mesAno || valor === null) {
      // Ignora cabeçalho na primeira linha
      if (i > 0) invalidLines += 1;
      continue;
    }
    byMes.set(mesAno, {
      indice,
      mesAno,
      valorMensalPerc: valor,
      fonte,
    });
  }

  return {
    points: Array.from(byMes.values()).sort((a, b) => a.mesAno.localeCompare(b.mesAno)),
    invalidLines,
  };
}

function enumerateMonthKeysBetween(dataBaseYmd: string, dataRefYmd: string): string[] {
  const start = parseLocalDate(dataBaseYmd);
  const end = parseLocalDate(dataRefYmd);
  if (!start || !end || start.getTime() > end.getTime()) return [];

  const startYear = Number(dataBaseYmd.slice(0, 4));
  const startMonth = Number(dataBaseYmd.slice(5, 7));
  const endYear = Number(dataRefYmd.slice(0, 4));
  const endMonth = Number(dataRefYmd.slice(5, 7));

  const keys: string[] = [];
  let y = startYear;
  let m = startMonth;

  // Para periodicidade mensal de reajuste, acumula os 12 meses a partir do mês da data-base até o mês anterior à data de referência
  while (y < endYear || (y === endYear && m <= endMonth)) {
    if (keys.length > 0 || y !== endYear || m !== endMonth) {
      // Se dataBase e dataRef estão em meses diferentes, exclui o mês corrente de referência caso ainda incompleto
      if (y === endYear && m === endMonth && keys.length >= 1) {
        break;
      }
      keys.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (keys.length >= 240) break;
  }

  return keys;
}

export function calculateContractReadjustment(params: {
  indice: ReajusteIndexCode;
  dataBase: string;
  dataReferencia?: string;
  valorAnterior: number;
  series: ReajusteSeriesPoint[];
}): ReajusteCalculationResult {
  const dataReferencia = params.dataReferencia || todayLocalISO();
  const expectedMonths = enumerateMonthKeysBetween(params.dataBase, dataReferencia);

  const seriesMap = new Map<string, ReajusteSeriesPoint>();
  for (const pt of params.series) {
    if (pt.indice === params.indice) {
      seriesMap.set(pt.mesAno, pt);
    }
  }

  let fator = 1;
  let bcbCount = 0;
  let csvCount = 0;
  const seriesFaltantes: string[] = [];

  for (const ym of expectedMonths) {
    const pt = seriesMap.get(ym);
    if (!pt) {
      seriesFaltantes.push(ym);
      continue;
    }
    fator *= 1 + Number(pt.valorMensalPerc || 0) / 100;
    if (String(pt.fonte || "").toUpperCase().includes("BCB")) {
      bcbCount += 1;
    } else {
      csvCount += 1;
    }
  }

  const valorAnterior = Math.max(0, Number(params.valorAnterior) || 0);
  const valorReajustado = Number((valorAnterior * fator).toFixed(2));
  const percentualAcumulado = Number(((fator - 1) * 100).toFixed(4));
  const diferencaValor = Number((valorReajustado - valorAnterior).toFixed(2));

  const fonteDados: ReajusteCalculationResult["fonteDados"] =
    bcbCount > 0 && csvCount > 0
      ? "Misto (BCB + CSV)"
      : bcbCount > 0
        ? "BCB SGS"
        : csvCount > 0
          ? "CSV Importado"
          : "Sem série no período";

  return {
    indice: params.indice,
    dataBase: params.dataBase,
    dataReferencia,
    mesesConsiderados: expectedMonths.length - seriesFaltantes.length,
    fatorAcumulado: Number(fator.toFixed(6)),
    percentualAcumulado,
    valorAnterior,
    valorReajustado,
    diferencaValor,
    fonteDados,
    seriesFaltantes,
    avisoJuridico: LEGAL_REVIEW_NOTICE,
  };
}

export function nextContractReadjustmentDate(
  dataBaseOrAssinatura: string,
  periodicidadeMeses = 12,
  referenceDate = todayLocalISO()
): string {
  const parsed = parseLocalDate(dataBaseOrAssinatura);
  if (!parsed) return "";
  let y = Number(dataBaseOrAssinatura.slice(0, 4));
  let m = Number(dataBaseOrAssinatura.slice(5, 7));
  const d = Number(dataBaseOrAssinatura.slice(8, 10));

  const stepMonths = Math.max(1, Math.min(60, Math.round(periodicidadeMeses || 12)));
  const addMonths = () => {
    const totalM = m - 1 + stepMonths;
    y += Math.floor(totalM / 12);
    m = (totalM % 12) + 1;
  };

  addMonths();
  let nextYmd = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(28, d)).padStart(2, "0")}`;
  let safety = 0;
  while ((diffLocalDays(nextYmd, referenceDate) ?? 0) < -30 && safety < 20) {
    addMonths();
    nextYmd = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(28, d)).padStart(2, "0")}`;
    safety += 1;
  }
  return nextYmd;
}

export interface ApproachingReadjustmentAlert {
  contractId: string;
  numeroAta: string;
  orgao: string;
  proximaDataReajuste: string;
  diasRestantes: number;
  faixaAlerta: "D-0" | "D-15" | "D-30" | "D-45";
}

export function detectApproachingContractReadjustments(
  contracts: ArpContract[],
  referenceDate = todayLocalISO(),
  periodicidadeMeses = 12
): ApproachingReadjustmentAlert[] {
  const alerts: ApproachingReadjustmentAlert[] = [];
  for (const c of contracts) {
    if (c.status === "Encerrada") continue;
    const lastReajuste = (c.reajustes || [])
      .map((r) => r.dataBase)
      .filter(Boolean)
      .sort()
      .pop();
    const baseDate = lastReajuste || c.dataAssinatura;
    if (!baseDate) continue;
    const proxima = nextContractReadjustmentDate(baseDate, periodicidadeMeses, referenceDate);
    if (!proxima) continue;
    const days = diffLocalDays(proxima, referenceDate);
    if (days === null || days < -5 || days > 45) continue;
    const faixaAlerta: ApproachingReadjustmentAlert["faixaAlerta"] =
      days <= 0 ? "D-0" : days <= 15 ? "D-15" : days <= 30 ? "D-30" : "D-45";
    alerts.push({
      contractId: c.id,
      numeroAta: c.numeroAta,
      orgao: c.orgao,
      proximaDataReajuste: proxima,
      diasRestantes: Math.max(0, days),
      faixaAlerta,
    });
  }
  return alerts.sort((a, b) => a.diasRestantes - b.diasRestantes);
}

export async function notifyApproachingContractReadjustments(
  empresaId: string,
  contracts: ArpContract[],
  referenceDate = todayLocalISO()
): Promise<ApproachingReadjustmentAlert[]> {
  const alerts = detectApproachingContractReadjustments(contracts, referenceDate);
  if (alerts.length === 0) return [];
  await publishNotificationsBatch(
    empresaId,
    alerts.map((a) => ({
      dedupKey: `reajuste-${a.contractId}-${a.proximaDataReajuste}-${a.faixaAlerta}`,
      modulo: "Atas & Contratos",
      severidade: a.diasRestantes <= 15 ? "critical" : "warning",
      canal: "in_app",
      titulo: `Reajuste próximo (${a.faixaAlerta}): ${a.numeroAta}`,
      mensagem: `O contrato/ata ${a.numeroAta} (${a.orgao}) atinge janela de reajuste em ${a.proximaDataReajuste} (${a.diasRestantes} dia(s)). ${LEGAL_REVIEW_NOTICE}`,
      dados: {
        contractId: a.contractId,
        proximaDataReajuste: a.proximaDataReajuste,
      },
    }))
  );
  return alerts;
}

export function evaluateAditivoLegalCap(params: {
  valorOriginal: number;
  aditivosExistentes: ContractAditivoRecord[];
  novoValorAjuste: number;
  limiteConfiguradoPerc?: number;
}): {
  limitePerc: number;
  acumuladoAtualPerc: number;
  acumuladoAposNovoPerc: number;
  excedeLimite: boolean;
  aviso: string;
} {
  const base = Math.max(1, Number(params.valorOriginal) || 1);
  const limitePerc = Math.max(0, Number(params.limiteConfiguradoPerc ?? 25) || 25);
  const existingDelta = params.aditivosExistentes.reduce(
    (sum, a) => sum + ((Number(a.valorNovo) || 0) - (Number(a.valorAnterior) || 0)),
    0
  );
  const acumuladoAtualPerc = Number(((existingDelta / base) * 100).toFixed(2));
  const acumuladoAposNovoPerc = Number(
    (((existingDelta + (Number(params.novoValorAjuste) || 0)) / base) * 100).toFixed(2)
  );
  const excedeLimite = Math.abs(acumuladoAposNovoPerc) > limitePerc;
  return {
    limitePerc,
    acumuladoAtualPerc,
    acumuladoAposNovoPerc,
    excedeLimite,
    aviso: excedeLimite
      ? `Atenção: o acumulado de ${acumuladoAposNovoPerc.toFixed(2)}% ultrapassa o teto de referência de ${limitePerc}% (Art. 125 da Lei 14.133/2021 para bens/serviços). Validar obrigatoriamente com o jurídico.`
      : LEGAL_REVIEW_NOTICE,
  };
}
