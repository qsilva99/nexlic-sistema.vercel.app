import { useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  Edit3,
  History,
  Loader2,
  Lock,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { ROLE_LABELS, formatCurrency } from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import { printElementById } from "../lib/printArea";
import {
  PRICE_SOURCE_BADGE_CLASS,
  PRICE_SOURCE_LABELS,
  computeStatsForRecords,
  createAuditEntry,
  exportPriceBankToExcel,
  normalizePriceText,
  type PriceBankDataset,
} from "../lib/priceBank";
import type {
  ImportLocalPriceBankResult,
  PriceBankCloudStatus,
} from "../services/priceBankSync";
import type {
  ActiveRole,
  PriceBankProduct,
  PriceBankRecord,
  PriceBankState,
  PriceSourceType,
} from "../types";

const ALL_SOURCES: PriceSourceType[] = [
  "cotado",
  "estimado",
  "homologado",
  "comprado",
  "contratado",
];

interface PriceBankLookupModalProps {
  dataset: PriceBankDataset;
  activeRole: ActiveRole;
  initialSearchTerm?: string;
  title?: string;
  onSelectPrice?: (rec: PriceBankRecord) => void;
  onClose: () => void;
}

export function PriceBankLookupModal({
  dataset,
  activeRole,
  initialSearchTerm = "",
  title = "Consultar Banco de Preços Inteligente",
  onSelectPrice,
  onClose,
}: PriceBankLookupModalProps) {
  const isTecnico = activeRole === "tecnico";
  const visibleSources = useMemo(
    () => ALL_SOURCES.filter((s) => !(isTecnico && s === "comprado")),
    [isTecnico]
  );

  const [query, setQuery] = useState(initialSearchTerm);
  const [sourceFilter, setSourceFilter] = useState<"TODOS" | PriceSourceType>("TODOS");

  const productValidationMap = useMemo(() => {
    const map = new Map<string, PriceBankProduct>();
    for (const p of dataset.products) map.set(p.id, p);
    return map;
  }, [dataset.products]);

  const filteredRecords = useMemo(() => {
    const qNorm = normalizePriceText(query);
    const tokens = qNorm.split(" ").filter((t) => t.length >= 2);
    return dataset.records.filter((r) => {
      if (isTecnico && r.sourceType === "comprado") return false;
      if (sourceFilter !== "TODOS" && r.sourceType !== sourceFilter) return false;
      if (tokens.length > 0) {
        const hay = normalizePriceText(
          `${r.productName} ${r.fornecedorOuOrgao} ${r.origemReferencia} ${r.uf}`
        );
        const hits = tokens.filter((tk) => hay.includes(tk)).length;
        if (hits === 0) return false;
      }
      return true;
    });
  }, [dataset.records, isTecnico, sourceFilter, query]);

  const stats = useMemo(
    () => computeStatsForRecords(filteredRecords, dataset.products),
    [filteredRecords, dataset.products]
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 bg-[#041128] text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold flex items-center gap-2 truncate">
              <Database className="w-4 h-4 text-[#00D4AA] shrink-0" />
              {title}
            </h3>
            <p className="text-[11px] text-slate-300">
              Fontes estritamente segregadas (Cotado, Estimado, Homologado,
              {!isTecnico ? " Comprado," : ""} Contratado) · Perfil {ROLE_LABELS[activeRole].title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2 text-xs">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por produto, fornecedor, órgão ou referência..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSourceFilter("TODOS")}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                  sourceFilter === "TODOS"
                    ? "bg-[#041128] border-[#041128] text-white"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                Todos
              </button>
              {visibleSources.map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(src)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer capitalize ${
                    sourceFilter === src
                      ? "bg-[#0077FF] border-[#0077FF] text-white"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {src}
                </button>
              ))}
            </div>
          </div>

          {isTecnico && (
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              Registros de custo de compra (NFs / Estoque Comprado) são ocultados para o perfil Técnico.
            </div>
          )}

          {/* Estatísticas do Recorte */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold text-slate-500 uppercase">Registros</span>
              <p className="text-base font-extrabold text-slate-900 tabular-nums">{stats.totalRecords}</p>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <span className="text-[10px] font-bold text-emerald-700 uppercase">Mínimo</span>
              <p className="text-base font-extrabold text-emerald-800 tabular-nums">
                {formatCurrency(stats.min)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
              <span className="text-[10px] font-bold text-[#005FCC] uppercase">Mediana</span>
              <p className="text-base font-extrabold text-[#041128] tabular-nums">
                {formatCurrency(stats.median)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold text-slate-500 uppercase">Média</span>
              <p className="text-base font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(stats.mean)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold text-slate-500 uppercase">Máximo / Var.</span>
              <p className="text-sm font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(stats.max)}{" "}
                <span className="text-[10px] font-semibold text-slate-500">
                  ({stats.variationPerc.toFixed(1)}%)
                </span>
              </p>
            </div>
          </div>

          {filteredRecords.length === 0 ? (
            <p className="text-xs text-slate-500 p-8 text-center">
              Nenhum registro encontrado no Banco de Preços para os filtros aplicados.
            </p>
          ) : (
            <div className="rounded-xl border border-slate-200 overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-slate-700 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="p-2.5 font-bold">Produto</th>
                    <th className="p-2.5 font-bold">Origem</th>
                    <th className="p-2.5 font-bold">Fornecedor / Órgão</th>
                    <th className="p-2.5 font-bold">Data / UF</th>
                    <th className="p-2.5 font-bold text-right">Preço Unit.</th>
                    {onSelectPrice && <th className="p-2.5 font-bold text-right">Ação</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredRecords.slice(0, 60).map((rec) => {
                    const prod = productValidationMap.get(rec.productId);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50">
                        <td className="p-2.5 max-w-[240px]">
                          <p className="font-bold text-slate-900 line-clamp-2">{rec.productName}</p>
                          <p className="text-[10px] text-slate-500 truncate">{rec.origemReferencia}</p>
                          {prod?.needsHumanValidation && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                              Validar equivalência
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                              PRICE_SOURCE_BADGE_CLASS[rec.sourceType]
                            }`}
                          >
                            {PRICE_SOURCE_LABELS[rec.sourceType].split(" ")[0]}
                          </span>
                        </td>
                        <td className="p-2.5 max-w-[180px] truncate font-medium text-slate-700">
                          {rec.fornecedorOuOrgao}
                        </td>
                        <td className="p-2.5 whitespace-nowrap text-slate-600 tabular-nums">
                          {rec.dataColeta} · {rec.uf}
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap tabular-nums">
                          <span className="font-extrabold text-slate-900">
                            {formatCurrency(rec.precoUnitario)}
                          </span>
                          <span className="text-[10px] text-slate-500"> /{rec.unidade}</span>
                          {rec.isOutlier && (
                            <span
                              title={rec.outlierReason}
                              className="block text-[10px] font-bold text-rose-700"
                            >
                              Outlier IQR
                            </span>
                          )}
                        </td>
                        {onSelectPrice && (
                          <td className="p-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onSelectPrice(rec)}
                              className="px-2.5 py-1 rounded-lg bg-[#0077FF] text-white text-[11px] font-bold hover:bg-[#0062D6] cursor-pointer"
                            >
                              Usar
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface PriceBankViewProps {
  dataset: PriceBankDataset;
  state: PriceBankState;
  activeRole: ActiveRole;
  currentUserName: string;
  cloudStatus?: PriceBankCloudStatus;
  onImportLocalToCloud?: () => Promise<ImportLocalPriceBankResult>;
  onUpdateState: (next: PriceBankState) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function PriceBankView({
  dataset,
  state,
  activeRole,
  currentUserName,
  cloudStatus = "offline",
  onImportLocalToCloud,
  onUpdateState,
  onNotifyToast,
}: PriceBankViewProps) {
  const isTecnico = activeRole === "tecnico";
  const visibleSources = useMemo(
    () => ALL_SOURCES.filter((s) => !(isTecnico && s === "comprado")),
    [isTecnico]
  );

  const [selectedSource, setSelectedSource] = useState<"TODOS" | PriceSourceType>("TODOS");
  const [searchQuery, setSearchQuery] = useState("");
  const [ufFilter, setUfFilter] = useState("TODOS");
  const [partyFilter, setPartyFilter] = useState("");
  const [dateStart, setDateStart] = useState("");
  const [dateEnd, setDateEnd] = useState("");
  const [onlyOutliers, setOnlyOutliers] = useState(false);
  const [onlyPendingValidation, setOnlyPendingValidation] = useState(false);
  const [showAuditDrawer, setShowAuditDrawer] = useState(false);
  const [importingLocal, setImportingLocal] = useState(false);

  // Modal Adicionar / Editar registro manual
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [draftProductName, setDraftProductName] = useState("");
  const [draftSourceType, setDraftSourceType] = useState<PriceSourceType>("cotado");
  const [draftParty, setDraftParty] = useState("");
  const [draftPrice, setDraftPrice] = useState("");
  const [draftQty, setDraftQty] = useState("1");
  const [draftUnit, setDraftUnit] = useState("UN");
  const [draftDate, setDraftDate] = useState(() => todayLocalISO());
  const [draftUf, setDraftUf] = useState("SP");
  const [draftCity, setDraftCity] = useState("");
  const [draftRef, setDraftRef] = useState("");
  const [draftPayment, setDraftPayment] = useState("À vista / 30d");
  const [draftDeadline, setDraftDeadline] = useState("7 dias");
  const [draftFreight, setDraftFreight] = useState("0");
  const [draftObs, setDraftObs] = useState("");

  const availableUfs = useMemo(() => {
    const set = new Set<string>();
    for (const r of dataset.records) {
      if (r.uf) set.add(r.uf.toUpperCase());
    }
    return ["TODOS", ...[...set].sort()];
  }, [dataset.records]);

  const pendingProducts = useMemo(
    () => dataset.products.filter((p) => p.needsHumanValidation),
    [dataset.products]
  );
  const pendingProductIdSet = useMemo(
    () => new Set(pendingProducts.map((p) => p.id)),
    [pendingProducts]
  );

  const filteredRecords = useMemo(() => {
    const qNorm = normalizePriceText(searchQuery);
    const pNorm = normalizePriceText(partyFilter);
    return dataset.records.filter((r) => {
      if (isTecnico && r.sourceType === "comprado") return false;
      if (selectedSource !== "TODOS" && r.sourceType !== selectedSource) return false;
      if (ufFilter !== "TODOS" && (r.uf || "BR").toUpperCase() !== ufFilter) return false;
      if (dateStart && r.dataColeta < dateStart) return false;
      if (dateEnd && r.dataColeta > dateEnd) return false;
      if (onlyOutliers && !r.isOutlier) return false;
      if (onlyPendingValidation && !pendingProductIdSet.has(r.productId)) return false;
      if (pNorm && !normalizePriceText(r.fornecedorOuOrgao).includes(pNorm)) return false;
      if (qNorm) {
        const hay = normalizePriceText(
          `${r.productName} ${r.fornecedorOuOrgao} ${r.origemReferencia} ${r.observacao || ""}`
        );
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
  }, [
    dataset.records,
    isTecnico,
    selectedSource,
    ufFilter,
    dateStart,
    dateEnd,
    onlyOutliers,
    onlyPendingValidation,
    pendingProductIdSet,
    partyFilter,
    searchQuery,
  ]);

  const filteredStats = useMemo(
    () => computeStatsForRecords(filteredRecords, dataset.products),
    [filteredRecords, dataset.products]
  );

  const handleValidateProduct = (prod: PriceBankProduct, decision: "confirm" | "keep-separate") => {
    const already = new Set(state.validatedProductIds || []);
    already.add(prod.id);
    const detail =
      decision === "confirm"
        ? `Equivalência confirmada manualmente para "${prod.nome}" (${prod.unidade}).`
        : `Produto "${prod.nome}" mantido separado de itens semelhantes após revisão.`;
    const audit = createAuditEntry(currentUserName, activeRole, "validate", detail, {
      productId: prod.id,
    });
    onUpdateState({
      ...state,
      validatedProductIds: [...already],
      productOverrides: {
        ...state.productOverrides,
        [prod.id]: {
          ...state.productOverrides?.[prod.id],
          needsHumanValidation: false,
          validatedBy: currentUserName,
          validatedAt: new Date().toISOString(),
        },
      },
      auditTrail: [audit, ...(state.auditTrail || [])].slice(0, 150),
    });
    onNotifyToast(detail, "success");
  };

  const openAddModal = () => {
    setEditingRecordId(null);
    setDraftProductName("");
    setDraftSourceType("cotado");
    setDraftParty("");
    setDraftPrice("");
    setDraftQty("1");
    setDraftUnit("UN");
    setDraftDate(todayLocalISO());
    setDraftUf("SP");
    setDraftCity("");
    setDraftRef("Cadastro Manual Banco de Preços");
    setDraftPayment("30 dias");
    setDraftDeadline("7 dias");
    setDraftFreight("0");
    setDraftObs("");
    setModalOpen(true);
  };

  const openEditModal = (rec: PriceBankRecord) => {
    if (!rec.manualEntry) return;
    setEditingRecordId(rec.id);
    setDraftProductName(rec.productName);
    setDraftSourceType(rec.sourceType);
    setDraftParty(rec.fornecedorOuOrgao);
    setDraftPrice(String(rec.precoUnitario));
    setDraftQty(String(rec.quantidade));
    setDraftUnit(rec.unidade);
    setDraftDate(rec.dataColeta);
    setDraftUf(rec.uf);
    setDraftCity(rec.municipio);
    setDraftRef(rec.origemReferencia);
    setDraftPayment(rec.condicoesPagamento);
    setDraftDeadline(rec.prazoEntrega);
    setDraftFreight(String(rec.freteUnitario || 0));
    setDraftObs(rec.observacao || "");
    setModalOpen(true);
  };

  const handleSaveManualRecord = (e: FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(String(draftPrice).replace(",", "."));
    if (!draftProductName.trim() || !draftParty.trim() || !(numericPrice > 0)) {
      onNotifyToast("Informe produto, fornecedor/órgão e preço unitário válido.", "error");
      return;
    }
    if (isTecnico && draftSourceType === "comprado") {
      onNotifyToast("Perfil Técnico não pode registrar preços da fonte Comprado.", "error");
      return;
    }

    const nowIso = new Date().toISOString();
    const cleanRec: PriceBankRecord = {
      id: editingRecordId || `pb-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      productId: "",
      productName: draftProductName.trim(),
      sourceType: draftSourceType,
      fornecedorOuOrgao: draftParty.trim(),
      precoUnitario: numericPrice,
      quantidade: Math.max(1, Number(draftQty) || 1),
      unidade: draftUnit.trim().toUpperCase() || "UN",
      dataColeta: draftDate || todayLocalISO(),
      uf: draftUf.trim().toUpperCase().slice(0, 2) || "BR",
      municipio: draftCity.trim(),
      origemReferencia: draftRef.trim() || "Registro Manual",
      condicoesPagamento: draftPayment.trim() || "A combinar",
      prazoEntrega: draftDeadline.trim() || "A combinar",
      freteUnitario: Math.max(0, Number(String(draftFreight).replace(",", ".")) || 0),
      impostoPerc: 0,
      custosExtras: 0,
      status: "Validado Manualmente",
      observacao: draftObs.trim(),
      manualEntry: true,
      editedBy: currentUserName,
      editedAt: nowIso,
    };

    const nextCustom = editingRecordId
      ? (state.customRecords || []).map((c) => (c.id === editingRecordId ? cleanRec : c))
      : [cleanRec, ...(state.customRecords || [])];

    const audit = createAuditEntry(
      currentUserName,
      activeRole,
      editingRecordId ? "edit" : "create",
      `${editingRecordId ? "Editou" : "Adicionou"} ${PRICE_SOURCE_LABELS[draftSourceType]} para "${cleanRec.productName}" (R$ ${numericPrice.toFixed(2)})`,
      { recordId: cleanRec.id }
    );

    onUpdateState({
      ...state,
      customRecords: nextCustom,
      auditTrail: [audit, ...(state.auditTrail || [])].slice(0, 150),
    });
    setModalOpen(false);
    onNotifyToast(editingRecordId ? "Registro atualizado no Banco de Preços!" : "Preço adicionado ao Banco de Preços!", "success");
  };

  const handleDeleteManualRecord = (rec: PriceBankRecord) => {
    if (!rec.manualEntry) return;
    const nextCustom = (state.customRecords || []).filter((c) => c.id !== rec.id);
    const audit = createAuditEntry(
      currentUserName,
      activeRole,
      "delete",
      `Removeu registro manual "${rec.productName}" (${rec.fornecedorOuOrgao})`,
      { recordId: rec.id }
    );
    onUpdateState({
      ...state,
      customRecords: nextCustom,
      auditTrail: [audit, ...(state.auditTrail || [])].slice(0, 150),
    });
    onNotifyToast("Registro manual removido.", "info");
  };

  return (
    <div id="price-bank-printable" className="space-y-6">
      {/* CABEÇALHO & AÇÕES */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Database className="w-5 h-5 text-[#0077FF]" />
              Banco de Preços Inteligente (5 Fontes Estritamente Segregadas)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Consolida cotações, estimativas de editais, atas homologadas,{" "}
              {!isTecnico ? "compras de NFs/estoque " : ""}e contratos ativos com detecção de outliers (IQR).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onImportLocalToCloud && (
              <button
                type="button"
                disabled={importingLocal}
                onClick={async () => {
                  setImportingLocal(true);
                  try {
                    const res = await onImportLocalToCloud();
                    onNotifyToast(
                      `Importação concluída: ${res.importedRecords} novo(s), ${res.alreadySynced} já na nuvem${
                        res.skippedForRole > 0 ? `, ${res.skippedForRole} restrito(s) ao Financeiro/Admin` : ""
                      }.`,
                      "success"
                    );
                  } catch (err) {
                    onNotifyToast(
                      err instanceof Error
                        ? err.message
                        : "Não foi possível importar os dados locais para a nuvem.",
                      "error"
                    );
                  } finally {
                    setImportingLocal(false);
                  }
                }}
                className="px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 text-[#005FCC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                title="Enviar registros locais para as tabelas produtos e precos_observados no Supabase (sem duplicar)"
              >
                {importingLocal ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="w-3.5 h-3.5" />
                )}
                Importar dados locais para a nuvem
              </button>
            )}
            <button
              type="button"
              onClick={openAddModal}
              className="px-3.5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Adicionar Preço Manual
            </button>
            <button
              type="button"
              onClick={() => {
                exportPriceBankToExcel(filteredRecords, filteredStats, activeRole);
                onNotifyToast("Planilha Excel do Banco de Preços exportada!", "success");
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" /> Exportar Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => printElementById("price-bank-printable", "Banco de Preços Inteligente — NEXLIC")}
              className="px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#00D4AA]" /> Imprimir / PDF
            </button>
          </div>
        </div>

        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <Cloud
              className={`w-3.5 h-3.5 ${
                cloudStatus === "synced"
                  ? "text-emerald-600"
                  : cloudStatus === "error"
                    ? "text-rose-600"
                    : "text-amber-600"
              }`}
            />
            <strong>Persistência oficial:</strong>{" "}
            {cloudStatus === "synced"
              ? "Supabase (produtos, precos_observados e precos_alteracoes imutável) · localStorage apenas como cache offline."
              : cloudStatus === "fallback"
                ? "Modo compatibilidade (execute a migração 004 para ativar tabelas normalizadas) · cache offline ativo."
                : cloudStatus === "error"
                  ? "Erro na sincronização com o Supabase · operando com cache offline."
                  : "Offline / aguardando login Supabase · cache local ativo."}
          </span>
        </div>

        {isTecnico && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
            <Lock className="w-4 h-4 text-slate-500 shrink-0" />
            <span>
              <strong>Controle RBAC ativo:</strong> o perfil Técnico consulta preços cotados,
              estimados, homologados e contratados; valores de compra/custo NF (&quot;Comprado&quot;)
              permanecem restritos a Financeiro e Admin.
            </span>
          </div>
        )}

        {/* SEGREGAÇÃO POR FONTE */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          {visibleSources.map((src) => {
            const st = filteredStats.bySource[src];
            const active = selectedSource === src;
            return (
              <button
                key={src}
                type="button"
                onClick={() => setSelectedSource((cur) => (cur === src ? "TODOS" : src))}
                className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                  active
                    ? "border-[#0077FF] ring-2 ring-[#0077FF]/20 bg-blue-50/40"
                    : "border-slate-200 bg-slate-50/70 hover:bg-slate-100/70"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold ${PRICE_SOURCE_BADGE_CLASS[src]}`}
                  >
                    {PRICE_SOURCE_LABELS[src].split(" ")[0]}
                  </span>
                  <span className="font-extrabold text-slate-700 tabular-nums">{st.count}</span>
                </div>
                <p className="text-[11px] font-bold text-slate-900 mt-2 tabular-nums">
                  Mediana: {formatCurrency(st.median)}
                </p>
                <p className="text-[10px] text-slate-500 tabular-nums">
                  Min {formatCurrency(st.min)} · Máx {formatCurrency(st.max)}
                </p>
              </button>
            );
          })}
        </div>

        {/* FILTROS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs pt-2 border-t border-slate-100">
          <div>
            <label className="block font-bold text-slate-600 mb-1">Produto / Referência</label>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Nome, marca, código, edital..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Fornecedor / Órgão</label>
            <input
              type="text"
              value={partyFilter}
              onChange={(e) => setPartyFilter(e.target.value)}
              placeholder="Filtrar parte..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">UF</label>
            <select
              value={ufFilter}
              onChange={(e) => setUfFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
            >
              {availableUfs.map((u) => (
                <option key={u} value={u}>
                  {u === "TODOS" ? "Todas as UFs" : u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">De</label>
            <input
              type="date"
              value={dateStart}
              onChange={(e) => setDateStart(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Até</label>
            <input
              type="date"
              value={dateEnd}
              onChange={(e) => setDateEnd(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyOutliers}
                onChange={(e) => setOnlyOutliers(e.target.checked)}
                className="rounded border-slate-300 text-[#0077FF]"
              />
              Somente Outliers sinalizados ({filteredStats.outliersCount})
            </label>
            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyPendingValidation}
                onChange={(e) => setOnlyPendingValidation(e.target.checked)}
                className="rounded border-slate-300 text-[#0077FF]"
              />
              Pendentes de validação ({pendingProducts.length})
            </label>
          </div>
          <button
            type="button"
            onClick={() => setShowAuditDrawer((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold text-slate-700 cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#0077FF]" />
            Histórico de Alterações ({(state.auditTrail || []).length})
          </button>
        </div>
      </div>

      {/* FILA DE VALIDAÇÃO HUMANA DE EQUIVALÊNCIA */}
      {pendingProducts.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-3 print:hidden">
          <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
            Produtos Semelhantes Aguardando Validação Humana ({pendingProducts.length}) — nunca
            unificados automaticamente quando marca/modelo/unidade divergem:
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {pendingProducts.slice(0, 8).map((prod) => (
              <div
                key={prod.id}
                className="bg-white rounded-xl border border-amber-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">
                    {prod.nome} ({prod.unidade}
                    {prod.marca ? ` · Marca: ${prod.marca}` : ""}
                    {prod.modelo ? ` · Mod.: ${prod.modelo}` : ""})
                  </p>
                  <p className="text-[11px] text-amber-900">{prod.validationReason}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleValidateProduct(prod, "confirm")}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-bold cursor-pointer hover:bg-emerald-800"
                  >
                    Confirmar Equivalência
                  </button>
                  <button
                    type="button"
                    onClick={() => handleValidateProduct(prod, "keep-separate")}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-[11px] font-bold cursor-pointer hover:bg-slate-50"
                  >
                    Manter Separado
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ESTATÍSTICAS GERAIS + GRÁFICOS SVG */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase">Registros Filtrados</span>
          <p className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
            {filteredStats.totalRecords}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase">Mínimo</span>
          <p className="text-lg font-extrabold text-emerald-700 tabular-nums mt-0.5">
            {formatCurrency(filteredStats.min)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase">Mediana</span>
          <p className="text-lg font-extrabold text-[#0077FF] tabular-nums mt-0.5">
            {formatCurrency(filteredStats.median)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase">Média</span>
          <p className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
            {formatCurrency(filteredStats.mean)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase">Máximo</span>
          <p className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
            {formatCurrency(filteredStats.max)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase">Variação % / Outliers</span>
          <p className="text-sm font-extrabold text-slate-900 tabular-nums mt-1">
            {filteredStats.variationPerc.toFixed(1)}% ·{" "}
            <span className="text-rose-700">{filteredStats.outliersCount} outlier(s)</span>
          </p>
        </div>
      </div>

      {/* GRÁFICOS: EVOLUÇÃO TEMPORAL + DISTRIBUIÇÃO POR UF */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-[#0077FF]" />
            Evolução Mensal do Preço Médio (Recorte Atual)
          </h4>
          {filteredStats.timeSeries.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">Sem série temporal no recorte.</p>
          ) : (
            (() => {
              const pts = filteredStats.timeSeries.slice(-10);
              const maxV = Math.max(...pts.map((p) => p.avgPrice), 1);
              return (
                <div className="space-y-2">
                  <svg viewBox="0 0 420 130" className="w-full h-32">
                    {pts.map((pt, i) => {
                      const barW = Math.max(16, Math.floor(360 / pts.length) - 8);
                      const x = 20 + i * (380 / pts.length);
                      const h = Math.max(8, Math.round((pt.avgPrice / maxV) * 85));
                      const y = 100 - h;
                      return (
                        <g key={pt.date}>
                          <rect x={x} y={y} width={barW} height={h} rx="4" fill="#0077FF" />
                          <text
                            x={x + barW / 2}
                            y={118}
                            textAnchor="middle"
                            fontSize="9"
                            fill="#475569"
                          >
                            {pt.date.slice(2)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                  <div className="flex flex-wrap gap-2 text-[10px] text-slate-600">
                    {pts.map((pt) => (
                      <span key={`lbl-${pt.date}`} className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 tabular-nums">
                        {pt.date}: {formatCurrency(pt.avgPrice)} ({pt.count})
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h4 className="text-xs font-extrabold text-slate-900">
            Recorte Regional (UF), Fornecedores &amp; Órgãos
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
            <div className="space-y-1">
              <p className="font-bold text-slate-700 uppercase">Por UF</p>
              {filteredStats.byUf.slice(0, 5).map((row) => (
                <div key={row.label} className="flex justify-between gap-1 border-b border-slate-100 py-0.5">
                  <span className="font-semibold truncate">{row.label} ({row.count})</span>
                  <span className="tabular-nums font-bold">{formatCurrency(row.avgPrice)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <p className="font-bold text-slate-700 uppercase">Top Fornecedores</p>
              {filteredStats.bySupplier.length === 0 ? (
                <p className="text-slate-400">Sem registros</p>
              ) : (
                filteredStats.bySupplier.slice(0, 5).map((row) => (
                  <div key={row.label} className="flex justify-between gap-1 border-b border-slate-100 py-0.5">
                    <span className="truncate">{row.label}</span>
                    <span className="tabular-nums font-bold shrink-0">{formatCurrency(row.avgPrice)}</span>
                  </div>
                ))
              )}
            </div>
            <div className="space-y-1">
              <p className="font-bold text-slate-700 uppercase">Top Órgãos</p>
              {filteredStats.byOrgan.length === 0 ? (
                <p className="text-slate-400">Sem registros</p>
              ) : (
                filteredStats.byOrgan.slice(0, 5).map((row) => (
                  <div key={row.label} className="flex justify-between gap-1 border-b border-slate-100 py-0.5">
                    <span className="truncate">{row.label}</span>
                    <span className="tabular-nums font-bold shrink-0">{formatCurrency(row.avgPrice)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* AUDITORIA DE ALTERAÇÕES DO BANCO DE PREÇOS */}
      {showAuditDrawer && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 print:hidden">
          <h4 className="text-xs font-extrabold text-slate-900">
            Trilha de Auditoria (Inclusões, Edições e Validações)
          </h4>
          {(state.auditTrail || []).length === 0 ? (
            <p className="text-xs text-slate-400">Nenhuma alteração manual registrada ainda.</p>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1.5 text-xs">
              {(state.auditTrail || []).slice(0, 30).map((entry) => (
                <div
                  key={entry.id}
                  className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong className="uppercase text-[10px] text-[#005FCC] mr-1.5">
                        {entry.acao}
                      </strong>
                      {entry.detalhe}
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {entry.autor} ({ROLE_LABELS[entry.autorRole].title}) ·{" "}
                      {new Date(entry.timestamp).toLocaleString("pt-BR")}
                    </span>
                  </div>
                  {(entry.antes || entry.depois) && (
                    <div className="text-[10px] text-slate-500 flex flex-wrap gap-3">
                      {entry.antes && (
                        <span>
                          Antes:{" "}
                          {typeof entry.antes.precoUnitario === "number"
                            ? formatCurrency(entry.antes.precoUnitario)
                            : String(entry.antes.status || "registro")}
                        </span>
                      )}
                      {entry.depois && (
                        <span>
                          Depois:{" "}
                          {typeof entry.depois.precoUnitario === "number"
                            ? formatCurrency(entry.depois.precoUnitario)
                            : typeof entry.depois.importedRecords === "number"
                              ? `${entry.depois.importedRecords} importado(s)`
                              : String(entry.depois.status || "atualizado")}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TABELA COMPLETA DE REGISTROS */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
          <span className="font-extrabold text-slate-900">
            Registros Consolidados ({filteredRecords.length})
          </span>
          <span className="text-[11px] text-slate-500">
            Outliers são apenas sinalizados (IQR), nunca excluídos automaticamente.
          </span>
        </div>
        {filteredRecords.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            Nenhum preço encontrado para os filtros aplicados.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                <tr>
                  <th className="p-3 font-bold">Produto / Referência</th>
                  <th className="p-3 font-bold">Fonte</th>
                  <th className="p-3 font-bold">Fornecedor / Órgão</th>
                  <th className="p-3 font-bold">Coleta / Local</th>
                  <th className="p-3 font-bold">Condições</th>
                  <th className="p-3 font-bold text-right">Preço Unit.</th>
                  <th className="p-3 font-bold text-right print:hidden">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRecords.slice(0, 120).map((rec) => (
                  <tr
                    key={rec.id}
                    className={rec.isOutlier ? "bg-rose-50/40 hover:bg-rose-50/70" : "hover:bg-slate-50"}
                  >
                    <td className="p-3 align-top max-w-[240px]">
                      <p className="font-bold text-slate-900 line-clamp-2">{rec.productName}</p>
                      <p className="text-[11px] text-slate-500 truncate">{rec.origemReferencia}</p>
                      {rec.isOutlier && (
                        <span
                          title={rec.outlierReason}
                          className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-rose-100 text-rose-900 text-[10px] font-bold"
                        >
                          <AlertTriangle className="w-3 h-3" /> Outlier: {rec.outlierReason}
                        </span>
                      )}
                    </td>
                    <td className="p-3 align-top whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                          PRICE_SOURCE_BADGE_CLASS[rec.sourceType]
                        }`}
                      >
                        {PRICE_SOURCE_LABELS[rec.sourceType].split(" ")[0]}
                      </span>
                    </td>
                    <td className="p-3 align-top max-w-[190px]">
                      <p className="font-semibold text-slate-800 line-clamp-2">
                        {rec.fornecedorOuOrgao}
                      </p>
                      {rec.cnpjParte && (
                        <p className="text-[10px] text-slate-500 font-mono">{rec.cnpjParte}</p>
                      )}
                    </td>
                    <td className="p-3 align-top whitespace-nowrap text-slate-600 tabular-nums">
                      <p>{rec.dataColeta}</p>
                      <p className="text-[11px]">
                        {rec.municipio ? `${rec.municipio}/` : ""}
                        {rec.uf}
                      </p>
                    </td>
                    <td className="p-3 align-top text-[11px] text-slate-600 max-w-[170px]">
                      <p>{rec.condicoesPagamento}</p>
                      <p>Prazo: {rec.prazoEntrega}</p>
                      {rec.freteUnitario > 0 && (
                        <p className="tabular-nums">Frete: {formatCurrency(rec.freteUnitario)}</p>
                      )}
                    </td>
                    <td className="p-3 align-top text-right whitespace-nowrap tabular-nums">
                      <p className="font-extrabold text-slate-900">
                        {formatCurrency(rec.precoUnitario)}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {rec.quantidade} {rec.unidade}
                      </p>
                    </td>
                    <td className="p-3 align-top text-right whitespace-nowrap print:hidden">
                      {rec.manualEntry ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(rec)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                            title="Editar registro manual"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteManualRecord(rec)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                            title="Excluir registro manual"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                          <CheckCircle2 className="w-3 h-3" /> Auto
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL ADICIONAR / EDITAR REGISTRO MANUAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <form
            onSubmit={handleSaveManualRecord}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-[#041128] text-white flex items-center justify-between">
              <h4 className="text-sm font-extrabold">
                {editingRecordId ? "Editar Registro Manual" : "Adicionar Preço ao Banco"}
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs max-h-[75vh] overflow-y-auto">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Produto / Descrição *</label>
                <input
                  type="text"
                  required
                  value={draftProductName}
                  onChange={(e) => setDraftProductName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Fonte *</label>
                <select
                  value={draftSourceType}
                  onChange={(e) => setDraftSourceType(e.target.value as PriceSourceType)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  {visibleSources.map((s) => (
                    <option key={s} value={s}>
                      {PRICE_SOURCE_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Fornecedor / Órgão *</label>
                <input
                  type="text"
                  required
                  value={draftParty}
                  onChange={(e) => setDraftParty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Preço Unitário (R$) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={draftPrice}
                  onChange={(e) => setDraftPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Qtd</label>
                  <input
                    type="number"
                    min="1"
                    value={draftQty}
                    onChange={(e) => setDraftQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Unidade</label>
                  <input
                    type="text"
                    value={draftUnit}
                    onChange={(e) => setDraftUnit(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Data Coleta</label>
                <input
                  type="date"
                  value={draftDate}
                  onChange={(e) => setDraftDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">UF</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={draftUf}
                    onChange={(e) => setDraftUf(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 uppercase"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Município</label>
                  <input
                    type="text"
                    value={draftCity}
                    onChange={(e) => setDraftCity(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Origem / Referência</label>
                <input
                  type="text"
                  value={draftRef}
                  onChange={(e) => setDraftRef(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Frete Unitário (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={draftFreight}
                  onChange={(e) => setDraftFreight(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Cond. Pagamento</label>
                <input
                  type="text"
                  value={draftPayment}
                  onChange={(e) => setDraftPayment(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Prazo Entrega</label>
                <input
                  type="text"
                  value={draftDeadline}
                  onChange={(e) => setDraftDeadline(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Observações</label>
                <input
                  type="text"
                  value={draftObs}
                  onChange={(e) => setDraftObs(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar com Auditoria
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
