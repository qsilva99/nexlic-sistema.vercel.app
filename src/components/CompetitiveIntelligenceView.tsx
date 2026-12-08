import { useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Plus,
  Search,
  Sparkles,
  Swords,
  Trash2,
  TrendingDown,
} from "lucide-react";
import { formatCurrency, formatDate } from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import { buildCompetitiveOutcomesView } from "../lib/enterpriseSuite";
import type {
  ActiveRole,
  CompetitionLossReason,
  CompetitiveBidOutcome,
  DisputePostMortemRecord,
  GlobalParams,
  PortalFee,
  ReceitaCnpjData,
  SavedCompetitor,
  Tender,
} from "../types";
import { DisputePostMortemPanel } from "./DisputePostMortemPanel";

interface CompetitiveIntelligenceViewProps {
  activeRole: ActiveRole;
  tenders: Tender[];
  savedCompetitors: SavedCompetitor[];
  customOutcomes: CompetitiveBidOutcome[];
  postMortems?: DisputePostMortemRecord[];
  globalParams?: GlobalParams;
  portalFees?: PortalFee[];
  onSaveOutcome: (outcome: CompetitiveBidOutcome) => void;
  onDeleteOutcome: (id: string) => void;
  onSavePostMortem?: (record: DisputePostMortemRecord) => void;
  onDeletePostMortem?: (id: string) => void;
  onLookupCnpj: (cnpj: string) => Promise<ReceitaCnpjData | null>;
}

const LOSS_REASONS: CompetitionLossReason[] = [
  "Preço",
  "Documentação / Habilitação",
  "Especificação Técnica / Marca",
  "Prazo / Logística",
  "Recurso / Decisão Administrativa",
  "Outro",
];

