import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Gavel,
  GitCompare,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  buildExactPncpUrl,
  formatCurrency,
  formatDate,
  parsePncpControlNumber,
  sanitizeHttpUrl,
} from "../data/seed";
import { EditalAskCopilot } from "./EditalAskCopilot";
import { compareEditalVsPortalDescriptions } from "../lib/editalCrossCheck";
import { normalizeRadarText } from "../lib/radarCompatibility";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  InventoryItem,
  PncpFileDetail,
  PncpItemDetail,
  RadarOpportunity,
  Supplier,
} from "../types";

interface PncpDetailModalProps {
  opportunity: RadarOpportunity | null;
  onClose: () => void;
  onImportWithItems: (opp: RadarOpportunity, items: PncpItemDetail[]) => void;
  onPrepareRfqPipeline?: (opp: RadarOpportunity, items: PncpItemDetail[]) => void;
  getAuthHeaders?: (forceRefresh?: boolean) => Record<string, string> | Promise<Record<string, string>>;
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  inventory?: InventoryItem[];
  suppliers?: Supplier[];
  currentUserName?: string;
}

type ModalTab = "ficha" | "itens" | "arquivos" | "copilot" | "comparador";

const PNCP_DETAILS_MEMORY_TTL_MS = 5 * 60 * 1000;

const pncpItemsMemoryCache = new Map<
  string,
  { expiresAt: number; items: PncpItemDetail[]; unavailable: boolean }
>();

const pncpFilesMemoryCache = new Map<
  string,
  { expiresAt: number; files: PncpFileDetail[]; unavailable: boolean }
>();

function setBoundedCacheEntry<T>(map: Map<string, T>, key: string, value: T, maxEntries = 60): void {
  if (map.size >= maxEntries && !map.has(key)) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

async function fetchJsonWithCorsFallbacks(targetUrl: string): Promise<unknown> {
  const candidates = [
    targetUrl,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`,
  ];

  let lastError: Error | null = null;
  for (const url of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!res.ok) {
          lastError = new Error(`HTTP ${res.status}`);
          continue;
        }
        const text = await res.text();
        if (!text || !text.trim()) {
          return [];
        }
        return JSON.parse(text);
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error("Falha de rede");
    }
  }
  throw lastError || new Error("API pública indisponível");
}

function normalizePncpItemsPayload(raw: unknown): PncpItemDetail[] {
  const rawRecord = raw as { data?: unknown } | null;
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(rawRecord?.data)
      ? rawRecord.data
      : [];

  return list
    .filter((entry) => entry && typeof entry === "object")
    .map((entry, idx) => {
      const rec = entry as Record<string, unknown>;
      const qtd = Number(rec?.quantidade ?? 1) || 1;
      const unit = Number(rec?.valorUnitarioEstimado ?? 0) || 0;
      const total = Number(rec?.valorTotal ?? unit * qtd) || unit * qtd;
      return {
        numeroItem: Number(rec?.numeroItem) || idx + 1,
        descricao: String(rec?.descricao || `Item ${idx + 1}`),
        materialOuServicoNome: String(rec?.materialOuServicoNome || ""),
        quantidade: qtd,
        unidadeMedida: String(rec?.unidadeMedida || "UN"),
        valorUnitarioEstimado: unit,
        valorTotal: total,
        situacaoCompraItemNome: String(rec?.situacaoCompraItemNome || ""),
        criterioJulgamentoNome: String(rec?.criterioJulgamentoNome || ""),
        ncm: String(rec?.ncmNbsCodigo || rec?.ncm || ""),
      };
    });
}

function normalizePncpFilesPayload(
  raw: unknown,
  cnpj: string,
  ano: number,
  sequencial: number
): PncpFileDetail[] {
  const rawRecord = raw as { data?: unknown } | null;
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(rawRecord?.data)
      ? rawRecord.data
      : [];

  return list
    .filter((entry) => entry && typeof entry === "object")
    .map((entry, idx) => {
      const rec = entry as Record<string, unknown>;
      const seqDoc = Number(rec?.sequencialDocumento) || idx + 1;
      const fallbackDl = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos/${seqDoc}`;
      return {
        sequencialDocumento: seqDoc,
        titulo: String(rec?.titulo || rec?.nomeArquivo || `Documento ${seqDoc}`),
        tipoDocumentoNome: String(rec?.tipoDocumentoNome || "Anexo PNCP"),
        dataPublicacaoPncp: rec?.dataPublicacaoPncp ? String(rec.dataPublicacaoPncp) : undefined,
        downloadUrl: sanitizeHttpUrl(String(rec?.url || rec?.uri || rec?.downloadUrl || "")) || fallbackDl,
      };
    });
}

