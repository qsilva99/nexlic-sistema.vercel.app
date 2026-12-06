import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Wrench,
} from "lucide-react";
import { formatCurrency, formatDate } from "../data/seed";
import { addLocalDays, diffLocalDays, todayLocalISO, toLocalISO } from "../lib/dates";
import type {
  ActiveRole,
  EnterpriseSuiteState,
  LogisticsDelivery,
  SupplierWarranty,
  WarrantyServiceTicket,
  WarrantyTicketStatus,
  WarrantyTicketType,
} from "../types";

interface WarrantiesAfterSalesViewProps {
  activeRole: ActiveRole;
  currentActorName: string;
  warranties: SupplierWarranty[];
  warrantyTickets: WarrantyServiceTicket[];
  warrantySerialMeta: EnterpriseSuiteState["warrantySerialMeta"];
  deliveries: LogisticsDelivery[];
  onRegisterWarranty: (payload: Omit<SupplierWarranty, "id">) => void;
  onDeleteWarranty: (id: string) => void;
  onSaveSerialMeta: (
    warrantyId: string,
    meta: EnterpriseSuiteState["warrantySerialMeta"][string]
  ) => void;
  onSaveTicket: (ticket: WarrantyServiceTicket) => void;
  onDeleteTicket: (id: string) => void;
}

const TICKET_TYPES: WarrantyTicketType[] = [
  "Assistência Técnica",
  "Defeito",
  "Troca",
  "Devolução",
  "Reparo",
];

const TICKET_STATUSES: WarrantyTicketStatus[] = [
  "Aberta",
  "Em Análise",
  "Aguardando Fornecedor",
  "Em Reparo / Substituição",
  "Resolvida",
  "Encerrada Sem Procedência",
];

