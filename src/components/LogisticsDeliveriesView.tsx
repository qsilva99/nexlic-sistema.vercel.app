import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  MapPin,
  PackageCheck,
  Plus,
  ShieldCheck,
  Trash2,
  Truck,
} from "lucide-react";
import { formatCurrency, formatDate } from "../data/seed";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import {
  canCompleteLogisticsDelivery,
  computeLogisticsMetrics,
  isLogisticsDeliveryOverdue,
} from "../lib/enterpriseSuite";
import type {
  ActiveRole,
  ArpContract,
  IssuedNfe,
  LogisticsDelivery,
  LogisticsDeliveryStatus,
  LogisticsProofAttachment,
  LogisticsWorkflowStep,
  SupplierWarranty,
  TabId,
  Tender,
} from "../types";

interface LogisticsDeliveriesViewProps {
  activeRole: ActiveRole;
  currentActorName: string;
  deliveries: LogisticsDelivery[];
  arpContracts: ArpContract[];
  tenders: Tender[];
  issuedNfes: IssuedNfe[];
  onSaveDelivery: (delivery: LogisticsDelivery) => void;
  onDeleteDelivery: (id: string) => void;
  onUploadProof?: (
    file: File,
    folder: string
  ) => Promise<{ storagePath: string } | null>;
  onRegisterWarranty: (payload: Omit<SupplierWarranty, "id">) => void;
  onNavigateTab: (tab: TabId) => void;
}

const STEPS: Array<{ key: LogisticsWorkflowStep; label: string }> = [
  { key: "separacao", label: "Separação" },
  { key: "conferencia", label: "Conferência" },
  { key: "embalagem", label: "Embalagem" },
  { key: "transporte", label: "Transporte" },
  { key: "entrega", label: "Entrega" },
];

const STATUS_LIST: LogisticsDeliveryStatus[] = [
  "Planejada",
  "Em Separação",
  "Em Conferência",
  "Embalada",
  "Em Transporte",
  "Entrega Parcial",
  "Concluída",
  "Atrasada",
  "Devolvida / Recusada",
];

