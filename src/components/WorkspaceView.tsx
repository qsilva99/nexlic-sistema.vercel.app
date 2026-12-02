import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  BookmarkCheck,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileArchive,
  Gavel,
  Link2,
  Lock,
  Plus,
  Printer,
  Scale,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  Warehouse,
} from "lucide-react";
import {
  calcularPrecificacaoItem,
  computeEmpenhoDeadlineInfo,
  computeWarrantyEndDate,
  formatCurrency,
  formatShortDate,
  getPortalFeeConfig,
  getUserBadgeTone,
  getUserInitials,
  resolvePortalUrl,
  sanitizeHttpUrl,
  slugifyGoogle,
  slugifyML,
} from "../data/seed";
import type {
  ActiveRole,
  AnalysisSubTab,
  CompanyProfile,
  GlobalParams,
  InventoryItem,
  PortalFee,
  RbacUser,
  Supplier,
  SupplierQuoteOption,
  SupplierWarranty,
  Tender,
  TenderEmpenho,
  TenderItem,
  WarrantyUnit,
} from "../types";
import type { LegalDocType } from "./Modals";
import { SupplierQuotesBlock } from "./SupplierQuotesBlock";
import { TenderStatusBadge } from "./StatusBadge";

interface LastPurchaseMatch {
  preco: number;
  data: string;
  fornecedor: string;
  produtoNome: string;
}

interface StockMatch {
  item: InventoryItem;
  fisico: number;
  reservadoTotal: number;
  reservadoEsteEdital: number;
  disponivel: number;
}