export function WarrantiesAfterSalesView({
  activeRole,
  currentActorName,
  warranties,
  warrantyTickets,
  warrantySerialMeta,
  deliveries,
  onRegisterWarranty,
  onDeleteWarranty,
  onSaveSerialMeta,
  onSaveTicket,
  onDeleteTicket,
}: WarrantiesAfterSalesViewProps) {
  const canSeeCosts = activeRole === "admin" || activeRole === "financeiro";
  const todayIso = todayLocalISO();

  const [tab, setTab] = useState<"garantias" | "chamados" | "relatorio">("garantias");
  const [search, setSearch] = useState("");
  const [showWarrantyModal, setShowWarrantyModal] = useState(false);
  const [showTicketModal, setShowTicketModal] = useState(false);

  const [wForm, setWForm] = useState({
    itemDescricao: "",
    fornecedor: "",
    orgao: "",
    numeroPregao: "",
    numeroNf: "",
    dataInicio: todayIso,
    prazoValor: "12",
    prazoUnidade: "Meses" as "Dias" | "Meses",
    numeroSerie: "",
    lote: "",
    marca: "",
    modelo: "",
    numeroEmpenho: "",
    contratoOuAtaRef: "",
    deliveryId: "",
  });

  const [tForm, setTForm] = useState<{
    warrantyId: string;
    tipo: WarrantyTicketType;
    descricaoOcorrencia: string;
    contatoFornecedorSolucao: string;
    custoManutencao: string;
    custoSubstituicao: string;
  }>({
    warrantyId: warranties[0]?.id || "",
    tipo: "Assistência Técnica",
    descricaoOcorrencia: "",
    contatoFornecedorSolucao: "",
    custoManutencao: "0",
    custoSubstituicao: "0",
  });

  const enrichedWarranties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return warranties
      .map((w) => {
        const meta = warrantySerialMeta[w.id] || {};
        const endIso = toLocalISO(w.dataFim);
        const daysLeft = endIso ? diffLocalDays(endIso, todayIso) : null;
        return { warranty: w, meta, daysLeft };
      })
      .filter(({ warranty, meta }) => {
        if (!q) return true;
        return (
          warranty.itemDescricao.toLowerCase().includes(q) ||
          warranty.fornecedor.toLowerCase().includes(q) ||
          (warranty.orgao || "").toLowerCase().includes(q) ||
          (warranty.numeroNf || "").toLowerCase().includes(q) ||
          (meta.numeroSerie || "").toLowerCase().includes(q) ||
          (meta.lote || "").toLowerCase().includes(q)
        );
      });
  }, [warranties, warrantySerialMeta, search, todayIso]);

  const expiringSoon = useMemo(
    () =>
      enrichedWarranties.filter(
        (x) => x.daysLeft !== null && x.daysLeft >= 0 && x.daysLeft <= 30
      ),
    [enrichedWarranties]
  );

  const occurrenceReport = useMemo(() => {
    const byAgency = new Map<string, number>();
    const byProduct = new Map<string, number>();
    let totalMaint = 0;
    let totalRepl = 0;
    for (const t of warrantyTickets) {
      byAgency.set(t.orgao || "Não informado", (byAgency.get(t.orgao || "Não informado") || 0) + 1);
      byProduct.set(t.itemDescricao, (byProduct.get(t.itemDescricao) || 0) + 1);
      totalMaint += Number(t.custoManutencao) || 0;
      totalRepl += Number(t.custoSubstituicao) || 0;
    }
    return {
      byAgency: [...byAgency.entries()].sort((a, b) => b[1] - a[1]),
      byProduct: [...byProduct.entries()].sort((a, b) => b[1] - a[1]),
      totalMaint,
      totalRepl,
    };
  }, [warrantyTickets]);

  const handleCreateWarranty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wForm.itemDescricao.trim() || !wForm.fornecedor.trim()) return;
    const prazoNum = Math.max(1, Number(wForm.prazoValor) || 12);
    const days = wForm.prazoUnidade === "Meses" ? prazoNum * 30 : prazoNum;
    const dataFim = addLocalDays(wForm.dataInicio || todayIso, days);

    onRegisterWarranty({
      itemDescricao: wForm.itemDescricao.trim(),
      fornecedor: wForm.fornecedor.trim(),
      orgao: wForm.orgao.trim() || undefined,
      numeroPregao: wForm.numeroPregao.trim() || undefined,
      numeroNf: wForm.numeroNf.trim() || undefined,
      origemTipo: wForm.numeroNf.trim() ? "nfe" : "empenho",
      dataInicio: wForm.dataInicio || todayIso,
      prazoValor: prazoNum,
      prazoUnidade: wForm.prazoUnidade,
      dataFim,
      observacao: [
        wForm.numeroSerie ? `Série: ${wForm.numeroSerie}` : "",
        wForm.lote ? `Lote: ${wForm.lote}` : "",
        wForm.marca ? `Marca: ${wForm.marca} ${wForm.modelo}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      criadoEm: new Date().toISOString(),
    });
    setShowWarrantyModal(false);
  };

  const handleCreateTicket = (e: React.FormEvent) => {
    e.preventDefault();
    const w = warranties.find((x) => x.id === tForm.warrantyId);
    const meta = w ? warrantySerialMeta[w.id] || {} : {};
    if (!tForm.descricaoOcorrencia.trim()) return;
    const nowIso = new Date().toISOString();
    onSaveTicket({
      id: `wt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      warrantyId: w?.id || "avulsa",
      itemDescricao: w?.itemDescricao || "Equipamento / Item em Garantia",
      numeroSerie: meta.numeroSerie,
      lote: meta.lote,
      marca: meta.marca,
      modelo: meta.modelo,
      fornecedor: w?.fornecedor || "Fornecedor não vinculado",
      orgao: w?.orgao || "Órgão Público",
      numeroNf: w?.numeroNf,
      numeroEmpenho: meta.numeroEmpenho,
      numeroPregao: w?.numeroPregao,
      contratoOuAtaRef: meta.contratoOuAtaRef,
      deliveryId: meta.deliveryId,
      comprovanteEntregaRef: meta.comprovanteEntregaRef,
      tipo: tForm.tipo,
      status: "Aberta",
      descricaoOcorrencia: tForm.descricaoOcorrencia.trim(),
      responsavelInterno: currentActorName,
      contatoFornecedorSolucao: tForm.contatoFornecedorSolucao.trim() || undefined,
      custoManutencao: canSeeCosts ? Number(tForm.custoManutencao) || 0 : 0,
      custoSubstituicao: canSeeCosts ? Number(tForm.custoSubstituicao) || 0 : 0,
      dataAbertura: todayIso,
      historico: [
        {
          id: `wh-${Date.now()}`,
          dataHora: nowIso,
          usuario: currentActorName,
          acao: `Solicitação de pós-venda aberta (${tForm.tipo})`,
        },
      ],
    });
    setShowTicketModal(false);
    setTab("chamados");
  };

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0077FF]" />
            Garantias & Pós-Venda
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Rastreio completo por série, lote, NF, empenho, contrato e entrega vinculada às garantias de fornecedores.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowWarrantyModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-800 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Nova Garantia
          </button>
          <button
            type="button"
            onClick={() => setShowTicketModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            <Wrench className="w-4 h-4" /> Abrir Chamado Pós-Venda
          </button>
        </div>
      </div>

      {/* EXPIRING ALERTS */}
      {expiringSoon.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>{expiringSoon.length} garantia(s) vencendo nos próximos 30 dias:</strong>{" "}
            {expiringSoon
              .slice(0, 3)
              .map((x) => `${x.warranty.itemDescricao} (${formatDate(x.warranty.dataFim)})`)
              .join(" · ")}
          </span>
        </div>
      )}

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Garantias Ativas</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{warranties.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Chamados Abertos</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {warrantyTickets.filter((t) => t.status !== "Resolvida" && t.status !== "Encerrada Sem Procedência").length}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Vencendo em 30 dias</p>
          <p className="text-2xl font-extrabold text-amber-700 mt-1 tabular-nums">{expiringSoon.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Custo Pós-Venda</p>
          <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {canSeeCosts
              ? formatCurrency(occurrenceReport.totalMaint + occurrenceReport.totalRepl)
              : "Restrito"}
          </p>
        </div>
      </div>

      {/* TABS + SEARCH */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-4 text-xs font-bold">
            {(
              [
                ["garantias", `Garantias (${enrichedWarranties.length})`],
                ["chamados", `Chamados & Defeitos (${warrantyTickets.length})`],
                ["relatorio", "Relatório de Ocorrências"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`py-1.5 border-b-2 cursor-pointer ${
                  tab === k
                    ? "border-[#0077FF] text-[#0062D6]"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar item, série, lote, NF ou órgão..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs"
            />
          </div>
        </div>

        <div className="p-4 text-xs">
          {tab === "garantias" && (
            <div className="space-y-3">
              {enrichedWarranties.length === 0 ? (
                <p className="text-center py-8 text-slate-500">Nenhuma garantia cadastrada ainda.</p>
              ) : (
                enrichedWarranties.map(({ warranty, meta, daysLeft }) => (
                  <div key={warranty.id} className="p-4 rounded-xl border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">{warranty.itemDescricao}</p>
                        <p className="text-slate-500 mt-0.5">
                          Fornecedor: {warranty.fornecedor}
                          {warranty.orgao ? ` · Órgão: ${warranty.orgao}` : ""}
                          {warranty.numeroNf ? ` · NF ${warranty.numeroNf}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right tabular-nums">
                          <span className="font-bold text-slate-900 block">
                            Vence em {formatDate(warranty.dataFim)}
                          </span>
                          <span
                            className={`text-[11px] font-bold ${
                              daysLeft !== null && daysLeft < 0
                                ? "text-rose-700"
                                : daysLeft !== null && daysLeft <= 30
                                  ? "text-amber-700"
                                  : "text-emerald-700"
                            }`}
                          >
                            {daysLeft === null
                              ? "-"
                              : daysLeft < 0
                                ? `Expirada há ${Math.abs(daysLeft)}d`
                                : `${daysLeft}d restantes`}
                          </span>
                        </div>
                        {activeRole === "admin" && (
                          <button
                            type="button"
                            onClick={() => onDeleteWarranty(warranty.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 cursor-pointer"
                            title="Remover garantia"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* RASTREABILIDADE COMPLEMENTAR */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100">
                      <input
                        type="text"
                        value={meta.numeroSerie || ""}
                        onChange={(e) =>
                          onSaveSerialMeta(warranty.id, { ...meta, numeroSerie: e.target.value })
                        }
                        placeholder="Nº de Série"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        value={meta.lote || ""}
                        onChange={(e) =>
                          onSaveSerialMeta(warranty.id, { ...meta, lote: e.target.value })
                        }
                        placeholder="Lote"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        value={meta.marca || ""}
                        onChange={(e) =>
                          onSaveSerialMeta(warranty.id, { ...meta, marca: e.target.value })
                        }
                        placeholder="Marca / Modelo"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        value={meta.numeroEmpenho || ""}
                        onChange={(e) =>
                          onSaveSerialMeta(warranty.id, { ...meta, numeroEmpenho: e.target.value })
                        }
                        placeholder="Nº Empenho"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                      />
                      <select
                        value={meta.deliveryId || ""}
                        onChange={(e) =>
                          onSaveSerialMeta(warranty.id, {
                            ...meta,
                            deliveryId: e.target.value || undefined,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                      >
                        <option value="">Vincular Entrega...</option>
                        {deliveries.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.orgao} ({formatDate(d.prazoPrevistoEntrega)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "chamados" && (
            <div className="space-y-3">
              {warrantyTickets.length === 0 ? (
                <p className="text-center py-8 text-slate-500">Nenhuma solicitação de pós-venda aberta.</p>
              ) : (
                warrantyTickets.map((t) => (
                  <div key={t.id} className="p-4 rounded-xl border border-slate-200 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-slate-900">
                          [{t.tipo}] {t.itemDescricao}
                        </p>
                        <p className="text-slate-500">
                          Órgão: {t.orgao} · Fornecedor: {t.fornecedor} · Resp.: {t.responsavelInterno}
                          {t.numeroSerie ? ` · Série ${t.numeroSerie}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={t.status}
                          onChange={(e) =>
                            onSaveTicket({
                              ...t,
                              status: e.target.value as WarrantyTicketStatus,
                              dataConclusao:
                                e.target.value === "Resolvida" ? todayIso : t.dataConclusao,
                              historico: [
                                {
                                  id: `wh-${Date.now()}`,
                                  dataHora: new Date().toISOString(),
                                  usuario: currentActorName,
                                  acao: `Status alterado para ${e.target.value}`,
                                },
                                ...t.historico,
                              ],
                            })
                          }
                          className="px-2.5 py-1 rounded-lg border border-slate-200 font-bold bg-white"
                        >
                          {TICKET_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                        {activeRole === "admin" && (
                          <button
                            type="button"
                            onClick={() => onDeleteTicket(t.id)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-slate-700">{t.descricaoOcorrencia}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <input
                        type="text"
                        value={t.contatoFornecedorSolucao || ""}
                        onChange={(e) =>
                          onSaveTicket({ ...t, contatoFornecedorSolucao: e.target.value })
                        }
                        placeholder="Protocolo / contato com fornecedor"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        value={t.solucaoAplicada || ""}
                        onChange={(e) =>
                          onSaveTicket({ ...t, solucaoAplicada: e.target.value })
                        }
                        placeholder="Solução aplicada (troca, reparo, devolução)..."
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                      />
                      {canSeeCosts && (
                        <div className="flex gap-2">
                          <input
                            type="number"
                            step="0.01"
                            value={t.custoManutencao}
                            onChange={(e) =>
                              onSaveTicket({ ...t, custoManutencao: Number(e.target.value) || 0 })
                            }
                            placeholder="Manutenção R$"
                            className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-200 tabular-nums"
                          />
                          <input
                            type="number"
                            step="0.01"
                            value={t.custoSubstituicao}
                            onChange={(e) =>
                              onSaveTicket({ ...t, custoSubstituicao: Number(e.target.value) || 0 })
                            }
                            placeholder="Troca R$"
                            className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-200 tabular-nums"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "relatorio" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                <h4 className="font-extrabold text-slate-900">Ocorrências por Produto</h4>
                {occurrenceReport.byProduct.length === 0 ? (
                  <p className="text-slate-500">Sem ocorrências registradas.</p>
                ) : (
                  occurrenceReport.byProduct.map(([prod, cnt]) => (
                    <div key={prod} className="flex justify-between p-2 rounded bg-slate-50">
                      <span className="font-medium text-slate-800">{prod}</span>
                      <span className="font-extrabold tabular-nums">{cnt}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                <h4 className="font-extrabold text-slate-900">Ocorrências por Órgão</h4>
                {occurrenceReport.byAgency.length === 0 ? (
                  <p className="text-slate-500">Sem ocorrências registradas.</p>
                ) : (
                  occurrenceReport.byAgency.map(([org, cnt]) => (
                    <div key={org} className="flex justify-between p-2 rounded bg-slate-50">
                      <span className="font-medium text-slate-800">{org}</span>
                      <span className="font-extrabold tabular-nums">{cnt}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL GARANTIA */}
      {showWarrantyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateWarranty}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Cadastrar Garantia</h3>
              <button
                type="button"
                onClick={() => setShowWarrantyModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Produto / Item *</label>
                <input
                  type="text"
                  required
                  value={wForm.itemDescricao}
                  onChange={(e) => setWForm((p) => ({ ...p, itemDescricao: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Fornecedor *</label>
                <input
                  type="text"
                  required
                  value={wForm.fornecedor}
                  onChange={(e) => setWForm((p) => ({ ...p, fornecedor: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Órgão Público</label>
                <input
                  type="text"
                  value={wForm.orgao}
                  onChange={(e) => setWForm((p) => ({ ...p, orgao: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nº de Série</label>
                <input
                  type="text"
                  value={wForm.numeroSerie}
                  onChange={(e) => setWForm((p) => ({ ...p, numeroSerie: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nº Nota Fiscal</label>
                <input
                  type="text"
                  value={wForm.numeroNf}
                  onChange={(e) => setWForm((p) => ({ ...p, numeroNf: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Início da Garantia</label>
                <input
                  type="date"
                  value={wForm.dataInicio}
                  onChange={(e) => setWForm((p) => ({ ...p, dataInicio: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="flex gap-2">
                <div className="w-1/2">
                  <label className="block font-bold text-slate-700 mb-1">Prazo</label>
                  <input
                    type="number"
                    min="1"
                    value={wForm.prazoValor}
                    onChange={(e) => setWForm((p) => ({ ...p, prazoValor: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
                <div className="w-1/2">
                  <label className="block font-bold text-slate-700 mb-1">Unidade</label>
                  <select
                    value={wForm.prazoUnidade}
                    onChange={(e) =>
                      setWForm((p) => ({
                        ...p,
                        prazoUnidade: e.target.value as "Dias" | "Meses",
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Dias">Dias</option>
                    <option value="Meses">Meses</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowWarrantyModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar Garantia
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL CHAMADO PÓS-VENDA */}
      {showTicketModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTicket}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Abrir Chamado de Pós-Venda</h3>
              <button
                type="button"
                onClick={() => setShowTicketModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Garantia Vinculada</label>
                <select
                  value={tForm.warrantyId}
                  onChange={(e) => setTForm((p) => ({ ...p, warrantyId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Ocorrência avulsa</option>
                  {warranties.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.itemDescricao} — {w.fornecedor} ({w.orgao || "Geral"})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tipo de Atendimento *</label>
                <select
                  value={tForm.tipo}
                  onChange={(e) =>
                    setTForm((p) => ({ ...p, tipo: e.target.value as WarrantyTicketType }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  {TICKET_TYPES.map((tp) => (
                    <option key={tp} value={tp}>
                      {tp}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Descrição da Ocorrência *</label>
                <textarea
                  rows={3}
                  required
                  value={tForm.descricaoOcorrencia}
                  onChange={(e) =>
                    setTForm((p) => ({ ...p, descricaoOcorrencia: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <input
                type="text"
                value={tForm.contatoFornecedorSolucao}
                onChange={(e) =>
                  setTForm((p) => ({ ...p, contatoFornecedorSolucao: e.target.value }))
                }
                placeholder="Canal / protocolo aberto junto ao fornecedor"
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
              {canSeeCosts && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Custo Manutenção (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={tForm.custoManutencao}
                      onChange={(e) => setTForm((p) => ({ ...p, custoManutencao: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Custo Substituição (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={tForm.custoSubstituicao}
                      onChange={(e) =>
                        setTForm((p) => ({ ...p, custoSubstituicao: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowTicketModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Registrar Chamado
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
