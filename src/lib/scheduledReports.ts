import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { diffLocalDays, formatLocalDateBR, todayLocalISO } from "./dates";
import { buildCashflowForecasts, collectAllEmpenhoFlowRecords, computeOrganDelayStats } from "./empenhoPaymentFlow";
import type {
  ArpContract,
  DisputePostMortemRecord,
  FinanceiroLancamento,
  RadarSearchHistoryEntry,
  ScheduledReportFormat,
  ScheduledReportType,
  Tender,
} from "../types";

export interface ScheduledReportCatalogEntry {
  tipo: ScheduledReportType;
  titulo: string;
  descricao: string;
  categoria: "Financeiro" | "Contratos" | "Inteligência";
}

export const SCHEDULED_REPORT_CATALOG: ScheduledReportCatalogEntry[] = [
  {
    tipo: "dre_contrato",
    titulo: "DRE por Contrato / Pregão",
    descricao: "Receita prevista/empenhada, custos estimados de aquisição e margem líquida por contrato.",
    categoria: "Financeiro",
  },
  {
    tipo: "carteira_atas",
    titulo: "Carteira de Atas e Contratos",
    descricao: "Saldo contratual, percentual empenhado, vigência e vencimentos críticos.",
    categoria: "Contratos",
  },
  {
    tipo: "inadimplencia_orgao",
    titulo: "Inadimplência e Atraso por Órgão",
    descricao: "Títulos vencidos em aberto e mediana histórica de dias após atesto por órgão.",
    categoria: "Financeiro",
  },
  {
    tipo: "fluxo_caixa_90d",
    titulo: "Fluxo de Caixa Projetado (90 dias)",
    descricao: "Lançamentos financeiros a pagar/receber nos próximos 90 dias + empenhos em trânsito.",
    categoria: "Financeiro",
  },
  {
    tipo: "desempenho_radar",
    titulo: "Desempenho do Radar e Funil",
    descricao: "Volume de oportunidades capturadas, status de pipeline e taxa de vitória.",
    categoria: "Inteligência",
  },
  {
    tipo: "pos_mortem_disputas",
    titulo: "Pós-Mortem de Disputas",
    descricao: "Motivos de perda, desvio percentual contra vencedor homologado e lições aprendidas.",
    categoria: "Inteligência",
  },
];

export interface ReportWorkspaceSnapshot {
  empresaNome?: string;
  tenders?: Tender[];
  arpContracts?: ArpContract[];
  financeiroLancamentos?: FinanceiroLancamento[];
  radarHistory?: RadarSearchHistoryEntry[];
  postMortemRecords?: DisputePostMortemRecord[];
  referenceDate?: string;
}

export interface BuiltReportDataset {
  tipo: ScheduledReportType;
  titulo: string;
  subtitulo: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryLine: string;
}

function fmtMoney(v: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(v) || 0);
}

