import { useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { formatCurrency, formatDate } from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import { newId } from "../lib/ids";
import {
  computePenaltyAlerts,
  computePenaltyDefenseDeadline,
  getPenaltyDeadlineInfo,
} from "../lib/penalties";
import type {
  ActiveRole,
  CoreTask,
  PenaltyRecord,
  PenaltyStatus,
  PenaltyType,
  Tender,
} from "../types";

interface PenaltiesDefensesPanelProps {
  activeRole: ActiveRole;
  currentActorName: string;
  penalties: PenaltyRecord[];
  tenders: Tender[];
  onSavePenalty: (penalty: PenaltyRecord) => void;
  onDeletePenalty: (id: string) => void;
  onCreateDefenseTask: (
    draft: Omit<CoreTask, "id" | "criadoEm" | "comentarios" | "anexos" | "historico">
  ) => void;
  onLaunchDefenseProcedure: (penalty: PenaltyRecord) => void;
}

const PENALTY_TYPES: Array<{ value: PenaltyType; label: string }> = [
  { value: "advertência", label: "Advertência" },
  { value: "multa", label: "Multa Contratual" },
  { value: "impedimento", label: "Impedimento de Licitar" },
  { value: "declaração de inidoneidade", label: "Declaração de Inidoneidade" },
];

const PENALTY_STATUSES: Array<{ value: PenaltyStatus; label: string }> = [
  { value: "em prazo", label: "Em Prazo de Defesa" },
  { value: "defesa apresentada", label: "Defesa Apresentada" },
  { value: "decidida", label: "Decidida" },
];

export function PenaltiesDefensesPanel({
  activeRole,
  currentActorName,
  penalties,
  tenders,
  onSavePenalty,
  onDeletePenalty,
  onCreateDefenseTask,
  onLaunchDefenseProcedure,
}: PenaltiesDefensesPanelProps) {
  const canWrite = activeRole === "admin" || activeRole === "financeiro";
  const showValues = activeRole !== "tecnico";

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("TODOS");
  const [typeFilter, setTypeFilter] = useState<string>("TODOS");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState<{
    tipo: PenaltyType;
    licitacaoId: string;
    orgao: string;
    cnpjOrgao: string;
    contratoRef: string;
    dataNotificacao: string;
    prazoDefesaDiasUteis: number;
    status: PenaltyStatus;
    valorMulta: string;
    resumo: string;
    resultado: string;
    criarTarefaAutomatica: boolean;
  }>({
    tipo: "advertência",
    licitacaoId: "",
    orgao: "",
    cnpjOrgao: "",
    contratoRef: "",
    dataNotificacao: todayLocalISO(),
    prazoDefesaDiasUteis: 5,
    status: "em prazo",
    valorMulta: "",
    resumo: "",
    resultado: "",
    criarTarefaAutomatica: true,
  });

  const computedDeadlinePreview = useMemo(
    () => computePenaltyDefenseDeadline(form.dataNotificacao, form.prazoDefesaDiasUteis),
    [form.dataNotificacao, form.prazoDefesaDiasUteis]
  );

  const alerts = useMemo(() => computePenaltyAlerts(penalties), [penalties]);

  const kpis = useMemo(() => {
    const emPrazo = penalties.filter((p) => p.status === "em prazo").length;
    const defesaApresentada = penalties.filter((p) => p.status === "defesa apresentada").length;
    const decididas = penalties.filter((p) => p.status === "decidida").length;
    const totalMultas = penalties.reduce((acc, p) => acc + (Number(p.valorMulta) || 0), 0);
    return { emPrazo, defesaApresentada, decididas, totalMultas };
  }, [penalties]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return penalties.filter((p) => {
      if (statusFilter !== "TODOS" && p.status !== statusFilter) return false;
      if (typeFilter !== "TODOS" && p.tipo !== typeFilter) return false;
      if (!q) return true;
      return (
        p.orgao.toLowerCase().includes(q) ||
        p.contratoRef.toLowerCase().includes(q) ||
        p.resumo.toLowerCase().includes(q)
      );
    });
  }, [penalties, search, statusFilter, typeFilter]);

  const openNewModal = () => {
    setEditingId(null);
    setForm({
      tipo: "advertência",
      licitacaoId: "",
      orgao: "",
      cnpjOrgao: "",
      contratoRef: "",
      dataNotificacao: todayLocalISO(),
      prazoDefesaDiasUteis: 5,
      status: "em prazo",
      valorMulta: "",
      resumo: "",
      resultado: "",
      criarTarefaAutomatica: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (p: PenaltyRecord) => {
    setEditingId(p.id);
    setForm({
      tipo: p.tipo,
      licitacaoId: p.licitacaoId || "",
      orgao: p.orgao,
      cnpjOrgao: p.cnpjOrgao || "",
      contratoRef: p.contratoRef || "",
      dataNotificacao: p.dataNotificacao || todayLocalISO(),
      prazoDefesaDiasUteis: Number(p.prazoDefesaDiasUteis) || 5,
      status: p.status,
      valorMulta: String(p.valorMulta || ""),
      resumo: p.resumo || "",
      resultado: p.resultado || "",
      criarTarefaAutomatica: false,
    });
    setModalOpen(true);
  };

  const handleLinkTender = (licitacaoId: string) => {
    const t = tenders.find((x) => x.id === licitacaoId);
    setForm((prev) => ({
      ...prev,
      licitacaoId,
      orgao: t ? t.orgao : prev.orgao,
      contratoRef: t ? t.numeroPregao : prev.contratoRef,
    }));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    if (!form.orgao.trim()) return;

    const existing = editingId ? penalties.find((p) => p.id === editingId) : undefined;
    const nowIso = new Date().toISOString();
    const deadline = computePenaltyDefenseDeadline(
      form.dataNotificacao,
      form.prazoDefesaDiasUteis
    );
    const id = existing?.id || newId("pen");

    const record: PenaltyRecord = {
      id,
      tipo: form.tipo,
      orgao: form.orgao.trim(),
      cnpjOrgao: form.cnpjOrgao.trim(),
      contratoRef: form.contratoRef.trim(),
      licitacaoId: form.licitacaoId || undefined,
      dataNotificacao: form.dataNotificacao,
      prazoDefesaDiasUteis: Math.max(1, Math.trunc(Number(form.prazoDefesaDiasUteis) || 5)),
      dataLimiteDefesa: deadline,
      status: form.status,
      valorMulta: Math.max(0, Number(form.valorMulta) || 0),
      resumo: form.resumo.trim(),
      resultado: form.resultado.trim() || undefined,
      tarefaId: existing?.tarefaId,
      procedimentoJuridicoId: existing?.procedimentoJuridicoId,
      criadoPor: existing?.criadoPor || currentActorName,
      criadoEm: existing?.criadoEm || nowIso,
      atualizadoEm: nowIso,
    };

    onSavePenalty(record);

    if (!existing && form.criarTarefaAutomatica && record.status === "em prazo") {
      onCreateDefenseTask({
        titulo: `Elaborar defesa (${record.tipo}) — ${record.orgao}`,
        descricao: `Prazo limite: ${formatDate(record.dataLimiteDefesa)} (${
          record.prazoDefesaDiasUteis
        } dias úteis a partir de ${formatDate(record.dataNotificacao)}). Contrato/Ref: ${
          record.contratoRef || "N/I"
        }.`,
        categoria: "Penalidades e Defesas",
        prioridade: "alta",
        status: "a fazer",
        responsavelNome: currentActorName,
        prazo: record.dataLimiteDefesa,
        licitacaoId: record.licitacaoId,
        numeroPregao: record.contratoRef || undefined,
        criadoPor: currentActorName,
        origem: "manual",
        visivelTecnico: true,
      });
    }

    setModalOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* KPI REPORT */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Em Prazo de Defesa
          </p>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">{kpis.emPrazo}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Defesas Apresentadas
          </p>
          <p className="text-2xl font-extrabold text-[#0062D6] mt-1">{kpis.defesaApresentada}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Decididas / Encerradas
          </p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.decididas}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Exposição em Multas
          </p>
          <p className="text-2xl font-extrabold text-rose-700 mt-1">
            {showValues ? formatCurrency(kpis.totalMultas) : "Restrito"}
          </p>
        </div>
      </div>

      {/* URGENT DEFENSE ALERTS */}
      {alerts.length > 0 && (
        <div className="bg-rose-50 border border-rose-300 rounded-xl p-4 space-y-2 text-xs text-rose-950">
          <div className="flex items-center gap-2 font-extrabold">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            Prazos Críticos de Defesa Prévia / Recurso ({alerts.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {alerts.slice(0, 4).map((al) => (
              <div key={al.id} className="p-2.5 rounded-xl bg-white/80 border border-rose-200">
                <p className="font-bold text-slate-900">{al.titulo}</p>
                <p className="text-[11px] text-slate-700">{al.mensagem}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FILTER BAR */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar órgão, contrato ou resumo..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
          >
            <option value="TODOS">Tipo: Todos</option>
            {PENALTY_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
          >
            <option value="TODOS">Status: Todos</option>
            {PENALTY_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Registrar Notificação / Penalidade
          </button>
        )}
      </div>

      {/* LIST */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
          <ShieldAlert className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-800">
            Nenhuma penalidade ou notificação sancionatória registrada.
          </p>
          <p className="text-xs text-slate-500">
            O prazo de defesa é calculado automaticamente em dias úteis (fuso America/Bahia) com
            criação de tarefa e integração com o CRM de Órgãos.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const deadlineInfo = getPenaltyDeadlineInfo(p);
            const badgeStyle =
              deadlineInfo.severidade === "vencido" || deadlineInfo.severidade === "critico"
                ? "bg-rose-50 text-rose-800 border-rose-200"
                : deadlineInfo.severidade === "atencao"
                  ? "bg-amber-50 text-amber-900 border-amber-200"
                  : deadlineInfo.severidade === "encerrado"
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-blue-50 text-[#005FCC] border-blue-200";
            return (
              <div
                key={p.id}
                className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold uppercase">
                        {p.tipo}
                      </span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${badgeStyle}`}>
                        {deadlineInfo.label}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 capitalize">
                        Status: {p.status}
                      </span>
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900">{p.orgao}</h3>
                    <p className="text-[11px] text-slate-600 tabular-nums">
                      Contrato / Pregão: <strong>{p.contratoRef || "N/I"}</strong>
                      {p.cnpjOrgao ? ` · CNPJ ${p.cnpjOrgao}` : ""}
                      {" · "}Notificação: {formatDate(p.dataNotificacao)} · Prazo:{" "}
                      {p.prazoDefesaDiasUteis} dias úteis →{" "}
                      <strong>Limite: {formatDate(p.dataLimiteDefesa)}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {showValues && p.valorMulta > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 font-extrabold text-rose-800 tabular-nums">
                        Multa: {formatCurrency(p.valorMulta)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onLaunchDefenseProcedure(p)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#00D4AA]" />
                      {p.procedimentoJuridicoId ? "Abrir Peça de Defesa" : "Gerar Peça de Defesa"}
                    </button>
                    {canWrite && p.status === "em prazo" && (
                      <button
                        type="button"
                        onClick={() =>
                          onSavePenalty({
                            ...p,
                            status: "defesa apresentada",
                            atualizadoEm: new Date().toISOString(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 font-bold cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Marcar Defesa Apresentada
                      </button>
                    )}
                    {canWrite && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                          title="Editar penalidade"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePenalty(p.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                          title="Excluir penalidade"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {p.resumo && (
                  <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-slate-700 leading-relaxed">
                    {p.resumo}
                  </p>
                )}
                {p.resultado && (
                  <p className="text-[11px] font-semibold text-slate-700">
                    Resultado / Decisão: <span className="text-slate-900">{p.resultado}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL CREATE / EDIT */}
      {modalOpen && canWrite && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl p-6 space-y-4 text-xs my-6"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingId ? "Editar Penalidade / Defesa" : "Registrar Notificação / Penalidade"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tipo de Sanção *</label>
                <select
                  value={form.tipo}
                  onChange={(e) => setForm((p) => ({ ...p, tipo: e.target.value as PenaltyType }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  {PENALTY_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Status *</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as PenaltyStatus }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  {PENALTY_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  Licitação Vinculada (Opcional)
                </label>
                <select
                  value={form.licitacaoId}
                  onChange={(e) => handleLinkTender(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Sem vínculo direto</option>
                  {tenders.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.numeroPregao} — {t.orgao}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Órgão Notificante *</label>
                <input
                  type="text"
                  required
                  value={form.orgao}
                  onChange={(e) => setForm((p) => ({ ...p, orgao: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">CNPJ do Órgão</label>
                <input
                  type="text"
                  value={form.cnpjOrgao}
                  onChange={(e) => setForm((p) => ({ ...p, cnpjOrgao: e.target.value }))}
                  placeholder="00.000.000/0001-00"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Contrato / Ata / Pregão</label>
                <input
                  type="text"
                  value={form.contratoRef}
                  onChange={(e) => setForm((p) => ({ ...p, contratoRef: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Valor da Multa (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.valorMulta}
                  onChange={(e) => setForm((p) => ({ ...p, valorMulta: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Data da Notificação *</label>
                <input
                  type="date"
                  required
                  value={form.dataNotificacao}
                  onChange={(e) => setForm((p) => ({ ...p, dataNotificacao: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Prazo de Defesa (dias úteis) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  required
                  value={form.prazoDefesaDiasUteis}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, prazoDefesaDiasUteis: Number(e.target.value) || 5 }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold tabular-nums"
                />
                <span className="block text-[11px] font-bold text-[#0062D6] mt-1">
                  Vencimento calculado (dias úteis): {formatDate(computedDeadlinePreview)}
                </span>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Resumo / Fatos</label>
                <textarea
                  rows={3}
                  value={form.resumo}
                  onChange={(e) => setForm((p) => ({ ...p, resumo: e.target.value }))}
                  placeholder="Descreva a imputação recebida, cláusula contratual e argumentos preliminares..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  Resultado / Decisão Administrativa (se decidida)
                </label>
                <input
                  type="text"
                  value={form.resultado}
                  onChange={(e) => setForm((p) => ({ ...p, resultado: e.target.value }))}
                  placeholder="Ex: Defesa acolhida; penalidade convertida em advertência..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              {!editingId && (
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.criarTarefaAutomatica}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, criarTarefaAutomatica: e.target.checked }))
                      }
                    />
                    Criar automaticamente tarefa de defesa com prazo {formatDate(computedDeadlinePreview)}
                  </label>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar Penalidade
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
