import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { formatCurrency } from "../data/seed";
import {
  buildMatchedRowsAsync,
  inferColumnMapping,
  loadSupplierColumnMapping,
  parsePriceSpreadsheetFile,
  saveSupplierColumnMapping,
  type MatchedSpreadsheetRow,
  type ParsedSpreadsheet,
} from "../lib/spreadsheetImport";
import type { Supplier, SupplierColumnMapping, Tender } from "../types";

export interface ConfirmedSpreadsheetImportPayload {
  supplier: Supplier;
  fileName: string;
  catalogEntries: Array<{
    nome: string;
    sku?: string;
    unidade: string;
    preco: number;
    prazoEntrega?: string;
  }>;
  tenderMatches: Array<{
    itemId: string;
    preco: number;
    prazoEntrega?: string;
    descricaoPlanilha: string;
  }>;
}

interface SpreadsheetImportModalProps {
  suppliers: Supplier[];
  tender?: Tender | null;
  initialSupplierId?: string;
  onClose: () => void;
  onConfirmImport: (payload: ConfirmedSpreadsheetImportPayload) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const ROWS_PER_PAGE = 80;

export function SpreadsheetImportModal({
  suppliers,
  tender,
  initialSupplierId,
  onClose,
  onConfirmImport,
  onNotifyToast,
}: SpreadsheetImportModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(
    () => initialSupplierId || suppliers[0]?.id || ""
  );
  const [parsed, setParsed] = useState<ParsedSpreadsheet | null>(null);
  const [parseError, setParseError] = useState<string>("");
  const [isParsing, setIsParsing] = useState(false);

  const [mapping, setMapping] = useState<SupplierColumnMapping>({});
  const [rememberedMappingNote, setRememberedMappingNote] = useState(false);

  const [isMatching, setIsMatching] = useState(false);
  const [matchedRows, setMatchedRows] = useState<MatchedSpreadsheetRow[]>([]);
  const [skippedCounts, setSkippedCounts] = useState({ invalidPrice: 0, emptyDesc: 0 });
  const [matchSearch, setMatchSearch] = useState("");
  const [onlyMatchedFilter, setOnlyMatchedFilter] = useState(false);
  const [page, setPage] = useState(1);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) || null,
    [suppliers, selectedSupplierId]
  );

  // Restore saved mapping when supplier or parsed headers change
  useEffect(() => {
    if (!parsed) return;
    const saved = loadSupplierColumnMapping(selectedSupplierId);
    const inferred = inferColumnMapping(parsed.headers);
    const headerSet = new Set(parsed.headers);

    if (saved) {
      const validSaved: SupplierColumnMapping = {
        descricao: saved.descricao && headerSet.has(saved.descricao) ? saved.descricao : inferred.descricao,
        sku: saved.sku && headerSet.has(saved.sku) ? saved.sku : inferred.sku,
        unidade: saved.unidade && headerSet.has(saved.unidade) ? saved.unidade : inferred.unidade,
        preco: saved.preco && headerSet.has(saved.preco) ? saved.preco : inferred.preco,
        prazo: saved.prazo && headerSet.has(saved.prazo) ? saved.prazo : inferred.prazo,
      };
      setMapping(validSaved);
      setRememberedMappingNote(
        Boolean(
          (saved.descricao && headerSet.has(saved.descricao)) ||
            (saved.preco && headerSet.has(saved.preco))
        )
      );
    } else {
      setMapping(inferred);
      setRememberedMappingNote(false);
    }
  }, [selectedSupplierId, parsed]);

  const handleFileChange = async (file: File | undefined | null) => {
    if (!file) return;
    setParseError("");
    setIsParsing(true);
    try {
      const result = await parsePriceSpreadsheetFile(file);
      setParsed(result);
      setStep(2);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Não foi possível processar a planilha selecionada.";
      setParseError(msg);
      onNotifyToast(msg, "error");
    } finally {
      setIsParsing(false);
    }
  };

  const handleRunMatching = async () => {
    if (!parsed) return;
    if (!selectedSupplier) {
      onNotifyToast("Selecione o fornecedor correspondente a esta planilha.", "error");
      return;
    }
    if (!mapping.descricao || !mapping.preco) {
      onNotifyToast("Mapeie as colunas de Descrição e Preço para continuar.", "error");
      return;
    }

    setIsMatching(true);
    setParseError("");
    try {
      saveSupplierColumnMapping(selectedSupplier.id, mapping);
      const { matchedRows: rows, invalidPriceCount, emptyDescCount } = await buildMatchedRowsAsync(
        parsed,
        mapping,
        tender?.itens || []
      );

      if (rows.length === 0) {
        setParseError(
          `Nenhuma linha válida com descrição e preço positivo foi encontrada (${invalidPriceCount} preços inválidos, ${emptyDescCount} descrições vazias). Revise o mapeamento das colunas.`
        );
        return;
      }

      // If opened without a tender (from Fornecedores view), default all valid catalog rows as confirmed so user can review/uncheck before applying
      const prepared = tender
        ? rows
        : rows.map((r) => ({ ...r, confirmed: true }));

      setMatchedRows(prepared);
      setSkippedCounts({ invalidPrice: invalidPriceCount, emptyDesc: emptyDescCount });
      setPage(1);
      setStep(3);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erro ao processar correspondência das linhas.";
      setParseError(msg);
      onNotifyToast(msg, "error");
    } finally {
      setIsMatching(false);
    }
  };

  const filteredMatchedRows = useMemo(() => {
    const term = matchSearch.trim().toLowerCase();
    return matchedRows.filter((row) => {
      if (onlyMatchedFilter && !row.matchedItemId) return false;
      if (!term) return true;
      return (
        row.descricao.toLowerCase().includes(term) ||
        row.sku.toLowerCase().includes(term)
      );
    });
  }, [matchedRows, matchSearch, onlyMatchedFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredMatchedRows.length / ROWS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const visibleRows = filteredMatchedRows.slice(
    (safePage - 1) * ROWS_PER_PAGE,
    safePage * ROWS_PER_PAGE
  );

  const confirmedCount = useMemo(
    () => matchedRows.filter((r) => r.confirmed).length,
    [matchedRows]
  );
  const confirmedWithItemCount = useMemo(
    () => matchedRows.filter((r) => r.confirmed && r.matchedItemId).length,
    [matchedRows]
  );

  const toggleConfirmRow = (rowIndex: number) => {
    setMatchedRows((prev) =>
      prev.map((r) => (r.rowIndex === rowIndex ? { ...r, confirmed: !r.confirmed } : r))
    );
  };

  const changeMatchedItem = (rowIndex: number, newItemId: string) => {
    setMatchedRows((prev) =>
      prev.map((r) =>
        r.rowIndex === rowIndex
          ? {
              ...r,
              matchedItemId: newItemId,
              confirmed: Boolean(newItemId) ? true : r.confirmed,
              confidence: newItemId ? Math.max(r.confidence, 100) : 0,
            }
          : r
      )
    );
  };

  const handleBulkConfirm = (value: boolean) => {
    const visibleSet = new Set(filteredMatchedRows.map((r) => r.rowIndex));
    setMatchedRows((prev) =>
      prev.map((r) => (visibleSet.has(r.rowIndex) ? { ...r, confirmed: value } : r))
    );
  };

  const handleApplyConfirmed = () => {
    try {
      if (!selectedSupplier || !parsed) return;
      const confirmed = matchedRows.filter((r) => r.confirmed);
      if (confirmed.length === 0) {
        onNotifyToast("Marque ao menos 1 linha confirmada antes de aplicar.", "error");
        return;
      }

      const catalogEntries = confirmed.map((r) => ({
        nome: r.descricao,
        sku: r.sku || undefined,
        unidade: r.unidade || "UN",
        preco: r.preco,
        prazoEntrega: r.prazo || selectedSupplier.prazoEntrega || undefined,
      }));

      // If multiple rows match the same tender item, keep the lowest confirmed price for cost fill
      const bestByItem = new Map<
        string,
        { itemId: string; preco: number; prazoEntrega?: string; descricaoPlanilha: string }
      >();
      for (const r of confirmed) {
        if (!r.matchedItemId) continue;
        const current = bestByItem.get(r.matchedItemId);
        if (!current || r.preco < current.preco) {
          bestByItem.set(r.matchedItemId, {
            itemId: r.matchedItemId,
            preco: r.preco,
            prazoEntrega: r.prazo || undefined,
            descricaoPlanilha: r.descricao,
          });
        }
      }

      onConfirmImport({
        supplier: selectedSupplier,
        fileName: parsed.fileName,
        catalogEntries,
        tenderMatches: Array.from(bestByItem.values()),
      });
      onClose();
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao aplicar planilha confirmada.",
        "error"
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* HEADER */}
        <div className="px-5 py-4 bg-[#041128] text-white flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              <h2 className="text-base font-extrabold">
                Importar Planilha de Preços (.xlsx / .csv)
              </h2>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Leitura local no navegador até 5.000 linhas • Nada é aplicado sem sua confirmação.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* STEPPER */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-3 text-xs font-bold">
          <span className={step === 1 ? "text-[#0077FF]" : "text-emerald-700"}>
            1. Fornecedor & Arquivo
          </span>
          <span className="text-slate-300">/</span>
          <span className={step === 2 ? "text-[#0077FF]" : step > 2 ? "text-emerald-700" : "text-slate-400"}>
            2. Mapeamento Assistido (10 linhas)
          </span>
          <span className="text-slate-300">/</span>
          <span className={step === 3 ? "text-[#0077FF]" : "text-slate-400"}>
            3. Conferência & Confirmação
          </span>
        </div>

        {/* BODY */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {parseError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {/* STEP 1 */}
          {step === 1 && (
            <div className="max-w-xl mx-auto space-y-4 py-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Fornecedor da Tabela de Preços
                </label>
                {suppliers.length === 0 ? (
                  <p className="text-xs text-rose-700 bg-rose-50 p-3 rounded-xl border border-rose-200">
                    Cadastre pelo menos 1 fornecedor antes de importar uma planilha de preços.
                  </p>
                ) : (
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nomeFantasia || s.razaoSocial} ({s.categoria || "Geral"})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <label className="block rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#0077FF] bg-slate-50/70 p-8 text-center cursor-pointer transition">
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  disabled={isParsing || suppliers.length === 0}
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                  className="hidden"
                />
                {isParsing ? (
                  <div className="flex flex-col items-center gap-2 text-slate-600">
                    <Loader2 className="w-8 h-8 animate-spin text-[#0077FF]" />
                    <p className="text-sm font-bold">Lendo planilha localmente...</p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <Upload className="w-8 h-8 text-[#0077FF]" />
                    <p className="text-sm font-bold text-slate-900">
                      Clique para selecionar arquivo .xlsx ou .csv
                    </p>
                    <p className="text-xs text-slate-500">
                      Suporta até 5.000 linhas com processamento direto no navegador.
                    </p>
                  </div>
                )}
              </label>
            </div>
          )}

          {/* STEP 2: MAPPING & 10 ROW PREVIEW */}
          {step === 2 && parsed && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                <div>
                  <span className="font-bold text-slate-900">{parsed.fileName}</span> • Aba{" "}
                  <strong>{parsed.sheetName}</strong> •{" "}
                  <strong>{parsed.totalRows.toLocaleString("pt-BR")}</strong> linhas detectadas
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nomeFantasia || s.razaoSocial}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold cursor-pointer"
                  >
                    Trocar arquivo
                  </button>
                </div>
              </div>

              {rememberedMappingNote && (
                <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold">
                  Mapeamento de colunas restaurado automaticamente a partir da última importação
                  deste fornecedor.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {(
                  [
                    { key: "descricao", label: "Descrição *" },
                    { key: "preco", label: "Preço Unitário *" },
                    { key: "sku", label: "Código / SKU" },
                    { key: "unidade", label: "Unidade" },
                    { key: "prazo", label: "Prazo de Entrega" },
                  ] as const
                ).map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {field.label}
                    </label>
                    <select
                      value={mapping[field.key] || ""}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: e.target.value || undefined,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                    >
                      <option value="">-- Não mapear --</option>
                      {parsed.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* PREVIEW 10 FIRST ROWS */}
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-slate-700">
                  Pré-visualização das 10 primeiras linhas da planilha:
                </p>
                <div className="rounded-xl border border-slate-200 overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="p-2 font-bold">#</th>
                        {parsed.headers.map((h) => (
                          <th key={h} className="p-2 font-bold whitespace-nowrap">
                            {h}
                            {mapping.descricao === h && (
                              <span className="ml-1 text-[#0077FF]">(Desc)</span>
                            )}
                            {mapping.preco === h && (
                              <span className="ml-1 text-emerald-700">(Preço)</span>
                            )}
                            {mapping.sku === h && (
                              <span className="ml-1 text-amber-700">(SKU)</span>
                            )}
                            {mapping.unidade === h && (
                              <span className="ml-1 text-indigo-700">(Unid)</span>
                            )}
                            {mapping.prazo === h && (
                              <span className="ml-1 text-slate-600">(Prazo)</span>
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {parsed.rows.slice(0, 10).map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="p-2 text-slate-400 font-mono">{idx + 2}</td>
                          {parsed.headers.map((h) => (
                            <td key={h} className="p-2 max-w-[220px] truncate">
                              {r[h]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleRunMatching}
                  disabled={isMatching || !mapping.descricao || !mapping.preco}
                  className="px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold hover:bg-[#0062D1] disabled:opacity-50 cursor-pointer flex items-center gap-2"
                >
                  {isMatching ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Analisando linhas...
                    </>
                  ) : (
                    <>Avançar para Conferência</>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: MATCHING CONFIRMATION TABLE */}
          {step === 3 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-900">
                    {matchedRows.length.toLocaleString("pt-BR")} linhas válidas prontas para
                    conferência
                    {tender
                      ? ` • ${confirmedWithItemCount} casamentos confirmados para itens da licitação`
                      : ""}
                  </p>
                  {(skippedCounts.invalidPrice > 0 || skippedCounts.emptyDesc > 0) && (
                    <p className="text-[11px] text-amber-800">
                      Ignoradas: {skippedCounts.invalidPrice} com preço inválido/zerado e{" "}
                      {skippedCounts.emptyDesc} sem descrição.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={matchSearch}
                    onChange={(e) => {
                      setMatchSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Filtrar descrição ou SKU..."
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs w-48"
                  />
                  {tender && (
                    <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyMatchedFilter}
                        onChange={(e) => {
                          setOnlyMatchedFilter(e.target.checked);
                          setPage(1);
                        }}
                      />
                      Só casadas
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => handleBulkConfirm(true)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-bold cursor-pointer"
                  >
                    Marcar filtradas
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkConfirm(false)}
                    className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-800 font-bold cursor-pointer"
                  >
                    Desmarcar
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="p-2.5 font-bold">Confirmar</th>
                      <th className="p-2.5 font-bold">Descrição na Planilha</th>
                      <th className="p-2.5 font-bold">SKU / Unid</th>
                      <th className="p-2.5 font-bold">Preço</th>
                      <th className="p-2.5 font-bold">Prazo</th>
                      {tender && (
                        <>
                          <th className="p-2.5 font-bold">Item da Licitação Correspondente</th>
                          <th className="p-2.5 font-bold">Confiança</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {visibleRows.map((row) => (
                      <tr
                        key={row.rowIndex}
                        className={row.confirmed ? "bg-emerald-50/40" : "hover:bg-slate-50"}
                      >
                        <td className="p-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={row.confirmed}
                            onChange={() => toggleConfirmRow(row.rowIndex)}
                            className="rounded border-slate-300 text-[#0077FF]"
                          />
                        </td>
                        <td className="p-2.5 max-w-xs">
                          <p className="font-semibold text-slate-900 line-clamp-2">
                            {row.descricao}
                          </p>
                          <span className="text-[10px] text-slate-400">Linha {row.rowIndex}</span>
                        </td>
                        <td className="p-2.5 whitespace-nowrap text-slate-600">
                          {row.sku ? `${row.sku} • ` : ""}
                          {row.unidade}
                        </td>
                        <td className="p-2.5 font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatCurrency(row.preco)}
                        </td>
                        <td className="p-2.5 whitespace-nowrap text-slate-600">
                          {row.prazo || "-"}
                        </td>
                        {tender && (
                          <>
                            <td className="p-2.5 min-w-[240px]">
                              <select
                                value={row.matchedItemId}
                                onChange={(e) => changeMatchedItem(row.rowIndex, e.target.value)}
                                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs"
                              >
                                <option value="">-- Apenas salvar no catálogo --</option>
                                {tender.itens.map((it) => (
                                  <option key={it.id} value={it.id}>
                                    #{it.numero} — {it.descricao.slice(0, 60)} ({it.unidade})
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="p-2.5 whitespace-nowrap">
                              {row.matchedItemId ? (
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                    row.confidence >= 75
                                      ? "bg-emerald-100 text-emerald-900"
                                      : row.confidence >= 50
                                        ? "bg-amber-100 text-amber-900"
                                        : "bg-slate-200 text-slate-700"
                                  }`}
                                >
                                  {row.confidence}%
                                </span>
                              ) : (
                                <span className="text-slate-400 text-[11px]">Sem match</span>
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                  <span>
                    Página {safePage} de {totalPages} ({filteredMatchedRows.length} linhas)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40 cursor-pointer"
                    >
                      Anterior
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40 cursor-pointer"
                    >
                      Próxima
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Voltar ao Mapeamento
                </button>
                <button
                  type="button"
                  onClick={handleApplyConfirmed}
                  disabled={confirmedCount === 0}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Confirmar e Aplicar ({confirmedCount} linhas)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
