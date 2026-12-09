import { useMemo, useState } from "react";
import {
  BarChart3,
  Download,
  Lock,
  Printer,
  TrendingUp,
} from "lucide-react";
import { formatCurrency } from "../data/seed";
import { printElementById } from "../lib/printArea";
import { parseDateSafe } from "../lib/dates";
import type {
  ActiveRole,
  ArpContract,
  CompanyProfile,
  FinancialRecord,
  IssuedNfe,
  RbacUser,
  Tender,
} from "../types";

interface ExecutiveBiViewProps {
  activeRole: ActiveRole;
  company: CompanyProfile;
  tenders: Tender[];
  arpContracts: ArpContract[];
  financialRecords: FinancialRecord[];
  issuedNfes: IssuedNfe[];
  users: RbacUser[];
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function ExecutiveBiView({
  activeRole,
  company,
  tenders,
  arpContracts,
  financialRecords,
  issuedNfes,
  users,
  onNotifyToast,
}: ExecutiveBiViewProps) {
  const isTecnico = activeRole === "tecnico";
  const [periodFilter, setPeriodFilter] = useState<"30d" | "90d" | "365d" | "tudo">("tudo");
  const [ufFilter, setUfFilter] = useState<string>("TODAS");
  const [respFilter, setRespFilter] = useState<string>("TODOS");
  const [orgSearch, setOrgSearch] = useState<string>("");

  const availableUfs = useMemo(() => {
    const set = new Set<string>();
    for (const t of tenders) {
      const m = t.orgao.match(/\b([A-Z]{2})\b$/);
      if (m) set.add(m[1]);
    }
    return Array.from(set).sort();
  }, [tenders]);

  const filteredTenders = useMemo(() => {
    const now = Date.now();
    const maxDays =
      periodFilter === "30d" ? 30 : periodFilter === "90d" ? 90 : periodFilter === "365d" ? 365 : null;
    const q = orgSearch.trim().toLowerCase();

    return tenders.filter((t) => {
      if (maxDays !== null) {
        const dt = parseDateSafe(t.dataSessao)?.getTime() ?? NaN;
        if (Number.isFinite(dt)) {
          const diffDays = (now - dt) / 86_400_000;
          if (diffDays > maxDays || diffDays < -maxDays) return false;
        }
      }
      if (ufFilter !== "TODAS") {
        const hasUf = new RegExp(`\\b${ufFilter}\\b`, "i").test(t.orgao);
        if (!hasUf) return false;
      }
      if (respFilter !== "TODOS") {
        const resp = (t.responsavel_nome || "").trim();
        if (resp !== respFilter) return false;
      }
      if (q && !t.orgao.toLowerCase().includes(q) && !t.numeroPregao.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [orgSearch, periodFilter, respFilter, tenders, ufFilter]);

  const kpis = useMemo(() => {
    const disputadas = filteredTenders.length;
    const vencidas = filteredTenders.filter((t) => t.resultado === "Vencida");
    const perdidas = filteredTenders.filter((t) => t.resultado === "Perdida");
    const taxaConversao =
      vencidas.length + perdidas.length > 0
        ? (vencidas.length / (vencidas.length + perdidas.length)) * 100
        : disputadas > 0
          ? (vencidas.length / disputadas) * 100
          : 0;

    const volumeDisputado = filteredTenders.reduce((acc, t) => acc + (Number(t.valorEstimado) || 0), 0);
    const volumeContratado =
      vencidas.reduce((acc, t) => acc + (Number(t.valorFinalVencedor || t.valorEstimado) || 0), 0) +
      arpContracts.reduce((acc, c) => acc + (Number(c.valorAtualContrato) || 0), 0);

    const nfeAutorizadas = issuedNfes.filter((n) => n.status === "Autorizada");
    const faturado = nfeAutorizadas.reduce((acc, n) => acc + (Number(n.valorTotal) || 0), 0);
    const recebido = financialRecords
      .filter((r) => r.statusRecebimento === "Pago")
      .reduce((acc, r) => acc + (Number(r.valorVenda) || 0), 0);

    const lucroTotal = financialRecords.reduce(
      (acc, r) =>
        acc +
        ((Number(r.valorVenda) || 0) -
          (Number(r.valorCompra) || 0) -
          (Number(r.freteTotal) || 0) -
          (Number(r.custoParticipacao) || 0) -
          (Number(r.impostosValor) || 0)),
      0
    );
    const vendaTotal = financialRecords.reduce((acc, r) => acc + (Number(r.valorVenda) || 0), 0);
    const rentabilidadeMediaPerc = vendaTotal > 0 ? (lucroTotal / vendaTotal) * 100 : 0;

    return {
      disputadas,
      vencidasCount: vencidas.length,
      perdidasCount: perdidas.length,
      taxaConversao,
      volumeDisputado,
      volumeContratado,
      faturado,
      recebido,
      rentabilidadeMediaPerc,
    };
  }, [arpContracts, filteredTenders, financialRecords, issuedNfes]);

  const byOrgao = useMemo(() => {
    const map = new Map<string, { name: string; total: number; wins: number; value: number }>();
    for (const t of filteredTenders) {
      const key = t.orgao || "Órgão não informado";
      const cur = map.get(key) || { name: key, total: 0, wins: 0, value: 0 };
      cur.total += 1;
      if (t.resultado === "Vencida") cur.wins += 1;
      cur.value += Number(t.valorFinalVencedor || t.valorEstimado) || 0;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.value - a.value)
      .slice(0, 7);
  }, [filteredTenders]);

  const byPortalOrModality = useMemo(() => {
    const map = new Map<string, { label: string; count: number; wins: number }>();
    for (const t of filteredTenders) {
      const key = t.portal || "PNCP";
      const cur = map.get(key) || { label: key, count: 0, wins: 0 };
      cur.count += 1;
      if (t.resultado === "Vencida") cur.wins += 1;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [filteredTenders]);

  const monthlyTrend = useMemo(() => {
    const map = new Map<string, { month: string; disputas: number; vencidas: number; valor: number }>();
    for (const t of filteredTenders) {
      const dt = parseDateSafe(t.dataSessao);
      const ym = dt
        ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`
        : "Sem data";
      const cur = map.get(ym) || { month: ym, disputas: 0, vencidas: 0, valor: 0 };
      cur.disputas += 1;
      if (t.resultado === "Vencida") cur.vencidas += 1;
      cur.valor += Number(t.valorFinalVencedor || t.valorEstimado) || 0;
      map.set(ym, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-8);
  }, [filteredTenders]);

  const handleExportCsv = () => {
    const header = ["Pregao", "Orgao", "Portal", "DataSessao", "Status", "Resultado", "ValorEstimado", "ValorFinal"];
    const rows = filteredTenders.map((t) => [
      t.numeroPregao,
      `"${(t.orgao || "").replace(/"/g, '""')}"`,
      t.portal,
      t.dataSessao,
      t.status,
      t.resultado,
      String(Number(t.valorEstimado) || 0),
      String(Number(t.valorFinalVencedor) || 0),
    ]);
    const csv = [header.join(";"), ...rows.map((r) => r.join(";"))].join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BI_Executivo_NEXLIC_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotifyToast("Relatório BI exportado em CSV!");
  };

  if (isTecnico) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
        <Lock className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-sm font-extrabold text-slate-900">BI Financeiro Restrito (RBAC)</h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Indicadores consolidados de faturamento, rentabilidade e receita contratada são restritos
          aos perfis Financeiro e Administrador.
        </p>
      </div>
    );
  }

  const maxOrgaoValue = Math.max(1, ...byOrgao.map((o) => o.value));
  const maxTrendCount = Math.max(1, ...monthlyTrend.map((m) => m.disputas));

  return (
    <div id="executive-bi-printable" className="space-y-6">
      {/* HEADER */}
      <div className="bg-gradient-to-r from-[#041128] via-[#0A2048] to-[#0D2E66] text-white rounded-2xl p-6 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#00D4AA] text-xs font-extrabold uppercase tracking-wider">
              <BarChart3 className="w-4 h-4" />
              M11 — BI Executivo & Performance em Licitações
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Indicadores Executivos — {company.nomeFantasia || company.razaoSocial}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Análise consolidada de taxa de conversão, volume contratado, faturamento NF-e,
              recebimentos e rentabilidade por órgão, portal e mês.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 no-print">
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#00D4AA] hover:bg-[#00BD97] text-[#041128] text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() =>
                printElementById("executive-bi-printable", "BI Executivo — NEXLIC")
              }
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Imprimir / PDF
            </button>
          </div>
        </div>
      </div>

      {/* FILTERS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
            Período
          </label>
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value as "30d" | "90d" | "365d" | "tudo")}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
          >
            <option value="tudo">Todo o Histórico</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="90d">Últimos 90 dias</option>
            <option value="365d">Últimos 12 meses</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
            UF do Órgão
          </label>
          <select
            value={ufFilter}
            onChange={(e) => setUfFilter(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
          >
            <option value="TODAS">Todas as UFs</option>
            {availableUfs.map((uf) => (
              <option key={uf} value={uf}>
                {uf}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
            Responsável
          </label>
          <select
            value={respFilter}
            onChange={(e) => setRespFilter(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
          >
            <option value="TODOS">Todos os Responsáveis</option>
            {users.map((u) => (
              <option key={u.id} value={u.nome}>
                {u.nome}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
            Órgão / Pregão
          </label>
          <input
            type="search"
            value={orgSearch}
            onChange={(e) => setOrgSearch(e.target.value)}
            placeholder="Filtrar órgão..."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
        </div>
      </div>

      {/* KPI GRID */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Disputadas / Vencidas
          </span>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {kpis.disputadas} / <span className="text-emerald-600">{kpis.vencidasCount}</span>
          </p>
          <span className="text-[11px] text-slate-500 tabular-nums">
            Conversão: <strong>{kpis.taxaConversao.toFixed(1)}%</strong> ({kpis.perdidasCount} perdida(s))
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Volume Contratado
          </span>
          <p className="text-2xl font-extrabold text-[#0077FF] mt-1 tabular-nums">
            {formatCurrency(kpis.volumeContratado)}
          </p>
          <span className="text-[11px] text-slate-500 tabular-nums">
            Disputado: {formatCurrency(kpis.volumeDisputado)}
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Faturado (NF-e) / Recebido
          </span>
          <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {formatCurrency(kpis.faturado)}
          </p>
          <span className="text-[11px] text-emerald-700 font-bold tabular-nums">
            Recebido: {formatCurrency(kpis.recebido)}
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Rentabilidade Média
          </span>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
            {kpis.rentabilidadeMediaPerc.toFixed(1)}%
          </p>
          <span className="text-[11px] text-slate-500">Base vendas & recebíveis</span>
        </div>
      </div>

      {/* CHARTS ROW */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* TOP ORGÃOS */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900">
              Volume Negociado por Órgão Público
            </h3>
            <TrendingUp className="w-4 h-4 text-[#0077FF]" />
          </div>
          {byOrgao.length === 0 ? (
            <p className="text-xs text-slate-500">Sem dados no período filtrado.</p>
          ) : (
            <div className="space-y-3">
              {byOrgao.map((o) => {
                const widthPct = Math.max(4, Math.round((o.value / maxOrgaoValue) * 100));
                return (
                  <div key={o.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-bold text-slate-800 truncate">{o.name}</span>
                      <span className="font-extrabold text-slate-900 tabular-nums shrink-0">
                        {formatCurrency(o.value)} ({o.wins}/{o.total})
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#0077FF] to-[#00D4AA]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* TENDÊNCIA MENSAL SVG */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h3 className="text-sm font-extrabold text-slate-900">
            Tendência Mensal (Disputas vs Vitórias)
          </h3>
          {monthlyTrend.length === 0 ? (
            <p className="text-xs text-slate-500">Sem sessões com data válida.</p>
          ) : (
            <div className="space-y-3">
              <svg viewBox="0 0 420 150" className="w-full h-40">
                {monthlyTrend.map((m, idx) => {
                  const colW = 420 / monthlyTrend.length;
                  const x = idx * colW + colW * 0.2;
                  const barW = Math.max(12, colW * 0.26);
                  const hTotal = Math.round((m.disputas / maxTrendCount) * 105);
                  const hWin = Math.round((m.vencidas / maxTrendCount) * 105);
                  return (
                    <g key={m.month}>
                      <rect
                        x={x}
                        y={120 - hTotal}
                        width={barW}
                        height={Math.max(4, hTotal)}
                        rx={4}
                        fill="#0077FF"
                      />
                      <rect
                        x={x + barW + 3}
                        y={120 - hWin}
                        width={barW}
                        height={Math.max(2, hWin)}
                        rx={4}
                        fill="#00D4AA"
                      />
                      <text
                        x={x + barW}
                        y={140}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#475569"
                        fontWeight="bold"
                      >
                        {m.month.slice(2)}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <div className="flex items-center gap-4 text-[11px] font-bold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0077FF]" /> Disputas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#00D4AA]" /> Vitórias
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* PORTAL PERFORMANCE */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900">Desempenho por Portal Licitatório</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          {byPortalOrModality.map((p) => (
            <div key={p.label} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <p className="text-xs font-extrabold text-slate-900 truncate">{p.label}</p>
              <p className="text-lg font-extrabold text-[#0077FF] mt-1 tabular-nums">
                {p.count} <span className="text-xs font-semibold text-slate-500">disputa(s)</span>
              </p>
              <p className="text-[11px] text-emerald-700 font-bold tabular-nums">
                {p.wins} vitória(s) ({p.count > 0 ? Math.round((p.wins / p.count) * 100) : 0}%)
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