export function CompetitiveIntelligenceView({
  activeRole,
  tenders,
  savedCompetitors,
  customOutcomes,
  postMortems = [],
  globalParams = { defaultImposto: 6, defaultMargem: 18, nfeCancelamentoPrazoHoras: 24 },
  portalFees = [],
  onSaveOutcome,
  onDeleteOutcome,
  onSavePostMortem,
  onDeletePostMortem,
  onLookupCnpj,
}: CompetitiveIntelligenceViewProps) {
  const canSeePricingGap = activeRole !== "tecnico";
  const [subTab, setSubTab] = useState<"panorama" | "pos_mortem">("panorama");
  const allOutcomes = useMemo(
    () =>
      buildCompetitiveOutcomesView({
        customOutcomes,
        tenders,
        savedCompetitors,
      }),
    [customOutcomes, tenders, savedCompetitors]
  );

  const [search, setSearch] = useState("");
  const [ufFilter, setUfFilter] = useState("Todas");
  const [resultFilter, setResultFilter] = useState<"todos" | "vitorias" | "derrotas">("todos");
  const [showModal, setShowModal] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);

  const [form, setForm] = useState<{
    numeroPregao: string;
    orgao: string;
    uf: string;
    modalidade: string;
    categoria: string;
    dataDisputa: string;
    competitorCnpj: string;
    competitorNome: string;
    nossoPreco: string;
    precoVencedorHomologado: string;
    venceuEmpresa: boolean;
    motivoPerda: CompetitionLossReason;
    observacao: string;
    fonteDado: CompetitiveBidOutcome["fonteDado"];
    confirmado: boolean;
  }>({
    numeroPregao: "",
    orgao: "",
    uf: "BA",
    modalidade: "Pregão Eletrônico",
    categoria: "Geral",
    dataDisputa: todayLocalISO(),
    competitorCnpj: "",
    competitorNome: "",
    nossoPreco: "",
    precoVencedorHomologado: "",
    venceuEmpresa: false,
    motivoPerda: "Preço",
    observacao: "",
    fonteDado: "Ata / Resultado de Pregão",
    confirmado: true,
  });

  const ufs = useMemo(
    () => [...new Set(allOutcomes.map((o) => o.uf).filter(Boolean))].sort(),
    [allOutcomes]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allOutcomes.filter((o) => {
      if (ufFilter !== "Todas" && o.uf !== ufFilter) return false;
      if (resultFilter === "vitorias" && !o.venceuEmpresa) return false;
      if (resultFilter === "derrotas" && o.venceuEmpresa) return false;
      if (!q) return true;
      return (
        o.competitorNome.toLowerCase().includes(q) ||
        (o.competitorCnpj || "").toLowerCase().includes(q) ||
        o.orgao.toLowerCase().includes(q) ||
        o.numeroPregao.toLowerCase().includes(q) ||
        o.categoria.toLowerCase().includes(q)
      );
    });
  }, [allOutcomes, search, ufFilter, resultFilter]);

  const analytics = useMemo(() => {
    const ownDisputes = allOutcomes.filter((o) => o.nossoPreco > 0 || o.venceuEmpresa);
    const wins = ownDisputes.filter((o) => o.venceuEmpresa).length;
    const losses = ownDisputes.filter((o) => !o.venceuEmpresa).length;
    const winRate = ownDisputes.length > 0 ? Math.round((wins / ownDisputes.length) * 100) : 0;

    // Gap de preço médio nas derrotas
    const gaps = ownDisputes
      .filter((o) => !o.venceuEmpresa && o.nossoPreco > 0 && o.precoVencedorHomologado > 0)
      .map((o) => ((o.nossoPreco - o.precoVencedorHomologado) / o.nossoPreco) * 100);
    const avgGapPerc =
      gaps.length > 0 ? Number((gaps.reduce((s, g) => s + g, 0) / gaps.length).toFixed(1)) : 0;

    // Ranking de concorrentes frequentes
    const compMap = new Map<
      string,
      { nome: string; cnpj?: string; aparicoes: number; volumeHomologado: number }
    >();
    for (const o of allOutcomes) {
      if (o.venceuEmpresa) continue;
      const key = (o.competitorCnpj || o.competitorNome).trim().toLowerCase();
      if (!key) continue;
      const cur = compMap.get(key) || {
        nome: o.competitorNome,
        cnpj: o.competitorCnpj,
        aparicoes: 0,
        volumeHomologado: 0,
      };
      cur.aparicoes += 1;
      cur.volumeHomologado += Number(o.precoVencedorHomologado) || 0;
      compMap.set(key, cur);
    }
    const topCompetitors = [...compMap.values()]
      .sort((a, b) => b.aparicoes - a.aparicoes || b.volumeHomologado - a.volumeHomologado)
      .slice(0, 6);

    // Motivos de perda
    const reasonMap = new Map<string, number>();
    for (const o of ownDisputes.filter((x) => !x.venceuEmpresa)) {
      const r = o.motivoPerda || "Não informado";
      reasonMap.set(r, (reasonMap.get(r) || 0) + 1);
    }
    const lossBreakdown = [...reasonMap.entries()].sort((a, b) => b[1] - a[1]);

    // Por modalidade / UF
    const ufMap = new Map<string, { uf: string; total: number; wins: number }>();
    for (const o of ownDisputes) {
      const cur = ufMap.get(o.uf) || { uf: o.uf || "BR", total: 0, wins: 0 };
      cur.total += 1;
      if (o.venceuEmpresa) cur.wins += 1;
      ufMap.set(o.uf, cur);
    }

    return {
      totalDisputes: ownDisputes.length,
      wins,
      losses,
      winRate,
      avgGapPerc,
      topCompetitors,
      lossBreakdown,
      byUf: [...ufMap.values()],
    };
  }, [allOutcomes]);

  const handleLookup = async () => {
    if (!form.competitorCnpj) return;
    setLookingUp(true);
    try {
      const res = await onLookupCnpj(form.competitorCnpj);
      if (res) {
        setForm((p) => ({
          ...p,
          competitorCnpj: res.cnpj || p.competitorCnpj,
          competitorNome: res.razaoSocial || res.nomeFantasia || p.competitorNome,
          uf: res.uf || p.uf,
        }));
      }
    } finally {
      setLookingUp(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.numeroPregao.trim() || !form.orgao.trim() || !form.competitorNome.trim()) return;
    onSaveOutcome({
      id: `comp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      numeroPregao: form.numeroPregao.trim(),
      orgao: form.orgao.trim(),
      uf: form.uf.trim().toUpperCase().slice(0, 2) || "BR",
      modalidade: form.modalidade,
      categoria: form.categoria.trim() || "Geral",
      dataDisputa: form.dataDisputa || todayLocalISO(),
      competitorCnpj: form.competitorCnpj.trim() || undefined,
      competitorNome: form.competitorNome.trim(),
      nossoPreco: Number(form.nossoPreco) || 0,
      precoVencedorHomologado: Number(form.precoVencedorHomologado) || 0,
      venceuEmpresa: form.venceuEmpresa,
      motivoPerda: form.venceuEmpresa ? undefined : form.motivoPerda,
      observacao: form.observacao.trim() || undefined,
      fonteDado: form.fonteDado,
      confirmado: form.confirmado,
      registradoEm: new Date().toISOString(),
    });
    setShowModal(false);
  };

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Swords className="w-5 h-5 text-[#0077FF]" />
            Inteligência Competitiva & Concorrentes
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Histórico legítimo de disputas, preços homologados no PNCP, pós-mortem estruturado e motivos de perda.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSubTab("panorama")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                subTab === "panorama"
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              Panorama & Concorrentes
            </button>
            <button
              type="button"
              onClick={() => setSubTab("pos_mortem")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 ${
                subTab === "pos_mortem"
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Pós-Mortem de Disputas ({postMortems.length})
            </button>
          </div>
          {subTab === "panorama" && (
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Registrar Disputa / Concorrente
            </button>
          )}
        </div>
      </div>

      {subTab === "pos_mortem" ? (
        <DisputePostMortemPanel
          activeRole={activeRole}
          postMortems={postMortems}
          tenders={tenders}
          globalParams={globalParams}
          portalFees={portalFees}
          onSavePostMortem={(r) => onSavePostMortem?.(r)}
          onDeletePostMortem={(id) => onDeletePostMortem?.(id)}
        />
      ) : (
        <>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Disputas Analisadas</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{analytics.totalDisputes}</p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {analytics.wins} vitórias · {analytics.losses} derrotas
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Taxa de Vitórias</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">{analytics.winRate}%</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Pregões com resultado confirmado</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Diferença Média de Preço</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {canSeePricingGap ? `${analytics.avgGapPerc}%` : "Restrito"}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Nosso lance vs vencedor nas perdas</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Concorrentes Mapeados</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {analytics.topCompetitors.length + savedCompetitors.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">PNCP homologado + registros locais</p>
        </div>
      </div>

      {/* ANALYTICS & SUGGESTIONS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-[#0077FF]" /> Concorrentes Mais Frequentes
          </h3>
          {analytics.topCompetitors.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhum concorrente registrado ainda.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {analytics.topCompetitors.map((c, idx) => (
                <div key={`${c.nome}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{c.nome}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">{c.cnpj || "CNPJ não informado"}</p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <span className="font-bold text-slate-900">{c.aparicoes}x</span>
                    {canSeePricingGap && c.volumeHomologado > 0 && (
                      <span className="block text-[11px] text-slate-500">
                        {formatCurrency(c.volumeHomologado)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <TrendingDown className="w-4 h-4 text-rose-600" /> Motivos de Perda Registrados
          </h3>
          {analytics.lossBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500">Sem registros de derrotas classificados.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {analytics.lossBreakdown.map(([reason, count]) => (
                <div key={reason} className="flex items-center justify-between p-2 rounded-lg bg-slate-50">
                  <span className="font-medium text-slate-800">{reason}</span>
                  <span className="font-extrabold text-slate-900 tabular-nums">{count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#0077FF]" /> Leituras Estratégicas
          </h3>
          <div className="space-y-2 text-xs text-slate-700">
            {analytics.avgGapPerc > 5 && canSeePricingGap && (
              <p className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                Gap médio de <strong className="tabular-nums">{analytics.avgGapPerc}%</strong> nas derrotas por preço. Avalie renegociação com fornecedores ou revisão do BDI antes da disputa.
              </p>
            )}
            {analytics.byUf.length > 0 ? (
              <div className="space-y-1.5">
                {analytics.byUf.slice(0, 4).map((u) => (
                  <div key={u.uf} className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-slate-50">
                    <span className="font-bold text-slate-800">UF {u.uf}</span>
                    <span className="tabular-nums text-slate-600">
                      {u.wins}/{u.total} vitórias ({u.total > 0 ? Math.round((u.wins / u.total) * 100) : 0}%)
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-slate-500">
                Cadastre resultados de disputas ou importe vencedores no Radar PNCP para gerar comparativos regionais.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* FILTER + TABLE */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por concorrente, CNPJ, órgão ou pregão..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
          </div>
          <select
            value={ufFilter}
            onChange={(e) => setUfFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
          >
            <option value="Todas">UF: Todas</option>
            {ufs.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
          <select
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value as typeof resultFilter)}
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
          >
            <option value="todos">Todos os registros</option>
            <option value="vitorias">Nossas vitórias</option>
            <option value="derrotas">Vencidos por concorrentes</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                <th className="py-3 px-4">Pregão / Órgão</th>
                <th className="py-3 px-4">Vencedor / Concorrente</th>
                <th className="py-3 px-4">Modalidade / Categoria</th>
                <th className="py-3 px-4 text-right">Nosso Lance</th>
                <th className="py-3 px-4 text-right">Preço Homologado</th>
                <th className="py-3 px-4">Status / Origem</th>
                <th className="py-3 px-4 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Nenhum registro competitivo encontrado.
                  </td>
                </tr>
              ) : (
                filtered.map((o) => {
                  const isCustom = customOutcomes.some((c) => c.id === o.id);
                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900">{o.numeroPregao}</p>
                        <p className="text-[11px] text-slate-500 truncate max-w-[220px]">
                          {o.orgao} · {o.uf} · {formatDate(o.dataDisputa)}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900">{o.competitorNome}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {o.competitorCnpj || (o.motivoPerda ? `Motivo: ${o.motivoPerda}` : "-")}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="text-slate-800">{o.modalidade}</p>
                        <p className="text-[11px] text-slate-500">{o.categoria}</p>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-slate-700">
                        {canSeePricingGap && o.nossoPreco > 0 ? formatCurrency(o.nossoPreco) : "—"}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-900">
                        {canSeePricingGap && o.precoVencedorHomologado > 0
                          ? formatCurrency(o.precoVencedorHomologado)
                          : "—"}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-bold ${
                            o.venceuEmpresa ? "text-emerald-700" : "text-slate-800"
                          }`}
                        >
                          {o.confirmado ? "Dado Confirmado" : "Estimativa"}
                        </span>
                        <span className="block text-[11px] text-slate-500">{o.fonteDado}</span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isCustom && activeRole !== "tecnico" && (
                          <button
                            type="button"
                            onClick={() => onDeleteOutcome(o.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            title="Excluir registro manual"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL REGISTRO MANUAL */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-[#0077FF]" />
                Registrar Disputa / Concorrente
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nº Pregão / Processo *</label>
                <input
                  type="text"
                  required
                  value={form.numeroPregao}
                  onChange={(e) => setForm((p) => ({ ...p, numeroPregao: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Órgão Público *</label>
                <input
                  type="text"
                  required
                  value={form.orgao}
                  onChange={(e) => setForm((p) => ({ ...p, orgao: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">CNPJ do Concorrente</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.competitorCnpj}
                    onChange={(e) => setForm((p) => ({ ...p, competitorCnpj: e.target.value }))}
                    placeholder="Opcional — consulta oficial na Receita"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={lookingUp}
                    onClick={() => void handleLookup()}
                    className="px-3 py-2 rounded-lg bg-slate-900 text-white font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {lookingUp ? "Buscando..." : "Consultar CNPJ"}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">UF</label>
                <input
                  type="text"
                  maxLength={2}
                  value={form.uf}
                  onChange={(e) => setForm((p) => ({ ...p, uf: e.target.value.toUpperCase() }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 uppercase"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Razão Social do Vencedor / Concorrente *</label>
                <input
                  type="text"
                  required
                  value={form.competitorNome}
                  onChange={(e) => setForm((p) => ({ ...p, competitorNome: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Data da Disputa</label>
                <input
                  type="date"
                  value={form.dataDisputa}
                  onChange={(e) => setForm((p) => ({ ...p, dataDisputa: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nosso Preço (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.nossoPreco}
                  onChange={(e) => setForm((p) => ({ ...p, nossoPreco: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Preço Homologado (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.precoVencedorHomologado}
                  onChange={(e) => setForm((p) => ({ ...p, precoVencedorHomologado: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Motivo da Perda</label>
                <select
                  disabled={form.venceuEmpresa}
                  value={form.motivoPerda}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, motivoPerda: e.target.value as CompetitionLossReason }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white disabled:opacity-50"
                >
                  {LOSS_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Origem do Dado</label>
                <select
                  value={form.fonteDado}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      fonteDado: e.target.value as CompetitiveBidOutcome["fonteDado"],
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Ata / Resultado de Pregão">Ata / Resultado de Pregão</option>
                  <option value="PNCP Homologado">PNCP Homologado</option>
                  <option value="Registro Interno NEXLIC">Registro Interno NEXLIC</option>
                </select>
              </div>
              <div className="sm:col-span-2 flex items-center gap-4 pt-4">
                <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.venceuEmpresa}
                    onChange={(e) => setForm((p) => ({ ...p, venceuEmpresa: e.target.checked }))}
                  />
                  Nossa empresa venceu
                </label>
                <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.confirmado}
                    onChange={(e) => setForm((p) => ({ ...p, confirmado: e.target.checked }))}
                  />
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Dado oficial confirmado (desmarque se estimativa)
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar Registro
              </button>
            </div>
          </form>
        </div>
      )}
        </>
      )}
    </div>
  );
}
