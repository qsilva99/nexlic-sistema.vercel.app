import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  BookmarkCheck,
  Building2,
  ExternalLink,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  X,
} from "lucide-react";
import { formatCurrency, formatShortDate, sanitizeHttpUrl } from "../data/seed";
import type { PriceBankDataset } from "../lib/priceBank";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import type {
  ImportLocalPriceBankResult,
  PriceBankCloudStatus,
} from "../services/priceBankSync";
import type {
  ActiveRole,
  PncpHomologatedRecord,
  PncpHomologatedSummary,
  PriceBankState,
  ReceitaCnpjData,
  SavedCompetitor,
  TenderItem,
} from "../types";
import { PriceBankLookupModal, PriceBankView } from "./PriceBankView";

export { PriceBankLookupModal };

export const SAVED_COMPETITORS_STORAGE_KEY = "nexlic_saved_competitors_v1";
const CLIENT_CACHE_KEY = "nexlic_pncp_homologated_cache_v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MEMORY_CACHE_TTL_MS = 5 * 60 * 1000;

const BRAZIL_UFS = [
  "TODOS",
  "AC",
  "AL",
  "AM",
  "AP",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MG",
  "MS",
  "MT",
  "PA",
  "PB",
  "PE",
  "PI",
  "PR",
  "RJ",
  "RN",
  "RO",
  "RR",
  "RS",
  "SC",
  "SE",
  "SP",
  "TO",
];

interface HomologatedApiResponse {
  source: string;
  consultedAt: string;
  cached?: boolean;
  page: number;
  pageSize: number;
  totalPages: number;
  totalRecords: number;
  records: PncpHomologatedRecord[];
  summary: PncpHomologatedSummary;
  error?: string;
}

const homologatedMemoryCache = new Map<
  string,
  { expiresAt: number; data: HomologatedApiResponse }
>();

function readMemoryPncpCache(key: string): HomologatedApiResponse | null {
  const hit = homologatedMemoryCache.get(key);
  if (!hit || hit.expiresAt <= Date.now()) {
    if (hit) homologatedMemoryCache.delete(key);
    return null;
  }
  return { ...hit.data, cached: true };
}

function writeMemoryPncpCache(key: string, data: HomologatedApiResponse): void {
  if (homologatedMemoryCache.size >= 30 && !homologatedMemoryCache.has(key)) {
    const oldestKey = homologatedMemoryCache.keys().next().value;
    if (oldestKey !== undefined) homologatedMemoryCache.delete(oldestKey);
  }
  homologatedMemoryCache.set(key, {
    expiresAt: Date.now() + MEMORY_CACHE_TTL_MS,
    data,
  });
}

function getDefaultDateRange12Months(): { start: string; end: string } {
  const end = todayLocalISO();
  return {
    start: addLocalDays(end, -365),
    end,
  };
}

export function loadSavedCompetitors(): SavedCompetitor[] {
  try {
    const raw = localStorage.getItem(SAVED_COMPETITORS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedCompetitor[]) : [];
  } catch {
    return [];
  }
}