export function LogisticsDeliveriesView({
  activeRole,
  currentActorName,
  deliveries,
  arpContracts,
  tenders,
  issuedNfes,
  onSaveDelivery,
  onDeleteDelivery,
  onUploadProof,
  onRegisterWarranty,
  onNavigateTab,
}: LogisticsDeliveriesViewProps) {
  const canSeeFreight = activeRole === "admin" || activeRole === "financeiro";
  const metrics = useMemo(() => computeLogisticsMetrics(deliveries), [deliveries]);

  const [selectedId, setSelectedId] = useState("");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);

  const [form, setForm] = useState({
    origemTipo: "contrato_ata" as LogisticsDelivery["origemTipo"],
    arpContractId: arpContracts[0]?.id || "",
    nfeId: "",
    numeroEmpenho: "",
    orgao: "",
    enderecoEntrega: "",
    responsavelRecebimento: "",
    contatoRecebimento: "",
    prazoContratual: addLocalDays(todayLocalISO(), 15),
    prazoPrevistoEntrega: addLocalDays(todayLocalISO(), 10),
    transportadora: "",
    motoristaNome: "",
    codigoRastreamento: "",
    fretePrevisto: "0",
    itemDescricao: "",
    itemQtd: "1",
    itemUnidade: "UN",
  });

  const filtered = useMemo(
    () =>
      deliveries.filter(
        (d) => statusFilter === "Todos" || d.status === statusFilter
      ),
    [deliveries, statusFilter]
  );

  const activeDelivery = useMemo(
    () => filtered.find((d) => d.id === selectedId) || filtered[0] || null,
    [filtered, selectedId]
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const arp = arpContracts.find((a) => a.id === form.arpContractId);
    const nfe = issuedNfes.find((n) => n.id === form.nfeId);
    const tender = tenders.find((t) => t.numeroPregao === arp?.numeroPregao);
    const orgaoName = form.orgao.trim() || arp?.orgao || nfe?.destinatarioNome || "Órgão Público";
    const nowIso = new Date().toISOString();

    const created: LogisticsDelivery = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      origemTipo: form.origemTipo,
      licitacaoId: tender?.id,
      numeroPregao: arp?.numeroPregao || nfe?.numeroPregao,
      arpContractId: arp?.id,
      numeroAta: arp?.numeroAta,
      numeroEmpenho: form.numeroEmpenho.trim() || undefined,
      nfeId: nfe?.id,
      numeroNfe: nfe?.numero,
      orgao: orgaoName,
      cnpjOrgao: arp?.cnpjOrgao || nfe?.destinatarioCnpj,
      enderecoEntrega:
        form.enderecoEntrega.trim() || nfe?.destinatarioEndereco || "Confirmar endereço de entrega",
      responsavelRecebimento: form.responsavelRecebimento.trim() || "Almoxarifado / Fiscal do Contrato",
      contatoRecebimento: form.contatoRecebimento.trim() || "Não informado",
      prazoContratual: form.prazoContratual,
      prazoPrevistoEntrega: form.prazoPrevistoEntrega,
      etapaAtual: "separacao",
      status: "Em Separação",
      itens: [
        {
          id: `itm-${Date.now()}`,
          descricao: form.itemDescricao.trim() || arp?.itens[0]?.descricao || "Item do Contrato",
          unidade: form.itemUnidade || "UN",
          qtdContratada: Number(form.itemQtd) || 1,
          qtdEnviada: Number(form.itemQtd) || 1,
          qtdEntregue: 0,
          qtdDevolvidaRecusada: 0,
        },
      ],
      transportadora: form.transportadora.trim() || "Entrega Própria / Frota",
      motoristaNome: form.motoristaNome.trim() || undefined,
      codigoRastreamento: form.codigoRastreamento.trim() || undefined,
      fretePrevisto: Number(form.fretePrevisto) || 0,
      freteRealizado: 0,
      comprovantes: [],
      historico: [
        {
          id: `lh-${Date.now()}`,
          dataHora: nowIso,
          usuario: currentActorName,
          acao: "Ordem logística criada e iniciada em Separação",
        },
      ],
      criadoPor: currentActorName,
      criadoEm: nowIso,
      atualizadoEm: nowIso,
    };

    onSaveDelivery(created);
    setSelectedId(created.id);
    setShowCreateModal(false);
  };

  const updateActive = (
    patch: Partial<LogisticsDelivery>,
    auditAction?: string
  ) => {
    if (!activeDelivery) return;
    setCompletionError(null);
    const candidate: LogisticsDelivery = {
      ...activeDelivery,
      ...patch,
      atualizadoEm: new Date().toISOString(),
    };

    if (candidate.status === "Concluída") {
      const check = canCompleteLogisticsDelivery(candidate);
      if (!check.ok) {
        setCompletionError(check.reason || "Comprovante obrigatório para concluir entrega.");
        return;
      }
      if (!candidate.dataEfetivaEntrega) {
        candidate.dataEfetivaEntrega = todayLocalISO();
      }
      candidate.etapaAtual = "entrega";
    }

    if (auditAction) {
      candidate.historico = [
        {
          id: `lh-${Date.now()}`,
          dataHora: new Date().toISOString(),
          usuario: currentActorName,
          acao: auditAction,
        },
        ...candidate.historico,
      ];
    }

    onSaveDelivery(candidate);
  };

  const handleUploadProofFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    tipo: LogisticsProofAttachment["tipo"]
  ) => {
    const file = e.target.files?.[0];
    if (!file || !activeDelivery) return;
    setUploadingProof(true);
    try {
      let storagePath: string | undefined;
      if (onUploadProof) {
        const up = await onUploadProof(file, `logistica/${activeDelivery.id}`);
        storagePath = up?.storagePath;
      }
      const proof: LogisticsProofAttachment = {
        id: `prf-${Date.now()}`,
        tipo,
        nome: file.name,
        storagePath,
        enviadoPor: currentActorName,
        enviadoEm: new Date().toISOString(),
      };
      updateActive(
        { comprovantes: [proof, ...activeDelivery.comprovantes] },
        `Comprovante anexado (${tipo}: ${file.name})`
      );
    } finally {
      setUploadingProof(false);
      e.target.value = "";
    }
  };

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#0077FF]" />
            Logística & Controle de Entregas
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Rastreabilidade da separação ao canhoto assinado com validação obrigatória de comprovante para conclusão.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab("estoque")}
            className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            Estoque
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab("atas")}
            className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            Atas & Contratos
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nova Entrega
          </button>
        </div>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Entregas</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{metrics.total}</p>
          <p className="text-[11px] text-slate-500 tabular-nums">{metrics.completedCount} concluídas</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pontualidade</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">{metrics.onTimeRate}%</p>
          <p className="text-[11px] text-slate-500">Dentro do prazo contratual</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Atrasadas</p>
          <p className="text-2xl font-extrabold text-rose-700 mt-1 tabular-nums">{metrics.overdueCount}</p>
          <p className="text-[11px] text-slate-500 tabular-nums">{metrics.partialCount} parciais</p>
        </div>
        {canSeeFreight ? (
          <>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Frete Previsto</p>
              <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {formatCurrency(metrics.totalFretePrevisto)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Frete Realizado</p>
              <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {formatCurrency(metrics.totalFreteRealizado)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                Desvio: {formatCurrency(metrics.freteDesvio)}
              </p>
            </div>
          </>
        ) : (
          <div className="col-span-2 bg-slate-50 rounded-xl border border-slate-200 p-4 flex items-center text-xs text-slate-500">
            Valores de frete ocultos para o perfil Técnico.
          </div>
        )}
      </div>

      {/* MASTER-DETAIL */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-3 border-b border-slate-100">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="Todos">Todos os status ({deliveries.length})</option>
              {STATUS_LIST.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhuma entrega registrada.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {filtered.map((d) => {
                const late = isLogisticsDeliveryOverdue(d);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedId(d.id)}
                    className={`w-full text-left p-4 transition cursor-pointer ${
                      activeDelivery?.id === d.id ? "bg-blue-50/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-extrabold text-slate-900">{d.orgao}</p>
                      <span
                        className={`text-[11px] font-bold shrink-0 ${
                          late ? "text-rose-700" : d.status === "Concluída" ? "text-emerald-700" : "text-slate-700"
                        }`}
                      >
                        {late ? "Atrasada" : d.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {d.numeroPregao || d.numeroAta || "Entrega avulsa"}
                      {d.numeroNfe ? ` · NF-e ${d.numeroNfe}` : ""}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                      Prazo previsto: {formatDate(d.prazoPrevistoEntrega)} · {d.comprovantes.length} comprovante(s)
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 space-y-5 text-xs">
          {!activeDelivery ? (
            <div className="py-12 text-center text-slate-500">
              Cadastre uma entrega vinculada a contrato, ata, empenho ou NF-e.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">{activeDelivery.orgao}</h3>
                  <p className="text-slate-500 mt-0.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    {activeDelivery.enderecoEntrega} · Recebedor: {activeDelivery.responsavelRecebimento} ({activeDelivery.contatoRecebimento})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={activeDelivery.status}
                    onChange={(e) =>
                      updateActive(
                        { status: e.target.value as LogisticsDeliveryStatus },
                        `Status alterado para ${e.target.value}`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold bg-white"
                  >
                    {STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  {activeRole === "admin" && (
                    <button
                      type="button"
                      onClick={() => onDeleteDelivery(activeDelivery.id)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-700 cursor-pointer"
                      title="Excluir entrega"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {completionError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  <span>{completionError}</span>
                </div>
              )}

              {/* STEPPER */}
              <div className="grid grid-cols-5 gap-2">
                {STEPS.map((st, i) => {
                  const activeIdx = STEPS.findIndex((x) => x.key === activeDelivery.etapaAtual);
                  const reached = i <= activeIdx;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() =>
                        updateActive(
                          { etapaAtual: st.key },
                          `Etapa avançada para ${st.label}`
                        )
                      }
                      className={`p-2 rounded-lg border text-center font-bold transition cursor-pointer ${
                        reached
                          ? "bg-[#041128] text-white border-[#041128]"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {i + 1}. {st.label}
                    </button>
                  );
                })}
              </div>

              {/* TRANSPORTE E FRETE */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Transportadora</label>
                  <input
                    type="text"
                    value={activeDelivery.transportadora}
                    onChange={(e) => updateActive({ transportadora: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Motorista / Placa</label>
                  <input
                    type="text"
                    value={activeDelivery.motoristaNome || ""}
                    onChange={(e) => updateActive({ motoristaNome: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Código de Rastreamento</label>
                  <input
                    type="text"
                    value={activeDelivery.codigoRastreamento || ""}
                    onChange={(e) => updateActive({ codigoRastreamento: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                  />
                </div>
                {canSeeFreight && (
                  <>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Frete Previsto (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={activeDelivery.fretePrevisto}
                        onChange={(e) => updateActive({ fretePrevisto: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Frete Realizado (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={activeDelivery.freteRealizado}
                        onChange={(e) => updateActive({ freteRealizado: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Data Efetiva Entrega</label>
                  <input
                    type="date"
                    value={activeDelivery.dataEfetivaEntrega || ""}
                    onChange={(e) => updateActive({ dataEfetivaEntrega: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              </div>

              {/* ITENS & QUANTIDADES */}
              <div className="space-y-2">
                <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <PackageCheck className="w-4 h-4 text-[#0077FF]" /> Conferência de Itens
                </h4>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {activeDelivery.itens.map((it) => (
                    <div key={it.id} className="p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-slate-900">{it.descricao}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Contratada: {it.qtdContratada} {it.unidade} · Enviada: {it.qtdEnviada} · Entregue: {it.qtdEntregue}
                          {it.qtdDevolvidaRecusada > 0 ? ` · Devolvida: ${it.qtdDevolvidaRecusada}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onRegisterWarranty({
                            itemDescricao: it.descricao,
                            fornecedor: activeDelivery.transportadora || "Fornecedor Principal",
                            orgao: activeDelivery.orgao,
                            numeroPregao: activeDelivery.numeroPregao,
                            numeroNf: activeDelivery.numeroNfe,
                            origemTipo: activeDelivery.numeroNfe ? "nfe" : "empenho",
                            origemId: activeDelivery.id,
                            dataInicio: activeDelivery.dataEfetivaEntrega || todayLocalISO(),
                            prazoValor: 12,
                            prazoUnidade: "Meses",
                            dataFim: addLocalDays(activeDelivery.dataEfetivaEntrega || todayLocalISO(), 365),
                            observacao: `Gerada a partir da entrega logística ${activeDelivery.id}`,
                            criadoEm: new Date().toISOString(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 font-bold text-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-[#0077FF]" /> Gerar Garantia
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* COMPROVANTES + REGRA DE CONCLUSÃO */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-lg border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-[#0077FF]" /> Comprovantes ({activeDelivery.comprovantes.length})
                    </span>
                    <label className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold cursor-pointer">
                      {uploadingProof ? "Enviando..." : "Anexar Canhoto/Foto"}
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => void handleUploadProofFile(e, "Canhoto")}
                      />
                    </label>
                  </div>
                  {activeDelivery.comprovantes.length === 0 ? (
                    <p className="text-slate-500">Nenhum comprovante anexado.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeDelivery.comprovantes.map((c) => (
                        <div key={c.id} className="p-2 rounded bg-slate-50 flex items-center justify-between">
                          <span className="font-medium text-slate-800 truncate">
                            [{c.tipo}] {c.nome}
                          </span>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-3.5 rounded-lg border border-slate-200 space-y-2">
                  <label className="block font-extrabold text-slate-900">
                    Justificativa Manual (obrigatória caso conclua sem anexo)
                  </label>
                  <textarea
                    rows={3}
                    value={activeDelivery.justificativaConclusaoManual || ""}
                    onChange={(e) =>
                      updateActive({ justificativaConclusaoManual: e.target.value })
                    }
                    placeholder="Ex: Entrega atestada presencialmente pelo fiscal matrícula 12345 (mín. 10 caracteres)."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateActive(
                        { status: "Concluída", dataEfetivaEntrega: todayLocalISO() },
                        "Entrega finalizada"
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                  >
                    Concluir Entrega
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* MODAL NOVA ENTREGA */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Registrar Nova Entrega</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Ata / Contrato Vinculado</label>
                <select
                  value={form.arpContractId}
                  onChange={(e) => setForm((p) => ({ ...p, arpContractId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Sem ata vinculada</option>
                  {arpContracts.map((a) => (
                    <option key={a.id} value={a.id}>
                      Ata {a.numeroAta} — {a.orgao}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">NF-e Vinculada (opcional)</label>
                <select
                  value={form.nfeId}
                  onChange={(e) => setForm((p) => ({ ...p, nfeId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Nenhuma NF-e vinculada</option>
                  {issuedNfes.map((n) => (
                    <option key={n.id} value={n.id}>
                      NF-e {n.numero} — {n.destinatarioNome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Órgão / Destinatário</label>
                <input
                  type="text"
                  value={form.orgao}
                  onChange={(e) => setForm((p) => ({ ...p, orgao: e.target.value }))}
                  placeholder="Preenchido automaticamente pela ata/NF-e ou informe manualmente"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Endereço Completo de Entrega *</label>
                <input
                  type="text"
                  required
                  value={form.enderecoEntrega}
                  onChange={(e) => setForm((p) => ({ ...p, enderecoEntrega: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Responsável Recebimento</label>
                <input
                  type="text"
                  value={form.responsavelRecebimento}
                  onChange={(e) => setForm((p) => ({ ...p, responsavelRecebimento: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Contato Recebimento</label>
                <input
                  type="text"
                  value={form.contatoRecebimento}
                  onChange={(e) => setForm((p) => ({ ...p, contatoRecebimento: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Prazo Contratual *</label>
                <input
                  type="date"
                  required
                  value={form.prazoContratual}
                  onChange={(e) => setForm((p) => ({ ...p, prazoContratual: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Prazo Previsto Logística *</label>
                <input
                  type="date"
                  required
                  value={form.prazoPrevistoEntrega}
                  onChange={(e) => setForm((p) => ({ ...p, prazoPrevistoEntrega: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Transportadora</label>
                <input
                  type="text"
                  value={form.transportadora}
                  onChange={(e) => setForm((p) => ({ ...p, transportadora: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              {canSeeFreight && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Frete Previsto (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.fretePrevisto}
                    onChange={(e) => setForm((p) => ({ ...p, fretePrevisto: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Item / Volume Principal *</label>
                <div className="grid grid-cols-4 gap-2">
                  <input
                    type="text"
                    required
                    value={form.itemDescricao}
                    onChange={(e) => setForm((p) => ({ ...p, itemDescricao: e.target.value }))}
                    placeholder="Descrição do item entregue"
                    className="col-span-2 px-3 py-2 rounded-lg border border-slate-300"
                  />
                  <input
                    type="number"
                    min="1"
                    value={form.itemQtd}
                    onChange={(e) => setForm((p) => ({ ...p, itemQtd: e.target.value }))}
                    className="px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                  <input
                    type="text"
                    value={form.itemUnidade}
                    onChange={(e) => setForm((p) => ({ ...p, itemUnidade: e.target.value }))}
                    className="px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Criar Entrega
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