export function buildScheduledReportDataset(
  tipo: ScheduledReportType,
  snapshot: ReportWorkspaceSnapshot
): BuiltReportDataset {
  const refDate = snapshot.referenceDate || todayLocalISO();
  const empresaNome = snapshot.empresaNome || "NEXLIC Empresa";
  const tenders = snapshot.tenders || [];
  const contracts = snapshot.arpContracts || [];
  const lancamentos = snapshot.financeiroLancamentos || [];
  const radarHistory = snapshot.radarHistory || [];
  const postMortem = snapshot.postMortemRecords || [];

  switch (tipo) {
    case "dre_contrato": {
      const rows = contracts.map((c) => {
        const valorTotal =
          Number(c.valorAtualContrato) ||
          Number(c.valorInicialContrato) ||
          (c.itens || []).reduce(
            (s, it) => s + (Number(it.qtdRegistrada) || 0) * (Number(it.valorUnitario) || 0),
            0
          );
        const empenhado = (c.empenhosParciais || []).reduce((s, e) => s + (Number(e.valorTotal) || 0), 0);
        const custoEst = (c.itens || []).reduce(
          (s, it) => s + (Number(it.qtdRegistrada) || 0) * (Number(it.custoFornecedor) || (Number(it.valorUnitario) || 0) * 0.72),
          0
        );
        const lucroEst = valorTotal - custoEst;
        const margem = valorTotal > 0 ? (lucroEst / valorTotal) * 100 : 0;
        return [
          c.numeroAta,
          c.orgao,
          c.status,
          fmtMoney(valorTotal),
          fmtMoney(empenhado),
          fmtMoney(custoEst),
          fmtMoney(lucroEst),
          `${margem.toFixed(1)}%`,
        ];
      });
      return {
        tipo,
        titulo: "DRE Consolidada por Contrato / Ata",
        subtitulo: `${empresaNome} • Referência: ${formatLocalDateBR(refDate)}`,
        columns: ["Instrumento", "Órgão", "Status", "Valor Contrato", "Empenhado", "Custo Est.", "Resultado Est.", "Margem"],
        rows,
        summaryLine: `Total de ${rows.length} contrato(s)/ata(s) analisados.`,
      };
    }

    case "carteira_atas": {
      const rows = contracts.map((c) => {
        const total = (c.itens || []).reduce(
          (s, it) => s + (Number(it.qtdRegistrada) || 0) * (Number(it.valorUnitario) || 0),
          0
        );
        const empenhado = (c.empenhosParciais || []).reduce((s, e) => s + (Number(e.valorTotal) || 0), 0);
        const saldo = Math.max(0, total - empenhado);
        const dias = diffLocalDays(c.dataVigenciaFim, refDate);
        return [
          c.numeroAta,
          c.numeroPregao || "-",
          c.orgao,
          formatLocalDateBR(c.dataVigenciaFim),
          dias === null ? "-" : dias < 0 ? `Vencida (${Math.abs(dias)}d)` : `${dias}d`,
          fmtMoney(total),
          fmtMoney(saldo),
          c.status,
        ];
      });
      return {
        tipo,
        titulo: "Carteira de Atas e Contratos Vigentes",
        subtitulo: `${empresaNome} • Referência: ${formatLocalDateBR(refDate)}`,
        columns: ["Ata/Contrato", "Pregão", "Órgão", "Vigência Fim", "Prazo", "Valor Total", "Saldo", "Status"],
        rows,
        summaryLine: `${rows.length} ata(s)/contrato(s) listados na carteira.`,
      };
    }

    case "inadimplencia_orgao": {
      const empenhos = collectAllEmpenhoFlowRecords(contracts);
      const stats = computeOrganDelayStats(empenhos);
      const overdueReceivables = lancamentos.filter(
        (l) =>
          l.tipo === "receber" &&
          l.status !== "Liquidado" &&
          l.status !== "Cancelado" &&
          (diffLocalDays(l.dataVencimento, refDate) ?? 0) < 0
      );
      const byOrgao = new Map<string, { orgao: string; titulos: number; valorAtraso: number; maxDias: number }>();
      for (const l of overdueReceivables) {
        const nome = l.contraparte || "Órgão não informado";
        const dias = Math.abs(diffLocalDays(l.dataVencimento, refDate) ?? 0);
        const cur = byOrgao.get(nome) || { orgao: nome, titulos: 0, valorAtraso: 0, maxDias: 0 };
        cur.titulos += 1;
        cur.valorAtraso += Number(l.valor) || 0;
        cur.maxDias = Math.max(cur.maxDias, dias);
        byOrgao.set(nome, cur);
      }
      const rows = Array.from(byOrgao.values()).map((item) => {
        const key = item.orgao.toUpperCase().trim();
        const stat = Object.values(stats).find((s) => s.orgaoNome.toUpperCase().trim() === key);
        return [
          item.orgao,
          item.titulos,
          fmtMoney(item.valorAtraso),
          `${item.maxDias}d`,
          stat ? `${stat.medianaDiasAposAtesto}d (${stat.amostrasCount} amostras)` : "Sem histórico",
        ];
      });
      return {
        tipo,
        titulo: "Relatório de Inadimplência e Atraso por Órgão",
        subtitulo: `${empresaNome} • Corte: ${formatLocalDateBR(refDate)}`,
        columns: ["Órgão", "Títulos Vencidos", "Valor em Atraso", "Maior Atraso", "Mediana Histórica Atesto→Pgto"],
        rows,
        summaryLine: `${overdueReceivables.length} título(s) a receber em atraso em ${rows.length} órgão(s).`,
      };
    }

    case "fluxo_caixa_90d": {
      const empenhos = collectAllEmpenhoFlowRecords(contracts);
      const stats = computeOrganDelayStats(empenhos);
      const forecasts = buildCashflowForecasts(empenhos, stats, refDate);
      const futureRows = lancamentos
        .filter((l) => {
          if (l.status === "Liquidado" || l.status === "Cancelado") return false;
          const d = diffLocalDays(l.dataVencimento, refDate);
          return d !== null && d >= -15 && d <= 90;
        })
        .sort((a, b) => a.dataVencimento.localeCompare(b.dataVencimento))
        .map((l) => [
          formatLocalDateBR(l.dataVencimento),
          l.tipo === "receber" ? "Entrada (Receber)" : "Saída (Pagar)",
          l.contraparte || "-",
          l.descricao,
          fmtMoney(l.valor),
          l.status,
        ]);

      for (const f of forecasts.slice(0, 20)) {
        const d = diffLocalDays(f.previsaoHistoricoData, refDate);
        if (d !== null && d <= 90) {
          futureRows.push([
            formatLocalDateBR(f.previsaoHistoricoData),
            "Previsão Empenho",
            f.orgao,
            `NE ${f.numeroEmpenho} (${f.etapaAtual})`,
            fmtMoney(f.valorEmpenhado),
            f.atrasadoPeloHistorico ? "Atraso histórico" : "Previsto",
          ]);
        }
      }

      return {
        tipo,
        titulo: "Fluxo de Caixa Projetado (Janela 90 Dias)",
        subtitulo: `${empresaNome} • Base: ${formatLocalDateBR(refDate)}`,
        columns: ["Data Prevista", "Fluxo", "Contraparte / Órgão", "Descrição", "Valor", "Status"],
        rows: futureRows,
        summaryLine: `${futureRows.length} movimento(s) previstos nos próximos 90 dias.`,
      };
    }

    case "desempenho_radar": {
      const rows = tenders.map((t) => [
        t.numeroPregao || "-",
        t.orgao,
        t.uf || "-",
        t.modalidade || "-",
        t.status,
        fmtMoney(t.valorEstimado),
        formatLocalDateBR(t.dataSessao),
      ]);
      const radarScans = radarHistory.reduce((s, h) => s + (Number(h.totalEncontrado) || 0), 0);
      return {
        tipo,
        titulo: "Desempenho do Radar e Funil de Licitações",
        subtitulo: `${empresaNome} • Base: ${formatLocalDateBR(refDate)}`,
        columns: ["Pregão", "Órgão", "UF", "Modalidade", "Estágio", "Valor Estimado", "Sessão"],
        rows,
        summaryLine: `${rows.length} licitações no funil interno • ${radarScans} oportunidades mapeadas no histórico do Radar.`,
      };
    }

    case "pos_mortem_disputas": {
      const rows = postMortem.map((p) => [
        p.numeroPregao,
        p.orgao,
        p.resultado,
        p.motivoPerda || "-",
        p.vencedorNome || "-",
        fmtMoney(p.meuMenorLance),
        fmtMoney(p.precoVencedor),
        `${Number(p.diferencaPercentual || 0).toFixed(1)}%`,
      ]);
      return {
        tipo,
        titulo: "Pós-Mortem de Disputas e Lições Aprendidas",
        subtitulo: `${empresaNome} • Base: ${formatLocalDateBR(refDate)}`,
        columns: ["Pregão", "Órgão", "Resultado", "Motivo", "Vencedor", "Nosso Lance", "Vencedor (R$)", "Diferença"],
        rows,
        summaryLine: `${rows.length} análise(s) pós-mortem registradas.`,
      };
    }
  }
}

