import { Copy, ExternalLink, FileCheck, Gavel, History } from "lucide-react";
import { PORTAL_LINKS, calcularPrecificacaoItem, formatCurrency, formatDate, getPortalFeeConfig } from "../data/seed";
import type { ActiveRole, GlobalParams, PortalFee, Tender, TenderItem } from "../types";

interface BiddingRoomViewProps {
  approvedTenders: Tender[];
  activeTender: Tender | null;
  onSelectTender: (id: string) => void;
  activeRole: ActiveRole;
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  onUpdateItem: (tenderId: string, itemId: string, field: keyof TenderItem, value: number) => void;
  onQuickUndercut: (tender: Tender, item: TenderItem, mode: "0.10" | "0.50" | "1.00" | "1%") => void;
  onRegisterBidLog: (tender: Tender, item: TenderItem, isSafe: boolean) => void;
  onUpdateDossieStatus: (tenderId: string, docId: string, status: string) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function BiddingRoomView({
  approvedTenders,
  activeTender,
  onSelectTender,
  activeRole,
  portalFees,
  globalParams,
  onUpdateItem,
  onQuickUndercut,
  onRegisterBidLog,
  onUpdateDossieStatus,
  onNotifyToast,
}: BiddingRoomViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">
            Disputa ao Vivo • Piso Protegido
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Sala de Lances & Dossiê da Disputa
          </h1>
          <p className="text-sm text-slate-600">
            Cubra lances concorrentes com um clique respeitando o Piso Seguro aprovado pelo
            Financeiro e controle os documentos enviados.
          </p>
        </div>
      </div>

      {approvedTenders.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center space-y-3">
          <Gavel className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="font-bold text-slate-800">
            Nenhuma licitação aprovada para disputa no momento
          </h3>
          <p className="text-xs text-slate-500">
            Envie uma cotação para aprovação do Gestor Financeiro para liberá-la na Sala de Lances.
          </p>
        </div>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {approvedTenders.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTender(t.id)}
                className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition shrink-0 ${
                  activeTender?.id === t.id
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-300"
                }`}
              >
                {t.numeroPregao} • {t.portal}
              </button>
            ))}
          </div>

          {activeTender && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              {/* COLUNA ESQUERDA (2/3): PAINEL DE LANCES POR ITEM */}
              <div className="xl:col-span-2 space-y-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-bold text-slate-900 text-base">{activeTender.orgao}</h2>
                    <p className="text-xs text-slate-500">
                      {activeTender.numeroPregao} • Sessão: {formatDate(activeTender.dataSessao)}
                    </p>
                  </div>
                  <a
                    href={
                      PORTAL_LINKS.find((p) =>
                        activeTender.portal.includes(p.name.split(" ")[0])
                      )?.url || "https://www.gov.br/compras"
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm"
                  >
                    <ExternalLink className="w-4 h-4" /> Abrir Portal Oficial ({activeTender.portal})
                  </a>
                </div>

                {activeTender.itens.map((item) => {
                  const fee = getPortalFeeConfig(activeTender.portal, portalFees);
                  const calc = calcularPrecificacaoItem(
                    item,
                    globalParams.defaultImposto,
                    globalParams.defaultMargem,
                    activeRole,
                    fee,
                    activeTender.itens.length
                  );
                  const meuLance = Number(item.meuLanceAtual) || 0;
                  const isSafe = meuLance === 0 || meuLance >= calc.precoMinimoUnitario;

                  return (
                    <div
                      key={item.id}
                      className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                        <div className="space-y-1 max-w-xl">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-xs font-bold tabular-nums">
                            Item #{item.numero} • {item.qtd} {item.unidade}
                          </span>
                          <p className="text-xs font-semibold text-slate-800">{item.descricao}</p>
                        </div>
                        <div className="text-right bg-blue-50 px-3.5 py-2 rounded-xl border border-blue-200 tabular-nums">
                          <span className="block text-[10px] uppercase font-bold text-blue-700">
                            Piso Seguro (Mínimo Aprovado)
                          </span>
                          <span className="text-lg font-extrabold text-blue-950">
                            {formatCurrency(calc.precoMinimoUnitario)}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                        <div className="space-y-2">
                          <label className="block text-xs font-bold text-slate-700">
                            Melhor Lance Concorrente (R$ Unit.)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            value={item.concorrenteAtual || ""}
                            placeholder="Digite o lance do concorrente..."
                            onChange={(e) =>
                              onUpdateItem(
                                activeTender.id,
                                item.id,
                                "concorrenteAtual",
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 tabular-nums"
                          />
                          <div className="flex flex-wrap gap-1.5">
                            {(["0.10", "0.50", "1.00", "1%"] as const).map((step) => (
                              <button
                                key={step}
                                type="button"
                                onClick={() => onQuickUndercut(activeTender, item, step)}
                                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold tabular-nums"
                              >
                                - {step.includes("%") ? step : `R$ ${step.replace(".", ",")}`}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="block text-xs font-bold text-slate-700">
                            Meu Lance Atual (R$ Unit.)
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              step="0.01"
                              value={item.meuLanceAtual || ""}
                              onChange={(e) =>
                                onUpdateItem(
                                  activeTender.id,
                                  item.id,
                                  "meuLanceAtual",
                                  Number(e.target.value)
                                )
                              }
                              className={`flex-1 px-3.5 py-2.5 rounded-xl border-2 text-sm font-extrabold tabular-nums ${
                                isSafe
                                  ? "border-emerald-500 bg-emerald-50/30 text-emerald-950"
                                  : "border-rose-500 bg-rose-50 text-rose-900"
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(
                                  String(item.meuLanceAtual || "").replace(".", ",")
                                );
                                onNotifyToast("Valor do lance copiado para colar no portal!");
                              }}
                              className="px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-100 text-xs font-bold flex items-center gap-1"
                              title="Copiar valor"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRegisterBidLog(activeTender, item, isSafe)}
                              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                            >
                              Registrar
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* GUARDRAIL VISUAL DE PISO */}
                      {meuLance > 0 && (
                        <div
                          className={`p-3 rounded-xl text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
                            isSafe ? "bg-emerald-100 text-emerald-900" : "bg-rose-100 text-rose-900"
                          }`}
                        >
                          <span>
                            {isSafe
                              ? "✓ LANCE SEGURO — Dentro da margem mínima aprovada pelo Financeiro."
                              : `⚠ ATENÇÃO: Este valor está abaixo do Piso Seguro de ${formatCurrency(
                                  calc.precoMinimoUnitario
                                )}! Não cubra sem autorização.`}
                          </span>
                          {activeRole !== "tecnico" && (
                            <span className="tabular-nums">
                              Lucro residual:{" "}
                              {formatCurrency(
                                (meuLance -
                                  calc.custoBaseUnitario -
                                  (meuLance * (calc.impostoPerc + calc.portalPerc)) / 100) *
                                  item.qtd
                              )}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* COLUNA DIREITA (1/3): DOSSIÊ DE DOCUMENTOS DA DISPUTA & HISTÓRICO */}
              <div className="space-y-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <FileCheck className="w-4 h-4 text-blue-600" /> Dossiê & Documentos da Disputa
                  </h3>
                  <div className="space-y-2">
                    {(activeTender.dossieDisputa || []).map((doc) => (
                      <div
                        key={doc.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-medium text-slate-800">{doc.nome}</span>
                        <select
                          value={doc.status}
                          onChange={(e) =>
                            onUpdateDossieStatus(activeTender.id, doc.id, e.target.value)
                          }
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                            doc.status === "Enviado no Portal"
                              ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                              : doc.status === "Anexado"
                                ? "bg-blue-100 text-blue-800 border-blue-300"
                                : "bg-amber-100 text-amber-800 border-amber-300"
                          }`}
                        >
                          <option value="Pendente">Pendente</option>
                          <option value="Anexado">Anexado</option>
                          <option value="Enviado no Portal">Enviado no Portal</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <History className="w-4 h-4 text-indigo-600" /> Histórico de Lances Registrados
                  </h3>
                  {(activeTender.historicoLances || []).length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Nenhum lance registrado nesta sessão ainda.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {activeTender.historicoLances.map((hl) => (
                        <div
                          key={hl.id}
                          className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-800 tabular-nums">
                              Item #{hl.itemNumero} — {formatCurrency(hl.valor)}
                            </span>
                            <span className="block text-[11px] text-slate-500 tabular-nums">
                              Horário: {hl.horario}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              hl.status.includes("Seguro")
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {hl.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
