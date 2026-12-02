import React, { useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, BarChart3, Layers, PieChart, TrendingUp, Trophy } from "lucide-react";
import { formatCurrency } from "../data/seed";
import type {
  ActiveRole,
  AnalysisSubTab,
  FinanceiroLancamento,
  FinancialRecord,
  TabId,
  Tender,
} from "../types";

export interface ExecutiveDrillDownTarget {
  tab: TabId;
  tenderId?: string;
  subTab?: AnalysisSubTab;
  financeSubTab?: "fluxo-caixa" | "banco-conciliacao" | "dre-taxas";
  lancamentoFilter?: "TODOS" | "PAGAR" | "RECEBER" | "PENDENTE_CONCILIACAO" | "CONCILIADOS";
  payableFilter?: "TODOS" | "Pago" | "Atrasado" | "Vence Hoje" | "A Vencer";
  receivableFilter?: "TODOS" | "Recebido" | "Em Atraso" | "Aguardando Órgão";
  inventoryLowStockOnly?: boolean;
  docsCategory?: "Todas" | "Certidões Negativas" | "Documentos Fixos" | "Atestados de Capacidade Técnica";
  atasSubView?: "arp" | "radar-atas";
  search?: string;
}

interface ExecutiveChartsProps {
  lancamentos: FinanceiroLancamento[];
  financialRecords: FinancialRecord[];
  tenders: Tender[];
  saldoAtualCaixa: number;
  compact?: boolean;
  activeRole?: ActiveRole;
  onDrillDown?: (target: ExecutiveDrillDownTarget) => void;
  onSelectPortal?: (portal: string) => void;
}

function getMonthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(key: string): string {
  const [y, m] = key.split("-");
  const names = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const idx = Math.max(0, Math.min(11, Number(m) - 1));
  return `${names[idx]}/${y.slice(2)}`;
}

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso.slice(0, 10)}T12:00:00`);
  if (isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const ExecutiveCharts: React.FC<ExecutiveChartsProps> = ({
  lancamentos,
  financialRecords,
  tenders,
  saldoAtualCaixa,
  compact = false,
  activeRole = "admin",
  onDrillDown,
  onSelectPortal,
}) => {
  const [projectionDays, setProjectionDays] = useState<30 | 60>(30);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [hoveredSliceIdx, setHoveredSliceIdx] = useState<number | null>(null);
  const [hoveredPortalIdx, setHoveredPortalIdx] = useState<number | null>(null);
  const canViewFinancialCharts = activeRole !== "tecnico";

  // 1. Entradas vs Saídas por Mês (-3m, atual, +3m)
  const monthlyCashData = useMemo(() => {
    const now = new Date();
    const months: Array<{ key: string; label: string; receber: number; pagar: number }> = [];
    for (let offset = -3; offset <= 3; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const key = getMonthKey(d);
      months.push({ key, label: formatMonthLabel(key), receber: 0, pagar: 0 });
    }
    const mapByKey = new Map(months.map((m) => [m.key, m]));

    const lancDocRefs = new Set(
      lancamentos
        .filter((l) => l.status !== "Cancelado" && l.documentoRef)
        .map((l) => `${l.documentoRef.toLowerCase()}::${l.licitacaoId || ""}`)
    );

    for (const l of lancamentos) {
      if (l.status === "Cancelado") continue;
      const dateRef = (l.status === "Liquidado" && l.dataLiquidacao ? l.dataLiquidacao : l.dataVencimento) || "";
      const key = dateRef.slice(0, 7);
      const bucket = mapByKey.get(key);
      if (!bucket) continue;
      if (l.tipo === "receber") bucket.receber += Number(l.valor) || 0;
      else bucket.pagar += Number(l.valor) || 0;
    }

    for (const r of financialRecords) {
      const refKey = `${(r.numeroNfVenda || r.numeroEmpenho || "").toLowerCase()}::${r.licitacaoId || ""}`;
      if (r.numeroNfVenda && lancDocRefs.has(refKey)) continue;
      const due = addDaysIso(r.dataEntregaAtesto || r.dataRegistro, Number(r.prazoPagamentoDias) || 30);
      const bucket = mapByKey.get(due.slice(0, 7));
      if (bucket && Number(r.valorVenda) > 0) {
        bucket.receber += Number(r.valorVenda) || 0;
      }
      const regBucket = mapByKey.get((r.dataRegistro || "").slice(0, 7));
      if (regBucket) {
        const out =
          (Number(r.valorCompra) || 0) +
          (Number(r.freteTotal) || 0) +
          (Number(r.impostosValor) || 0) +
          (Number(r.custoParticipacao) || 0);
        if (out > 0 && !lancDocRefs.has(`${(r.numeroNfCompra || "").toLowerCase()}::${r.licitacaoId || ""}`)) {
          regBucket.pagar += out;
        }
      }
    }

    const maxVal = Math.max(
      100,
      ...months.map((m) => Math.max(m.receber, m.pagar))
    );

    return { months, maxVal };
  }, [lancamentos, financialRecords]);

  // 2. Projeção de Saldo em Caixa (30 / 60 dias)
  const cashProjection = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const endIso = addDaysIso(todayIso, projectionDays);
    const eventsByDate = new Map<string, number>();

    const lancRefs = new Set(
      lancamentos
        .filter((l) => l.status !== "Cancelado" && l.documentoRef)
        .map((l) => `${l.documentoRef.toLowerCase()}::${l.licitacaoId || ""}`)
    );

    for (const l of lancamentos) {
      if (l.status !== "Pendente") continue;
      const dateStr = (l.dataVencimento || todayIso).slice(0, 10);
      const clampedDate = dateStr < todayIso ? todayIso : dateStr;
      if (clampedDate > endIso) continue;
      const delta = l.tipo === "receber" ? Number(l.valor) || 0 : -(Number(l.valor) || 0);
      eventsByDate.set(clampedDate, (eventsByDate.get(clampedDate) || 0) + delta);
    }

    for (const r of financialRecords) {
      const paid = String(r.statusRecebimento || "").toLowerCase().includes("pago");
      if (paid || Number(r.valorVenda) <= 0) continue;
      const refKey = `${(r.numeroNfVenda || r.numeroEmpenho || "").toLowerCase()}::${r.licitacaoId || ""}`;
      if (r.numeroNfVenda && lancRefs.has(refKey)) continue;
      const due = addDaysIso(r.dataEntregaAtesto || r.dataRegistro, Number(r.prazoPagamentoDias) || 30);
      const clamped = due < todayIso ? todayIso : due;
      if (clamped <= endIso) {
        eventsByDate.set(clamped, (eventsByDate.get(clamped) || 0) + (Number(r.valorVenda) || 0));
      }
    }

    const stepDays = projectionDays === 30 ? 5 : 10;
    const points: Array<{ date: string; label: string; balance: number; delta: number }> = [];
    let running = Number(saldoAtualCaixa) || 0;

    // Day 0
    const day0Delta = eventsByDate.get(todayIso) || 0;
    running += day0Delta;
    points.push({
      date: todayIso,
      label: "Hoje",
      balance: running,
      delta: day0Delta,
    });

    const sortedDates = Array.from(eventsByDate.keys()).sort();
    for (let day = stepDays; day <= projectionDays; day += stepDays) {
      const targetIso = addDaysIso(todayIso, day);
      const prevIso = addDaysIso(todayIso, day - stepDays);
      let bucketDelta = 0;
      for (const dt of sortedDates) {
        if (dt > prevIso && dt <= targetIso) {
          bucketDelta += eventsByDate.get(dt) || 0;
        }
      }
      running += bucketDelta;
      const [, mm, dd] = targetIso.split("-");
      points.push({
        date: targetIso,
        label: `${dd}/${mm}`,
        balance: running,
        delta: bucketDelta,
      });
    }

    const minVal = Math.min(0, ...points.map((p) => p.balance));
    const maxVal = Math.max(100, ...points.map((p) => p.balance));
    const hasNegativeDip = points.some((p) => p.balance < 0);
    return { points, minVal, maxVal, hasNegativeDip };
  }, [lancamentos, financialRecords, saldoAtualCaixa, projectionDays]);

  // 3. Rosca - Distribuição de Custos e Despesas
  const costDistribution = useMemo(() => {
    let produtos = 0;
    let fretes = 0;
    let impostos = 0;
    let operacionais = 0;

    for (const r of financialRecords) {
      produtos += Number(r.valorCompra) || 0;
      fretes += Number(r.freteTotal) || 0;
      impostos += Number(r.impostosValor) || 0;
      operacionais += Number(r.custoParticipacao) || 0;
    }

    for (const l of lancamentos) {
      if (l.tipo !== "pagar" || l.status === "Cancelado") continue;
      const val = Number(l.valor) || 0;
      const cat = `${l.categoria || ""} ${l.descricao || ""}`.toLowerCase();
      if (cat.includes("frete") || cat.includes("logíst") || cat.includes("logist") || cat.includes("transp")) {
        fretes += val;
      } else if (cat.includes("imposto") || cat.includes("das") || cat.includes("tribut") || cat.includes("darf")) {
        impostos += val;
      } else if (cat.includes("fornecedor") || cat.includes("produto") || cat.includes("compra") || cat.includes("mercadoria") || cat.includes("estoque")) {
        produtos += val;
      } else {
        operacionais += val;
      }
    }

    const slices = [
      { label: "Produtos / Fornecedores", value: produtos, color: "#005FCC" },
      { label: "Impostos (DAS / Tributos)", value: impostos, color: "#f59e0b" },
      { label: "Fretes / Logística", value: fretes, color: "#06b6d4" },
      { label: "Despesas Operac. & Portais", value: operacionais, color: "#8b5cf6" },
    ];
    const total = slices.reduce((acc, s) => acc + s.value, 0);
    return { slices, total };
  }, [financialRecords, lancamentos]);

  // 4. Top 5 Contratos por Lucro Líquido Real
  const topContracts = useMemo(() => {
    const byContract = new Map<
      string,
      { tenderId?: string; label: string; orgao: string; venda: number; lucro: number; margem: number }
    >();

    for (const r of financialRecords) {
      const key = r.licitacaoId || r.numeroPregao || r.id;
      const lucroRec =
        (Number(r.valorVenda) || 0) -
        (Number(r.valorCompra) || 0) -
        (Number(r.freteTotal) || 0) -
        (Number(r.custoParticipacao) || 0) -
        (Number(r.impostosValor) || 0);
      const existing = byContract.get(key) || {
        tenderId: r.licitacaoId || undefined,
        label: r.numeroPregao || "Contrato Direto",
        orgao: r.orgao || "Órgão Público",
        venda: 0,
        lucro: 0,
        margem: 0,
      };
      if (!existing.tenderId && r.licitacaoId) existing.tenderId = r.licitacaoId;
      existing.venda += Number(r.valorVenda) || 0;
      existing.lucro += lucroRec;
      existing.margem = existing.venda > 0 ? (existing.lucro / existing.venda) * 100 : 0;
      byContract.set(key, existing);
    }

    for (const t of tenders) {
      if (t.resultado !== "Vencida" && t.resultado !== "Homologada" && t.resultado !== "Ganho / Homologado") continue;
      if (byContract.has(t.id)) continue;
      const totalVenda =
        Number(t.valorFinalVencedor) > 0
          ? Number(t.valorFinalVencedor)
          : t.itens.reduce((s, it) => s + (Number(it.valorRef) || 0) * (Number(it.qtd) || 1), 0);
      const totalCusto = t.itens.reduce(
        (s, it) => s + ((Number(it.custoFornecedor) || 0) + (Number(it.frete) || 0)) * (Number(it.qtd) || 1),
        0
      );
      const avgTax =
        t.itens.length > 0
          ? t.itens.reduce((s, it) => s + (Number(it.impostoPerc) || 6), 0) / t.itens.length
          : 6;
      const lucroEst = totalVenda - totalCusto - totalVenda * (avgTax / 100);
      byContract.set(t.id, {
        tenderId: t.id,
        label: t.numeroPregao,
        orgao: t.orgao,
        venda: totalVenda,
        lucro: lucroEst,
        margem: totalVenda > 0 ? (lucroEst / totalVenda) * 100 : 0,
      });
    }

    const list = Array.from(byContract.values())
      .sort((a, b) => b.lucro - a.lucro)
      .slice(0, 5);
    const maxProfit = Math.max(100, ...list.map((x) => Math.max(0, x.lucro)));
    return { list, maxProfit };
  }, [financialRecords, tenders]);

  // 5. Pipeline & Desempenho por Portal / Status (SVG Horizontal Stacked Chart)
  const portalPipeline = useMemo(() => {
    const map = new Map<
      string,
      {
        portal: string;
        total: number;
        emCotacao: number;
        aguardandoFin: number;
        aprovadas: number;
        vencidas: number;
        valorEstimadoTotal: number;
        firstTenderId?: string;
      }
    >();

    for (const t of tenders) {
      const portalName = (t.portal || "Outros Portais").trim();
      const cur = map.get(portalName) || {
        portal: portalName,
        total: 0,
        emCotacao: 0,
        aguardandoFin: 0,
        aprovadas: 0,
        vencidas: 0,
        valorEstimadoTotal: 0,
        firstTenderId: t.id,
      };
      cur.total += 1;
      cur.valorEstimadoTotal += Number(t.valorEstimado) || 0;
      const isWon = t.resultado === "Vencida" || t.resultado === "Ganho / Homologado" || t.resultado === "Homologada";
      if (isWon) {
        cur.vencidas += 1;
      } else if (t.status === "Aprovado para Disputa") {
        cur.aprovadas += 1;
      } else if (t.status === "Aguardando Aprovação Financeira") {
        cur.aguardandoFin += 1;
      } else {
        cur.emCotacao += 1;
      }
      map.set(portalName, cur);
    }

    const list = Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
    const maxCount = Math.max(1, ...list.map((p) => p.total));
    return { list, maxCount };
  }, [tenders]);

  // SVG layout helpers for Line Chart
  const lineChartCoords = useMemo(() => {
    const w = 520;
    const h = 185;
    const padL = 16;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const range = Math.max(100, cashProjection.maxVal - cashProjection.minVal);

    const pts = cashProjection.points.map((p, idx) => {
      const x =
        cashProjection.points.length <= 1
          ? padL + plotW / 2
          : padL + (idx / (cashProjection.points.length - 1)) * plotW;
      const y = padT + ((cashProjection.maxVal - p.balance) / range) * plotH;
      return { ...p, x, y };
    });

    const zeroY = padT + ((cashProjection.maxVal - 0) / range) * plotH;
    const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
    const areaPath =
      pts.length > 0
        ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(h - padB).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(h - padB).toFixed(1)} Z`
        : "";

    return { w, h, padT, padB, pts, zeroY, linePath, areaPath };
  }, [cashProjection]);

  // Donut arc calculations
  const donutSegments = useMemo(() => {
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    const total = costDistribution.total;
    return costDistribution.slices.map((s) => {
      const pct = total > 0 ? s.value / total : 0;
      const dash = pct * circumference;
      const seg = {
        ...s,
        pct: pct * 100,
        dashArray: `${dash} ${circumference}`,
        dashOffset: -offset,
      };
      offset += dash;
      return seg;
    });
  }, [costDistribution]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
      {canViewFinancialCharts && (
        <>
          {/* Gráfico 1: Barras Agrupadas — Entradas vs. Saídas por Mês */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-sm font-bold text-[#041128] flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#005FCC]" />
                  Entradas vs. Saídas por Mês
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Janela móvel (-3m · atual · +3m) baseada em lançamentos e NFs
                </p>
              </div>
              <div className="flex items-center gap-2.5 text-[11px] font-semibold">
                <span className="flex items-center gap-1.5 text-emerald-700">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                  Receber
                </span>
                <span className="flex items-center gap-1.5 text-rose-700">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                  Pagar
                </span>
                {onDrillDown && (
                  <button
                    type="button"
                    onClick={() =>
                      onDrillDown({
                        tab: "painel-financeiro",
                        financeSubTab: "fluxo-caixa",
                        lancamentoFilter: "TODOS",
                      })
                    }
                    className="inline-flex items-center gap-1 text-[#0062D6] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Abrir <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="relative">
              <svg viewBox="0 0 540 205" className="w-full h-48 overflow-visible">
                {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
                  const y = 16 + (1 - t) * 145;
                  return (
                    <g key={idx}>
                      <line
                        x1="12"
                        y1={y}
                        x2="528"
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray={t === 0 ? undefined : "3 3"}
                      />
                      <text
                        x="12"
                        y={y - 3}
                        fontSize="9"
                        fill="#94a3b8"
                        className="tabular-nums"
                      >
                        {formatCurrency(monthlyCashData.maxVal * t).replace(",00", "")}
                      </text>
                    </g>
                  );
                })}

                {monthlyCashData.months.map((m, idx) => {
                  const groupW = 500 / monthlyCashData.months.length;
                  const centerX = 28 + idx * groupW + groupW / 2;
                  const barW = compact ? 13 : 16;
                  const recH = (m.receber / monthlyCashData.maxVal) * 145;
                  const pagH = (m.pagar / monthlyCashData.maxVal) * 145;
                  const isCurrent = idx === 3;

                  return (
                    <g
                      key={m.key}
                      onMouseEnter={() => setHoveredMonthIdx(idx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      onClick={() =>
                        onDrillDown?.({
                          tab: "painel-financeiro",
                          financeSubTab: "fluxo-caixa",
                          lancamentoFilter: "TODOS",
                        })
                      }
                      className="cursor-pointer"
                    >
                      {isCurrent && (
                        <rect
                          x={centerX - barW - 7}
                          y={10}
                          width={barW * 2 + 16}
                          height={155}
                          rx={6}
                          fill="#eff6ff"
                          opacity={0.75}
                        />
                      )}
                      <rect
                        x={centerX - barW - 2}
                        y={161 - Math.max(2, recH)}
                        width={barW}
                        height={Math.max(2, recH)}
                        rx={3}
                        fill={hoveredMonthIdx === idx ? "#059669" : "#10b981"}
                      />
                      <rect
                        x={centerX + 2}
                        y={161 - Math.max(2, pagH)}
                        width={barW}
                        height={Math.max(2, pagH)}
                        rx={3}
                        fill={hoveredMonthIdx === idx ? "#e11d48" : "#f43f5e"}
                      />
                      <text
                        x={centerX}
                        y={182}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight={isCurrent ? "700" : "600"}
                        fill={isCurrent ? "#005FCC" : "#475569"}
                      >
                        {m.label}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {hoveredMonthIdx !== null && monthlyCashData.months[hoveredMonthIdx] && (
                <div className="mt-2 px-3 py-2 rounded-lg bg-[#041128] text-white text-xs flex flex-wrap items-center justify-between gap-3 tabular-nums">
                  <span className="font-bold">
                    Mês {monthlyCashData.months[hoveredMonthIdx].label}
                  </span>
                  <span className="text-emerald-300">
                    Entradas: {formatCurrency(monthlyCashData.months[hoveredMonthIdx].receber)}
                  </span>
                  <span className="text-rose-300">
                    Saídas: {formatCurrency(monthlyCashData.months[hoveredMonthIdx].pagar)}
                  </span>
                  <span className="font-bold">
                    Saldo Mês:{" "}
                    {formatCurrency(
                      monthlyCashData.months[hoveredMonthIdx].receber -
                        monthlyCashData.months[hoveredMonthIdx].pagar
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Gráfico 2: Linha — Projeção de Saldo em Caixa (30/60 dias) */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 flex flex-col justify-between">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-bold text-[#041128] flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#005FCC]" />
                  Projeção de Saldo em Caixa
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Saldo inicial:{" "}
                  <strong className="tabular-nums text-slate-700">
                    {formatCurrency(saldoAtualCaixa)}
                  </strong>
                  {cashProjection.hasNegativeDip && (
                    <span className="ml-2 inline-flex items-center gap-1 text-rose-600 font-bold">
                      <AlertTriangle className="w-3 h-3" /> Risco de saldo negativo
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {onDrillDown && (
                  <button
                    type="button"
                    onClick={() =>
                      onDrillDown({
                        tab: "painel-financeiro",
                        financeSubTab: "banco-conciliacao",
                      })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0062D6] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Bancos <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setProjectionDays(30)}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      projectionDays === 30
                        ? "bg-[#041128] text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    30 dias
                  </button>
                  <button
                    type="button"
                    onClick={() => setProjectionDays(60)}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      projectionDays === 60
                        ? "bg-[#041128] text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    60 dias
                  </button>
                </div>
              </div>
            </div>

        <div>
          <svg viewBox={`0 0 ${lineChartCoords.w} ${lineChartCoords.h}`} className="w-full h-44 overflow-visible">
            <defs>
              <linearGradient id="nexlicCashGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={cashProjection.hasNegativeDip ? "#f43f5e" : "#005FCC"} stopOpacity="0.22" />
                <stop offset="100%" stopColor={cashProjection.hasNegativeDip ? "#f43f5e" : "#005FCC"} stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {lineChartCoords.zeroY >= lineChartCoords.padT &&
              lineChartCoords.zeroY <= lineChartCoords.h - lineChartCoords.padB && (
                <g>
                  <line
                    x1="12"
                    y1={lineChartCoords.zeroY}
                    x2={lineChartCoords.w - 12}
                    y2={lineChartCoords.zeroY}
                    stroke="#f43f5e"
                    strokeDasharray="4 4"
                    strokeWidth="1.2"
                  />
                  <text
                    x="14"
                    y={lineChartCoords.zeroY - 4}
                    fontSize="9"
                    fontWeight="700"
                    fill="#e11d48"
                  >
                    R$ 0,00
                  </text>
                </g>
              )}

            {lineChartCoords.areaPath && (
              <path d={lineChartCoords.areaPath} fill="url(#nexlicCashGrad)" />
            )}
            {lineChartCoords.linePath && (
              <path
                d={lineChartCoords.linePath}
                fill="none"
                stroke="#005FCC"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {lineChartCoords.pts.map((pt, idx) => {
              const isNeg = pt.balance < 0;
              const isHovered = hoveredPointIdx === idx;
              return (
                <g
                  key={pt.date + idx}
                  onMouseEnter={() => setHoveredPointIdx(idx)}
                  onMouseLeave={() => setHoveredPointIdx(null)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isHovered ? 6 : 4}
                    fill={isNeg ? "#e11d48" : "#005FCC"}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <text
                    x={pt.x}
                    y={lineChartCoords.h - 6}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="600"
                    fill={isNeg ? "#e11d48" : "#64748b"}
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {hoveredPointIdx !== null && lineChartCoords.pts[hoveredPointIdx] ? (
            <div className="mt-2 px-3 py-2 rounded-lg bg-[#041128] text-white text-xs flex flex-wrap items-center justify-between gap-3 tabular-nums">
              <span className="font-bold">
                Data: {lineChartCoords.pts[hoveredPointIdx].date.split("-").reverse().join("/")}
              </span>
              <span
                className={
                  lineChartCoords.pts[hoveredPointIdx].balance < 0
                    ? "text-rose-300 font-bold"
                    : "text-emerald-300 font-bold"
                }
              >
                Saldo Projetado: {formatCurrency(lineChartCoords.pts[hoveredPointIdx].balance)}
              </span>
              <span className="text-slate-300">
                Variação no período: {formatCurrency(lineChartCoords.pts[hoveredPointIdx].delta)}
              </span>
            </div>
          ) : (
            <div className="mt-2 flex items-center justify-between text-xs text-slate-500 tabular-nums">
              <span>Horizonte: {projectionDays} dias</span>
              <span>
                Saldo final previsto:{" "}
                <strong
                  className={
                    (lineChartCoords.pts[lineChartCoords.pts.length - 1]?.balance || 0) < 0
                      ? "text-rose-600"
                      : "text-emerald-700"
                  }
                >
                  {formatCurrency(
                    lineChartCoords.pts[lineChartCoords.pts.length - 1]?.balance ?? saldoAtualCaixa
                  )}
                </strong>
              </span>
            </div>
          )}
        </div>
      </div>

          {/* Gráfico 3: Rosca — Distribuição de Custos e Despesas */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold text-[#041128] flex items-center gap-2">
                  <PieChart className="w-4 h-4 text-[#005FCC]" />
                  Distribuição de Custos e Despesas
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Composição real por centro de custo (Fornecedores, Fretes, Impostos e Operação)
                </p>
              </div>
              {onDrillDown && (
                <button
                  type="button"
                  onClick={() =>
                    onDrillDown({
                      tab: "painel-financeiro",
                      financeSubTab: "dre-taxas",
                    })
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0062D6] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Ver DRE <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-6">
              <div className="relative w-44 h-44 shrink-0">
                <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
                  <circle
                    cx="80"
                    cy="80"
                    r="56"
                    fill="none"
                    stroke="#f1f5f9"
                    strokeWidth="20"
                  />
                  {donutSegments.map((seg, idx) =>
                    seg.value > 0 ? (
                      <circle
                        key={seg.label}
                        cx="80"
                        cy="80"
                        r="56"
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={hoveredSliceIdx === idx ? 24 : 20}
                        strokeDasharray={seg.dashArray}
                        strokeDashoffset={seg.dashOffset}
                        className="cursor-pointer transition-all"
                        onMouseEnter={() => setHoveredSliceIdx(idx)}
                        onMouseLeave={() => setHoveredSliceIdx(null)}
                        onClick={() =>
                          onDrillDown?.({
                            tab: "painel-financeiro",
                            financeSubTab: idx === 1 ? "dre-taxas" : "fluxo-caixa",
                            lancamentoFilter: "PAGAR",
                          })
                        }
                      />
                    ) : null
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                    {hoveredSliceIdx !== null && donutSegments[hoveredSliceIdx]
                      ? donutSegments[hoveredSliceIdx].pct.toFixed(1) + "%"
                      : "Total Custos"}
                  </span>
                  <span className="text-xs font-extrabold text-[#041128] tabular-nums mt-0.5">
                    {hoveredSliceIdx !== null && donutSegments[hoveredSliceIdx]
                      ? formatCurrency(donutSegments[hoveredSliceIdx].value)
                      : formatCurrency(costDistribution.total)}
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2">
                {donutSegments.map((seg, idx) => (
                  <button
                    key={seg.label}
                    type="button"
                    onMouseEnter={() => setHoveredSliceIdx(idx)}
                    onMouseLeave={() => setHoveredSliceIdx(null)}
                    onClick={() =>
                      onDrillDown?.({
                        tab: "painel-financeiro",
                        financeSubTab: idx === 1 ? "dre-taxas" : "fluxo-caixa",
                        lancamentoFilter: "PAGAR",
                      })
                    }
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                      hoveredSliceIdx === idx
                        ? "bg-slate-50 border-slate-300"
                        : "border-slate-100 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="font-semibold text-slate-700 truncate">{seg.label}</span>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-bold text-[#041128]">{formatCurrency(seg.value)}</span>
                      <span className="text-slate-400 ml-1.5">({seg.pct.toFixed(1)}%)</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Gráfico 4: Barras Horizontais — Top 5 Contratos por Lucro Líquido Real */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold text-[#041128] flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-emerald-600" />
                  Top 5 Contratos por Lucro Líquido Real
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Clique em um contrato para abrir a análise detalhada de margem e empenho
                </p>
              </div>
            </div>

            {topContracts.list.length === 0 ? (
              <div className="h-40 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg p-4">
                <p className="text-xs font-semibold text-slate-600">
                  Nenhum contrato faturado ou vitória registrada ainda.
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Registre compras/NFs ou marque licitações como vencidas para exibir o ranking.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {topContracts.list.map((c, idx) => {
                  const widthPct = Math.max(
                    4,
                    Math.min(100, (Math.max(0, c.lucro) / topContracts.maxProfit) * 100)
                  );
                  return (
                    <button
                      key={`${c.label}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (!onDrillDown) return;
                        if (c.tenderId) {
                          onDrillDown({
                            tab: "analisador",
                            tenderId: c.tenderId,
                            subTab: "cotacao",
                          });
                        } else {
                          onDrillDown({
                            tab: "painel-financeiro",
                            financeSubTab: "dre-taxas",
                            search: c.label,
                          });
                        }
                      }}
                      className="w-full text-left space-y-1 p-1.5 -mx-1.5 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 truncate">
                          <span className="font-bold text-[#041128]">
                            {idx + 1}. {c.label}
                          </span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span className="text-slate-600 truncate">{c.orgao}</span>
                        </div>
                        <div className="shrink-0 tabular-nums text-right">
                          <span
                            className={`font-extrabold ${
                              c.lucro >= 0 ? "text-emerald-700" : "text-rose-600"
                            }`}
                          >
                            {formatCurrency(c.lucro)}
                          </span>
                          <span className="text-[11px] text-slate-500 ml-1.5">
                            ({c.margem.toFixed(1)}%)
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            c.lucro >= 0 ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Gráfico 5: SVG Interativo — Pipeline & Desempenho por Portal */}
      <div
        className={`bg-white rounded-xl border border-slate-200 shadow-xs p-5 ${
          canViewFinancialCharts ? "xl:col-span-2" : "xl:col-span-2"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold text-[#041128] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#005FCC]" />
              Pipeline de Licitações por Portal & Situação
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Clique em um portal para filtrar os processos abaixo ou navegar direto para análise
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
            <span className="flex items-center gap-1.5 text-slate-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-500 inline-block" /> Em Cotação
            </span>
            <span className="flex items-center gap-1.5 text-amber-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" /> Aguard. Financeiro
            </span>
            <span className="flex items-center gap-1.5 text-[#0062D6]">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#0077FF] inline-block" /> Liberadas Disputa
            </span>
            <span className="flex items-center gap-1.5 text-emerald-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Vencidas / Homolog.
            </span>
          </div>
        </div>

        {portalPipeline.list.length === 0 ? (
          <div className="h-32 flex items-center justify-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
            Nenhum edital no período selecionado para montar o pipeline por portal.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-7">
              <svg
                viewBox={`0 0 560 ${Math.max(120, portalPipeline.list.length * 36 + 18)}`}
                className="w-full h-auto overflow-visible"
              >
                {portalPipeline.list.map((p, idx) => {
                  const y = 10 + idx * 36;
                  const barAreaX = 152;
                  const maxBarW = 345;
                  const totalW = Math.max(8, (p.total / portalPipeline.maxCount) * maxBarW);
                  const segs = [
                    { count: p.emCotacao, color: "#0ea5e9" },
                    { count: p.aguardandoFin, color: "#f59e0b" },
                    { count: p.aprovadas, color: "#0077FF" },
                    { count: p.vencidas, color: "#10b981" },
                  ];
                  let curX = barAreaX;
                  const isHovered = hoveredPortalIdx === idx;
                  return (
                    <g
                      key={p.portal}
                      onMouseEnter={() => setHoveredPortalIdx(idx)}
                      onMouseLeave={() => setHoveredPortalIdx(null)}
                      onClick={() => {
                        if (onSelectPortal) {
                          onSelectPortal(p.portal);
                        } else if (onDrillDown && p.firstTenderId) {
                          onDrillDown({ tab: "analisador", tenderId: p.firstTenderId });
                        }
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        x={0}
                        y={y - 4}
                        width={558}
                        height={30}
                        rx={6}
                        fill={isHovered ? "#f8fafc" : "transparent"}
                      />
                      <text
                        x={6}
                        y={y + 15}
                        fontSize="11"
                        fontWeight="700"
                        fill="#0f172a"
                      >
                        {p.portal.length > 20 ? `${p.portal.slice(0, 19)}…` : p.portal}
                      </text>
                      <rect
                        x={barAreaX}
                        y={y + 3}
                        width={maxBarW}
                        height={16}
                        rx={4}
                        fill="#f1f5f9"
                      />
                      {segs.map((seg, sIdx) => {
                        if (seg.count <= 0) return null;
                        const w = (seg.count / p.total) * totalW;
                        const rectX = curX;
                        curX += w;
                        return (
                          <rect
                            key={sIdx}
                            x={rectX}
                            y={y + 3}
                            width={Math.max(2, w)}
                            height={16}
                            rx={sIdx === 0 ? 3 : 0}
                            fill={seg.color}
                          />
                        );
                      })}
                      <text
                        x={barAreaX + maxBarW + 10}
                        y={y + 15}
                        fontSize="11"
                        fontWeight="700"
                        fill="#334155"
                        className="tabular-nums"
                      >
                        {p.total} proc.
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="lg:col-span-5 space-y-2 text-xs tabular-nums">
              {portalPipeline.list.map((p, idx) => (
                <button
                  key={p.portal}
                  type="button"
                  onMouseEnter={() => setHoveredPortalIdx(idx)}
                  onMouseLeave={() => setHoveredPortalIdx(null)}
                  onClick={() => {
                    if (onSelectPortal) {
                      onSelectPortal(p.portal);
                    } else if (onDrillDown && p.firstTenderId) {
                      onDrillDown({ tab: "analisador", tenderId: p.firstTenderId });
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    hoveredPortalIdx === idx
                      ? "bg-blue-50/70 border-blue-200"
                      : "border-slate-100 hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{p.portal}</p>
                    <p className="text-[11px] text-slate-500">
                      {p.aprovadas} disputa · {p.vencidas} vitória(s) · {p.aguardandoFin} pend.
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-bold text-[#041128] block">
                      {formatCurrency(p.valorEstimadoTotal)}
                    </span>
                    <span className="text-[10px] text-[#0062D6] font-semibold">Filtrar portal</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