interface WorkspaceViewProps {
  tenders: Tender[];
  selectedTender: Tender | null;
  onSelectTender: (id: string) => void;
  analysisSubTab: AnalysisSubTab;
  onSelectSubTab: (tab: AnalysisSubTab) => void;
  activeRole: ActiveRole;
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  suppliers: Supplier[];
  inventory: InventoryItem[];
  company: CompanyProfile;
  batchMarginInput: number;
  batchTaxInput: number;
  onChangeBatchMargin: (v: number) => void;
  onChangeBatchTax: (v: number) => void;
  onApplyBatchMarginAndTax: () => void;
  onOpenNewTenderModal: () => void;
  onRequestApproval: (tender: Tender) => void;
  onOpenLegalModal: () => void;
  onOpenProposalModal: () => void;
  onOpenFullDossier: () => void;
  onOpenAuditorModal: (item: TenderItem) => void;
  onUpdateTenderResult: (tenderId: string, resultado: string, valorFinalVencedor?: number) => void;
  onDeleteTender?: (tenderId: string) => void;
  onGoToBiddingRoom?: (tenderId: string) => void;
  onUpdateItem: (
    tenderId: string,
    itemId: string,
    field: keyof TenderItem,
    value: number | string | SupplierQuoteOption[]
  ) => void;
  onUpdateEmpenho: (tenderId: string, patch: Partial<TenderEmpenho>) => void;
  onReserveStockForTender: (inventoryItemId: string, tenderId: string, qtd: number) => void;
  onDeductStockForEmpenho: (inventoryItemId: string, tender: Tender, qtd: number) => void;
  onRegisterWarranty?: (w: Omit<SupplierWarranty, "id">) => void;
  onGenerateLegalDocText?: (docType: LegalDocType, tender: Tender, motivo: string) => string;
  teamUsers?: RbacUser[];
  currentUserId?: string;
  currentUserName?: string;
  onAssignResponsible?: (
    tenderId: string,
    user: { id: string; nome: string; cargo: string }
  ) => void;
  onAssumeTender?: (tenderId: string) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function WorkspaceView({
  tenders,
  selectedTender,
  onSelectTender,
  analysisSubTab,
  onSelectSubTab,
  activeRole,
  portalFees,
  globalParams,
  suppliers,
  inventory,
  company,
  batchMarginInput,
  batchTaxInput,
  onChangeBatchMargin,
  onChangeBatchTax,
  onApplyBatchMarginAndTax,
  onOpenNewTenderModal,
  onRequestApproval,
  onOpenLegalModal,
  onOpenProposalModal,
  onOpenFullDossier,
  onOpenAuditorModal,
  onUpdateTenderResult,
  onDeleteTender,
  onGoToBiddingRoom,
  onUpdateItem,
  onUpdateEmpenho,
  onReserveStockForTender,
  onDeductStockForEmpenho,
  onRegisterWarranty,
  onGenerateLegalDocText,
  teamUsers = [],
  currentUserId = "",
  currentUserName = "",
  onAssignResponsible,
  onAssumeTender,
  onNotifyToast,
}: WorkspaceViewProps) {
  const activePortalFee = getPortalFeeConfig(selectedTender?.portal, portalFees);
  const directRoomUrl = selectedTender
    ? resolvePortalUrl(selectedTender.portal, selectedTender.linkDisputa)
    : null;
  const hasCustomRoomLink = Boolean(sanitizeHttpUrl(selectedTender?.linkDisputa));

  const [pieceType, setPieceType] = useState<LegalDocType>("esclarecimento");
  const [pieceMotivo, setPieceMotivo] = useState("");
  const [pieceText, setPieceText] = useState("");
  const [pendingDeleteTender, setPendingDeleteTender] = useState<Tender | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<string>("TODAS");

  const activeTeamMembers = teamUsers.filter((u) => u.ativo !== false);
  const filteredTenders = tenders.filter((t) => {
    if (ownerFilter === "TODAS") return true;
    if (ownerFilter === "MINHAS") {
      return (
        (currentUserId && t.responsavel_id === currentUserId) ||
        (currentUserName &&
          (t.responsavel_nome || "").trim().toLowerCase() ===
            currentUserName.trim().toLowerCase())
      );
    }
    return t.responsavel_id === ownerFilter || t.responsavel_nome === ownerFilter;
  });

  const [hasEmpenhoWarranty, setHasEmpenhoWarranty] = useState(false);
  const [empWarFornecedor, setEmpWarFornecedor] = useState("");
  const [empWarValor, setEmpWarValor] = useState(12);
  const [empWarUnidade, setEmpWarUnidade] = useState<WarrantyUnit>("Meses");
  const [empWarInicio, setEmpWarInicio] = useState(() => new Date().toISOString().slice(0, 10));

  const buildFallbackPiece = (t: Tender, type: LegalDocType, motivoStr: string): string => {
    if (onGenerateLegalDocText) {
      return onGenerateLegalDocText(type, t, motivoStr);
    }
    const rep =
      company.sociosRepresentantes?.find((r) => r.principal) ||
      company.sociosRepresentantes?.[0];
    const repNome = rep?.nome || company.representante || "Representante Legal";
    const repCpf = rep?.cpf || company.cpfRepresentante || "-";
    const repCargo = rep?.cargo || company.cargoRepresentante || "Sócio-Administrador";
    const titleMap: Record<LegalDocType, string> = {
      esclarecimento: "PEDIDO DE ESCLARECIMENTO AO EDITAL",
      impugnacao: "IMPUGNAÇÃO ADMINISTRATIVA AO EDITAL",
      recurso: "RAZÕES DE RECURSO ADMINISTRATIVO",
      contrarrazoes: "CONTRARRAZÕES DE RECURSO ADMINISTRATIVO",
      declaracoes: "DECLARAÇÕES UNIFICADAS (LEI Nº 14.133/2021)",
    };
    return `ILUSTRÍSSIMO(A) SENHOR(A) PREGOEIRO(A) / AGENTE DE CONTRATAÇÃO DO(A) ${t.orgao}\n\nRef.: ${t.numeroPregao} (${t.portal})\nAssunto: ${titleMap[type]}\n\nA empresa ${company.razaoSocial}, inscrita no CNPJ sob nº ${company.cnpj || "______________"}, sediada em ${company.endereco || "-"}, por seu representante legal ${repNome} (${repCargo}, CPF ${repCpf}), vem respeitosamente apresentar:\n\n${motivoStr.trim() || "[Descreva aqui os fatos, cláusulas do edital e fundamentos jurídicos aplicáveis nos termos da Lei nº 14.133/2021.]"}\n\nDiante do exposto, requer o recebimento e provimento do presente pleito.\n\nNestes termos, pede deferimento.\n${new Date().toLocaleDateString("pt-BR")}\n\n________________________________________\n${repNome} — ${company.razaoSocial}`;
  };

  useEffect(() => {
    if (selectedTender) {
      setPieceText(buildFallbackPiece(selectedTender, pieceType, pieceMotivo));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTender?.id, pieceType, pieceMotivo]);

  const findLastPurchasePrice = (itemDescription: string): LastPurchaseMatch | null => {
    if (!itemDescription) return null;
    const words = itemDescription
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    if (words.length === 0) return null;

    for (const sup of suppliers) {
      for (const prod of sup.produtos) {
        const pLower = prod.nome.toLowerCase();
        const matches = words.filter((w) => pLower.includes(w));
        if (matches.length >= 2 || (words.length === 1 && matches.length === 1)) {
          return {
            preco: prod.preco,
            data: prod.dataCotacao,
            fornecedor: sup.nomeFantasia,
            produtoNome: prod.nome,
          };
        }
      }
    }
    return null;
  };

  const findStockMatch = (itemDescription: string): StockMatch | null => {
    if (!itemDescription || !inventory || inventory.length === 0) return null;
    const words = itemDescription
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2);
    if (words.length === 0) return null;

    for (const inv of inventory) {
      const invNorm = `${inv.nome} ${inv.sku}`
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      const matches = words.filter((w) => invNorm.includes(w));
      if (matches.length >= 2 || (words.length === 1 && matches.length === 1)) {
        const fisico = Number(inv.quantidadeAtual) || 0;
        const reservadoTotal = (inv.reservas || []).reduce(
          (acc, r) => acc + (Number(r.qtd) || 0),
          0
        );
        const reservadoEsteEdital = (inv.reservas || [])
          .filter((r) => r.licitacaoId === selectedTender?.id)
          .reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
        const disponivel = Math.max(0, fisico - reservadoTotal);
        return {
          item: inv,
          fisico,
          reservadoTotal,
          reservadoEsteEdital,
          disponivel,
        };
      }
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
            Operacional & Precificação
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Analisador de Editais & Cotação Rápida
          </h1>
          <p className="text-sm text-slate-600">
            Cotação item a item com histórico de compras, pesquisa ML/Google, auditoria IA e
            Proposta Comercial.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNewTenderModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" /> Analisar Novo Edital (IA)
        </button>
      </div>

      {/* SELETOR DE LICITAÇÕES */}
      {tenders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3 shadow-xs">
          <p className="text-sm font-bold text-slate-800">
            Nenhum processo licitatório cadastrado ainda.
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Cadastre manualmente um pregão com o link direto da sala de disputa, envie um edital
            para extração automática por IA ou importe uma oportunidade real do Radar PNCP.
          </p>
          <button
            type="button"
            onClick={onOpenNewTenderModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Registrar / Analisar Primeiro Edital
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* FILTRO DE RESPONSÁVEL */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-600">Responsável:</span>
            <button
              type="button"
              onClick={() => setOwnerFilter("TODAS")}
              className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                ownerFilter === "TODAS"
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Todas ({tenders.length})
            </button>
            <button
              type="button"
              onClick={() => setOwnerFilter("MINHAS")}
              className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                ownerFilter === "MINHAS"
                  ? "bg-[#0077FF] text-white border-[#0077FF]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Minhas licitações (
              {
                tenders.filter(
                  (t) =>
                    (currentUserId && t.responsavel_id === currentUserId) ||
                    (currentUserName &&
                      (t.responsavel_nome || "").trim().toLowerCase() ===
                        currentUserName.trim().toLowerCase())
                ).length
              }
              )
            </button>
            {activeTeamMembers.map((member) => {
              const cnt = tenders.filter(
                (t) =>
                  t.responsavel_id === member.id ||
                  (t.responsavel_nome || "").trim().toLowerCase() ===
                    member.nome.trim().toLowerCase()
              ).length;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => setOwnerFilter(member.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                    ownerFilter === member.id
                      ? "bg-[#041128] text-white border-[#041128]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[9px] font-extrabold inline-flex items-center justify-center ${
                      getUserBadgeTone(member.id || member.nome).avatar
                    }`}
                  >
                    {getUserInitials(member.nome)}
                  </span>
                  <span>
                    {member.nome.split(" ")[0]} ({cnt})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex gap-2.5 overflow-x-auto pb-2">
            {filteredTenders.map((t) => {
              const isSelected = selectedTender?.id === t.id;
              const respName = t.responsavel_nome || "";
              const tone = getUserBadgeTone(t.responsavel_id || respName);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTender(t.id)}
                  className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition shrink-0 text-left cursor-pointer ${
                    isSelected
                      ? "bg-[#041128] text-white border-[#041128] shadow-xs"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="block">{t.numeroPregao}</span>
                    {respName && (
                      <span
                        title={`Responsável: ${respName}`}
                        className={`w-5 h-5 rounded-full text-[9px] font-extrabold inline-flex items-center justify-center shrink-0 ${tone.avatar}`}
                      >
                        {getUserInitials(respName)}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[11px] font-normal block ${
                      isSelected ? "text-slate-300" : "text-slate-500"
                    }`}
                  >
                    {t.orgao.slice(0, 28)} • {t.portal}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selectedTender && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs max-w-full overflow-x-hidden">
          <div className="p-4 sm:p-6 border-b border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 min-w-0">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <TenderStatusBadge status={selectedTender.status} />
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
                    Portal: {selectedTender.portal}
                  </span>
                  {selectedTender.responsavel_nome && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                        getUserBadgeTone(
                          selectedTender.responsavel_id || selectedTender.responsavel_nome
                        ).badge
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full text-[9px] font-extrabold inline-flex items-center justify-center ${
                          getUserBadgeTone(
                            selectedTender.responsavel_id || selectedTender.responsavel_nome
                          ).avatar
                        }`}
                      >
                        {getUserInitials(selectedTender.responsavel_nome)}
                      </span>
                      Resp.: {selectedTender.responsavel_nome}
                    </span>
                  )}
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 break-words line-clamp-2">
                  {selectedTender.numeroPregao} — {selectedTender.orgao}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed break-words">
                  {selectedTender.objeto}
                </p>
                {selectedTender.observacaoFinanceiro && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 inline-block mt-1 break-words">
                    <strong>Parecer Financeiro:</strong> {selectedTender.observacaoFinanceiro}
                  </p>
                )}

                {/* RESPONSÁVEL & ASSUMIR LICITAÇÃO */}
                {(onAssignResponsible || onAssumeTender) && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
                    {onAssignResponsible && (
                      <div className="inline-flex items-center gap-1.5">
                        <span className="font-bold text-slate-600">Responsável:</span>
                        <select
                          value={selectedTender.responsavel_id || ""}
                          onChange={(e) => {
                            const chosen = activeTeamMembers.find(
                              (u) => u.id === e.target.value
                            );
                            if (chosen) {
                              onAssignResponsible(selectedTender.id, {
                                id: chosen.id,
                                nome: chosen.nome,
                                cargo: chosen.cargo,
                              });
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
                        >
                          <option value="">
                            {selectedTender.responsavel_nome
                              ? `${selectedTender.responsavel_nome} (Atual)`
                              : "Sem responsável definido"}
                          </option>
                          {activeTeamMembers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.nome} ({u.cargo})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {onAssumeTender && (
                      <button
                        type="button"
                        onClick={() => onAssumeTender(selectedTender.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer whitespace-nowrap"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-[#00D4AA]" /> Assumir esta licitação
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto lg:max-w-[54%] xl:max-w-[56%] lg:justify-end min-w-0">
                {onGoToBiddingRoom && (
                  <button
                    type="button"
                    onClick={() => onGoToBiddingRoom(selectedTender.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Gavel className="w-4 h-4 shrink-0" /> Ir para Cockpit (Sala de Disputa)
                  </button>
                )}

                {directRoomUrl && (
                  <a
                    href={directRoomUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                      hasCustomRoomLink
                        ? "bg-blue-50 text-[#0062D6] border-blue-200 hover:bg-blue-100"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <Link2 className="w-4 h-4 shrink-0" />
                    {hasCustomRoomLink ? "Link Direto da Sala" : `Abrir ${selectedTender.portal}`}
                  </a>
                )}

                {(selectedTender.status === "Em Cotação" ||
                  selectedTender.status === "Ajuste Solicitado") && (
                  <button
                    type="button"
                    onClick={() => onRequestApproval(selectedTender)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-4 h-4 shrink-0" /> Solicitar Aprovação
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenLegalModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Scale className="w-4 h-4 text-[#0077FF] shrink-0" /> Peças Jurídicas & Declarações
                </button>

                {selectedTender.status === "Aprovado para Disputa" || activeRole === "admin" ? (
                  <button
                    type="button"
                    onClick={onOpenProposalModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4 shrink-0" /> Gerar Proposta & Declarações (PDF)
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-200 text-slate-500 text-xs font-bold whitespace-nowrap">
                    <Lock className="w-3.5 h-3.5 shrink-0" /> Proposta Aguardando Financeiro
                  </span>
                )}

                <button
                  type="button"
                  onClick={onOpenFullDossier}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                >
                  <FileArchive className="w-4 h-4 text-[#00D4AA] shrink-0" /> Exportar Dossiê Completo
                </button>

                {onDeleteTender && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setPendingDeleteTender(selectedTender);
                    }}
                    title="Excluir licitação"
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" /> Excluir
                  </button>
                )}
              </div>
            </div>

            {activeRole !== "tecnico" && (
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-600">Resultado:</span>
                  <select
                    value={selectedTender.resultado || "Em Andamento"}
                    onChange={(e) =>
                      onUpdateTenderResult(
                        selectedTender.id,
                        e.target.value,
                        selectedTender.valorFinalVencedor
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-800"
                  >
                    <option value="Em Andamento">Em Andamento</option>
                    <option value="Em Disputa">Em Disputa</option>
                    <option value="Aguardando Convocação">Aguardando Convocação</option>
                    <option value="Ganho / Homologado">Ganho / Homologado</option>
                    <option value="Em Recurso">Em Recurso</option>
                    <option value="Perdido / Desclassificado">Perdido / Desclassificado</option>
                    <option value="Vencida">Vencida</option>
                    <option value="Perdida">Perdida</option>
                    <option value="Deserta / Cancelada">Deserta / Cancelada</option>
                  </select>
                </div>
                {(selectedTender.resultado === "Vencida" ||
                  selectedTender.resultado === "Ganho / Homologado") && (
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-emerald-800">Valor Adjudicado (R$):</span>
                    <input
                      type="number"
                      step="0.01"
                      value={selectedTender.valorFinalVencedor || 0}
                      onChange={(e) =>
                        onUpdateTenderResult(
                          selectedTender.id,
                          selectedTender.resultado || "Ganho / Homologado",
                          Number(e.target.value) || 0
                        )
                      }
                      className="w-32 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-bold text-emerald-800 tabular-nums"
                    />
                  </div>
                )}
              </div>
            )}

            {/* ALERTA DE CUSTO DE PARTICIPAÇÃO DA PLATAFORMA */}
            <div
              className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
                activePortalFee.tipo === "isento"
                  ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                  : "bg-amber-50 border-amber-300 text-amber-950"
              }`}
            >
              <span className="font-semibold flex items-center gap-2">
                {activePortalFee.tipo === "isento" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>
                  <strong>Regra da Plataforma ({selectedTender.portal}):</strong>{" "}
                  {activePortalFee.label}.
                  {activePortalFee.tipo !== "isento" &&
                    " Esse custo já está embutido automaticamente no Preço Mínimo de Lance."}
                </span>
              </span>
            </div>

            {/* SUB-ABAS */}
            <div className="flex flex-wrap gap-2 pt-1">
              {[
                { id: "cotacao" as AnalysisSubTab, label: `Tabela de Cotação (${selectedTender.itens.length})` },
                { id: "empenho" as AnalysisSubTab, label: "Entregas & Empenhos" },
                { id: "riscos" as AnalysisSubTab, label: "Riscos & Habilitação" },
                { id: "pecas-recursos" as AnalysisSubTab, label: "Peças & Recursos" },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectSubTab(st.id)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    analysisSubTab === st.id
                      ? "bg-[#041128] text-white"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* SUB-ABA: TABELA DE COTAÇÃO (RESPONSIVA DESKTOP + MOBILE) */}
          {analysisSubTab === "cotacao" && (
            <div className="p-4 sm:p-6 space-y-5">
              {activeRole !== "tecnico" && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="text-xs text-slate-700">
                    <span className="font-bold text-slate-900 block">
                      Ajuste de Margem & Imposto em Lote (Todos os Itens)
                    </span>
                    <span>
                      Defina um percentual único para recalcular toda a tabela instantaneamente:
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-700">Imposto %:</span>
                      <input
                        type="number"
                        step="0.5"
                        value={batchTaxInput}
                        onChange={(e) => onChangeBatchTax(Number(e.target.value))}
                        className="w-20 px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-bold bg-white tabular-nums"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-emerald-900">Margem Lucro %:</span>
                      <input
                        type="number"
                        step="0.5"
                        value={batchMarginInput}
                        onChange={(e) => onChangeBatchMargin(Number(e.target.value))}
                        className="w-20 px-2.5 py-2 rounded-lg border border-emerald-400 text-xs font-bold bg-white tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={onApplyBatchMarginAndTax}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer"
                    >
                      Aplicar a Todos os Itens
                    </button>
                  </div>
                </div>
              )}

              {/* MOBILE CARD LAYOUT (<md) */}
              <div className="md:hidden space-y-4">
                {selectedTender.itens.map((item) => {
                  const calc = calcularPrecificacaoItem(
                    item,
                    globalParams.defaultImposto,
                    globalParams.defaultMargem,
                    activeRole,
                    activePortalFee,
                    selectedTender.itens.length
                  );
                  const lastPurchase = findLastPurchasePrice(item.descricao);
                  const stockMatch = findStockMatch(item.descricao);
                  const isLocked =
                    activeRole === "tecnico" &&
                    selectedTender.status === "Aguardando Aprovação Financeira";
                  const mlUrl = `https://lista.mercadolivre.com.br/${slugifyML(item.termoBusca)}`;
                  const googleUrl = `https://www.google.com/search?tbm=shop&q=${slugifyGoogle(
                    item.termoBusca
                  )}`;

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <span className="px-2 py-0.5 rounded bg-[#041128] text-white text-xs font-bold tabular-nums">
                          Item #{item.numero} • {item.qtd} {item.unidade}
                        </span>
                        <span className="text-xs font-bold text-slate-600 tabular-nums">
                          Ref. Edital: {formatCurrency(item.valorRef)}
                        </span>
                      </div>

                      <p className="text-xs text-slate-800 leading-relaxed font-medium">
                        {item.descricao}
                      </p>

                      {lastPurchase && (
                        <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-800">
                            <strong>Catálogo / Última compra:</strong>{" "}
                            {formatCurrency(lastPurchase.preco)} ({lastPurchase.fornecedor})
                          </span>
                          {!isLocked && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateItem(
                                  selectedTender.id,
                                  item.id,
                                  "custoFornecedor",
                                  lastPurchase.preco
                                );
                                onNotifyToast(
                                  `Custo atualizado para ${formatCurrency(lastPurchase.preco)}`
                                );
                              }}
                              className="px-2.5 py-1 rounded bg-[#0077FF] text-white font-bold shrink-0"
                            >
                              Usar
                            </button>
                          )}
                        </div>
                      )}

                      {stockMatch && (
                        <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-200 flex flex-col gap-2 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-emerald-950 font-semibold flex items-center gap-1.5">
                              <Warehouse className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              <span>
                                <strong>Estoque ({stockMatch.item.sku}):</strong>{" "}
                                {stockMatch.disponivel} {stockMatch.item.unidade} disp. · Custo{" "}
                                {formatCurrency(stockMatch.item.custoMedioUnitario)}
                              </span>
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {!isLocked && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "custoFornecedor",
                                    stockMatch.item.custoMedioUnitario
                                  );
                                  onNotifyToast(
                                    `Custo do estoque aplicado (${formatCurrency(
                                      stockMatch.item.custoMedioUnitario
                                    )})!`
                                  );
                                }}
                                className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold"
                              >
                                Usar custo do estoque
                              </button>
                            )}
                            {stockMatch.disponivel > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onReserveStockForTender(
                                    stockMatch.item.id,
                                    selectedTender.id,
                                    Math.min(item.qtd, stockMatch.disponivel)
                                  )
                                }
                                className="px-2.5 py-1 rounded bg-[#041128] text-white font-bold"
                              >
                                {stockMatch.reservadoEsteEdital > 0
                                  ? `✓ ${stockMatch.reservadoEsteEdital} reservado(s) (+)`
                                  : `Reservar ${Math.min(item.qtd, stockMatch.disponivel)}`}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={mlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-300 text-slate-900 font-bold text-[11px]"
                        >
                          <ExternalLink className="w-3 h-3" /> Mercado Livre
                        </a>
                        <a
                          href={googleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#0062D6] border border-blue-200 font-bold text-[11px]"
                        >
                          <Search className="w-3 h-3" /> Google
                        </a>
                        <button
                          type="button"
                          onClick={() => onOpenAuditorModal(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#041128] text-white font-bold text-[11px]"
                        >
                          <Sparkles className="w-3 h-3 text-[#00D4AA]" /> Auditar
                        </button>
                      </div>

                      <SupplierQuotesBlock
                        item={item}
                        suppliers={suppliers}
                        deliveryCity={selectedTender.riscos?.entregaGarantia || company.endereco}
                        disabled={isLocked}
                        onUpdateQuotes={(quotes) =>
                          onUpdateItem(selectedTender.id, item.id, "cotacoes", quotes)
                        }
                        onApplyQuote={(precoUnit, freteVal, forn) => {
                          onUpdateItem(selectedTender.id, item.id, "custoFornecedor", precoUnit);
                          onUpdateItem(selectedTender.id, item.id, "frete", freteVal);
                          onNotifyToast(
                            `Cotação de ${forn} aplicada (${formatCurrency(precoUnit)} + ${formatCurrency(freteVal)} frete)!`
                          );
                        }}
                      />

                      <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Custo Unit. (R$)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            disabled={isLocked}
                            value={item.custoFornecedor}
                            onChange={(e) =>
                              onUpdateItem(
                                selectedTender.id,
                                item.id,
                                "custoFornecedor",
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-bold text-slate-900 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Frete Unit. (R$)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            disabled={isLocked}
                            value={item.frete}
                            onChange={(e) =>
                              onUpdateItem(
                                selectedTender.id,
                                item.id,
                                "frete",
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-semibold text-slate-900 tabular-nums"
                          />
                        </div>
                        {activeRole !== "tecnico" && (
                          <>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                Imposto %
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                value={item.impostoPerc ?? globalParams.defaultImposto}
                                onChange={(e) =>
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "impostoPerc",
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-semibold tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                                Margem %
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                value={item.margemPerc ?? globalParams.defaultMargem}
                                onChange={(e) =>
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "margemPerc",
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full px-2.5 py-2 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900 tabular-nums"
                              />
                            </div>
                          </>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 tabular-nums">
                        <div className="p-2.5 rounded-lg bg-blue-50/80 border border-blue-100">
                          <span className="block text-[10px] font-bold uppercase text-[#0062D6]">
                            Preço Mín. Lance
                          </span>
                          <span
                            className={`text-sm font-extrabold ${
                              calc.acimaDoEdital ? "text-rose-600" : "text-[#041128]"
                            }`}
                          >
                            {formatCurrency(calc.precoMinimoUnitario)}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            Total: {formatCurrency(calc.precoMinimoTotal)}
                          </span>
                        </div>
                        {activeRole !== "tecnico" && (
                          <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-100 text-right">
                            <span className="block text-[10px] font-bold uppercase text-emerald-700">
                              Lucro Líq. Est.
                            </span>
                            <span className="text-sm font-extrabold text-emerald-700">
                              {formatCurrency(calc.lucroTotal)}
                            </span>
                            <span className="block text-[10px] text-emerald-700">
                              ({calc.margemPerc}% líq.)
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* DESKTOP SPREADSHEET TABLE (md+) */}
              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[1040px]">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 text-[11px] uppercase tracking-wider border-b border-slate-200">
                      <th className="p-3.5 font-bold w-12">Item</th>
                      <th className="p-3.5 font-bold w-80">
                        Especificação, Última Compra & Pesquisa
                      </th>
                      <th className="p-3.5 font-bold text-center w-20">Qtd</th>
                      <th className="p-3.5 font-bold text-right w-28">Ref. Edital</th>
                      <th className="p-3.5 font-bold w-32">Custo Unit. (R$)</th>
                      <th className="p-3.5 font-bold w-28">Frete Unit. (R$)</th>
                      {activeRole !== "tecnico" && (
                        <>
                          <th className="p-3.5 font-bold w-24">Imposto %</th>
                          <th className="p-3.5 font-bold w-24">Margem %</th>
                        </>
                      )}
                      <th className="p-3.5 font-bold text-right w-36 bg-blue-50/70 text-[#041128]">
                        Preço Mín. Lance
                      </th>
                      {activeRole !== "tecnico" && (
                        <th className="p-3.5 font-bold text-right w-32 bg-emerald-50/70 text-emerald-900">
                          Lucro Líq. Est.
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {selectedTender.itens.map((item) => {
                      const calc = calcularPrecificacaoItem(
                        item,
                        globalParams.defaultImposto,
                        globalParams.defaultMargem,
                        activeRole,
                        activePortalFee,
                        selectedTender.itens.length
                      );
                      const lastPurchase = findLastPurchasePrice(item.descricao);
                      const stockMatch = findStockMatch(item.descricao);
                      const isLocked =
                        activeRole === "tecnico" &&
                        selectedTender.status === "Aguardando Aprovação Financeira";
                      const mlUrl = `https://lista.mercadolivre.com.br/${slugifyML(item.termoBusca)}`;
                      const googleUrl = `https://www.google.com/search?tbm=shop&q=${slugifyGoogle(
                        item.termoBusca
                      )}`;

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                          <td className="p-3.5 font-bold text-slate-800 tabular-nums">
                            #{item.numero}
                          </td>
                          <td className="p-3.5 space-y-2">
                            <p className="text-slate-800 font-medium leading-relaxed">
                              {item.descricao}
                            </p>

                            {lastPurchase && (
                              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-slate-800">
                                  <strong>Catálogo / Última compra:</strong>{" "}
                                  {formatCurrency(lastPurchase.preco)} ({lastPurchase.fornecedor} em{" "}
                                  {formatShortDate(lastPurchase.data)})
                                </span>
                                {!isLocked && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdateItem(
                                        selectedTender.id,
                                        item.id,
                                        "custoFornecedor",
                                        lastPurchase.preco
                                      );
                                      onNotifyToast(
                                        `Custo atualizado para ${formatCurrency(lastPurchase.preco)}`
                                      );
                                    }}
                                    className="px-2 py-0.5 rounded bg-[#0077FF] text-white font-bold shrink-0 hover:bg-[#0062D6] cursor-pointer"
                                  >
                                    Usar custo
                                  </button>
                                )}
                              </div>
                            )}

                            {stockMatch && (
                              <div className="p-2 rounded-lg bg-emerald-50/80 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span className="text-emerald-950 flex items-center gap-1.5">
                                  <Warehouse className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                  <span>
                                    <strong>Estoque ({stockMatch.item.sku}):</strong>{" "}
                                    <span className="tabular-nums font-bold">
                                      {stockMatch.disponivel} {stockMatch.item.unidade} disp.
                                    </span>{" "}
                                    ({stockMatch.fisico} físico) · Custo médio{" "}
                                    <strong className="tabular-nums">
                                      {formatCurrency(stockMatch.item.custoMedioUnitario)}
                                    </strong>
                                  </span>
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onUpdateItem(
                                          selectedTender.id,
                                          item.id,
                                          "custoFornecedor",
                                          stockMatch.item.custoMedioUnitario
                                        );
                                        onNotifyToast(
                                          `Custo médio do estoque aplicado (${formatCurrency(
                                            stockMatch.item.custoMedioUnitario
                                          )})!`
                                        );
                                      }}
                                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                    >
                                      Usar custo estoque
                                    </button>
                                  )}
                                  {stockMatch.disponivel > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onReserveStockForTender(
                                          stockMatch.item.id,
                                          selectedTender.id,
                                          Math.min(item.qtd, stockMatch.disponivel)
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
                                    >
                                      <BookmarkCheck className="w-3 h-3 text-[#00D4AA]" />
                                      {stockMatch.reservadoEsteEdital > 0
                                        ? `${stockMatch.reservadoEsteEdital} reserv. (+)`
                                        : `Reservar (${Math.min(item.qtd, stockMatch.disponivel)})`}
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5">
                              <a
                                href={mlUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-300 hover:bg-amber-400 text-slate-900 font-bold text-[11px] whitespace-nowrap"
                              >
                                <ExternalLink className="w-3 h-3" /> Mercado Livre
                              </a>
                              <a
                                href={googleUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0062D6] border border-blue-200 font-bold text-[11px] whitespace-nowrap"
                              >
                                <Search className="w-3 h-3" /> Google Shopping
                              </a>
                              <button
                                type="button"
                                onClick={() => onOpenAuditorModal(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold text-[11px] cursor-pointer whitespace-nowrap"
                              >
                                <Sparkles className="w-3 h-3 text-[#00D4AA]" /> Conferir Anúncio
                              </button>
                            </div>

                            {inventory.length > 0 && !isLocked && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <select
                                  defaultValue=""
                                  onChange={(e) => {
                                    const chosen = inventory.find((inv) => inv.id === e.target.value);
                                    if (!chosen) return;
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "custoFornecedor",
                                      Number(chosen.custoMedioUnitario) || 0
                                    );
                                    if (chosen.unidade) {
                                      onUpdateItem(
                                        selectedTender.id,
                                        item.id,
                                        "unidade",
                                        chosen.unidade
                                      );
                                    }
                                    if (chosen.nome && !item.marcaModelo) {
                                      onUpdateItem(
                                        selectedTender.id,
                                        item.id,
                                        "marcaModelo",
                                        chosen.nome.slice(0, 40)
                                      );
                                    }
                                    onNotifyToast(
                                      `Produto "${chosen.nome}" aplicado (Custo ${formatCurrency(
                                        chosen.custoMedioUnitario
                                      )}).`
                                    );
                                    e.target.value = "";
                                  }}
                                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-700 max-w-full"
                                >
                                  <option value="">
                                    Auto-preencher do Catálogo / Estoque ({inventory.length})...
                                  </option>
                                  {inventory.map((inv) => (
                                    <option key={inv.id} value={inv.id}>
                                      {inv.sku} — {inv.nome} ({formatCurrency(inv.custoMedioUnitario)})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            <SupplierQuotesBlock
                              item={item}
                              suppliers={suppliers}
                              deliveryCity={selectedTender.riscos?.entregaGarantia || company.endereco}
                              disabled={isLocked}
                              onUpdateQuotes={(quotes) =>
                                onUpdateItem(selectedTender.id, item.id, "cotacoes", quotes)
                              }
                              onApplyQuote={(precoUnit, freteVal, forn) => {
                                onUpdateItem(selectedTender.id, item.id, "custoFornecedor", precoUnit);
                                onUpdateItem(selectedTender.id, item.id, "frete", freteVal);
                                onNotifyToast(
                                  `Cotação de ${forn} aplicada (${formatCurrency(precoUnit)} + ${formatCurrency(freteVal)} frete)!`
                                );
                              }}
                            />
                          </td>
                          <td className="p-3.5 text-center font-semibold tabular-nums">
                            {item.qtd} <span className="text-slate-400">{item.unidade}</span>
                          </td>
                          <td className="p-3.5 text-right font-semibold text-slate-600 tabular-nums">
                            {formatCurrency(item.valorRef)}
                          </td>
                          <td className="p-3.5">
                            <input
                              type="number"
                              step="0.01"
                              disabled={isLocked}
                              value={item.custoFornecedor}
                              onChange={(e) =>
                                onUpdateItem(
                                  selectedTender.id,
                                  item.id,
                                  "custoFornecedor",
                                  Number(e.target.value)
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold text-slate-900 disabled:bg-slate-100 tabular-nums"
                            />
                          </td>
                          <td className="p-3.5">
                            <input
                              type="number"
                              step="0.01"
                              disabled={isLocked}
                              value={item.frete}
                              onChange={(e) =>
                                onUpdateItem(
                                  selectedTender.id,
                                  item.id,
                                  "frete",
                                  Number(e.target.value)
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-900 disabled:bg-slate-100 tabular-nums"
                            />
                          </td>

                          {activeRole !== "tecnico" && (
                            <>
                              <td className="p-3.5">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={item.impostoPerc ?? globalParams.defaultImposto}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "impostoPerc",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 font-semibold tabular-nums"
                                />
                              </td>
                              <td className="p-3.5">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={item.margemPerc ?? globalParams.defaultMargem}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "margemPerc",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900 tabular-nums"
                                />
                              </td>
                            </>
                          )}

                          <td className="p-3.5 text-right bg-blue-50/40 tabular-nums">
                            <div
                              className={`font-extrabold text-sm ${
                                calc.acimaDoEdital ? "text-rose-600" : "text-[#041128]"
                              }`}
                            >
                              {formatCurrency(calc.precoMinimoUnitario)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Total: {formatCurrency(calc.precoMinimoTotal)}
                            </div>
                            {calc.acimaDoEdital && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                                Acima do Edital
                              </span>
                            )}
                            {calc.riscoInexequibilidade && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                Alerta Exequibilidade
                              </span>
                            )}
                          </td>

                          {activeRole !== "tecnico" && (
                            <td className="p-3.5 text-right bg-emerald-50/40 tabular-nums">
                              <div className="font-extrabold text-sm text-emerald-700">
                                {formatCurrency(calc.lucroTotal)}
                              </div>
                              <div className="text-[11px] text-emerald-600 font-semibold">
                                ({calc.margemPerc}% líq.)
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-ABA: ENTREGAS & EMPENHOS (LOGÍSTICA EM 5 ETAPAS + PRAZO + RASTREIO) */}
          {analysisSubTab === "empenho" &&
            (() => {
              const empenhoStages = [
                "Empenho Recebido",
                "Comprado do Fornecedor",
                "Em Trânsito",
                "Entregue & Atestado",
                "Faturado",
              ];
              const currentStage = selectedTender.empenho?.statusExecucao || "Empenho Recebido";
              const deadlineInfo = computeEmpenhoDeadlineInfo(
                selectedTender.empenho?.dataRecebimento,
                selectedTender.empenho?.prazoEntregaDias,
                currentStage
              );

              return (
                <div className="p-4 sm:p-6 space-y-5">
                  {/* Barra Visual de 5 Etapas */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#041128] uppercase tracking-wider flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-[#005FCC]" /> Fluxo Logístico da Entrega (5 Etapas)
                      </span>
                      {deadlineInfo.hasSchedule && (
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums ${
                            deadlineInfo.isCompleted
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : deadlineInfo.isUrgent
                                ? "bg-rose-600 text-white"
                                : "bg-blue-50 text-[#005FCC] border border-blue-200"
                          }`}
                        >
                          {deadlineInfo.isCompleted
                            ? `Concluído · Limite era ${formatShortDate(deadlineInfo.deadlineDateStr)}`
                            : deadlineInfo.isOverdue
                              ? `ATRASADO há ${Math.abs(deadlineInfo.daysRemaining || 0)} dia(s)! (Limite ${formatShortDate(deadlineInfo.deadlineDateStr)})`
                              : `Faltam ${deadlineInfo.daysRemaining} dia(s) p/ entrega (Limite ${formatShortDate(deadlineInfo.deadlineDateStr)})`}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {empenhoStages.map((stage, idx) => {
                        const activeIdx = empenhoStages.indexOf(currentStage);
                        const isCurrent = currentStage === stage;
                        const isPassed = activeIdx >= 0 && idx < activeIdx;
                        return (
                          <button
                            key={stage}
                            type="button"
                            onClick={() =>
                              onUpdateEmpenho(selectedTender.id, { statusExecucao: stage })
                            }
                            className={`px-3 py-2 rounded-xl border text-left text-[11px] font-bold transition cursor-pointer ${
                              isCurrent
                                ? "bg-[#041128] text-white border-[#041128] shadow-xs"
                                : isPassed
                                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            <span className="block text-[10px] opacity-75">Etapa {idx + 1}</span>
                            <span className="block truncate">{stage}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Número da Nota de Empenho (NE)
                      </label>
                      <input
                        type="text"
                        value={selectedTender.empenho?.numero || ""}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, { numero: e.target.value })
                        }
                        placeholder="Ex: NE-2026/001489"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Data Recebimento do Empenho
                      </label>
                      <input
                        type="date"
                        value={selectedTender.empenho?.dataRecebimento || ""}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, { dataRecebimento: e.target.value })
                        }
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Prazo de Entrega (dias)
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={selectedTender.empenho?.prazoEntregaDias || 10}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, {
                            prazoEntregaDias: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Transportadora
                      </label>
                      <input
                        type="text"
                        value={selectedTender.empenho?.transportadora || ""}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, { transportadora: e.target.value })
                        }
                        placeholder="Ex: Correios, Jadlog, Própria"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Código de Rastreio
                      </label>
                      <input
                        type="text"
                        value={selectedTender.empenho?.codigoRastreio || ""}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, { codigoRastreio: e.target.value })
                        }
                        placeholder="Ex: BR123456789XX"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                      />
                    </div>
                  </div>

                  {/* REGISTRO OPCIONAL DE GARANTIA NA ENTREGA */}
                  {onRegisterWarranty && (
                    <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 font-bold text-[#041128] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={hasEmpenhoWarranty}
                            onChange={(e) => setHasEmpenhoWarranty(e.target.checked)}
                            className="rounded border-slate-300"
                          />
                          <ShieldCheck className="w-4 h-4 text-[#005FCC]" />
                          Possui garantia do fornecedor nesta entrega?
                        </label>
                        {selectedTender.empenho?.garantiaRegistrada && (
                          <span className="text-[11px] font-bold text-emerald-700">
                            ✓ Garantia já registrada no monitor financeiro
                          </span>
                        )}
                      </div>

                      {hasEmpenhoWarranty && (
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end pt-1">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Fornecedor / Fabricante
                            </label>
                            <input
                              type="text"
                              value={empWarFornecedor}
                              onChange={(e) => setEmpWarFornecedor(e.target.value)}
                              placeholder="Nome do fornecedor"
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Prazo
                            </label>
                            <div className="flex gap-1">
                              <input
                                type="number"
                                min="1"
                                value={empWarValor}
                                onChange={(e) =>
                                  setEmpWarValor(Math.max(1, Number(e.target.value) || 1))
                                }
                                className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold tabular-nums"
                              />
                              <select
                                value={empWarUnidade}
                                onChange={(e) =>
                                  setEmpWarUnidade(e.target.value as WarrantyUnit)
                                }
                                className="flex-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                              >
                                <option value="Meses">Meses</option>
                                <option value="Dias">Dias</option>
                              </select>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Data de Início
                            </label>
                            <input
                              type="date"
                              value={empWarInicio}
                              onChange={(e) => setEmpWarInicio(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const end = computeWarrantyEndDate(
                                empWarInicio,
                                empWarValor,
                                empWarUnidade
                              );
                              onRegisterWarranty({
                                itemDescricao: selectedTender.objeto.slice(0, 120),
                                fornecedor: empWarFornecedor.trim() || "Fornecedor do Empenho",
                                numeroPregao: selectedTender.numeroPregao,
                                orgao: selectedTender.orgao,
                                numeroNf: selectedTender.empenho?.numero || "",
                                origemTipo: "empenho",
                                origemId: selectedTender.id,
                                dataInicio: empWarInicio,
                                prazoValor: empWarValor,
                                prazoUnidade: empWarUnidade,
                                dataFim: end,
                              });
                              onUpdateEmpenho(selectedTender.id, { garantiaRegistrada: true });
                              setHasEmpenhoWarranty(false);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold text-xs cursor-pointer"
                          >
                            Registrar Garantia
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ATENDIMENTO PELO ESTOQUE PRÓPRIO (BAIXA NA ENTREGA) */}
                  <div className="p-4 sm:p-5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Warehouse className="w-4 h-4 text-emerald-700" />
                        <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                          Atendimento pelo Estoque Próprio (Pronta Entrega & Baixa)
                        </span>
                      </div>
                      <span className="text-[11px] text-emerald-800 font-semibold">
                        Dê baixa direta no estoque quando entregar itens deste empenho ao órgão
                      </span>
                    </div>

                    <div className="space-y-2">
                      {selectedTender.itens.map((it) => {
                        const match = findStockMatch(it.descricao);
                        if (!match) {
                          return (
                            <div
                              key={it.id}
                              className="p-3 rounded-xl bg-white/80 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <span className="text-slate-700">
                                <strong>Item #{it.numero}:</strong> {it.qtd} {it.unidade} —{" "}
                                {it.descricao.slice(0, 75)}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                Sem item correspondente no Estoque (comprar do fornecedor)
                              </span>
                            </div>
                          );
                        }

                        const qtyToDeduct = Math.min(it.qtd, match.fisico);
                        return (
                          <div
                            key={it.id}
                            className="p-3 rounded-xl bg-white border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="font-bold text-slate-900">
                                Item #{it.numero} ({it.qtd} {it.unidade}) ↔ Estoque:{" "}
                                <span className="text-[#0062D6]">{match.item.sku}</span> ·{" "}
                                {match.item.nome}
                              </div>
                              <div className="text-[11px] text-slate-600 tabular-nums">
                                Saldo físico: <strong>{match.fisico}</strong> · Reservado p/ este
                                edital:{" "}
                                <strong className="text-indigo-700">
                                  {match.reservadoEsteEdital}
                                </strong>{" "}
                                · Disponível:{" "}
                                <strong className="text-emerald-700">{match.disponivel}</strong> ·
                                Custo médio:{" "}
                                <strong>{formatCurrency(match.item.custoMedioUnitario)}</strong>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {match.disponivel > 0 && match.reservadoEsteEdital < it.qtd && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onReserveStockForTender(
                                      match.item.id,
                                      selectedTender.id,
                                      Math.min(it.qtd - match.reservadoEsteEdital, match.disponivel)
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold text-[11px] cursor-pointer"
                                >
                                  <BookmarkCheck className="w-3.5 h-3.5 text-[#00D4AA]" /> Reservar
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={qtyToDeduct <= 0}
                                onClick={() =>
                                  onDeductStockForEmpenho(match.item.id, selectedTender, qtyToDeduct)
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-bold text-[11px] cursor-pointer"
                              >
                                <ArrowDownCircle className="w-3.5 h-3.5" /> Dar Baixa na Entrega (-
                                {qtyToDeduct})
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Resumo de Pedido de Compra para Enviar ao Fornecedor
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const txt =
                            `PEDIDO DE COMPRA - ${company.razaoSocial}\nRef. Licitação: ${selectedTender.numeroPregao} (${selectedTender.orgao})\n` +
                            selectedTender.itens
                              .map(
                                (it) =>
                                  `• Item ${it.numero}: ${it.qtd} ${it.unidade} - ${it.descricao} (Marca: ${
                                    it.marcaModelo || "Conforme cotado"
                                  })`
                              )
                              .join("\n");
                          navigator.clipboard?.writeText(txt);
                          onNotifyToast("Resumo do pedido copiado para enviar ao fornecedor!");
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copiar Pedido ao Fornecedor
                      </button>
                    </div>
                    <p className="text-xs text-slate-600">
                      Confira se a quantidade, marca e valor unitário da Nota de Empenho batem 100%
                      com a proposta antes de faturar.
                    </p>
                  </div>
                </div>
              );
            })()}

          {/* SUB-ABA: RISCOS */}
          {analysisSubTab === "riscos" && (
            <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
                <strong className="block text-[#041128] uppercase mb-1">
                  Qualificação Técnica
                </strong>
                <p className="text-slate-700">{selectedTender.riscos?.qualificacaoTecnica}</p>
              </div>
              <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200">
                <strong className="block text-indigo-950 uppercase mb-1">Amostras & Marcas</strong>
                <p className="text-slate-700">{selectedTender.riscos?.amostras}</p>
              </div>
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <strong className="block text-emerald-900 uppercase mb-1">Entrega & Garantia</strong>
                <p className="text-slate-700">{selectedTender.riscos?.entregaGarantia}</p>
              </div>
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                <strong className="block text-amber-950 uppercase mb-1">Alertas Críticos</strong>
                <p className="text-slate-800 font-semibold">
                  {selectedTender.riscos?.alertasCriticos}
                </p>
              </div>
            </div>
          )}

          {/* SUB-ABA: PEÇAS & RECURSOS (ESCLARECIMENTO, IMPUGNAÇÃO, RECURSO, CONTRARRAZÕES) */}
          {analysisSubTab === "pecas-recursos" && (
            <div className="p-4 sm:p-6 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "esclarecimento", label: "Pedido de Esclarecimento" },
                      { id: "impugnacao", label: "Impugnação ao Edital" },
                      { id: "recurso", label: "Razões de Recurso" },
                      { id: "contrarrazoes", label: "Contrarrazões" },
                    ] as Array<{ id: LegalDocType; label: string }>
                  ).map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => setPieceType(pt.id)}
                      className={`px-3.5 py-2 rounded-xl font-bold transition cursor-pointer ${
                        pieceType === pt.id
                          ? "bg-[#041128] text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {pt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(pieceText);
                      onNotifyToast("Peça jurídica copiada para a área de transferência!");
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copiar Texto
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Imprimir / Salvar PDF
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={pieceMotivo}
                onChange={(e) => setPieceMotivo(e.target.value)}
                placeholder="Descreva o ponto do edital, exigência técnica, desclassificação ou argumento principal..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs"
              />

              <div id="printable-area" className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-[#041128] uppercase">{company.razaoSocial}</strong>
                    <span className="text-slate-500 ml-2">CNPJ: {company.cnpj || "-"}</span>
                  </div>
                  <span className="font-bold text-[#005FCC]">
                    {selectedTender.numeroPregao} · {selectedTender.orgao}
                  </span>
                </div>
                <textarea
                  rows={14}
                  value={pieceText}
                  onChange={(e) => setPieceText(e.target.value)}
                  className="w-full p-4 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none print:hidden"
                />
                <pre className="hidden print:block p-6 font-serif text-xs leading-relaxed text-slate-900 whitespace-pre-wrap">
                  {pieceText}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL CONFIRMAÇÃO DE EXCLUSÃO DE LICITAÇÃO */}
      {pendingDeleteTender && onDeleteTender && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteTender(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="bg-rose-950 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-300" />
                <h3 className="text-sm font-bold">Confirmar Exclusão de Licitação</h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteTender(null)}
                className="p-1 rounded-lg text-rose-200 hover:text-white cursor-pointer"
              >
                ×
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 font-semibold leading-relaxed">
                Tem certeza que deseja excluir este registro?
              </p>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <strong className="text-slate-900 block">{pendingDeleteTender.numeroPregao}</strong>
                <span className="text-slate-500">
                  {pendingDeleteTender.orgao} · {pendingDeleteTender.portal}
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingDeleteTender(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteTender(pendingDeleteTender.id);
                    setPendingDeleteTender(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Excluir Definitivamente
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
