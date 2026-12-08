import { useMemo, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { formatCurrency, formatDate } from "../data/seed";
import {
  buildPostMortemFromTender,
  downloadPostMortemXlsx,
} from "../lib/disputePostMortem";
import type {
  ActiveRole,
  CompetitionLossReason,
  DisputePostMortemRecord,
  GlobalParams,
  PortalFee,
  Tender,
} from "../types";

interface DisputePostMortemPanelProps {
  activeRole: ActiveRole;
  postMortems: DisputePostMortemRecord[];
  tenders: Tender[];
  globalParams: GlobalParams;
  portalFees: PortalFee[];
  onSavePostMortem: (record: DisputePostMortemRecord) => void;
  onDeletePostMortem: (id: string) => void;
}

const LOSS_REASONS: Array<CompetitionLossReason | "Proposta vencedora" | "Documentação / Desclassificação"> = [
  "Preço",
  "Documentação / Habilitação",
  "Especificação Técnica / Marca",
  "Prazo / Logística",
  "Recurso / Decisão Administrativa",
  "Documentação / Desclassificação",
  "Proposta vencedora",
  "Outro",
];

export function DisputePostMortemPanel({
  activeRole,
  postMortems,
  tenders,
  globalParams,
  portalFees,
  onSavePostMortem,
  onDeletePostMortem,
}: DisputePostMortemPanelProps) {
  const canSeeFinancials = activeRole !== "tecnico";
  const [search, setSearch] = useState("");
  const [resultFilter, setResultFilter] = useState("TODOS");
  const [reasonFilter, setReasonFilter] = useState("TODOS");
  const [editingRecord, setEditingRecord] = useState<DisputePostMortemRecord | null>(null);
  const [generateTenderId, setGenerateTenderId] = useState(tenders[0]?.id || "");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return postMortems.filter((r) => {
      if (resultFilter !== "TODOS" && r.resultado !== resultFilter) return false;
      if (reasonFilter !== "TODOS" && r.motivoPerda !== reasonFilter) return false;
      if (!q) return true;
      return (
        r.numeroPregao.toLowerCase().includes(q) ||
        r.orgao.toLowerCase().includes(q) ||
        r.vencedorNome.toLowerCase().includes(q) ||
        r.licoesAprendidas.toLowerCase().includes(q)
      );
    });
  }, [postMortems, reasonFilter, resultFilter, search]);

  const stats = useMemo(() => {
    const total = postMortems.length;
    const wins = postMortems.filter((r) => r.resultado === "Ganho").length;
    const losses = postMortems.filter((r) => r.resultado !== "Ganho").length;
    const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;

    const lossWithGap = postMortems.filter(
      (r) => r.resultado !== "Ganho" && r.diferencaPercentual !== 0
    );
    const avgGap =
      lossWithGap.length > 0
        ? lossWithGap.reduce((s, r) => s + r.diferencaPercentual, 0) / lossWithGap.length
        : 0;
    const withMargin = postMortems.filter((r) => r.margemFinalPerc !== 0);
    const avgMargin =
      withMargin.length > 0
        ? withMargin.reduce((s, r) => s + r.margemFinalPerc, 0) / withMargin.length
        : 0;

    return { total, wins, losses, winRate, avgGap, avgMargin };
  }, [postMortems]);

  const handleGenerateFromTender = () => {
    const target = tenders.find((t) => t.id === generateTenderId);
    if (!target) return;
    const existing = postMortems.find((p) => p.licitacaoId === target.id);
    const record = buildPostMortemFromTender(target, {
      globalParams,
      portalFees,
      existing,
    });
    onSavePostMortem(record);
    setEditingRecord(record);
  };

  const handleSaveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    const meuLance = Number(editingRecord.meuMenorLance) || 0;
    const precoVenc = Number(editingRecord.precoVencedor) || 0;
    const diferencaPercentual =
      meuLance > 0 && precoVenc > 0
        ? Number((((meuLance - precoVenc) / meuLance) * 100).toFixed(2))
        : Number(editingRecord.diferencaPercentual) || 0;

    onSavePostMortem({
      ...editingRecord,
      precoVencedor: precoVenc,
      meuMenorLance: meuLance,
      diferencaPercentual,
    });
    setEditingRecord(null);
  };

  return (
    <div className="space-y-5">
      {/* KPIS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Disputas com Pós-Mortem
          </p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{stats.total}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {stats.wins} ganho(s) · {stats.losses} perda(s)/desclassif.
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Conversão (Ganho)
          </p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{stats.winRate}%</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Diferença Média vs Vencedor
          </p>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">
            {canSeeFinancials ? `${stats.avgGap.toFixed(1)}%` : "Restrito"}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Margem Final Média
          </p>
          <p className="text-2xl font-extrabold text-[#0062D6] mt-1">
            {canSeeFinancials ? `${stats.avgMargin.toFixed(1)}%` : "Restrito"}
          </p>
        </div>
      </div>

      {/* FILTER + ACTIONS */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar pregão, órgão, vencedor ou lição..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
          </div>
          <select
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
          >
            <option value="TODOS">Resultado: Todos</option>
            <option value="Ganho">Ganho</option>
            <option value="Perdido">Perdido</option>
            <option value="Desclassificado">Desclassificado</option>
          </select>
          <select
            value={reasonFilter}
            onChange={(e) => setReasonFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
          >
            <option value="TODOS">Motivo: Todos</option>
            {LOSS_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tenders.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={generateTenderId}
                onChange={(e) => setGenerateTenderId(e.target.value)}
                className="px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white max-w-[200px]"
              >
                {tenders.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.numeroPregao} — {t.orgao}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleGenerateFromTender}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#00D4AA]" /> Gerar Pós-Mortem
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => downloadPostMortemXlsx(filtered, !canSeeFinancials)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Exportar Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* LIST */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
          <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-800">
            Nenhum registro de pós-mortem encontrado.
          </p>
          <p className="text-xs text-slate-500">
            Os registros de pós-mortem são gerados automaticamente quando uma licitação é marcada
            como Ganho, Perdido ou Desclassificado na Sala de Disputa ou no Cadastro.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((rec) => (
            <div
              key={rec.id}
              className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                        rec.resultado === "Ganho"
                          ? "bg-emerald-100 text-emerald-800"
                          : rec.resultado === "Desclassificado"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {rec.resultado}
                    </span>
                    <span className="font-bold text-slate-900">{rec.numeroPregao}</span>
                    <span className="text-slate-500">· {rec.categoria}</span>
                    <span className="text-[11px] text-slate-400">
                      {formatDate(rec.registradoEm.slice(0, 10))}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-800">{rec.orgao}</p>
                  <p className="text-[11px] text-slate-600">
                    Motivo principal: <strong className="text-slate-900">{rec.motivoPerda || "Não informado"}</strong>
                    {rec.vencedorNome ? ` · Vencedor: ${rec.vencedorNome}` : ""}
                    {rec.vencedorCnpj ? ` (${rec.vencedorCnpj})` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  {canSeeFinancials && (
                    <div className="text-right text-[11px] space-y-0.5">
                      <span className="block text-slate-600">
                        Nosso Lance: <strong>{formatCurrency(rec.meuMenorLance)}</strong> · Vencedor:{" "}
                        <strong>{formatCurrency(rec.precoVencedor)}</strong>
                      </span>
                      <span className="block text-slate-600">
                        Diferença:{" "}
                        <strong
                          className={
                            rec.diferencaPercentual > 0 ? "text-rose-700" : "text-emerald-700"
                          }
                        >
                          {rec.diferencaPercentual > 0 ? "+" : ""}
                          {rec.diferencaPercentual.toFixed(1)}%
                        </strong>{" "}
                        · Margem final:{" "}
                        <strong className="text-[#0062D6]">{rec.margemFinalPerc.toFixed(1)}%</strong>
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingRecord(rec)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-bold text-slate-700 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Editar Lições
                  </button>
                  {activeRole !== "tecnico" && (
                    <button
                      type="button"
                      onClick={() => onDeletePostMortem(rec.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                      title="Excluir pós-mortem"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-slate-700">
                <strong className="text-slate-900">Lições aprendidas: </strong>
                {rec.licoesAprendidas ? (
                  rec.licoesAprendidas
                ) : (
                  <span className="italic text-slate-400">
                    Nenhuma anotação registrada ainda — clique em &ldquo;Editar Lições&rdquo;.
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL EDIT POST MORTEM */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl p-6 space-y-4 text-xs my-6"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Pós-Mortem — {editingRecord.numeroPregao}
                </h3>
                <p className="text-[11px] text-slate-500">{editingRecord.orgao}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Resultado</label>
                <select
                  value={editingRecord.resultado}
                  onChange={(e) =>
                    setEditingRecord((p) => (p ? { ...p, resultado: e.target.value } : p))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="Ganho">Ganho</option>
                  <option value="Perdido">Perdido</option>
                  <option value="Desclassificado">Desclassificado</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Motivo da Perda / Fator</label>
                <select
                  value={editingRecord.motivoPerda}
                  onChange={(e) =>
                    setEditingRecord((p) => (p ? { ...p, motivoPerda: e.target.value } : p))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  {LOSS_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Vencedor</label>
                <input
                  type="text"
                  value={editingRecord.vencedorNome}
                  onChange={(e) =>
                    setEditingRecord((p) => (p ? { ...p, vencedorNome: e.target.value } : p))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">CNPJ do Vencedor</label>
                <input
                  type="text"
                  value={editingRecord.vencedorCnpj}
                  onChange={(e) =>
                    setEditingRecord((p) => (p ? { ...p, vencedorCnpj: e.target.value } : p))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>

              {canSeeFinancials && (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Nosso Menor Lance (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingRecord.meuMenorLance}
                      onChange={(e) =>
                        setEditingRecord((p) =>
                          p ? { ...p, meuMenorLance: Number(e.target.value) || 0 } : p
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Preço do Vencedor (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingRecord.precoVencedor}
                      onChange={(e) =>
                        setEditingRecord((p) =>
                          p ? { ...p, precoVencedor: Number(e.target.value) || 0 } : p
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Lições Aprendidas</label>
                <textarea
                  rows={4}
                  value={editingRecord.licoesAprendidas}
                  onChange={(e) =>
                    setEditingRecord((p) =>
                      p ? { ...p, licoesAprendidas: e.target.value } : p
                    )
                  }
                  placeholder="Registre aprendizados sobre custo de fornecedor, marca, habilitação ou estratégia do concorrente..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" /> Salvar Pós-Mortem
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