export function persistSavedCompetitors(list: SavedCompetitor[]): void {
  try {
    localStorage.setItem(SAVED_COMPETITORS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

function readClientPncpCache(key: string): HomologatedApiResponse | null {
  try {
    const raw = localStorage.getItem(CLIENT_CACHE_KEY);
    if (!raw) return null;
    const store = JSON.parse(raw) as Record<
      string,
      { expiresAt: number; data: HomologatedApiResponse }
    >;
    const hit = store[key];
    if (!hit || hit.expiresAt <= Date.now()) return null;
    return { ...hit.data, cached: true };
  } catch {
    return null;
  }
}

function writeClientPncpCache(key: string, data: HomologatedApiResponse): void {
  try {
    const raw = localStorage.getItem(CLIENT_CACHE_KEY);
    const store = raw
      ? (JSON.parse(raw) as Record<string, { expiresAt: number; data: HomologatedApiResponse }>)
      : {};
    // Keep cache compact (max 15 recent queries)
    const keys = Object.keys(store);
    if (keys.length >= 15) {
      delete store[keys[0]];
    }
    store[key] = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data,
    };
    localStorage.setItem(CLIENT_CACHE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

async function fetchHomologatedFromApi(
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>,
  params: {
    keyword: string;
    uf: string;
    cidade: string;
    orgao: string;
    dataInicial: string;
    dataFinal: string;
    tipo: "todos" | "contratos" | "atas";
    pagina: number;
  }
): Promise<HomologatedApiResponse> {
  const qs = new URLSearchParams({
    keyword: params.keyword,
    uf: params.uf,
    cidade: params.cidade,
    orgao: params.orgao,
    dataInicial: params.dataInicial.replace(/-/g, ""),
    dataFinal: params.dataFinal.replace(/-/g, ""),
    tipo: params.tipo,
    pagina: String(params.pagina),
  });
  const cacheKey = qs.toString();
  const memCached = readMemoryPncpCache(cacheKey);
  if (memCached) return memCached;

  const cached = readClientPncpCache(cacheKey);
  if (cached) {
    writeMemoryPncpCache(cacheKey, cached);
    return cached;
  }

  const resp = await apiFetch(`/api/pncp/homologated-prices?${cacheKey}`);
  const data = await safeParseApiResponse<HomologatedApiResponse>(resp, {
    defaultError:
      "Não foi possível consultar o PNCP neste momento. Tente ajustar o período ou tentar novamente.",
  });
  writeMemoryPncpCache(cacheKey, data);
  writeClientPncpCache(cacheKey, data);
  return data;
}

interface HomologatedPricesPanelProps {
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onLookupCnpj?: (cnpj: string) => Promise<ReceitaCnpjData | null>;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
  activeRole?: ActiveRole;
  currentUserName?: string;
  priceBank?: PriceBankDataset;
  priceBankState?: PriceBankState;
  priceBankCloudStatus?: PriceBankCloudStatus;
  onImportLocalPriceBank?: () => Promise<ImportLocalPriceBankResult>;
  onUpdatePriceBankState?: (next: PriceBankState) => void;
}

export function HomologatedPricesPanel({
  apiFetch,
  onLookupCnpj,
  onNotifyToast,
  activeRole = "admin",
  currentUserName = "Usuário NEXLIC",
  priceBank,
  priceBankState,
  priceBankCloudStatus,
  onImportLocalPriceBank,
  onUpdatePriceBankState,
}: HomologatedPricesPanelProps) {
  const [panelTab, setPanelTab] = useState<"banco" | "pncp">(priceBank ? "banco" : "pncp");
  const defaults = useMemo(() => getDefaultDateRange12Months(), []);
  const [keyword, setKeyword] = useState("");
  const [uf, setUf] = useState("TODOS");
  const [cidade, setCidade] = useState("");
  const [orgao, setOrgao] = useState("");
  const [dataInicial, setDataInicial] = useState(defaults.start);
  const [dataFinal, setDataFinal] = useState(defaults.end);
  const [tipo, setTipo] = useState<"todos" | "contratos" | "atas">("todos");
  const [page, setPage] = useState(1);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [result, setResult] = useState<HomologatedApiResponse | null>(null);

  const [savedCompetitors, setSavedCompetitors] = useState<SavedCompetitor[]>(() =>
    loadSavedCompetitors()
  );
  const [savingCnpjKey, setSavingCnpjKey] = useState<string | null>(null);
  const [editingObsId, setEditingObsId] = useState<string | null>(null);
  const [obsDraft, setObsDraft] = useState("");

  const runSearch = async (targetPage = 1) => {
    setIsLoading(true);
    setErrorMsg("");
    setPage(targetPage);
    try {
      const payload = await fetchHomologatedFromApi(apiFetch, {
        keyword,
        uf,
        cidade,
        orgao,
        dataInicial,
        dataFinal,
        tipo,
        pagina: targetPage,
      });
      setResult(payload);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Falha ao consultar contratos e atas no PNCP.";
      setErrorMsg(msg);
      onNotifyToast(msg, "error");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveCompetitor = async (record: PncpHomologatedRecord) => {
    const cleanCnpj = String(record.cnpjVencedor || "").replace(/\D/g, "");
    const key = cleanCnpj || record.razaoSocialVencedor;
    setSavingCnpjKey(key);
    try {
      let cnpjDetails: ReceitaCnpjData | null = null;
      if (cleanCnpj.length === 14 && onLookupCnpj) {
        try {
          cnpjDetails = await onLookupCnpj(cleanCnpj);
        } catch {
          // Graceful fallback if BrasilAPI lookup temporarily unavailable
          cnpjDetails = null;
        }
      }

      const existingIdx = savedCompetitors.findIndex(
        (c) =>
          (cleanCnpj && c.cnpj.replace(/\D/g, "") === cleanCnpj) ||
          c.razaoSocial.toLowerCase() === record.razaoSocialVencedor.toLowerCase()
      );

      const newWinEntry = {
        numeroControlePNCP: record.numeroControlePNCP,
        orgao: record.orgao,
        objeto: record.objeto,
        valorHomologado: record.valorHomologado,
        descontoPerc: record.descontoPerc,
        data: record.dataPublicacao,
      };

      let updated: SavedCompetitor[];
      if (existingIdx >= 0) {
        updated = savedCompetitors.map((comp, idx) => {
          if (idx !== existingIdx) return comp;
          const alreadyHasWin = comp.historicoVitorias.some(
            (w) => w.numeroControlePNCP === record.numeroControlePNCP
          );
          return {
            ...comp,
            razaoSocial: cnpjDetails?.razaoSocial || comp.razaoSocial,
            nomeFantasia: cnpjDetails?.nomeFantasia || comp.nomeFantasia,
            uf: cnpjDetails?.uf || record.uf || comp.uf,
            municipio: cnpjDetails?.municipio || record.municipio || comp.municipio,
            situacaoCadastral: cnpjDetails?.situacaoCadastral || comp.situacaoCadastral,
            historicoVitorias: alreadyHasWin
              ? comp.historicoVitorias
              : [newWinEntry, ...comp.historicoVitorias].slice(0, 30),
          };
        });
        onNotifyToast(
          `Histórico de vitórias atualizado para ${
            cnpjDetails?.razaoSocial || record.razaoSocialVencedor
          }!`
        );
      } else {
        const created: SavedCompetitor = {
          id: `comp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          cnpj: cleanCnpj || record.cnpjVencedor || "Não informado",
          razaoSocial: cnpjDetails?.razaoSocial || record.razaoSocialVencedor,
          nomeFantasia: cnpjDetails?.nomeFantasia || "",
          uf: cnpjDetails?.uf || record.uf || "",
          municipio: cnpjDetails?.municipio || record.municipio || "",
          situacaoCadastral: cnpjDetails?.situacaoCadastral || "Consulta PNCP",
          historicoVitorias: [newWinEntry],
          observacoes: `Identificado via PNCP em ${record.orgao}.`,
          salvoEm: new Date().toISOString(),
        };
        updated = [created, ...savedCompetitors];
        onNotifyToast(
          `Concorrente ${created.razaoSocial} salvo${
            cnpjDetails ? " com dados da BrasilAPI" : ""
          }!`
        );
      }

      setSavedCompetitors(updated);
      persistSavedCompetitors(updated);
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao salvar concorrente.",
        "error"
      );
    } finally {
      setSavingCnpjKey(null);
    }
  };

  const handleSaveObservation = (compId: string) => {
    const updated = savedCompetitors.map((c) =>
      c.id === compId ? { ...c, observacoes: obsDraft.trim() } : c
    );
    setSavedCompetitors(updated);
    persistSavedCompetitors(updated);
    setEditingObsId(null);
    onNotifyToast("Observação do concorrente salva.");
  };

  const handleDeleteCompetitor = (compId: string) => {
    const updated = savedCompetitors.filter((c) => c.id !== compId);
    setSavedCompetitors(updated);
    persistSavedCompetitors(updated);
    onNotifyToast("Concorrente removido da lista.");
  };

  return (
    <div className="space-y-6">
      {priceBank && priceBankState && onUpdatePriceBankState && (
        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            type="button"
            onClick={() => setPanelTab("banco")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              panelTab === "banco"
                ? "bg-[#041128] text-white"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            Banco de Preços Consolidado ({priceBank.records.length})
          </button>
          <button
            type="button"
            onClick={() => setPanelTab("pncp")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              panelTab === "pncp"
                ? "bg-[#0077FF] text-white"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            Concorrentes &amp; Pesquisa PNCP ao Vivo
          </button>
        </div>
      )}

      {panelTab === "banco" && priceBank && priceBankState && onUpdatePriceBankState ? (
        <PriceBankView
          dataset={priceBank}
          state={priceBankState}
          activeRole={activeRole}
          currentUserName={currentUserName}
          cloudStatus={priceBankCloudStatus}
          onImportLocalToCloud={onImportLocalPriceBank}
          onUpdateState={onUpdatePriceBankState}
          onNotifyToast={onNotifyToast}
        />
      ) : (
        <>
      {/* FILTROS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <TrendingDown className="w-4 h-4 text-[#0077FF]" />
              Concorrentes e Preços Homologados (PNCP Consulta v1)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Contratos e Atas de Registro de Preços com cache de 24h e paginação de 50 registros.
            </p>
          </div>
          {result && (
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">
              {result.cached ? "Cache 24h" : "Consulta ao vivo"} •{" "}
              {formatShortDate(result.consultedAt)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-bold text-slate-600 mb-1">Palavra-chave (objeto/item)</label>
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Ex: notebook, papel A4, toner..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">UF</label>
            <select
              value={uf}
              onChange={(e) => setUf(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
            >
              {BRAZIL_UFS.map((u) => (
                <option key={u} value={u}>
                  {u === "TODOS" ? "Todas as UFs" : u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Cidade / Município</label>
            <input
              type="text"
              value={cidade}
              onChange={(e) => setCidade(e.target.value)}
              placeholder="Ex: Belo Horizonte"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Órgão Licitante</label>
            <input
              type="text"
              value={orgao}
              onChange={(e) => setOrgao(e.target.value)}
              placeholder="Ex: Prefeitura, Universidade..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs items-end">
          <div>
            <label className="block font-bold text-slate-600 mb-1">Período Inicial</label>
            <input
              type="date"
              value={dataInicial}
              onChange={(e) => setDataInicial(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Período Final</label>
            <input
              type="date"
              value={dataFinal}
              onChange={(e) => setDataFinal(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Fonte PNCP</label>
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as "todos" | "contratos" | "atas")}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
            >
              <option value="todos">Contratos + Atas</option>
              <option value="contratos">Somente Contratos</option>
              <option value="atas">Somente Atas (SRP)</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => runSearch(1)}
            disabled={isLoading}
            className="w-full px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold hover:bg-[#0062D1] disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Consultando PNCP...
              </>
            ) : (
              <>
                <Search className="w-4 h-4" /> Buscar Homologados
              </>
            )}
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* RESUMO DA BUSCA */}
      {result && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Valor Mínimo</p>
              <p className="text-lg font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatCurrency(result.summary.minPrice)}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Mediana da Faixa</p>
              <p className="text-lg font-extrabold text-slate-900 mt-1 tabular-nums">
                {formatCurrency(result.summary.medianPrice)}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Valor Máximo</p>
              <p className="text-lg font-extrabold text-slate-900 mt-1 tabular-nums">
                {formatCurrency(result.summary.maxPrice)}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Desconto Médio</p>
              <p className="text-lg font-extrabold text-[#0077FF] mt-1 tabular-nums">
                {result.summary.avgDiscountPerc.toFixed(1)}%
              </p>
            </div>
          </div>

          {/* TOP 10 VENCEDORES */}
          {result.summary.topSuppliers.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-500" />
                Top 10 Fornecedores que Mais Vencem no Recorte
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {result.summary.topSuppliers.map((sup, idx) => (
                  <div
                    key={`${sup.cnpj}-${idx}`}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {idx + 1}. {sup.razaoSocial}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        CNPJ: {sup.cnpj || "n/d"} • Desconto médio: {sup.avgDiscountPerc}%
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-extrabold text-[#0077FF]">
                        {sup.winsCount} vitória(s)
                      </p>
                      <p className="text-[11px] text-slate-600 tabular-nums">
                        {formatCurrency(sup.totalValorHomologado)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* RESULTADOS TABELA */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800">
                Exibindo {result.records.length} registro(s) nesta página • Fonte: {result.source}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isLoading || page <= 1}
                  onClick={() => runSearch(Math.max(1, page - 1))}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Anterior
                </button>
                <span className="font-bold">
                  Página {page} de {Math.max(1, result.totalPages)}
                </span>
                <button
                  type="button"
                  disabled={isLoading || page >= result.totalPages}
                  onClick={() => runSearch(page + 1)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Próxima
                </button>
              </div>
            </div>

            {result.records.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                Nenhum contrato ou ata homologada encontrada para esses filtros nesta página.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="p-3 font-bold">Fornecedor Vencedor</th>
                      <th className="p-3 font-bold">Órgão & Data</th>
                      <th className="p-3 font-bold">Objeto</th>
                      <th className="p-3 font-bold text-right">Estimado</th>
                      <th className="p-3 font-bold text-right">Homologado</th>
                      <th className="p-3 font-bold text-right">Desconto</th>
                      <th className="p-3 font-bold text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {result.records.map((rec) => {
                      const cleanCnpj = rec.cnpjVencedor.replace(/\D/g, "");
                      const isSaving =
                        savingCnpjKey === (cleanCnpj || rec.razaoSocialVencedor);
                      const safeUrl = sanitizeHttpUrl(rec.linkPncp);
                      return (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="p-3 align-top max-w-[220px]">
                            <p className="font-bold text-slate-900 line-clamp-2">
                              {rec.razaoSocialVencedor}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              {rec.cnpjVencedor || "CNPJ não informado"}
                            </p>
                          </td>
                          <td className="p-3 align-top max-w-[200px]">
                            <p className="font-semibold text-slate-800 line-clamp-2">
                              {rec.orgao}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {rec.municipio ? `${rec.municipio}/` : ""}
                              {rec.uf || "BR"} • {rec.dataPublicacao || "-"} •{" "}
                              <span className="uppercase font-bold">{rec.tipo}</span>
                            </p>
                          </td>
                          <td className="p-3 align-top max-w-[280px]">
                            <p className="text-slate-700 line-clamp-3">{rec.objeto}</p>
                          </td>
                          <td className="p-3 align-top text-right tabular-nums text-slate-600 whitespace-nowrap">
                            {formatCurrency(rec.valorEstimado)}
                          </td>
                          <td className="p-3 align-top text-right tabular-nums font-extrabold text-slate-900 whitespace-nowrap">
                            {formatCurrency(rec.valorHomologado)}
                          </td>
                          <td className="p-3 align-top text-right tabular-nums whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-bold">
                              {rec.descontoPerc.toFixed(1)}%
                            </span>
                          </td>
                          <td className="p-3 align-top text-right whitespace-nowrap">
                            <div className="flex flex-col items-end gap-1.5">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => handleSaveCompetitor(rec)}
                                className="px-2.5 py-1 rounded-lg bg-[#041128] text-white text-[11px] font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1"
                              >
                                <BookmarkCheck className="w-3 h-3" />
                                {isSaving ? "Consultando..." : "Salvar concorrente"}
                              </button>
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] font-bold text-[#0077FF] hover:underline inline-flex items-center gap-1"
                                >
                                  Ver no PNCP <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONCORRENTES SALVOS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[#0077FF]" />
          Concorrentes Monitorados / Salvos ({savedCompetitors.length})
        </h4>
        {savedCompetitors.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhum concorrente salvo ainda. Clique em &quot;Salvar concorrente&quot; nos
            resultados do PNCP para enriquecer via BrasilAPI e acompanhar vitórias.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {savedCompetitors.map((comp) => (
              <div
                key={comp.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-extrabold text-slate-900">{comp.razaoSocial}</p>
                    <p className="text-[11px] text-slate-500">
                      CNPJ: {comp.cnpj} • {comp.municipio || ""}
                      {comp.uf ? `/${comp.uf}` : ""} • {comp.situacaoCadastral || "Ativo"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteCompetitor(comp.id)}
                    className="p-1 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                    title="Remover concorrente"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-bold text-slate-700">
                    Vitórias registradas ({comp.historicoVitorias.length}):
                  </p>
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {comp.historicoVitorias.map((w, idx) => (
                      <div
                        key={idx}
                        className="text-[11px] bg-white p-1.5 rounded border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{w.orgao}</span>
                        <span className="font-bold text-emerald-700 shrink-0 tabular-nums">
                          {formatCurrency(w.valorHomologado)} (-{w.descontoPerc}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {editingObsId === comp.id ? (
                  <div className="flex gap-1.5 pt-1">
                    <input
                      type="text"
                      value={obsDraft}
                      onChange={(e) => setObsDraft(e.target.value)}
                      className="flex-1 px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                      placeholder="Observações estratégicas sobre este concorrente..."
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveObservation(comp.id)}
                      className="px-2.5 py-1 rounded bg-[#0077FF] text-white font-bold text-[11px] cursor-pointer"
                    >
                      Salvar
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
                    <span className="italic truncate">
                      {comp.observacoes || "Sem observações"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingObsId(comp.id);
                        setObsDraft(comp.observacoes || "");
                      }}
                      className="font-bold text-[#0077FF] hover:underline shrink-0 cursor-pointer"
                    >
                      Editar obs.
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}

interface ItemHomologatedPricesModalProps {
  item: TenderItem;
  activeRole: ActiveRole;
  calculatedMinUnitPrice: number;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
}

export function ItemHomologatedPricesModal({
  item,
  activeRole,
  calculatedMinUnitPrice,
  apiFetch,
  onClose,
}: ItemHomologatedPricesModalProps) {
  const defaults = useMemo(() => getDefaultDateRange12Months(), []);
  const [searchTerm, setSearchTerm] = useState(
    () => (item.termoBusca || item.descricao || "").split(" ").slice(0, 4).join(" ")
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [data, setData] = useState<HomologatedApiResponse | null>(null);

  const loadSimilar = async (term: string) => {
    setIsLoading(true);
    setErrorMsg("");
    try {
      const resp = await fetchHomologatedFromApi(apiFetch, {
        keyword: term,
        uf: "TODOS",
        cidade: "",
        orgao: "",
        dataInicial: defaults.start,
        dataFinal: defaults.end,
        tipo: "todos",
        pagina: 1,
      });
      setData(resp);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Não foi possível consultar preços homologados no PNCP."
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadSimilar(searchTerm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  // Compute realistic suggested minimum bid strictly grounded on item cost floor + PNCP reference discount
  const suggestedRealisticBid = useMemo(() => {
    const editalRef = Number(item.valorRef) || 0;
    const costFloor = calculatedMinUnitPrice > 0 ? calculatedMinUnitPrice : 0;
    const avgDisc = data?.summary?.avgDiscountPerc || 0;
    const marketRef =
      editalRef > 0 && avgDisc > 0
        ? editalRef * (1 - Math.min(45, avgDisc) / 100)
        : editalRef > 0
          ? editalRef * 0.88
          : costFloor;
    return Number(Math.max(costFloor, marketRef).toFixed(2));
  }, [item.valorRef, calculatedMinUnitPrice, data]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 bg-[#041128] text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold truncate">
              Preços Homologados Semelhantes — Item #{item.numero}
            </h3>
            <p className="text-xs text-slate-300 truncate">{item.descricao}</p>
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
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Termo de busca no PNCP..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <button
              type="button"
              onClick={() => loadSimilar(searchTerm)}
              disabled={isLoading}
              className="px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {isLoading ? "Buscando..." : "Pesquisar no PNCP"}
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs">
              {errorMsg}
            </div>
          )}

          {data && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Mínimo PNCP</p>
                  <p className="text-sm font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                    {formatCurrency(data.summary.minPrice)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Mediana PNCP</p>
                  <p className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {formatCurrency(data.summary.medianPrice)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Máximo PNCP</p>
                  <p className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {formatCurrency(data.summary.maxPrice)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                  <p className="text-[10px] font-bold text-blue-800 uppercase flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> Lance Mín. Realista
                  </p>
                  <p className="text-sm font-extrabold text-[#0077FF] mt-0.5 tabular-nums">
                    {formatCurrency(suggestedRealisticBid)}
                  </p>
                  {activeRole !== "tecnico" && calculatedMinUnitPrice > 0 && (
                    <p className="text-[10px] text-blue-800 mt-0.5">
                      Piso do seu custo: {formatCurrency(calculatedMinUnitPrice)}
                    </p>
                  )}
                </div>
              </div>

              <div className="text-[11px] text-slate-600 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>Fonte:</strong> {data.source}
                </span>
                <span>
                  <strong>Data da consulta:</strong> {formatShortDate(data.consultedAt)}
                  {data.cached ? " (cache 24h)" : ""}
                </span>
              </div>

              {data.records.length === 0 ? (
                <p className="text-xs text-slate-500 p-4 text-center">
                  Nenhum contrato ou ata semelhante encontrado para &quot;{searchTerm}&quot; nos
                  últimos 12 meses. Tente usar palavras mais curtas.
                </p>
              ) : (
                <div className="rounded-xl border border-slate-200 overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-100 border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="p-2.5 font-bold">Órgão / Data</th>
                        <th className="p-2.5 font-bold">Vencedor</th>
                        <th className="p-2.5 font-bold">Objeto</th>
                        <th className="p-2.5 font-bold text-right">Homologado</th>
                        <th className="p-2.5 font-bold text-right">Desc.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {data.records.slice(0, 20).map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50">
                          <td className="p-2.5">
                            <p className="font-semibold text-slate-800 line-clamp-1">{rec.orgao}</p>
                            <p className="text-[10px] text-slate-500">
                              {rec.uf} • {rec.dataPublicacao}
                            </p>
                          </td>
                          <td className="p-2.5">
                            <p className="font-semibold line-clamp-1">{rec.razaoSocialVencedor}</p>
                          </td>
                          <td className="p-2.5 max-w-xs">
                            <p className="line-clamp-2 text-slate-600">{rec.objeto}</p>
                          </td>
                          <td className="p-2.5 text-right font-bold tabular-nums whitespace-nowrap">
                            {formatCurrency(rec.valorHomologado)}
                          </td>
                          <td className="p-2.5 text-right text-emerald-700 font-bold whitespace-nowrap">
                            {rec.descontoPerc}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
