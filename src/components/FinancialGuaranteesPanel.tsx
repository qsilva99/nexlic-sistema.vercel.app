import { useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileUp,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { formatCurrency, formatShortDate } from "../data/seed";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import {
  computeFinancialGuaranteeAlerts,
  getFinancialGuaranteeStatusBadge,
} from "../lib/financialGuarantees";
import { newId } from "../lib/ids";
import {
  downloadDocumentFromSupabaseStorage,
  uploadDocumentToSupabaseStorage,
} from "../services/supabaseSync";
import type {
  ActiveRole,
  ArpContract,
  FinancialGuarantee,
  FinancialGuaranteeStatus,
  FinancialGuaranteeType,
  Tender,
} from "../types";

interface FinancialGuaranteesPanelProps {
  activeRole: ActiveRole;
  activeEmpresaId: string;
  guarantees: FinancialGuarantee[];
  tenders: Tender[];
  arpContracts: ArpContract[];
  onSaveGuarantee: (guarantee: FinancialGuarantee) => void;
  onDeleteGuarantee: (id: string) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const GUARANTEE_TYPES: Array<{ value: FinancialGuaranteeType; label: string }> = [
  { value: "garantia de proposta", label: "Garantia de Proposta" },
  { value: "seguro-garantia", label: "Seguro-Garantia" },
  { value: "caução", label: "Caução em Dinheiro" },
  { value: "retenção", label: "Retenção Contratual" },
];

const GUARANTEE_STATUSES: Array<{ value: FinancialGuaranteeStatus; label: string }> = [
  { value: "ativa", label: "Ativa" },
  { value: "a renovar", label: "A Renovar" },
  { value: "liberada", label: "Liberada / Devolvida" },
  { value: "executada", label: "Executada" },
];

export function FinancialGuaranteesPanel({
  activeRole,
  activeEmpresaId,
  guarantees,
  tenders,
  arpContracts,
  onSaveGuarantee,
  onDeleteGuarantee,
  onNotifyToast,
}: FinancialGuaranteesPanelProps) {
  const canEdit = activeRole === "admin" || activeRole === "financeiro";
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("TODOS");
  const [statusFilter, setStatusFilter] = useState<string>("TODOS");
  const [modalOpen, setModalOpen] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<{
    tipo: FinancialGuaranteeType;
    licitacaoId: string;
    contratoId: string;
    numeroPregao: string;
    orgao: string;
    valor: string;
    custo: string;
    emissor: string;
    apolice: string;
    dataInicio: string;
    dataVencimento: string;
    status: FinancialGuaranteeStatus;
    documentoNome: string;
    documentoPath: string;
    observacoes: string;
  }>({
    tipo: "seguro-garantia",
    licitacaoId: "",
    contratoId: "",
    numeroPregao: "",
    orgao: "",
    valor: "",
    custo: "",
    emissor: "",
    apolice: "",
    dataInicio: todayLocalISO(),
    dataVencimento: addLocalDays(todayLocalISO(), 180),
    status: "ativa",
    documentoNome: "",
    documentoPath: "",
    observacoes: "",
  });

  const alerts = useMemo(() => computeFinancialGuaranteeAlerts(guarantees), [guarantees]);

  const kpis = useMemo(() => {
    let valorAtivo = 0;
    let custoTotal = 0;
    let vencendo30 = 0;
    let caucoesDevolucao = 0;
    for (const g of guarantees) {
      custoTotal += Math.max(0, Number(g.custo) || 0);
      if (g.status === "ativa" || g.status === "a renovar") {
        valorAtivo += Math.max(0, Number(g.valor) || 0);
        const badge = getFinancialGuaranteeStatusBadge(g);
        if (badge.diasRestantes !== null && badge.diasRestantes <= 30) {
          vencendo30 += 1;
        }
        if (badge.needsCaucaoReturnReminder) {
          caucoesDevolucao += 1;
        }
      }
    }
    return { valorAtivo, custoTotal, vencendo30, caucoesDevolucao };
  }, [guarantees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guarantees.filter((g) => {
      if (typeFilter !== "TODOS" && g.tipo !== typeFilter) return false;
      if (statusFilter !== "TODOS" && g.status !== statusFilter) return false;
      if (!q) return true;
      return (
        g.orgao.toLowerCase().includes(q) ||
        g.numeroPregao.toLowerCase().includes(q) ||
        g.emissor.toLowerCase().includes(q) ||
        g.apolice.toLowerCase().includes(q)
      );
    });
  }, [guarantees, search, statusFilter, typeFilter]);

  if (!canEdit) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
        <Lock className="w-8 h-8 text-slate-400 mx-auto" />
        <h3 className="text-sm font-extrabold text-slate-900">
          Garantias Financeiras — Acesso Restrito
        </h3>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Seguro-garantia, cauções e retenções contratuais são visíveis apenas para perfis
          Administrador e Financeiro.
        </p>
      </div>
    );
  }

  const openCreateModal = () => {
    setEditingId(null);
    setForm({
      tipo: "seguro-garantia",
      licitacaoId: "",
      contratoId: "",
      numeroPregao: "",
      orgao: "",
      valor: "",
      custo: "",
      emissor: "",
      apolice: "",
      dataInicio: todayLocalISO(),
      dataVencimento: addLocalDays(todayLocalISO(), 180),
      status: "ativa",
      documentoNome: "",
      documentoPath: "",
      observacoes: "",
    });
    setModalOpen(true);
  };

  const openEditModal = (g: FinancialGuarantee) => {
    setEditingId(g.id);
    setForm({
      tipo: g.tipo,
      licitacaoId: g.licitacaoId || "",
      contratoId: g.contratoId || g.ataId || "",
      numeroPregao: g.numeroPregao,
      orgao: g.orgao,
      valor: String(g.valor || ""),
      custo: String(g.custo || ""),
      emissor: g.emissor,
      apolice: g.apolice,
      dataInicio: g.dataInicio || todayLocalISO(),
      dataVencimento: g.dataVencimento || todayLocalISO(),
      status: g.status,
      documentoNome: g.documentoNome || "",
      documentoPath: g.documentoPath || "",
      observacoes: g.observacoes || "",
    });
    setModalOpen(true);
  };

  const handleLinkTender = (tenderId: string) => {
    const t = tenders.find((x) => x.id === tenderId);
    setForm((prev) => ({
      ...prev,
      licitacaoId: tenderId,
      numeroPregao: t ? t.numeroPregao : prev.numeroPregao,
      orgao: t ? t.orgao : prev.orgao,
    }));
  };

  const handleLinkContract = (contractId: string) => {
    const c = arpContracts.find((x) => x.id === contractId);
    setForm((prev) => ({
      ...prev,
      contratoId: contractId,
      licitacaoId: c?.licitacaoId || prev.licitacaoId,
      numeroPregao: c ? c.numeroPregao || c.numeroAta : prev.numeroPregao,
      orgao: c ? c.orgao : prev.orgao,
    }));
  };

  const handleUploadAttachment = async (file: File) => {
    setUploadingDoc(true);
    try {
      const up = await uploadDocumentToSupabaseStorage(
        file,
        `garantias-financeiras/${activeEmpresaId}`
      );
      setForm((prev) => ({
        ...prev,
        documentoNome: up.fileName,
        documentoPath: up.path,
      }));
      onNotifyToast("Documento da garantia anexado com sucesso!");
    } catch (err) {
      setForm((prev) => ({
        ...prev,
        documentoNome: file.name,
      }));
      onNotifyToast(
        err instanceof Error
          ? `${err.message} (nome do arquivo salvo localmente)`
          : "Nome do anexo salvo localmente.",
        "info"
      );
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.orgao.trim()) {
      onNotifyToast("Informe o órgão público vinculado.", "error");
      return;
    }
    const existing = editingId ? guarantees.find((g) => g.id === editingId) : undefined;
    const nowIso = new Date().toISOString();
    const record: FinancialGuarantee = {
      id: existing?.id || newId("gf"),
      empresaId: activeEmpresaId,
      tipo: form.tipo,
      licitacaoId: form.licitacaoId || undefined,
      contratoId: form.contratoId || undefined,
      ataId: form.contratoId || undefined,
      numeroPregao: form.numeroPregao.trim(),
      orgao: form.orgao.trim(),
      valor: Math.max(0, Number(form.valor) || 0),
      custo: Math.max(0, Number(form.custo) || 0),
      emissor: form.emissor.trim(),
      apolice: form.apolice.trim(),
      dataInicio: form.dataInicio,
      dataVencimento: form.dataVencimento,
      status: form.status,
      documentoNome: form.documentoNome || undefined,
      documentoPath: form.documentoPath || undefined,
      observacoes: form.observacoes.trim(),
      criadoEm: existing?.criadoEm || nowIso,
      atualizadoEm: nowIso,
    };
    onSaveGuarantee(record);
    setModalOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Valor Segurado / Cauções Ativas</span>
          <p className="text-2xl font-extrabold text-[#041128] mt-1">
            {formatCurrency(kpis.valorAtivo)}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Custo das Garantias (DRE/Margem)</span>
          <p className="text-2xl font-extrabold text-rose-700 mt-1">
            {formatCurrency(kpis.custoTotal)}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Vencendo em até 30d (D-30/D-15/D-7)</span>
          <p
            className={`text-2xl font-extrabold mt-1 ${
              kpis.vencendo30 > 0 ? "text-amber-600" : "text-emerald-700"
            }`}
          >
            {kpis.vencendo30} Garantia(s)
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Cauções / Retenções p/ Devolução</span>
          <p
            className={`text-2xl font-extrabold mt-1 ${
              kpis.caucoesDevolucao > 0 ? "text-[#0062D6]" : "text-slate-800"
            }`}
          >
            {kpis.caucoesDevolucao} pendente(s)
          </p>
        </div>
      </div>

      {/* ALERTS STRIP */}
      {alerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-2 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-extrabold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            Alertas de Vencimento e Devolução de Caução ({alerts.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {alerts.slice(0, 4).map((al) => (
              <div
                key={al.id}
                className="p-2.5 rounded-xl bg-white/80 border border-amber-200 space-y-0.5"
              >
                <p className="font-bold text-slate-900">{al.titulo}</p>
                <p className="text-[11px] text-slate-700">{al.mensagem}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FILTER BAR + CTA */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por órgão, pregão, seguradora ou apólice..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
          >
            <option value="TODOS">Tipo: Todos</option>
            {GUARANTEE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
          >
            <option value="TODOS">Status: Todos</option>
            {GUARANTEE_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" /> Nova Garantia Financeira
        </button>
      </div>

      {/* LIST */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-800">
            Nenhuma garantia financeira cadastrada com os filtros atuais.
          </p>
          <p className="text-xs text-slate-500">
            Cadastre seguro-garantia, garantia de proposta, caução ou retenção contratual para
            somar o custo automaticamente na margem e receber alertas D-30/D-15/D-7.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[820px]">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="p-3.5 font-bold">Tipo / Apólice</th>
                <th className="p-3.5 font-bold">Órgão / Processo</th>
                <th className="p-3.5 font-bold text-right">Valor Garantido</th>
                <th className="p-3.5 font-bold text-right">Custo (DRE)</th>
                <th className="p-3.5 font-bold">Vigência</th>
                <th className="p-3.5 font-bold">Status / Alerta</th>
                <th className="p-3.5 font-bold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {filtered.map((g) => {
                const badge = getFinancialGuaranteeStatusBadge(g);
                const badgeClass =
                  badge.tone === "critical"
                    ? "bg-rose-50 text-rose-800 border-rose-200"
                    : badge.tone === "warning"
                      ? "bg-amber-50 text-amber-900 border-amber-200"
                      : badge.tone === "info"
                        ? "bg-blue-50 text-[#005FCC] border-blue-200"
                        : "bg-emerald-50 text-emerald-800 border-emerald-200";
                return (
                  <tr key={g.id} className="hover:bg-slate-50/70">
                    <td className="p-3.5">
                      <span className="font-bold text-slate-900 capitalize block">{g.tipo}</span>
                      <span className="text-[11px] text-slate-500">
                        {g.emissor || "Emissor N/I"}
                        {g.apolice ? ` · ${g.apolice}` : ""}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <span className="font-semibold text-slate-900 block">{g.orgao}</span>
                      <span className="text-[11px] text-slate-500">
                        {g.numeroPregao || "Sem pregão vinculado"}
                      </span>
                    </td>
                    <td className="p-3.5 text-right font-bold text-slate-900">
                      {formatCurrency(g.valor)}
                    </td>
                    <td className="p-3.5 text-right font-bold text-rose-700">
                      {formatCurrency(g.custo)}
                    </td>
                    <td className="p-3.5 text-slate-700">
                      <span className="block">
                        {g.dataInicio ? formatShortDate(g.dataInicio) : "—"} →{" "}
                        <strong>
                          {g.dataVencimento ? formatShortDate(g.dataVencimento) : "—"}
                        </strong>
                      </span>
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`inline-block px-2.5 py-1 rounded-lg border text-[11px] font-bold ${badgeClass}`}
                      >
                        {badge.label}
                      </span>
                      {badge.needsCaucaoReturnReminder && (
                        <span className="block text-[10px] font-bold text-[#005FCC] mt-1">
                          Solicitar devolução da {g.tipo}
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {g.documentoPath && (
                          <button
                            type="button"
                            onClick={() =>
                              void downloadDocumentFromSupabaseStorage(
                                g.documentoPath!,
                                g.documentoNome
                              ).catch((err) =>
                                onNotifyToast(
                                  err instanceof Error ? err.message : "Erro ao baixar anexo.",
                                  "error"
                                )
                              )
                            }
                            title={`Baixar ${g.documentoNome || "anexo"}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#0062D6] hover:bg-blue-50 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {g.status !== "liberada" && (
                          <button
                            type="button"
                            onClick={() =>
                              onSaveGuarantee({
                                ...g,
                                status: "liberada",
                                atualizadoEm: new Date().toISOString(),
                              })
                            }
                            title="Marcar como Liberada / Devolvida"
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(g)}
                          title="Editar garantia"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteGuarantee(g.id)}
                          title="Excluir garantia"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 my-6 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? "Editar Garantia Financeira" : "Cadastrar Garantia Financeira"}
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
                <label className="block font-bold text-slate-700 mb-1">Tipo de Garantia *</label>
                <select
                  value={form.tipo}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, tipo: e.target.value as FinancialGuaranteeType }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  {GUARANTEE_TYPES.map((t) => (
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
                    setForm((p) => ({ ...p, status: e.target.value as FinancialGuaranteeStatus }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  {GUARANTEE_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Vincular Licitação (Opcional)
                </label>
                <select
                  value={form.licitacaoId}
                  onChange={(e) => handleLinkTender(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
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
                <label className="block font-bold text-slate-700 mb-1">
                  Vincular Ata / Contrato (Opcional)
                </label>
                <select
                  value={form.contratoId}
                  onChange={(e) => handleLinkContract(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  <option value="">Sem vínculo direto</option>
                  {arpContracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.numeroAta} — {c.orgao}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Órgão Público *</label>
                <input
                  type="text"
                  required
                  value={form.orgao}
                  onChange={(e) => setForm((p) => ({ ...p, orgao: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nº Pregão / Contrato</label>
                <input
                  type="text"
                  value={form.numeroPregao}
                  onChange={(e) => setForm((p) => ({ ...p, numeroPregao: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Valor Garantido (R$) *</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={form.valor}
                  onChange={(e) => setForm((p) => ({ ...p, valor: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Custo / Prêmio da Garantia (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={form.custo}
                  onChange={(e) => setForm((p) => ({ ...p, custo: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-rose-700 tabular-nums"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Seguradora / Banco Emissor
                </label>
                <input
                  type="text"
                  value={form.emissor}
                  onChange={(e) => setForm((p) => ({ ...p, emissor: e.target.value }))}
                  placeholder="Ex: Junto Seguros / Banco do Brasil"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nº Apólice / Guia</label>
                <input
                  type="text"
                  value={form.apolice}
                  onChange={(e) => setForm((p) => ({ ...p, apolice: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Início da Vigência *</label>
                <input
                  type="date"
                  required
                  value={form.dataInicio}
                  onChange={(e) => setForm((p) => ({ ...p, dataInicio: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Data de Vencimento *</label>
                <input
                  type="date"
                  required
                  value={form.dataVencimento}
                  onChange={(e) => setForm((p) => ({ ...p, dataVencimento: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  Anexo (Apólice / Comprovante de Depósito)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 font-bold text-slate-700 cursor-pointer">
                    <FileUp className="w-4 h-4 text-[#0077FF]" />
                    {uploadingDoc ? "Enviando..." : "Selecionar PDF / Imagem"}
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg"
                      disabled={uploadingDoc}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadAttachment(f);
                      }}
                      className="hidden"
                    />
                  </label>
                  {form.documentoNome && (
                    <span className="text-[11px] font-semibold text-emerald-700">
                      Anexado: {form.documentoNome}
                    </span>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={form.observacoes}
                  onChange={(e) => setForm((p) => ({ ...p, observacoes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
              >
                Salvar Garantia
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