function getCacheKeyForOpportunity(opp: RadarOpportunity): {
  cacheKey: string;
  cnpj: string;
  ano: number;
  seqNum: number;
  valid: boolean;
} {
  const parsed = parsePncpControlNumber(
    opp.numeroControlePNCP,
    opp.cnpjOrgao,
    opp.anoCompra,
    opp.sequencialCompra
  );
  const seqNum = Math.max(1, Number(parsed.sequencial) || 1);
  return {
    cacheKey: `${parsed.cnpj}-${parsed.ano}-${seqNum}`,
    cnpj: parsed.cnpj,
    ano: parsed.ano,
    seqNum,
    valid: parsed.cnpj.length === 14,
  };
}

export const PncpDetailModal: React.FC<PncpDetailModalProps> = ({
  opportunity,
  onClose,
  onImportWithItems,
  onPrepareRfqPipeline,
  getAuthHeaders,
  apiFetch,
  inventory = [],
  suppliers = [],
  currentUserName = "Operador",
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>("ficha");
  const [items, setItems] = useState<PncpItemDetail[]>([]);
  const [files, setFiles] = useState<PncpFileDetail[]>([]);
  const [itemsLoaded, setItemsLoaded] = useState(false);
  const [filesLoaded, setFilesLoaded] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [importingWithItems, setImportingWithItems] = useState(false);
  const [itemsError, setItemsError] = useState("");
  const [filesError, setFilesError] = useState("");

  const getAuthHeadersRef = useRef(getAuthHeaders);
  getAuthHeadersRef.current = getAuthHeaders;
  const apiFetchRef = useRef(apiFetch);
  apiFetchRef.current = apiFetch;
  const loadingItemsRef = useRef(false);
  const loadingFilesRef = useRef(false);

  const doServerFetch = useCallback(async (url: string) => {
    if (apiFetchRef.current) {
      return apiFetchRef.current(url);
    }
    const resolvedHeaders = getAuthHeadersRef.current
      ? await Promise.resolve(getAuthHeadersRef.current(false))
      : {};
    return fetch(url, { headers: resolvedHeaders });
  }, []);

  const loadPncpItems = useCallback(
    async (opp: RadarOpportunity, forceRefresh = false): Promise<PncpItemDetail[]> => {
      const target = getCacheKeyForOpportunity(opp);
      if (!target.valid) {
        setItemsError(
          "Itens indisponíveis na API pública — clique em Abrir Página Oficial do Edital para visualizar diretamente no PNCP."
        );
        setItems([]);
        setItemsLoaded(true);
        return [];
      }

      if (!forceRefresh) {
        const cached = pncpItemsMemoryCache.get(target.cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          setItems(cached.items);
          setItemsError("");
          setItemsLoaded(true);
          return cached.items;
        }
      }

      if (loadingItemsRef.current) {
        return items;
      }

      loadingItemsRef.current = true;
      setLoadingItems(true);
      setItemsError("");

      try {
        const qs = new URLSearchParams({
          cnpj: target.cnpj,
          ano: String(target.ano),
          sequencial: String(target.seqNum),
        });

        try {
          const res = await doServerFetch(`/api/pncp/items?${qs.toString()}`);
          const parsedRes = await safeParseApiResponse<{ items?: unknown; unavailable?: boolean }>(
            res,
            { defaultError: "Itens indisponíveis no servidor." }
          );
          if (Array.isArray(parsedRes.items)) {
            const normalized = normalizePncpItemsPayload(parsedRes.items);
            setBoundedCacheEntry(pncpItemsMemoryCache, target.cacheKey, {
              expiresAt: Date.now() + PNCP_DETAILS_MEMORY_TTL_MS,
              items: normalized,
              unavailable: Boolean(parsedRes.unavailable),
            });
            setItems(normalized);
            setItemsLoaded(true);
            return normalized;
          }
        } catch {
          // Segue para consulta direta / proxy CORS apenas quando a API do servidor falha
        }

        const directUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${target.cnpj}/compras/${target.ano}/${target.seqNum}/itens?pagina=1&tamanhoPagina=200`;
        const raw = await fetchJsonWithCorsFallbacks(directUrl);
        const normalized = normalizePncpItemsPayload(raw);
        setBoundedCacheEntry(pncpItemsMemoryCache, target.cacheKey, {
          expiresAt: Date.now() + PNCP_DETAILS_MEMORY_TTL_MS,
          items: normalized,
          unavailable: normalized.length === 0,
        });
        setItems(normalized);
        setItemsLoaded(true);
        return normalized;
      } catch {
        setItemsError(
          "Itens indisponíveis na API pública — clique em Abrir Página Oficial do Edital para visualizar diretamente no PNCP."
        );
        setItems([]);
        setItemsLoaded(true);
        return [];
      } finally {
        loadingItemsRef.current = false;
        setLoadingItems(false);
      }
    },
    [doServerFetch, items]
  );

  const loadPncpFiles = useCallback(
    async (opp: RadarOpportunity, forceRefresh = false): Promise<PncpFileDetail[]> => {
      const target = getCacheKeyForOpportunity(opp);
      if (!target.valid) {
        setFilesError(
          "Arquivos indisponíveis na API pública — clique em Abrir Página Oficial do Edital para visualizar diretamente no PNCP."
        );
        setFiles([]);
        setFilesLoaded(true);
        return [];
      }

      if (!forceRefresh) {
        const cached = pncpFilesMemoryCache.get(target.cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          setFiles(cached.files);
          setFilesError("");
          setFilesLoaded(true);
          return cached.files;
        }
      }

      if (loadingFilesRef.current) {
        return files;
      }

      loadingFilesRef.current = true;
      setLoadingFiles(true);
      setFilesError("");

      try {
        const qs = new URLSearchParams({
          cnpj: target.cnpj,
          ano: String(target.ano),
          sequencial: String(target.seqNum),
        });

        try {
          const res = await doServerFetch(`/api/pncp/files?${qs.toString()}`);
          const parsedRes = await safeParseApiResponse<{ files?: unknown; unavailable?: boolean }>(
            res,
            { defaultError: "Arquivos indisponíveis no servidor." }
          );
          if (Array.isArray(parsedRes.files)) {
            const normalized = normalizePncpFilesPayload(
              parsedRes.files,
              target.cnpj,
              target.ano,
              target.seqNum
            );
            setBoundedCacheEntry(pncpFilesMemoryCache, target.cacheKey, {
              expiresAt: Date.now() + PNCP_DETAILS_MEMORY_TTL_MS,
              files: normalized,
              unavailable: Boolean(parsedRes.unavailable),
            });
            setFiles(normalized);
            setFilesLoaded(true);
            return normalized;
          }
        } catch {
          // Segue para consulta direta / proxy CORS apenas quando a API do servidor falha
        }

        const directUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${target.cnpj}/compras/${target.ano}/${target.seqNum}/arquivos`;
        const raw = await fetchJsonWithCorsFallbacks(directUrl);
        const normalized = normalizePncpFilesPayload(raw, target.cnpj, target.ano, target.seqNum);
        setBoundedCacheEntry(pncpFilesMemoryCache, target.cacheKey, {
          expiresAt: Date.now() + PNCP_DETAILS_MEMORY_TTL_MS,
          files: normalized,
          unavailable: normalized.length === 0,
        });
        setFiles(normalized);
        setFilesLoaded(true);
        return normalized;
      } catch {
        setFilesError(
          "Arquivos indisponíveis na API pública — clique em Abrir Página Oficial do Edital para visualizar diretamente no PNCP."
        );
        setFiles([]);
        setFilesLoaded(true);
        return [];
      } finally {
        loadingFilesRef.current = false;
        setLoadingFiles(false);
      }
    },
    [doServerFetch, files]
  );

  const opportunityId = opportunity?.id || "";
  const latestOppRef = useRef(opportunity);
  latestOppRef.current = opportunity;

  // Lazy initialization: on open, restore fresh 5-min in-memory cache if available without firing HTTP bursts
  useEffect(() => {
    const opp = latestOppRef.current;
    if (!opportunityId || !opp) return;
    setActiveTab("ficha");
    setItemsError("");
    setFilesError("");
    setImportingWithItems(false);

    const target = getCacheKeyForOpportunity(opp);
    const now = Date.now();
    const cachedItems = target.valid ? pncpItemsMemoryCache.get(target.cacheKey) : undefined;
    if (cachedItems && cachedItems.expiresAt > now) {
      setItems(cachedItems.items);
      setItemsLoaded(true);
    } else {
      setItems([]);
      setItemsLoaded(false);
    }

    const cachedFiles = target.valid ? pncpFilesMemoryCache.get(target.cacheKey) : undefined;
    if (cachedFiles && cachedFiles.expiresAt > now) {
      setFiles(cachedFiles.files);
      setFilesLoaded(true);
    } else {
      setFiles([]);
      setFilesLoaded(false);
    }
  }, [opportunityId]);

  if (!opportunity) return null;

  const exactPncpUrl =
    sanitizeHttpUrl(opportunity.linkPncp) ||
    buildExactPncpUrl(
      opportunity.numeroControlePNCP,
      opportunity.cnpjOrgao,
      opportunity.anoCompra,
      opportunity.sequencialCompra
    );
  const safeOriginUrl = sanitizeHttpUrl(opportunity.linkSistemaOrigem);
  const safeItems: PncpItemDetail[] = Array.isArray(items) ? items : [];
  const safeFiles: PncpFileDetail[] = Array.isArray(files) ? files : [];

  const handleSelectTab = (tab: ModalTab) => {
    setActiveTab(tab);
    if ((tab === "itens" || tab === "copilot") && !itemsLoaded && !loadingItems) {
      void loadPncpItems(opportunity, false);
    }
    if ((tab === "arquivos" || tab === "copilot") && !filesLoaded && !loadingFiles) {
      void loadPncpFiles(opportunity, false);
    }
  };

  const handleImportClick = async () => {
    if (importingWithItems) return;
    if (itemsLoaded) {
      onImportWithItems(opportunity, safeItems);
      return;
    }
    setImportingWithItems(true);
    try {
      const loaded = await loadPncpItems(opportunity, false);
      onImportWithItems(opportunity, loaded);
    } finally {
      setImportingWithItems(false);
    }
  };

  const handlePrepareRfqClick = async () => {
    if (importingWithItems || !onPrepareRfqPipeline) return;
    if (itemsLoaded) {
      onPrepareRfqPipeline(opportunity, safeItems);
      return;
    }
    setImportingWithItems(true);
    try {
      const loaded = await loadPncpItems(opportunity, false);
      onPrepareRfqPipeline(opportunity, loaded);
    } finally {
      setImportingWithItems(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-5xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-[#041128] text-white px-5 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-sky-300 font-semibold">
              <span className="font-mono bg-white/10 px-2 py-0.5 rounded">
                PNCP: {opportunity.numeroControlePNCP}
              </span>
              <span>·</span>
              <span>{opportunity.portal}</span>
              {opportunity.situacaoCompra && (
                <>
                  <span>·</span>
                  <span className="text-emerald-300">{opportunity.situacaoCompra}</span>
                </>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white mt-1 leading-snug">
              {opportunity.orgao}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              {opportunity.municipio}/{opportunity.uf} · {opportunity.modalidade}
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            aria-label="Fechar ficha PNCP"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de ações externas + abas */}
        <div className="bg-slate-50 border-b border-slate-200 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSelectTab("ficha");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                activeTab === "ficha"
                  ? "bg-[#041128] text-white"
                  : "text-slate-600 hover:bg-slate-200/60"
              }`}
            >
              Ficha Completa PNCP
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSelectTab("itens");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === "itens"
                  ? "bg-[#041128] text-white"
                  : "text-slate-600 hover:bg-slate-200/60"
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              {loadingItems
                ? "Itens (...)"
                : itemsLoaded
                  ? `Itens (${safeItems.length})`
                  : "Itens do Edital"}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSelectTab("arquivos");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === "arquivos"
                  ? "bg-[#041128] text-white"
                  : "text-slate-600 hover:bg-slate-200/60"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              {loadingFiles
                ? "Arquivos (...)"
                : filesLoaded
                  ? `Arquivos (${safeFiles.length})`
                  : "Anexos & Edital"}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSelectTab("copilot");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === "copilot"
                  ? "bg-[#041128] text-white"
                  : "text-[#005FCC] bg-blue-50/70 hover:bg-blue-100"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Pergunte ao Edital
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSelectTab("comparador");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === "comparador"
                  ? "bg-[#041128] text-white"
                  : "text-slate-600 hover:bg-slate-200/60"
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              Edital × Portal
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exactPncpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#041128] hover:bg-slate-100 inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#005FCC]" />
              Abrir Página Oficial do Edital ↗
            </a>
            {safeOriginUrl && safeOriginUrl !== exactPncpUrl && (
              <a
                href={safeOriginUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-xs font-bold text-[#005FCC] hover:bg-sky-100 inline-flex items-center gap-1.5"
              >
                <Gavel className="w-3.5 h-3.5" />
                Ir para Proposta / Disputa ↗
              </a>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === "ficha" && (
            <>
              {/* Identificação do Órgão */}
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-3">
                  <Building2 className="w-4 h-4 text-[#005FCC]" />
                  Identificação do Órgão
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <span className="text-slate-400 block">Órgão / Entidade</span>
                    <span className="font-bold text-[#041128] block mt-0.5">
                      {opportunity.orgao || "Órgão Público"}
                    </span>
                    <span className="font-mono text-slate-500">
                      CNPJ: {opportunity.cnpjOrgao || "Não informado"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Unidade Compradora</span>
                    <span className="font-semibold text-slate-800 block mt-0.5">
                      {opportunity.unidadeNome || "Não especificada"}
                    </span>
                    {opportunity.unidadeCodigo && (
                      <span className="font-mono text-slate-500">
                        Código UASG/Unidade: {opportunity.unidadeCodigo}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-400 block">Localidade</span>
                    <span className="font-semibold text-slate-800 block mt-0.5">
                      {opportunity.municipio || "-"} / {opportunity.uf || "-"}
                    </span>
                    <span className="text-slate-500">
                      Categoria: {opportunity.categoria || "Geral"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Dados da Contratação */}
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-3">
                  <ShieldCheck className="w-4 h-4 text-[#005FCC]" />
                  Dados da Contratação
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div>
                    <span className="text-slate-400 block">Modalidade</span>
                    <span className="font-bold text-slate-800">
                      {opportunity.modalidade || "Não informado"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Amparo Legal</span>
                    <span className="font-semibold text-slate-800">
                      {opportunity.amparoLegal || "Lei nº 14.133/2021"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Tipo / Instrumento</span>
                    <span className="font-semibold text-slate-800">
                      {opportunity.tipoInstrumento || "Edital / Aviso"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Modo de Disputa</span>
                    <span className="font-semibold text-slate-800">
                      {opportunity.modoDisputa || "Não informado"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Registro de Preço (SRP)</span>
                    <span className="font-bold text-slate-800">
                      {opportunity.srp ? "Sim (Ata de Registro de Preços)" : "Não"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Fonte Orçamentária</span>
                    <span className="font-semibold text-slate-800">
                      {opportunity.fonteOrcamentaria || "Recursos Ordinários / Órgão"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Situação no PNCP</span>
                    <span className="font-bold text-emerald-700">
                      {opportunity.situacaoCompra || "Divulgada no PNCP"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Fonte / Sistema de Origem</span>
                    <span className="font-semibold text-slate-800">
                      {opportunity.sistemaOrigemNome || opportunity.portal}
                    </span>
                  </div>
                </div>
              </div>

              {/* Prazos e Valores */}
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-3">
                  <CalendarClock className="w-4 h-4 text-[#005FCC]" />
                  Prazos e Valores (Horário de Brasília)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 text-xs tabular-nums">
                  <div>
                    <span className="text-slate-400 block">Divulgação PNCP</span>
                    <span className="font-semibold text-slate-800">
                      {formatDate(opportunity.dataPublicacaoPncp)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Início Propostas</span>
                    <span className="font-semibold text-slate-800">
                      {formatDate(opportunity.dataAberturaProposta)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Fim Recebimento Propostas</span>
                    <span className="font-bold text-rose-700">
                      {formatDate(opportunity.dataEncerramento)}
                    </span>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-slate-500 block">Valor Total Estimado</span>
                    <span className="text-sm font-extrabold text-[#041128]">
                      {(Number(opportunity.valorEstimado) || 0) > 0
                        ? formatCurrency(Number(opportunity.valorEstimado))
                        : "Sigiloso / Não inf."}
                    </span>
                  </div>
                  <div className="bg-emerald-50/70 p-2.5 rounded-lg border border-emerald-200">
                    <span className="text-emerald-700 block">Valor Total Homologado</span>
                    <span className="text-sm font-extrabold text-emerald-800">
                      {opportunity.valorHomologado && opportunity.valorHomologado > 0
                        ? formatCurrency(opportunity.valorHomologado)
                        : "Aguardando homologação"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Objeto e Informação Complementar */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Objeto da Contratação
                  </h4>
                  <p className="text-sm text-slate-800 leading-relaxed">
                    {opportunity.objeto || "Sem descrição de objeto."}
                  </p>
                </div>
                {opportunity.informacaoComplementar && (
                  <div className="pt-3 border-t border-slate-100">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Informação Complementar
                    </h4>
                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                      {opportunity.informacaoComplementar}
                    </p>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === "itens" && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold text-[#041128]">
                  Itens Registrados no PNCP ({safeItems.length})
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void loadPncpItems(opportunity, true);
                  }}
                  disabled={loadingItems}
                  className="text-xs font-semibold text-[#005FCC] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingItems ? "animate-spin" : ""}`} />
                  Recarregar do PNCP
                </button>
              </div>

              {loadingItems ? (
                <div className="p-10 flex flex-col items-center justify-center text-slate-500 text-xs gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[#005FCC]" />
                  Consultando itens oficiais na API do PNCP...
                </div>
              ) : itemsError ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-xs font-semibold text-amber-800">{itemsError}</p>
                  <a
                    href={exactPncpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#041128] text-white text-xs font-bold hover:bg-[#0A2048]"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#00D4AA]" />
                    Abrir Página Oficial do Edital ↗
                  </a>
                </div>
              ) : safeItems.length === 0 ? (
                <div className="p-8 text-center space-y-3 text-xs text-slate-500">
                  <p>
                    Nenhum item detalhado retornado pela API pública do PNCP para esta contratação.
                  </p>
                  <a
                    href={exactPncpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-bold hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir Página Oficial do Edital ↗
                  </a>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2.5">Nº</th>
                        <th className="px-3 py-2.5">Descrição Detalhada</th>
                        <th className="px-3 py-2.5 text-right">Qtd</th>
                        <th className="px-3 py-2.5">Unid.</th>
                        <th className="px-3 py-2.5 text-right">V. Unit. Est.</th>
                        <th className="px-3 py-2.5 text-right">V. Total Est.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {safeItems.map((it: PncpItemDetail, idx: number) => {
                        const descNorm = normalizeRadarText(it?.descricao || "");
                        const matchedStock: InventoryItem | undefined = inventory.find((inv: InventoryItem) => {
                          const invNorm = normalizeRadarText(inv.nome);
                          const toks = invNorm.split(" ").filter((t) => t.length >= 4);
                          return (
                            (invNorm.length >= 5 && descNorm.includes(invNorm)) ||
                            (toks.length >= 2 && toks.filter((t) => descNorm.includes(t)).length >= 2)
                          );
                        });
                        const matchedSup: Supplier | undefined = !matchedStock
                          ? suppliers.find((sup: Supplier) =>
                              (sup.produtos || []).some((p) => {
                                const pNorm = normalizeRadarText(p.nome);
                                const toks = pNorm.split(" ").filter((t) => t.length >= 4);
                                return (
                                  (pNorm.length >= 5 && descNorm.includes(pNorm)) ||
                                  (toks.length >= 2 && toks.filter((t) => descNorm.includes(t)).length >= 2)
                                );
                              })
                            )
                          : undefined;

                        return (
                          <tr
                            key={`${it?.numeroItem ?? idx}-${idx}`}
                            className={`hover:bg-slate-50/70 ${matchedStock ? "bg-emerald-50/35" : ""}`}
                          >
                            <td className="px-3 py-2.5 font-bold text-[#041128] tabular-nums">
                              {String(it?.numeroItem ?? idx + 1).padStart(2, "0")}
                            </td>
                            <td className="px-3 py-2.5 text-slate-800 max-w-md">
                              <p className="font-medium leading-snug">
                                {it?.descricao || `Item ${idx + 1}`}
                              </p>
                              {(it?.materialOuServicoNome || it?.criterioJulgamentoNome) && (
                                <span className="text-[11px] text-slate-400">
                                  {[it?.materialOuServicoNome, it?.criterioJulgamentoNome]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              )}
                              {matchedStock && (
                                <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                                  Estoque local: {matchedStock.nome} ({matchedStock.quantidadeAtual}{" "}
                                  {matchedStock.unidade})
                                </p>
                              )}
                              {!matchedStock && matchedSup && (
                                <p className="text-[11px] font-semibold text-[#005FCC] mt-0.5">
                                  Catálogo fornecedor: {matchedSup.nomeFantasia || matchedSup.razaoSocial}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                              {Number(it?.quantidade) || 0}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {it?.unidadeMedida || "UN"}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                              {formatCurrency(Number(it?.valorUnitarioEstimado) || 0)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold text-[#041128] tabular-nums">
                              {formatCurrency(Number(it?.valorTotal) || 0)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === "arquivos" && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold text-[#041128]">
                  Documentos & Anexos Oficiais (Edital, TR, ETP)
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void loadPncpFiles(opportunity, true);
                  }}
                  disabled={loadingFiles}
                  className="text-xs font-semibold text-[#005FCC] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? "animate-spin" : ""}`} />
                  Atualizar Anexos
                </button>
              </div>

              {loadingFiles ? (
                <div className="p-10 flex flex-col items-center justify-center text-slate-500 text-xs gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[#005FCC]" />
                  Consultando documentos no servidor do PNCP...
                </div>
              ) : filesError ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-xs font-semibold text-amber-800">{filesError}</p>
                  <a
                    href={exactPncpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#041128] text-white text-xs font-bold hover:bg-[#0A2048]"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#00D4AA]" />
                    Abrir Página Oficial do Edital ↗
                  </a>
                </div>
              ) : safeFiles.length === 0 ? (
                <div className="p-8 text-center space-y-3 text-xs text-slate-500">
                  <p>Nenhum arquivo anexo listado na API pública para esta contratação.</p>
                  <a
                    href={exactPncpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-bold hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir Página Oficial do Edital ↗
                  </a>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {safeFiles.map((f, idx) => {
                    const safeDl = sanitizeHttpUrl(f?.downloadUrl);
                    return (
                      <div
                        key={`${f?.sequencialDocumento ?? idx}-${idx}`}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#041128] truncate">
                            {f?.titulo || `Documento ${idx + 1}`}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {f?.tipoDocumentoNome || "Anexo PNCP"}
                            {f?.dataPublicacaoPncp
                              ? ` · Publicado em ${formatDate(f.dataPublicacaoPncp)}`
                              : ""}
                          </p>
                        </div>
                        {safeDl ? (
                          <a
                            href={safeDl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-lg bg-[#005FCC] hover:bg-[#004ca3] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download Direto
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400">Link indisponível</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === "copilot" && (
            <EditalAskCopilot
              contextKey={`pncp:${opportunity.numeroControlePNCP || opportunity.id}`}
              numeroPregao={opportunity.numeroControlePNCP}
              orgao={opportunity.orgao}
              pncpSummary={opportunity}
              pncpItems={safeItems}
              pncpFiles={safeFiles}
              currentUserName={currentUserName}
              apiFetch={apiFetch}
            />
          )}

          {activeTab === "comparador" && (
            <PncpEditalComparatorPane
              safeItems={safeItems}
              loadingItems={loadingItems}
              onLoadItems={() => void loadPncpItems(opportunity, true)}
            />
          )}
        </div>

        {/* Sticky Footer CTA */}
        <div className="bg-slate-50 border-t border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            {loadingItems || importingWithItems ? (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Carregando itens do edital...
              </span>
            ) : itemsLoaded ? (
              <span>
                <strong className="text-[#041128]">{safeItems.length}</strong>{" "}
                {safeItems.length === 1 ? "item carregado" : "itens carregados"} do PNCP prontos para
                precificação.
              </span>
            ) : (
              <span>
                Itens carregados sob demanda ao abrir a aba <strong>Itens do Edital</strong> ou ao importar.
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Fechar
            </button>
            {onPrepareRfqPipeline && (
              <button
                type="button"
                disabled={importingWithItems}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void handlePrepareRfqClick();
                }}
                className="px-4 py-2 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white text-xs font-bold shadow-sm inline-flex items-center gap-2 cursor-pointer"
              >
                {importingWithItems ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Package className="w-4 h-4" />
                )}
                Preparar Cotação do Edital
              </button>
            )}
            <button
              type="button"
              disabled={importingWithItems}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void handleImportClick();
              }}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-sm inline-flex items-center gap-2 cursor-pointer"
            >
              {importingWithItems ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {importingWithItems
                ? "Carregando itens e importando..."
                : "Importar Edital + Todos os Itens para Minhas Licitações"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

function PncpEditalComparatorPane({
  safeItems,
  loadingItems,
  onLoadItems,
}: {
  safeItems: PncpItemDetail[];
  loadingItems: boolean;
  onLoadItems: () => void;
}) {
  const [editalText, setEditalText] = useState("");
  const parsedEditalItems = React.useMemo(() => {
    const lines = editalText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    return lines.map((line, idx) => {
      const m = /^(\d+)[\s).:-]+(.+)$/.exec(line);
      return {
        itemNumero: m ? Number(m[1]) : idx + 1,
        descricao: m ? m[2].trim() : line,
      };
    });
  }, [editalText]);

  const rows = React.useMemo(() => {
    if (parsedEditalItems.length === 0) return [];
    const portalMapped = safeItems.map((it, idx) => ({
      itemNumero: Number(it?.numeroItem) || idx + 1,
      descricao: String(it?.descricao || ""),
      unidade: String(it?.unidadeMedida || ""),
      qtd: Number(it?.quantidade) || 0,
    }));
    return compareEditalVsPortalDescriptions(parsedEditalItems, portalMapped);
  }, [parsedEditalItems, safeItems]);

  const criticalCount = rows.filter((r) => r.notaDivergencia >= 3).length;

  return (
    <div className="space-y-4 text-xs">
      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong className="text-sm text-slate-900 block">
              Comparador Divergência Edital × Portal (Nota 1 a 5)
            </strong>
            <p className="text-[11px] text-slate-500">
              Cole abaixo os itens do Termo de Referência / PDF do Edital (um item por linha) para confrontar com os{" "}
              <strong className="text-slate-800">{safeItems.length}</strong> item(ns) publicados no Portal PNCP.
            </p>
          </div>
          {safeItems.length === 0 && (
            <button
              type="button"
              disabled={loadingItems}
              onClick={onLoadItems}
              className="px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingItems ? "animate-spin" : ""}`} />
              Carregar Itens do Portal
            </button>
          )}
        </div>
        <textarea
          rows={4}
          value={editalText}
          onChange={(e) => setEditalText(e.target.value)}
          placeholder={"Ex:\n1 - Papel sulfite A4 75g branco caixa com 10 resmas 500 folhas\n2 - Caneta esferográfica azul ponta média 1.0mm caixa c/ 50"}
          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs"
        />
      </div>

      {rows.length > 0 && (
        <div className="space-y-3">
          {criticalCount > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-center gap-2 font-bold">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Regra de ouro: cote pela descrição do Edital ({criticalCount} item(ns) com divergência nota 3 a 5 entre Edital e Portal).
              </span>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="p-2.5 w-14">Item</th>
                  <th className="p-2.5">Descrição Oficial do Edital/TR</th>
                  <th className="p-2.5">Descrição Publicada no Portal</th>
                  <th className="p-2.5 w-28 text-center">Nota (1–5)</th>
                  <th className="p-2.5">Análise / Recomendação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const badgeCls =
                    row.notaDivergencia >= 4
                      ? "bg-rose-100 text-rose-900 border-rose-300"
                      : row.notaDivergencia === 3
                        ? "bg-amber-100 text-amber-900 border-amber-300"
                        : row.notaDivergencia === 2
                          ? "bg-blue-50 text-[#005FCC] border-blue-200"
                          : "bg-emerald-50 text-emerald-800 border-emerald-200";
                  return (
                    <tr key={`${row.itemNumero}-${row.descricaoEdital.slice(0, 12)}`}>
                      <td className="p-2.5 font-bold tabular-nums">#{row.itemNumero}</td>
                      <td className="p-2.5 text-slate-800 align-top">{row.descricaoEdital}</td>
                      <td className="p-2.5 text-slate-600 align-top">{row.descricaoPortal}</td>
                      <td className="p-2.5 text-center align-top">
                        <span className={`inline-block px-2 py-0.5 rounded border font-extrabold tabular-nums ${badgeCls}`}>
                          Nota {row.notaDivergencia}/5
                        </span>
                      </td>
                      <td className="p-2.5 align-top space-y-1">
                        {row.alertaRegraOuro && (
                          <strong className="block text-amber-900">
                            Regra de ouro: cote pela descrição do Edital
                          </strong>
                        )}
                        <p className="text-slate-600">{row.recomendacao}</p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