export function generateReportPdfBytes(dataset: BuiltReportDataset): {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
} {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setFontSize(14);
  doc.text(`NEXLIC — ${dataset.titulo}`, 36, 40);
  doc.setFontSize(9);
  doc.setTextColor(90, 98, 110);
  doc.text(dataset.subtitulo, 36, 56);
  doc.text(dataset.summaryLine, 36, 70);

  autoTable(doc, {
    startY: 84,
    head: [dataset.columns],
    body: dataset.rows.length > 0 ? dataset.rows : [["Sem registros para o critério atual."]],
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [24, 34, 52], textColor: [255, 255, 255] },
    margin: { left: 36, right: 36 },
  });

  const buffer = doc.output("arraybuffer");
  return {
    bytes: new Uint8Array(buffer),
    filename: `nexlic_${dataset.tipo}_${todayLocalISO()}.pdf`,
    mimeType: "application/pdf",
  };
}

export function generateReportXlsxBytes(dataset: BuiltReportDataset): {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
} {
  const sheetRows: Array<Array<string | number>> = [
    [`NEXLIC — ${dataset.titulo}`],
    [dataset.subtitulo],
    [dataset.summaryLine],
    [],
    dataset.columns,
    ...(dataset.rows.length > 0 ? dataset.rows : [["Sem registros para o critério atual."]]),
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  XLSX.utils.book_append_sheet(wb, ws, "Relatório");
  const raw = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer | Uint8Array;
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  return {
    bytes,
    filename: `nexlic_${dataset.tipo}_${todayLocalISO()}.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
}

export function generateScheduledReportFile(
  tipo: ScheduledReportType,
  formato: ScheduledReportFormat,
  snapshot: ReportWorkspaceSnapshot
): {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
  rowCount: number;
  titulo: string;
} {
  const dataset = buildScheduledReportDataset(tipo, snapshot);
  const file =
    formato === "pdf" ? generateReportPdfBytes(dataset) : generateReportXlsxBytes(dataset);
  return {
    ...file,
    rowCount: dataset.rows.length,
    titulo: dataset.titulo,
  };
}

export function buildReportExecutionKey(agendamentoId: string, ymd = todayLocalISO()): string {
  return `rep:${agendamentoId}:${ymd}`;
}
