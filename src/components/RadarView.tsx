import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Bell,
  BellOff,
  BellRing,
  Bookmark,
  BrainCircuit,
  Building2,
  Check,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Database,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Globe,
  History,
  Info,
  Newspaper,
  Package,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Tag,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  PORTAL_LINKS,
  buildExactPncpUrl,
  detectarPortalProposta,
  formatCurrency,
  formatDate,
  getPortalFeeConfig,
  getPortalTheme,
  sanitizeHttpUrl,
} from "../data/seed";
import {
  deduplicateOpportunities,
  evaluateOpportunityCompatibility,
  expandRadarKeywordsWithSynonyms,
  matchesCnaeFilter,
  normalizeRadarText,
  type OpportunityCompatibilityResult,
} from "../lib/radarCompatibility";
import { RadarAtasVigentesPanel } from "./RadarAtasVigentesPanel";
import { RadarExpiringContractsPanel } from "./RadarExpiringContractsPanel";
import { RadarGazettesPanel } from "./RadarGazettesPanel";
import { RadarPcaPanel } from "./RadarPcaPanel";
import {
  addLocalDays,
  parseDateSafe,
  parseLocalDateEndOfDay,
  todayLocalISO,
} from "../lib/dates";
import type { PriceBankDataset } from "../lib/priceBank";
import {
  evaluateRadarOpportunitiesBatched,
  getOpportunityKey,
  scoreRadarOpportunityDeterministic,
  type RadarAdherenceContext,
} from "../lib/radarAdherence";
import { publishNotificationsBatch } from "../services/notificationHub";
import {
  buildAiLearnedPreferences,
  readRadarTriageFeedback,
  recordRadarTriageFeedback,
  removeRadarTriageFeedbackEntry,
  resetRadarTriageLearning,
  syncRadarTriageFeedbackFromSupabase,
} from "../lib/aiTriageLearning";
import type {
  ActiveRole,
  AiLearnedPreferences,
  CatalogProduct,
  CompanyProfile,
  ComplianceDoc,
  GlobalParams,
  InventoryItem,
  PortalFee,
  PublicOrgProfile,
  RadarAdherenceScore,
  RadarKeyword,
  RadarOpportunity,
  RadarSearchHistoryEntry,
  RadarTriageFeedbackEntry,
  RadarTriageRejectReason,
  RadarWatchlist,
  Supplier,
  UasgInfo,
} from "../types";

interface RadarViewProps {
  opportunities: RadarOpportunity[];
  portalFees: PortalFee[];
  radarMinVal: string;
  onChangeMinVal: (v: string) => void;
  radarMaxVal: string;
  onChangeMaxVal: (v: string) => void;
  radarUf: string;
  onChangeUf: (v: string) => void;
  radarMunicipio?: { nome: string; ibge: string } | null;
  onChangeMunicipio?: (m: { nome: string; ibge: string } | null) => void;
  radarPortalFilter: string;
  onChangePortalFilter: (v: string) => void;
  radarModalidade: string;
  onChangeModalidade: (v: string) => void;
  radarNiche: string;
  onChangeNiche: (v: string) => void;
  radarKeyword: string;
  onChangeKeyword: (v: string) => void;
  radarOrgao?: string;
  onChangeOrgao?: (v: string) => void;
  radarUasg?: string;
  onChangeUasg?: (v: string) => void;
  uasgInfo?: UasgInfo | null;
  uasgLoading?: boolean;
  uasgLookupError?: string;
  onLookupUasg?: (codigo: string) => void;
  onSearchRadarWithOverrides?: (opts: {
    pubStart?: string;
    pubEnd?: string;
    modalidade?: string;
    uasg?: string;
    orgao?: string;
  }) => void;
  onMonitorUasg?: (codigo: string) => void;
  onFilterByUasg?: (codigo: string) => void;
  onSearchMyUasgs?: () => void;
  uasgScanSummary?: {
    pagesScanned: number;
    daysWindow: number;
    totalMatches: number;
    hasMorePages?: boolean;
  } | null;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
  radarPubStart?: string;
  onChangePubStart?: (v: string) => void;
  radarPubEnd?: string;
  onChangePubEnd?: (v: string) => void;
  radarDeadlineFilter?: string;
  onChangeDeadlineFilter?: (v: string) => void;
  radarLoading: boolean;
  radarStatusBanner: { mode: "ready" | "live" | "fallback"; text: string };
  onSearchPNCP: () => void;
  onClearFilters: () => void;
  onOpenExternalImport: () => void;
  onImportOpportunity: (op: RadarOpportunity) => void;
  // "O que Eu Vendo", Auto-Refresh, Selo NOVO e Ficha PNCP
  radarKeywords?: RadarKeyword[];
  onAddRadarKeyword?: (termo: string, categoria?: string) => void;
  onToggleRadarKeyword?: (id: string) => void;
  onDeleteRadarKeyword?: (id: string) => void;
  autoRefreshMinutes?: number;
  onChangeAutoRefreshMinutes?: (minutes: number) => void;
  nextScanSecondsLeft?: number;
  lastScanTimeLabel?: string;
  newOpportunityIds?: string[];
  onlyNewMatches?: boolean;
  onToggleOnlyNewMatches?: (val: boolean) => void;
  onSelectOpportunityDetail?: (op: RadarOpportunity) => void;
  // Paginação e Carregamento em Lote
  radarPage?: number;
  radarTotalPages?: number;
  radarTotalRecords?: number;
  radarPageSize?: number;
  onGoToPage?: (page: number) => void;
  onLoadMorePages?: () => void;
  onLoadAllPages?: () => void;
  onCancelBatchLoad?: () => void;
  batchLoadingProgress?: { current: number; total: number } | null;
  // Etapa 4: Compatibilidade real, Favoritos, Watchlists & Alertas configuráveis
  inventory?: InventoryItem[];
  suppliers?: Supplier[];
  favoriteOpportunities?: RadarOpportunity[];
  onToggleFavorite?: (op: RadarOpportunity) => void;
  watchlists?: RadarWatchlist[];
  onSaveWatchlist?: (nome: string) => void;
  onApplyWatchlist?: (wl: RadarWatchlist) => void;
  onDeleteWatchlist?: (id: string) => void;
  onToggleWatchlistDigest?: (id: string) => void;
  expandSynonyms?: boolean;
  onToggleExpandSynonyms?: (val: boolean) => void;
  alertSoundEnabled?: boolean;
  onToggleAlertSound?: (val: boolean) => void;
  alertHighMatchOnly?: boolean;
  onToggleAlertHighMatchOnly?: (val: boolean) => void;
  apiSourceLabel?: string;
  lastConsultedAt?: string;
  onOpenPriceBankLookup?: (initialQuery?: string) => void;
  radarCnaeFilter?: string;
  onChangeCnaeFilter?: (v: string) => void;
  companyCnae?: string;
  radarHistory?: RadarSearchHistoryEntry[];
  apiFetch?: (input: string, init?: RequestInit & { skipForceLogoutOn401?: boolean }) => Promise<Response>;
  activeEmpresaId?: string;
  activeRole?: ActiveRole;
  company?: CompanyProfile;
  globalParams?: GlobalParams;
  complianceDocs?: ComplianceDoc[];
  catalogProducts?: CatalogProduct[];
  priceBankDataset?: PriceBankDataset;
  onUpdateGlobalParams?: (next: GlobalParams) => void;
  savedPublicOrgs?: PublicOrgProfile[];
  onFollowPublicOrg?: (org: PublicOrgProfile, goToCrm?: boolean) => void;
}

const IBGE_CITY_CACHE = new Map<string, Array<{ nome: string; ibge: string }>>();

function formatCountdownMMSS(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function RadarView({
  opportunities,
  portalFees,
  radarMinVal,
  onChangeMinVal,
  radarMaxVal,
  onChangeMaxVal,
  radarUf,
  onChangeUf,
  radarMunicipio = null,
  onChangeMunicipio,
  radarPortalFilter,
  onChangePortalFilter,
  radarModalidade,
  onChangeModalidade,
  radarNiche,
  onChangeNiche,
  radarKeyword,
  onChangeKeyword,
  radarOrgao = "",
  onChangeOrgao,
  radarUasg = "",
  onChangeUasg,
  uasgInfo = null,
  uasgLoading = false,
  uasgLookupError = "",
  onLookupUasg,
  onSearchRadarWithOverrides,
  onMonitorUasg,
  onFilterByUasg,
  onSearchMyUasgs,
  uasgScanSummary = null,
  onNotifyToast,
  radarPubStart = "",
  onChangePubStart,
  radarPubEnd = "",
  onChangePubEnd,
  radarDeadlineFilter = "TODAS",
  onChangeDeadlineFilter,
  radarLoading,
  radarStatusBanner,
  onSearchPNCP,
  onClearFilters,
  onOpenExternalImport,
  onImportOpportunity,
  radarKeywords = [],
  onAddRadarKeyword,
  onToggleRadarKeyword,
  onDeleteRadarKeyword,
  autoRefreshMinutes = 0,
  onChangeAutoRefreshMinutes,
  nextScanSecondsLeft = 0,
  lastScanTimeLabel = "",
  newOpportunityIds = [],
  onlyNewMatches = false,
  onToggleOnlyNewMatches,
  onSelectOpportunityDetail,
  radarPage = 1,
  radarTotalPages = 1,
  radarTotalRecords = 0,
  radarPageSize = 50,
  onGoToPage,
  onLoadMorePages,
  onLoadAllPages,
  onCancelBatchLoad,
  batchLoadingProgress = null,
  inventory = [],
  suppliers = [],
  favoriteOpportunities = [],
  onToggleFavorite,
  watchlists = [],
  onSaveWatchlist,
  onApplyWatchlist,
  onDeleteWatchlist,
  onToggleWatchlistDigest,
  expandSynonyms,
  onToggleExpandSynonyms,
  alertSoundEnabled = false,
  onToggleAlertSound,
  alertHighMatchOnly = false,
  onToggleAlertHighMatchOnly,
  apiSourceLabel = "API Oficial PNCP (pncp.gov.br)",
  lastConsultedAt = "",
  onOpenPriceBankLookup,
  radarCnaeFilter = "",
  onChangeCnaeFilter,
  companyCnae = "",
  radarHistory = [],
  apiFetch,
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  activeRole = "admin",
  company,
  globalParams,
  complianceDocs = [],
  catalogProducts = [],
  priceBankDataset,
  onUpdateGlobalParams,
  savedPublicOrgs = [],
  onFollowPublicOrg,
}: RadarViewProps) {
  const [radarModeTab, setRadarModeTab] = useState<
    "oportunidades" | "atas_vigentes" | "diarios_oficiais" | "contratos_vencendo" | "pca"
  >("oportunidades");
  const [localExpandSynonyms, setLocalExpandSynonyms] = useState<boolean>(true);
  const effectiveExpandSynonyms =
    typeof expandSynonyms === "boolean" ? expandSynonyms : localExpandSynonyms;
  const handleSynonymToggle = (nextVal: boolean) => {
    setLocalExpandSynonyms(nextVal);
    onToggleExpandSynonyms?.(nextVal);
  };
  const [newKwTerm, setNewKwTerm] = useState("");
  const [newKwCat, setNewKwCat] = useState("Geral");
  const [showKeywordsPanel, setShowKeywordsPanel] = useState(true);
  const [showHistoryPanel, setShowHistoryPanel] = useState(false);
  const [connectorsStatus, setConnectorsStatus] = useState<
    Array<{ id: string; name: string; status: string; modeLabel?: string }>
  >([]);
  const [jumpPageInput, setJumpPageInput] = useState(String(radarPage));
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [hideExpired, setHideExpired] = useState(false);
  const [compatibilityFilter, setCompatibilityFilter] = useState<"TODOS" | "Alto" | "Médio">("TODOS");
  const [minAdherenceFilter, setMinAdherenceFilter] = useState<number>(0);
  const [sortBy, setSortBy] = useState<
    "padrao" | "maior_aderencia" | "compatibilidade" | "encerramento" | "maior_valor" | "publicacao"
  >("padrao");
  const [watchlistName, setWatchlistName] = useState("");
  const [showWatchlistForm, setShowWatchlistForm] = useState(false);
  const [copiedUasgId, setCopiedUasgId] = useState<string | null>(null);
  const [selectedDateWindowDays, setSelectedDateWindowDays] = useState<number | null>(null);
  const [uasgInputText, setUasgInputText] = useState(radarUasg);
  const [uasgSuggestions, setUasgSuggestions] = useState<
    Array<{
      codigo: string;
      nome: string;
      orgaoNome: string;
      cnpj: string;
      municipio: string;
      uf: string;
      fonte: string;
    }>
  >([]);
  const [uasgSearchLoading, setUasgSearchLoading] = useState(false);
  const [showUasgDropdown, setShowUasgDropdown] = useState(false);
  const [adherenceMap, setAdherenceMap] = useState<Record<string, RadarAdherenceScore>>({});
  const [adherenceAiRunning, setAdherenceAiRunning] = useState(false);
  const [localAlertThreshold, setLocalAlertThreshold] = useState<number>(
    Number(globalParams?.radarAdherenceAlertThreshold ?? 70)
  );
  const [triageEntries, setTriageEntries] = useState<RadarTriageFeedbackEntry[]>(() =>
    readRadarTriageFeedback(activeEmpresaId)
  );
  const [showLearnedInspector, setShowLearnedInspector] = useState(false);
  const [rejectPopoverKey, setRejectPopoverKey] = useState<string | null>(null);

  useEffect(() => {
    setTriageEntries(readRadarTriageFeedback(activeEmpresaId));
    void syncRadarTriageFeedbackFromSupabase(activeEmpresaId).then((merged) => {
      setTriageEntries(merged);
    });
  }, [activeEmpresaId]);

  const learnedPreferences = useMemo<AiLearnedPreferences>(
    () => buildAiLearnedPreferences(triageEntries),
    [triageEntries]
  );

  const triageByOpKey = useMemo(() => {
    const map = new Map<string, RadarTriageFeedbackEntry>();
    for (const entry of triageEntries) {
      map.set(entry.opportunityKey, entry);
    }
    return map;
  }, [triageEntries]);

  const handleTriageApprove = async (op: RadarOpportunity) => {
    const key = getOpportunityKey(op);
    const res = await recordRadarTriageFeedback({
      empresaId: activeEmpresaId,
      opportunity: op,
      opportunityKey: key,
      decision: "approve",
      createdBy: company?.representante || "Equipe",
    });
    setTriageEntries(res.entries);
    setRejectPopoverKey(null);
    onNotifyToast?.("Feedback positivo salvo! A aderência da IA foi recalibrada.", "success");
  };

  const handleTriageReject = async (op: RadarOpportunity, reason: RadarTriageRejectReason) => {
    const key = getOpportunityKey(op);
    const res = await recordRadarTriageFeedback({
      empresaId: activeEmpresaId,
      opportunity: op,
      opportunityKey: key,
      decision: "reject",
      reason,
      createdBy: company?.representante || "Equipe",
    });
    setTriageEntries(res.entries);
    setRejectPopoverKey(null);
    onNotifyToast?.(`Descarte registrado (${reason}). Score da IA recalibrado.`, "info");
  };

  const handleUndoTriage = async (opKey: string) => {
    const res = await removeRadarTriageFeedbackEntry(activeEmpresaId, opKey);
    setTriageEntries(res.entries);
    setRejectPopoverKey(null);
    onNotifyToast?.("Decisão de triagem removida da memória da IA.", "info");
  };

  const handleResetLearning = async () => {
    const res = await resetRadarTriageLearning(activeEmpresaId);
    setTriageEntries(res.entries);
    setShowLearnedInspector(false);
    onNotifyToast?.("Calibração de aprendizado da IA reiniciada.", "info");
  };

  useEffect(() => {
    setLocalAlertThreshold(Number(globalParams?.radarAdherenceAlertThreshold ?? 70));
  }, [globalParams?.radarAdherenceAlertThreshold]);

  useEffect(() => {
    setJumpPageInput(String(radarPage));
  }, [radarPage]);

  useEffect(() => {
    setUasgInputText((prev) => {
      const prevDigits = prev.replace(/\D/g, "");
      if (radarUasg === prevDigits) return prev;
      return radarUasg;
    });
  }, [radarUasg]);

  useEffect(() => {
    if (!apiFetch || !showUasgDropdown) return;
    const raw = uasgInputText.trim();
    const digitsOnly = raw.replace(/\D/g, "");
    const hasLetters = /[a-zA-ZÀ-ÿ]/.test(raw);
    if (!raw || (hasLetters && raw.length < 2) || (!hasLetters && digitsOnly.length < 2)) {
      setUasgSuggestions([]);
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setUasgSearchLoading(true);
      const qs = new URLSearchParams({ q: raw });
      if (radarUf && radarUf !== "TODOS") qs.set("uf", radarUf);
      if (radarMunicipio?.nome) qs.set("municipio", radarMunicipio.nome);
      apiFetch(`/api/uasg/search?${qs.toString()}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!active || !data || !Array.isArray(data.items)) return;
          setUasgSuggestions(data.items);
        })
        .catch(() => {
          if (active) setUasgSuggestions([]);
        })
        .finally(() => {
          if (active) setUasgSearchLoading(false);
        });
    }, 320);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [uasgInputText, showUasgDropdown, radarUf, radarMunicipio?.nome, apiFetch]);

  useEffect(() => {
    if (!onLookupUasg) return;
    const digits = (radarUasg || "").replace(/\D/g, "").trim();
    if (!digits) {
      onLookupUasg("");
      return;
    }
    if (digits.length < 4) return;
    const currentKey = uasgInfo?.codigo
      ? uasgInfo.codigo.replace(/\D/g, "").replace(/^0+/, "") || uasgInfo.codigo
      : "";
    const targetKey = digits.replace(/^0+/, "") || digits;
    if (currentKey === targetKey) return;
    const timer = window.setTimeout(() => {
      onLookupUasg(digits);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [radarUasg, uasgInfo?.codigo, onLookupUasg]);

  useEffect(() => {
    if (!apiFetch) return;
    let active = true;
    apiFetch("/api/connectors")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.connectors)) return;
        setConnectorsStatus(data.connectors);
      })
      .catch(() => {
        // Silencioso: conectores são informativos
      });
    return () => {
      active = false;
    };
  }, [apiFetch]);

  // Cidades do estado selecionado (API pública do IBGE, com cache em memória)
  const [cityOptions, setCityOptions] = useState<Array<{ nome: string; ibge: string }>>([]);
  const [cityLoading, setCityLoading] = useState(false);
  const [cityError, setCityError] = useState(false);
  const [cityText, setCityText] = useState(radarMunicipio?.nome ?? "");

  useEffect(() => {
    setCityText(radarMunicipio?.nome ?? "");
  }, [radarMunicipio]);

  useEffect(() => {
    let active = true;
    const uf = (radarUf || "").toUpperCase();
    if (!uf || uf === "TODOS") {
      setCityOptions([]);
      setCityError(false);
      return;
    }
    const cached = IBGE_CITY_CACHE.get(uf);
    if (cached) {
      setCityOptions(cached);
      setCityError(false);
      return;
    }
    setCityLoading(true);
    setCityError(false);
    fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios?orderBy=nome`)
      .then((r) => {
        if (!r.ok) throw new Error(`IBGE ${r.status}`);
        return r.json() as Promise<Array<{ id: number; nome: string }>>;
      })
      .then((rows) => {
        const list = rows.map((m) => ({ nome: m.nome, ibge: String(m.id) }));
        IBGE_CITY_CACHE.set(uf, list);
        if (active) setCityOptions(list);
      })
      .catch(() => {
        if (active) {
          setCityOptions([]);
          setCityError(true);
        }
      })
      .finally(() => {
        if (active) setCityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [radarUf]);

  const handleCityTextChange = (text: string) => {
    setCityText(text);
    if (!onChangeMunicipio) return;
    if (!text.trim()) {
      onChangeMunicipio(null);
      return;
    }
    const norm = (t: string) =>
      t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    const hit = cityOptions.find((c) => norm(c.nome) === norm(text));
    if (hit) onChangeMunicipio(hit);
  };

  const activeKeywords = useMemo(() => radarKeywords.filter((k) => k.ativo), [radarKeywords]);
  const synonymExpansions = useMemo(
    () => expandRadarKeywordsWithSynonyms(activeKeywords.map((k) => k.termo)),
    [activeKeywords]
  );

  const adherenceContext = useMemo<RadarAdherenceContext>(
    () => ({
      activeRole,
      company,
      globalParams,
      catalogProducts,
      inventory,
      suppliers,
      activeKeywords,
      expandSynonyms: effectiveExpandSynonyms,
      complianceDocs,
      priceBankDataset,
      portalFees,
      learnedPreferences,
    }),
    [
      activeRole,
      company,
      globalParams,
      catalogProducts,
      inventory,
      suppliers,
      activeKeywords,
      effectiveExpandSynonyms,
      complianceDocs,
      priceBankDataset,
      portalFees,
      learnedPreferences,
    ]
  );

  useEffect(() => {
    const baseOps = deduplicateOpportunities([
      ...opportunities,
      ...favoriteOpportunities,
    ]);
    if (baseOps.length === 0) {
      setAdherenceMap({});
      return;
    }

    const controller = new AbortController();
    let mounted = true;
    setAdherenceAiRunning(catalogProducts.length > 0 && Boolean(apiFetch));

    void evaluateRadarOpportunitiesBatched({
      opportunities: baseOps,
      ctx: adherenceContext,
      empresaId: activeEmpresaId,
      apiFetch,
      concurrency: 2,
      maxAiEvaluations: 8,
      signal: controller.signal,
      onBatchUpdate: (scores) => {
        if (mounted) setAdherenceMap(scores);
      },
    })
      .then((finalScores) => {
        if (!mounted) return;
        setAdherenceMap(finalScores);
        const threshold = Math.max(10, Math.min(100, Number(localAlertThreshold) || 70));
        const alerts = baseOps
          .map((op) => ({ op, scoreObj: finalScores[getOpportunityKey(op)] }))
          .filter(
            (entry): entry is { op: RadarOpportunity; scoreObj: RadarAdherenceScore } =>
              Boolean(entry.scoreObj && entry.scoreObj.score >= threshold)
          )
          .slice(0, 12)
          .map(({ op, scoreObj }) => ({
            dedupKey: `radar-fit-${scoreObj.opportunityKey}`,
            modulo: "Radar de Oportunidades",
            severidade: (scoreObj.score >= 85 ? "critical" : "warning") as "critical" | "warning",
            canal: "in_app" as const,
            titulo: `Aderência ${scoreObj.score}/100: ${op.orgao.slice(0, 48)}`,
            mensagem: `${op.objeto.slice(0, 140)} · ${scoreObj.breakdown.motivos.slice(0, 2).join(" | ")}`,
            dados: {
              opportunityKey: scoreObj.opportunityKey,
              score: scoreObj.score,
              uf: op.uf,
            },
          }));
        if (alerts.length > 0) {
          void publishNotificationsBatch(activeEmpresaId, alerts);
        }
      })
      .finally(() => {
        if (mounted) setAdherenceAiRunning(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [
    opportunities,
    favoriteOpportunities,
    adherenceContext,
    activeEmpresaId,
    apiFetch,
    catalogProducts.length,
    localAlertThreshold,
  ]);
  const newIdSet = useMemo(() => new Set(newOpportunityIds), [newOpportunityIds]);
  const favoriteKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const f of favoriteOpportunities) {
      set.add(String(f.numeroControlePNCP || f.id).trim().toUpperCase());
      set.add(String(f.id).trim().toUpperCase());
    }
    return set;
  }, [favoriteOpportunities]);

  const isFavoriteOp = (op: RadarOpportunity) => {
    const k1 = String(op.numeroControlePNCP || "").trim().toUpperCase();
    const k2 = String(op.id || "").trim().toUpperCase();
    return (k1 && favoriteKeySet.has(k1)) || (k2 && favoriteKeySet.has(k2));
  };

  const handleAddKeywordSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newKwTerm.trim() || !onAddRadarKeyword) return;
    onAddRadarKeyword(newKwTerm.trim(), newKwCat);
    setNewKwTerm("");
  };

  const handleWatchlistSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!onSaveWatchlist) return;
    const cleanName = watchlistName.trim();
    if (!cleanName) return;
    onSaveWatchlist(cleanName);
    setWatchlistName("");
    setShowWatchlistForm(false);
  };

  const enrichedOpportunities = useMemo(() => {
    const baseSource = onlyFavorites
      ? deduplicateOpportunities(favoriteOpportunities)
      : deduplicateOpportunities(opportunities);

    const orgaoNorm = normalizeRadarText(radarOrgao);
    const uasgClean = String(radarUasg || "").replace(/\D/g, "").replace(/^0+/, "");

    const withMeta: Array<{
      op: RadarOpportunity;
      detectedPortal: string;
      compat: OpportunityCompatibilityResult;
      adherence: RadarAdherenceScore;
    }> = [];

    for (const op of baseSource) {
      if (onlyNewMatches && !onlyFavorites && !newIdSet.has(op.id)) continue;

      const detectedPortal = detectarPortalProposta(op);
      if (radarPortalFilter !== "TODOS") {
        if (detectedPortal !== radarPortalFilter && op.portal !== radarPortalFilter) continue;
      }

      if (uasgClean) {
        const opUasgClean = String(op.unidadeCodigo || "")
          .replace(/\D/g, "")
          .replace(/^0+/, "");
        if (!opUasgClean || opUasgClean !== uasgClean) continue;
      }

      if (orgaoNorm) {
        const hayOrgao = normalizeRadarText(`${op.orgao} ${op.cnpjOrgao} ${op.unidadeNome || ""}`);
        if (!hayOrgao.includes(orgaoNorm)) continue;
      }

      if (radarPubStart && op.dataPublicacaoPncp) {
        const pubYmd = op.dataPublicacaoPncp.slice(0, 10);
        if (pubYmd < radarPubStart) continue;
      }
      if (radarPubEnd && op.dataPublicacaoPncp) {
        const pubYmd = op.dataPublicacaoPncp.slice(0, 10);
        if (pubYmd > radarPubEnd) continue;
      }

      const compat = evaluateOpportunityCompatibility(
        op,
        inventory,
        suppliers,
        activeKeywords,
        portalFees,
        detectedPortal,
        { expandSynonyms: effectiveExpandSynonyms }
      );

      if (hideExpired && compat.deadline.isExpired) continue;

      if (radarDeadlineFilter === "ABERTAS" && compat.deadline.isExpired) continue;
      if (
        radarDeadlineFilter === "48H" &&
        (compat.deadline.isExpired ||
          compat.deadline.hoursLeft === null ||
          compat.deadline.hoursLeft > 48)
      ) {
        continue;
      }
      if (
        radarDeadlineFilter === "7D" &&
        (compat.deadline.isExpired ||
          compat.deadline.hoursLeft === null ||
          compat.deadline.hoursLeft > 168)
      ) {
        continue;
      }
      if (
        radarDeadlineFilter === "30D" &&
        (compat.deadline.isExpired ||
          compat.deadline.hoursLeft === null ||
          compat.deadline.hoursLeft > 720)
      ) {
        continue;
      }

      if (compatibilityFilter === "Alto" && compat.level !== "Alto") continue;
      if (compatibilityFilter === "Médio" && compat.level === "Baixo") continue;
      if (radarCnaeFilter.trim() && !matchesCnaeFilter(op, radarCnaeFilter)) continue;

      const opKey = getOpportunityKey(op);
      const adherence =
        adherenceMap[opKey] || scoreRadarOpportunityDeterministic(op, adherenceContext);

      if (minAdherenceFilter > 0 && adherence.score < minAdherenceFilter) continue;

      withMeta.push({ op, detectedPortal, compat, adherence });
    }

    if (sortBy === "maior_aderencia") {
      withMeta.sort((a, b) => b.adherence.score - a.adherence.score);
    } else if (sortBy === "compatibilidade") {
      withMeta.sort((a, b) => b.compat.score - a.compat.score);
    } else if (sortBy === "encerramento") {
      withMeta.sort((a, b) => {
        const ta =
          (a.op.dataEncerramento
            ? (parseLocalDateEndOfDay(a.op.dataEncerramento) || parseDateSafe(a.op.dataEncerramento))?.getTime()
            : undefined) ?? Number.MAX_SAFE_INTEGER;
        const tb =
          (b.op.dataEncerramento
            ? (parseLocalDateEndOfDay(b.op.dataEncerramento) || parseDateSafe(b.op.dataEncerramento))?.getTime()
            : undefined) ?? Number.MAX_SAFE_INTEGER;
        return ta - tb;
      });
    } else if (sortBy === "maior_valor") {
      withMeta.sort((a, b) => (Number(b.op.valorEstimado) || 0) - (Number(a.op.valorEstimado) || 0));
    } else if (sortBy === "publicacao") {
      withMeta.sort((a, b) => {
        const ta =
          (a.op.dataPublicacaoPncp ? parseDateSafe(a.op.dataPublicacaoPncp)?.getTime() : undefined) ?? 0;
        const tb =
          (b.op.dataPublicacaoPncp ? parseDateSafe(b.op.dataPublicacaoPncp)?.getTime() : undefined) ?? 0;
        return tb - ta;
      });
    }

    return withMeta;
  }, [
    opportunities,
    favoriteOpportunities,
    onlyFavorites,
    onlyNewMatches,
    newIdSet,
    radarPortalFilter,
    radarOrgao,
    radarUasg,
    radarPubStart,
    radarPubEnd,
    hideExpired,
    radarDeadlineFilter,
    compatibilityFilter,
    radarCnaeFilter,
    sortBy,
    inventory,
    suppliers,
    activeKeywords,
    portalFees,
    adherenceMap,
    adherenceContext,
    minAdherenceFilter,
    effectiveExpandSynonyms,
  ]);

  const highCompatibilityCount = useMemo(
    () => enrichedOpportunities.filter((item) => item.compat.level === "Alto").length,
    [enrichedOpportunities]
  );

  const newMatchesCount = useMemo(
    () =>
      opportunities.filter((op) => {
        if (!newIdSet.has(op.id)) return false;
        const compat = evaluateOpportunityCompatibility(
          op,
          inventory,
          suppliers,
          activeKeywords,
          portalFees,
          undefined,
          { expandSynonyms: effectiveExpandSynonyms }
        );
        return activeKeywords.length === 0
          ? compat.level !== "Baixo"
          : compat.matchedKeywords.length > 0 || compat.level === "Alto";
      }).length,
    [
      opportunities,
      newIdSet,
      inventory,
      suppliers,
      activeKeywords,
      portalFees,
      effectiveExpandSynonyms,
    ]
  );

  const formattedConsultedAt = lastConsultedAt
    ? new Date(lastConsultedAt).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : lastScanTimeLabel || "";

  return (
    <div className="space-y-6">
      {/* CABEÇALHO */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-emerald-700">
            API Pública PNCP · Lei 14.133/2021
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
            Radar de Oportunidades (Compras.gov / PNCP)
          </h1>
          <p className="text-sm text-slate-600">
            Monitore editais compatíveis com seu estoque, fornecedores e palavras-chave, acompanhe
            watchlists e importe itens com 1 clique.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenPriceBankLookup && (
            <button
              type="button"
              onClick={() => onOpenPriceBankLookup(radarKeyword || "")}
              className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition whitespace-nowrap shrink-0"
            >
              <Database className="w-4 h-4 text-[#0077FF]" /> Consultar Banco de Preços
            </button>
          )}
          <button
            type="button"
            onClick={onOpenExternalImport}
            className="px-4 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 text-[#00D4AA]" /> Cadastrar / Importar Manualmente
          </button>
          <button
            type="button"
            onClick={onSearchPNCP}
            disabled={radarLoading}
            className="px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs disabled:opacity-60 cursor-pointer transition whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${radarLoading ? "animate-spin" : ""}`} />
            {radarLoading ? "Buscando..." : "Atualizar Agora"}
          </button>
        </div>
      </div>

      {/* SELETOR DE MODO DO RADAR: OPORTUNIDADES, ATAS/CARONA, DIÁRIOS, CONTRATOS VENCENDO E PCA */}
      <div className="bg-white p-1.5 rounded-xl border border-slate-200 inline-flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setRadarModeTab("oportunidades")}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
            radarModeTab === "oportunidades"
              ? "bg-[#041128] text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Radar className="w-3.5 h-3.5 text-[#00D4AA]" />
          Oportunidades & Editais (PNCP)
        </button>
        <button
          type="button"
          onClick={() => setRadarModeTab("atas_vigentes")}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
            radarModeTab === "atas_vigentes"
              ? "bg-[#041128] text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#00A3FF]" />
          Atas Vigentes & Carona (PNCP)
        </button>
        <button
          type="button"
          onClick={() => setRadarModeTab("diarios_oficiais")}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
            radarModeTab === "diarios_oficiais"
              ? "bg-[#041128] text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Newspaper className="w-3.5 h-3.5 text-indigo-500" />
          Diários Oficiais
        </button>
        <button
          type="button"
          onClick={() => setRadarModeTab("contratos_vencendo")}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
            radarModeTab === "contratos_vencendo"
              ? "bg-[#041128] text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Clock className="w-3.5 h-3.5 text-amber-500" />
          Contratos Vencendo
        </button>
        <button
          type="button"
          onClick={() => setRadarModeTab("pca")}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
            radarModeTab === "pca"
              ? "bg-[#041128] text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Compass className="w-3.5 h-3.5 text-emerald-500" />
          Radar de PCA (PNCP)
        </button>
      </div>

      {radarModeTab === "atas_vigentes" ? (
        <RadarAtasVigentesPanel
          activeRole={activeRole}
          empresaId={activeEmpresaId}
          currentActorName={company?.representante || "Equipe NEXLIC"}
          company={company}
          apiFetch={apiFetch}
          initialKeyword={radarKeyword}
          initialUf={radarUf}
          initialOrgao={radarOrgao}
          onNotifyToast={onNotifyToast}
        />
      ) : radarModeTab === "diarios_oficiais" ? (
        <RadarGazettesPanel
          empresaId={activeEmpresaId}
          apiFetch={apiFetch}
          radarKeywords={radarKeywords}
          initialUf={radarUf}
          onNotifyToast={onNotifyToast}
        />
      ) : radarModeTab === "contratos_vencendo" ? (
        <RadarExpiringContractsPanel
          empresaId={activeEmpresaId}
          apiFetch={apiFetch}
          initialKeyword={radarKeyword}
          initialUf={radarUf}
          onImportOpportunity={(op) => {
            onImportOpportunity(op);
            setRadarModeTab("oportunidades");
          }}
          onNotifyToast={onNotifyToast}
        />
      ) : radarModeTab === "pca" ? (
        <RadarPcaPanel
          apiFetch={apiFetch}
          initialKeyword={radarKeyword}
          initialUf={radarUf}
          savedOrgs={savedPublicOrgs}
          onFollowOrg={onFollowPublicOrg}
          onNotifyToast={onNotifyToast}
        />
      ) : (
        <>
      {/* MONITORAMENTO AUTOMÁTICO, ALERTAS CONFIGURÁVEIS & FAVORITOS */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#005FCC]" />
            <span className="font-bold text-slate-800">Monitoramento:</span>
            {onChangeAutoRefreshMinutes && (
              <select
                value={autoRefreshMinutes}
                onChange={(e) => onChangeAutoRefreshMinutes(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
              >
                <option value={0}>Manual</option>
                <option value={2}>A cada 2 min</option>
                <option value={5}>A cada 5 min</option>
                <option value={15}>A cada 15 min</option>
                <option value={30}>A cada 30 min</option>
              </select>
            )}
          </div>

          {autoRefreshMinutes > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-[#0062D6] border border-blue-200 font-bold tabular-nums">
              Próxima varredura em {formatCountdownMMSS(nextScanSecondsLeft)}
            </span>
          )}

          {onToggleAlertSound && (
            <button
              type="button"
              onClick={() => onToggleAlertSound(!alertSoundEnabled)}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap shrink-0 ${
                alertSoundEnabled
                  ? "bg-blue-50 border-blue-200 text-[#005FCC]"
                  : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
              title="Ativar ou silenciar alerta sonoro para novas oportunidades"
            >
              {alertSoundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              {alertSoundEnabled ? "Alerta sonoro ativo" : "Alerta sonoro silenciado"}
            </button>
          )}

          {onToggleAlertHighMatchOnly && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 font-semibold select-none">
              <input
                type="checkbox"
                checked={alertHighMatchOnly}
                onChange={(e) => onToggleAlertHighMatchOnly(e.target.checked)}
                className="rounded border-slate-300 text-[#0077FF]"
              />
              Alertar apenas matches relevantes
            </label>
          )}

          <div className="flex items-center gap-1.5 text-slate-700 font-semibold">
            <span>Alertar aderência ≥</span>
            <input
              type="number"
              min={10}
              max={100}
              step={5}
              value={localAlertThreshold}
              onChange={(e) => {
                const nextVal = Math.max(10, Math.min(100, Number(e.target.value) || 70));
                setLocalAlertThreshold(nextVal);
                if (globalParams && onUpdateGlobalParams) {
                  onUpdateGlobalParams({
                    ...globalParams,
                    radarAdherenceAlertThreshold: nextVal,
                  });
                }
              }}
              className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold tabular-nums text-center"
            />
            <span className="text-slate-500">pts</span>
            {adherenceAiRunning && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#005FCC] text-[10px] font-bold">
                <RefreshCw className="w-3 h-3 animate-spin" /> IA Catálogo
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {newOpportunityIds.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold tabular-nums">
              <BellRing className="w-3.5 h-3.5 text-emerald-600" />
              {newOpportunityIds.length} novidade(s)
              {activeKeywords.length > 0 && ` · ${newMatchesCount} match(es)`}
            </span>
          )}

          {onToggleOnlyNewMatches && (
            <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-slate-700 select-none">
              <input
                type="checkbox"
                checked={onlyNewMatches}
                onChange={(e) => {
                  setOnlyFavorites(false);
                  onToggleOnlyNewMatches(e.target.checked);
                }}
                className="rounded border-slate-300 text-[#0077FF]"
              />
              Novos ({newOpportunityIds.length})
            </label>
          )}

          <button
            type="button"
            onClick={() => setOnlyFavorites((prev) => !prev)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap shrink-0 ${
              onlyFavorites
                ? "bg-amber-50 border-amber-300 text-amber-800"
                : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Star
              className={`w-3.5 h-3.5 ${
                onlyFavorites ? "fill-amber-500 text-amber-500" : "text-amber-500"
              }`}
            />
            Favoritos ({favoriteOpportunities.length})
          </button>
        </div>
      </div>

      {/* WATCHLISTS PERSONALIZADAS & MINHAS UASGs MONITORADAS */}
      {(onSaveWatchlist || watchlists.length > 0) && (() => {
        const monitoredUasgWatchlists = watchlists.filter((w) => Boolean(w.uasg));
        return (
          <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-[#005FCC]" />
                <div>
                  <h2 className="text-xs sm:text-sm font-bold text-slate-900">
                    Watchlists &amp; UASGs Monitoradas
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Salve combinações de filtros ou monitore UASGs específicas com sincronização na equipe.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {monitoredUasgWatchlists.length > 0 && onSearchMyUasgs && (
                  <button
                    type="button"
                    disabled={radarLoading}
                    onClick={() => {
                      setOnlyFavorites(false);
                      onSearchMyUasgs();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" />
                    Buscar nas minhas UASGs ({monitoredUasgWatchlists.length})
                  </button>
                )}
                {onSaveWatchlist && (
                  <button
                    type="button"
                    onClick={() => setShowWatchlistForm((p) => !p)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#005FCC]" />
                    {showWatchlistForm ? "Cancelar" : "Salvar Busca como Watchlist"}
                  </button>
                )}
              </div>
            </div>

            {showWatchlistForm && onSaveWatchlist && (
              <form onSubmit={handleWatchlistSubmit} className="flex flex-col sm:flex-row gap-2 text-xs pt-1">
                <input
                  type="text"
                  value={watchlistName}
                  onChange={(e) => setWatchlistName(e.target.value)}
                  placeholder="Nome da Watchlist (ex: Dispensas TI SP até 50k)"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  required
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  Salvar Watchlist Atual
                </button>
              </form>
            )}

            {monitoredUasgWatchlists.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Minhas UASGs:
                </span>
                {monitoredUasgWatchlists.map((wl) => (
                  <div
                    key={`uasg-chip-${wl.id}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-xs text-[#041128]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyFavorites(false);
                        onApplyWatchlist?.(wl);
                      }}
                      className="font-bold hover:text-[#005FCC] cursor-pointer"
                      title={`Filtrar pela UASG ${wl.uasg}`}
                    >
                      UASG {wl.uasg}
                      {wl.nome && !wl.nome.startsWith("UASG ") ? ` · ${wl.nome}` : ""}
                    </button>
                    {onDeleteWatchlist && (
                      <button
                        type="button"
                        onClick={() => onDeleteWatchlist(wl.id)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Remover UASG monitorada"
                        aria-label={`Remover UASG ${wl.uasg}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {watchlists.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                Nenhuma watchlist ou UASG monitorada ainda. Informe uma UASG e clique em &quot;Monitorar esta UASG&quot; ou salve sua busca.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {watchlists.map((wl) => (
                  <div
                    key={wl.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyFavorites(false);
                        onApplyWatchlist?.(wl);
                      }}
                      className="font-bold text-[#041128] hover:text-[#005FCC] cursor-pointer text-left"
                      title="Aplicar filtros e pesquisar no PNCP"
                    >
                      {wl.nome}
                      <span className="text-[11px] font-normal text-slate-500 ml-1.5">
                        {[
                          wl.uasg ? `UASG ${wl.uasg}` : null,
                          wl.uf !== "TODOS" ? wl.uf : "BR",
                          wl.modalidade === "8" ? "Dispensa" : wl.modalidade === "6" ? "Pregão" : "Todas",
                          wl.keyword || wl.orgao || null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </button>
                    {onToggleWatchlistDigest && (
                      <button
                        type="button"
                        onClick={() => onToggleWatchlistDigest(wl.id)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer transition ${
                          wl.boletimDiarioAtivo !== false
                            ? "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                            : "bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200"
                        }`}
                        title={
                          wl.boletimDiarioAtivo !== false
                            ? "Assinada no Boletim Diário (clique para pausar)"
                            : "Boletim Diário pausado (clique para assinar)"
                        }
                      >
                        {wl.boletimDiarioAtivo !== false ? (
                          <Bell className="w-3 h-3" />
                        ) : (
                          <BellOff className="w-3 h-3" />
                        )}
                        Boletim
                      </button>
                    )}
                    {onDeleteWatchlist && (
                      <button
                        type="button"
                        onClick={() => onDeleteWatchlist(wl.id)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer p-0.5"
                        title="Excluir Watchlist"
                        aria-label={`Excluir watchlist ${wl.nome}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* O QUE EU VENDO (PALAVRAS-CHAVE) */}
      {onAddRadarKeyword && (
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#005FCC]" />
              <div>
                <h2 className="text-xs sm:text-sm font-bold text-slate-900">
                  O que Eu Vendo (Palavras-Chave, Linhas & CATMAT)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Combinado automaticamente com seu Estoque ({inventory.length} itens) e Fornecedores (
                  {suppliers.length}) para calcular compatibilidade real.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowKeywordsPanel((p) => !p)}
              className="text-xs font-bold text-[#005FCC] hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              {showKeywordsPanel ? "Recolher" : `Expandir (${radarKeywords.length})`}
            </button>
          </div>

          {showKeywordsPanel && (
            <div className="space-y-3 pt-1">
              <form
                onSubmit={handleAddKeywordSubmit}
                className="flex flex-col sm:flex-row gap-2 text-xs"
              >
                <input
                  type="text"
                  value={newKwTerm}
                  onChange={(e) => setNewKwTerm(e.target.value)}
                  placeholder="Ex: papel a4, detergente, notebook, ssd, toner, limpeza..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
                <select
                  value={newKwCat}
                  onChange={(e) => setNewKwCat(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="Geral">Geral / CATMAT</option>
                  <option value="Material de Escritório">Material de Escritório</option>
                  <option value="Material de Limpeza">Material de Limpeza</option>
                  <option value="Eletrônicos / Informática">Eletrônicos / Informática</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 text-[#00D4AA]" /> Adicionar Termo
                </button>
              </form>

              {radarKeywords.length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  Nenhuma palavra-chave cadastrada ainda. Adicione os produtos ou códigos que sua
                  empresa fornece.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {radarKeywords.map((kw) => (
                    <div
                      key={kw.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition ${
                        kw.ativo
                          ? "bg-blue-50 border-blue-200 text-[#041128]"
                          : "bg-slate-100 border-slate-200 text-slate-400 line-through"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleRadarKeyword?.(kw.id)}
                        title={kw.ativo ? "Desativar filtro" : "Ativar filtro"}
                        className="cursor-pointer hover:opacity-80"
                      >
                        {kw.termo}
                        {kw.categoria && kw.categoria !== "Geral" ? ` · ${kw.categoria}` : ""}
                      </button>
                      {onDeleteRadarKeyword && (
                        <button
                          type="button"
                          onClick={() => onDeleteRadarKeyword(kw.id)}
                          title="Remover termo"
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* BUSCA AMPLIADA POR SINÔNIMOS */}
              <div className="pt-2 border-t border-slate-100 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-[#041128] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={effectiveExpandSynonyms}
                      onChange={(e) => handleSynonymToggle(e.target.checked)}
                      className="rounded border-slate-300 text-[#0077FF]"
                    />
                    <Sparkles className="w-3.5 h-3.5 text-[#0077FF]" />
                    Busca Ampliada por Sinônimos (expande termos correlatos do mercado público)
                  </label>
                  <span className="text-[11px] text-slate-500">
                    {effectiveExpandSynonyms
                      ? "Ativo: combina cada palavra-chave com sinônimos setoriais."
                      : "Desativado: apenas correspondência literal."}
                  </span>
                </div>
                {effectiveExpandSynonyms && synonymExpansions.some((s) => s.expandedTerms.length > 0) && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 space-y-1">
                    {synonymExpansions
                      .filter((s) => s.expandedTerms.length > 0)
                      .slice(0, 4)
                      .map((item) => (
                        <div key={item.original}>
                          <strong className="text-[#041128]">{item.original}:</strong>{" "}
                          {item.expandedTerms.slice(0, 6).join(", ")}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* BARRA DE ACESSO RÁPIDO AOS PORTAIS + FILTROS COMPLETOS */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setOnlyFavorites(false);
          onSearchPNCP();
        }}
        className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4"
      >
        <div className="space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <ExternalLink className="w-3.5 h-3.5" /> Acesso Rápido aos Portais de Disputa:
          </span>
          <div className="flex flex-wrap gap-2">
            {PORTAL_LINKS.map((p) => (
              <a
                key={p.name}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition hover:opacity-85 ${p.color}`}
              >
                {p.name}
              </a>
            ))}
          </div>
        </div>

        {/* Linha 1 de Filtros */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Portal de Disputa</label>
            <select
              value={radarPortalFilter}
              onChange={(e) => onChangePortalFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="TODOS">Todos os Portais</option>
              {PORTAL_LINKS.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Modalidade (Lei 14.133)
            </label>
            <select
              value={radarModalidade}
              onChange={(e) => onChangeModalidade(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="8">8 — Dispensa Eletrônica</option>
              <option value="6">6 — Pregão Eletrônico</option>
              <option value="TODOS">Todas as Modalidades</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Estado / UF</label>
            <select
              value={radarUf}
              onChange={(e) => {
                onChangeUf(e.target.value);
                onChangeMunicipio?.(null);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="TODOS">Todo o Brasil</option>
              <option value="AC">Acre (AC)</option>
              <option value="AL">Alagoas (AL)</option>
              <option value="AP">Amapá (AP)</option>
              <option value="AM">Amazonas (AM)</option>
              <option value="BA">Bahia (BA)</option>
              <option value="CE">Ceará (CE)</option>
              <option value="DF">Distrito Federal (DF)</option>
              <option value="ES">Espírito Santo (ES)</option>
              <option value="GO">Goiás (GO)</option>
              <option value="MA">Maranhão (MA)</option>
              <option value="MT">Mato Grosso (MT)</option>
              <option value="MS">Mato Grosso do Sul (MS)</option>
              <option value="MG">Minas Gerais (MG)</option>
              <option value="PA">Pará (PA)</option>
              <option value="PB">Paraíba (PB)</option>
              <option value="PR">Paraná (PR)</option>
              <option value="PE">Pernambuco (PE)</option>
              <option value="PI">Piauí (PI)</option>
              <option value="RJ">Rio de Janeiro (RJ)</option>
              <option value="RN">Rio Grande do Norte (RN)</option>
              <option value="RS">Rio Grande do Sul (RS)</option>
              <option value="RO">Rondônia (RO)</option>
              <option value="RR">Roraima (RR)</option>
              <option value="SC">Santa Catarina (SC)</option>
              <option value="SP">São Paulo (SP)</option>
              <option value="SE">Sergipe (SE)</option>
              <option value="TO">Tocantins (TO)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Cidade {cityLoading ? "(carregando...)" : ""}
            </label>
            <input
              type="text"
              list="radar-cidades-list"
              disabled={radarUf === "TODOS" || !onChangeMunicipio}
              placeholder={
                radarUf === "TODOS"
                  ? "Escolha um estado primeiro"
                  : cityError
                    ? "Lista indisponível — digite a cidade"
                    : "Todas as cidades ou digite..."
              }
              value={cityText}
              onChange={(e) => handleCityTextChange(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"
            />
            <datalist id="radar-cidades-list">
              {cityOptions.map((c) => (
                <option key={c.ibge} value={c.nome} />
              ))}
            </datalist>
            {cityText.trim() && !radarMunicipio && cityOptions.length > 0 && (
              <p className="text-[10px] text-amber-600 mt-0.5 font-semibold">
                Selecione uma cidade da lista para aplicar o filtro.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Valor Mínimo (R$)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Sem mínimo"
              value={radarMinVal}
              onChange={(e) => onChangeMinVal(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Valor Máximo (R$)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Sem máximo"
              value={radarMaxVal}
              onChange={(e) => onChangeMaxVal(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
            />
          </div>
        </div>

        {/* Linha 2 de Filtros: UASG (Principal), Datas, Prazo, Palavra-chave (Objeto), Compatibilidade */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="relative">
            <label className="block text-xs font-bold text-[#041128] mb-1">
              UASG / Órgão / CNPJ (Autocomplete)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                placeholder="Código (ex: 160001), nome do órgão ou CNPJ..."
                value={uasgInputText}
                onFocus={() => setShowUasgDropdown(true)}
                onBlur={() => {
                  window.setTimeout(() => setShowUasgDropdown(false), 180);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setUasgInputText(val);
                  setShowUasgDropdown(true);
                  const hasLetters = /[a-zA-ZÀ-ÿ]/.test(val);
                  const digitsOnly = val.replace(/\D/g, "");
                  if (!val.trim()) {
                    onChangeUasg?.("");
                    setUasgSuggestions([]);
                    return;
                  }
                  if (!hasLetters && digitsOnly.length <= 10) {
                    onChangeUasg?.(digitsOnly);
                    if (
                      digitsOnly.length >= 4 &&
                      !radarPubStart &&
                      !radarPubEnd &&
                      onChangePubStart &&
                      onChangePubEnd
                    ) {
                      const endIso = todayLocalISO();
                      onChangePubStart(addLocalDays(endIso, -30));
                      onChangePubEnd(endIso);
                      setSelectedDateWindowDays(30);
                    }
                  }
                }}
                className="w-full min-w-[140px] px-3 py-2 rounded-xl border border-[#0077FF]/50 focus:border-[#0077FF] text-xs font-semibold bg-blue-50/30"
              />
              {radarUasg.trim().length >= 4 && onLookupUasg && (
                <button
                  type="button"
                  disabled={uasgLoading}
                  onClick={() => onLookupUasg(radarUasg.trim())}
                  title="Localizar e validar nome/CNPJ desta UASG no Compras.gov.br (SIASG)"
                  className="px-2.5 py-2 rounded-xl border border-[#0077FF]/40 bg-blue-50 hover:bg-blue-100 text-[#005FCC] text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {uasgLoading ? "..." : "Localizar"}
                </button>
              )}
              {radarUasg.trim() && onMonitorUasg && (
                <button
                  type="button"
                  onClick={() => onMonitorUasg(radarUasg.trim())}
                  title="Monitorar esta UASG na sua lista sincronizada"
                  className="px-2.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  Monitorar
                </button>
              )}
            </div>

            {showUasgDropdown && (uasgSearchLoading || uasgSuggestions.length > 0) && (
              <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-xl border border-slate-200 bg-white shadow-lg max-h-64 overflow-y-auto text-xs divide-y divide-slate-100">
                {uasgSearchLoading && (
                  <div className="px-3 py-2.5 text-slate-500 font-semibold flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#0077FF]" />
                    Buscando unidades no SIASG e histórico local...
                  </div>
                )}
                {!uasgSearchLoading &&
                  uasgSuggestions.map((item) => (
                    <button
                      key={`${item.codigo}-${item.cnpj}`}
                      type="button"
                      onMouseDown={(ev) => {
                        ev.preventDefault();
                        setUasgInputText(item.codigo);
                        setShowUasgDropdown(false);
                        onChangeUasg?.(item.codigo);
                        const endIso = radarPubEnd || todayLocalISO();
                        const startIso = radarPubStart || addLocalDays(endIso, -30);
                        if (!radarPubStart || !radarPubEnd) {
                          onChangePubStart?.(startIso);
                          onChangePubEnd?.(endIso);
                          setSelectedDateWindowDays(30);
                        }
                        onLookupUasg?.(item.codigo);
                        onSearchRadarWithOverrides?.({
                          uasg: item.codigo,
                          orgao: "",
                          pubStart: startIso,
                          pubEnd: endIso,
                        });
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-blue-50/80 transition flex items-start justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <strong className="text-slate-900 block truncate">
                          UASG {item.codigo} · {item.nome}
                        </strong>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {item.orgaoNome || "Órgão público"}
                          {item.municipio || item.uf
                            ? ` · ${[item.municipio, item.uf].filter(Boolean).join("/")}`
                            : ""}
                          {item.cnpj ? ` · CNPJ ${item.cnpj}` : ""}
                        </span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-bold text-slate-600 uppercase shrink-0">
                        {item.fonte}
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Publicado de</label>
            <input
              type="date"
              value={radarPubStart}
              onChange={(e) => {
                setSelectedDateWindowDays(null);
                onChangePubStart?.(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Publicado até</label>
            <input
              type="date"
              value={radarPubEnd}
              onChange={(e) => {
                setSelectedDateWindowDays(null);
                onChangePubEnd?.(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Prazo de Propostas
            </label>
            <select
              value={radarDeadlineFilter}
              onChange={(e) => onChangeDeadlineFilter?.(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="TODAS">Todos os Prazos</option>
              <option value="ABERTAS">Somente Abertas</option>
              <option value="48H">Encerram em até 48h</option>
              <option value="7D">Encerram em até 7 dias</option>
              <option value="30D">Encerram em até 30 dias</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Compatibilidade
            </label>
            <select
              value={compatibilityFilter}
              onChange={(e) =>
                setCompatibilityFilter(e.target.value as "TODOS" | "Alto" | "Médio")
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="TODOS">Todas ({opportunities.length})</option>
              <option value="Alto">Alta Compatibilidade ({highCompatibilityCount})</option>
              <option value="Médio">Média ou Alta</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Palavra-chave (apenas Objeto)
            </label>
            <input
              type="text"
              placeholder="Ex: papel, ssd, limpeza..."
              value={radarKeyword}
              onChange={(e) => onChangeKeyword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
        </div>

        {/* Atalhos de Janela de Datas, Aviso UASG, Chip UASG Resolvida & Opção Secundária de Órgão */}
        <div className="space-y-2.5 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 mr-1">Período da pesquisa:</span>
              {[7, 30, 90, 180].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    const endIso = todayLocalISO();
                    onChangePubStart?.(addLocalDays(endIso, -days));
                    onChangePubEnd?.(endIso);
                    setSelectedDateWindowDays(days);
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                    selectedDateWindowDays === days
                      ? "bg-[#041128] border-[#041128] text-white"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {days} dias
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {onChangeCnaeFilter && (
                <div className="flex items-center gap-1.5 text-xs">
                  <Building2 className="w-3.5 h-3.5 text-[#005FCC] shrink-0" />
                  <input
                    type="text"
                    value={radarCnaeFilter}
                    onChange={(e) => onChangeCnaeFilter(e.target.value)}
                    placeholder="Filtro por CNAE / Ramo..."
                    className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white w-44"
                  />
                  {companyCnae && radarCnaeFilter !== companyCnae && (
                    <button
                      type="button"
                      onClick={() => onChangeCnaeFilter(companyCnae)}
                      className="px-2 py-1 rounded-lg bg-blue-50 border border-blue-200 text-[#005FCC] text-[11px] font-bold hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                    >
                      Usar CNAE da Empresa
                    </button>
                  )}
                </div>
              )}

              <details className="text-xs" open={Boolean(radarOrgao.trim())}>
                <summary className="cursor-pointer font-semibold text-slate-600 hover:text-[#005FCC] select-none">
                  Filtro secundário por Órgão / CNPJ (opcional)
                </summary>
                <div className="mt-2 min-w-[260px]">
                  <input
                    type="text"
                    placeholder="Nome do órgão ou CNPJ..."
                    value={radarOrgao}
                    onChange={(e) => onChangeOrgao?.(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
              </details>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-[#0077FF] shrink-0" />
            UASG é o código das unidades que usam o SIASG/Compras.gov.br. Unidades fora desse sistema podem ter outro código no PNCP.
          </p>

          {(uasgLoading || uasgInfo || uasgLookupError || (radarUasg && radarUasg.trim())) && (
            <div className="flex flex-wrap items-center gap-2">
              {uasgLoading && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  <RefreshCw className="w-3 h-3 animate-spin" /> Consultando UASG {radarUasg}...
                </span>
              )}
              {!uasgLoading && uasgInfo && (
                <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-bold">
                  UASG {uasgInfo.codigo} — {uasgInfo.nome}
                  {uasgInfo.cnpj ? ` (${uasgInfo.cnpj})` : ""}
                  {uasgInfo.uf ? ` · ${uasgInfo.municipio ? `${uasgInfo.municipio}/` : ""}${uasgInfo.uf}` : ""}
                  {onMonitorUasg && (
                    <button
                      type="button"
                      onClick={() => onMonitorUasg(uasgInfo.codigo)}
                      className="ml-1 px-2 py-0.5 rounded bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      Monitorar esta UASG
                    </button>
                  )}
                </span>
              )}
              {!uasgLoading && uasgLookupError && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {uasgLookupError}
                </span>
              )}
            </div>
          )}

          {/* Chips de filtros ativos */}
          {(() => {
            const activeChips: Array<{ key: string; label: string }> = [];
            if (radarUasg.trim()) activeChips.push({ key: "uasg", label: `UASG: ${radarUasg.trim()}` });
            if (radarUf !== "TODOS") activeChips.push({ key: "uf", label: `UF: ${radarUf}` });
            if (radarMunicipio) activeChips.push({ key: "city", label: `Cidade: ${radarMunicipio.nome}` });
            if (radarModalidade !== "TODOS") {
              activeChips.push({
                key: "mod",
                label: radarModalidade === "8" ? "Dispensa" : radarModalidade === "6" ? "Pregão" : `Mod. ${radarModalidade}`,
              });
            }
            if (radarPortalFilter !== "TODOS") activeChips.push({ key: "portal", label: `Portal: ${radarPortalFilter}` });
            if (radarKeyword.trim()) activeChips.push({ key: "kw", label: `Objeto: "${radarKeyword.trim()}"` });
            if (radarCnaeFilter.trim()) activeChips.push({ key: "cnae", label: `CNAE: ${radarCnaeFilter.trim()}` });
            if (radarOrgao.trim()) activeChips.push({ key: "org", label: `Órgão: ${radarOrgao.trim()}` });
            if (radarPubStart || radarPubEnd) {
              activeChips.push({
                key: "date",
                label: `Período: ${radarPubStart || "..."} a ${radarPubEnd || "..."}`,
              });
            }
            if (radarMinVal || radarMaxVal) {
              activeChips.push({
                key: "val",
                label: `Valor: ${radarMinVal || "0"} a ${radarMaxVal || "∞"}`,
              });
            }
            if (activeChips.length === 0) return null;
            return (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-slate-500">Filtros ativos:</span>
                {activeChips.map((chip) => (
                  <span
                    key={chip.key}
                    className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700"
                  >
                    {chip.label}
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDateWindowDays(null);
                    setOnlyFavorites(false);
                    setHideExpired(false);
                    setCompatibilityFilter("TODOS");
                    setSortBy("padrao");
                    onClearFilters();
                  }}
                  className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  Limpar
                </button>
              </div>
            );
          })()}
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-500">Nichos Rápidos:</span>
            {[
              "TODOS",
              "Material de Escritório",
              "Material de Limpeza",
              "Eletrônicos / Informática",
            ].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onChangeNiche(n)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  radarNiche === n
                    ? "bg-[#041128] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {n === "TODOS" ? "Todos os Nichos" : n}
              </button>
            ))}

            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 ml-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideExpired}
                onChange={(e) => setHideExpired(e.target.checked)}
                className="rounded border-slate-300 text-[#0077FF]"
              />
              Ocultar encerradas
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-slate-500 font-semibold">Aderência mínima:</span>
              <select
                value={minAdherenceFilter}
                onChange={(e) => setMinAdherenceFilter(Number(e.target.value) || 0)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-700"
              >
                <option value={0}>Todas (0+)</option>
                <option value={50}>50+ pts</option>
                <option value={70}>70+ pts</option>
                <option value={80}>80+ pts</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-slate-500 font-semibold">Ordenar:</span>
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as
                      | "padrao"
                      | "maior_aderencia"
                      | "compatibilidade"
                      | "encerramento"
                      | "maior_valor"
                      | "publicacao"
                  )
                }
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-700"
              >
                <option value="padrao">Relevância PNCP</option>
                <option value="maior_aderencia">Maior Aderência (0-100)</option>
                <option value="compatibilidade">Maior Compatibilidade</option>
                <option value="encerramento">Prazo Mais Próximo</option>
                <option value="maior_valor">Maior Valor Estimado</option>
                <option value="publicacao">Mais Recentes</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedDateWindowDays(null);
                setOnlyFavorites(false);
                setHideExpired(false);
                setCompatibilityFilter("TODOS");
                setMinAdherenceFilter(0);
                setSortBy("padrao");
                onClearFilters();
              }}
              disabled={radarLoading}
              className="px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Limpar Filtros
            </button>
            <button
              type="submit"
              disabled={radarLoading}
              className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-60 cursor-pointer transition whitespace-nowrap shrink-0"
            >
              {radarLoading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              {radarLoading ? "Buscando..." : "Pesquisar Oportunidades"}
            </button>
          </div>
        </div>
      </form>

      {/* PROGRESSO DA BUSCA EM PÁGINAS COM BOTÃO CANCELAR */}
      {batchLoadingProgress && (
        <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50 text-xs flex flex-wrap items-center justify-between gap-3">
          <span className="font-bold text-[#041128] inline-flex items-center gap-2 tabular-nums">
            <RefreshCw className="w-4 h-4 animate-spin text-[#0077FF]" />
            Buscando... página {batchLoadingProgress.current} de {batchLoadingProgress.total}
          </span>
          {onCancelBatchLoad && (
            <button
              type="button"
              onClick={onCancelBatchLoad}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
            >
              Cancelar
            </button>
          )}
        </div>
      )}

      {/* STATUS DA CONEXÃO PNCP + CONTADOR DE UASG + FONTE & HORÁRIO */}
      <div
        className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
          radarStatusBanner.mode === "fallback"
            ? "bg-amber-50 border-amber-300 text-amber-900"
            : "bg-emerald-50 border-emerald-200 text-emerald-900"
        }`}
      >
        <span className="font-semibold flex flex-wrap items-center gap-2">
          <Info className="w-4 h-4 shrink-0" />
          {radarUasg.trim() && uasgScanSummary
            ? uasgScanSummary.totalMatches > 0
              ? `${uasgScanSummary.totalMatches} oportunidade(s) da UASG ${radarUasg.trim()} · Varredura em ${uasgScanSummary.pagesScanned} página(s) (últimos ${uasgScanSummary.daysWindow} dias)${
                  uasgScanSummary.hasMorePages
                    ? " · Há mais páginas disponíveis neste período"
                    : ""
                }`
              : uasgInfo
                ? `UASG ${uasgInfo.codigo} (${uasgInfo.nome}) localizada, porém sem publicações no PNCP nos últimos ${uasgScanSummary.daysWindow} dias (varredura em ${uasgScanSummary.pagesScanned} página(s))`
                : `Nenhum resultado em ${uasgScanSummary.pagesScanned} página(s) (últimos ${uasgScanSummary.daysWindow} dias) para a UASG ${radarUasg.trim()}`
            : radarStatusBanner.text}
          {uasgScanSummary?.hasMorePages && (
            <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold">
              Há mais resultados nas próximas páginas — refine UF/modalidade/período
            </span>
          )}
        </span>
        <span className="text-[11px] font-semibold opacity-90 tabular-nums">
          Fonte: {apiSourceLabel}
          {formattedConsultedAt ? ` · Consultado em ${formattedConsultedAt}` : ""}
        </span>
      </div>

      {/* BARRA DE CALIBRAÇÃO DA IA POR CLIQUE */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-xs space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <BrainCircuit className="w-4 h-4 text-[#005FCC] shrink-0" />
            <strong className="text-slate-900 tabular-nums">
              IA calibrada com {learnedPreferences.totalDecisions}{" "}
              {learnedPreferences.totalDecisions === 1 ? "decisão sua" : "decisões suas"}
            </strong>
            <span className="text-[11px] text-slate-500 tabular-nums">
              ({learnedPreferences.approvedCount} Gostei · {learnedPreferences.rejectedCount} Não serve)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowLearnedInspector((p) => !p)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold cursor-pointer"
            >
              {showLearnedInspector ? "Fechar Calibração" : "Inspecionar / Ajustar"}
            </button>
            {learnedPreferences.totalDecisions > 0 && (
              <button
                type="button"
                onClick={() => void handleResetLearning()}
                className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold cursor-pointer"
              >
                Resetar Aprendizado
              </button>
            )}
          </div>
        </div>

        {showLearnedInspector && (
          <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
            {triageEntries.length === 0 ? (
              <p className="text-slate-500">
                Clique em &ldquo;Gostei / Participar&rdquo; ou &ldquo;Não serve / Descartar&rdquo; nos cards abaixo para calibrar automaticamente a aderência do Radar e do NEXLIC Decisão.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                    <strong className="block text-emerald-900 mb-1">
                      Termos que elevam sua Aderência
                    </strong>
                    <p className="text-[11px] text-emerald-800">
                      {Object.entries(learnedPreferences.positiveTokenWeights)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 8)
                        .map(([tok, w]) => `${tok} (+${w})`)
                        .join(" · ") || "Aguardando mais aprovações"}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200">
                    <strong className="block text-rose-900 mb-1">
                      Termos / Motivos penalizados
                    </strong>
                    <p className="text-[11px] text-rose-800">
                      {Object.entries(learnedPreferences.negativeTokenWeights)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 8)
                        .map(([tok, w]) => `${tok} (-${w})`)
                        .join(" · ") || "Nenhum termo penalizado"}
                    </p>
                  </div>
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {triageEntries.slice(0, 10).map((te) => (
                    <div
                      key={te.id}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="truncate text-slate-700">
                        <strong
                          className={
                            te.decision === "approve" ? "text-emerald-700" : "text-rose-700"
                          }
                        >
                          {te.decision === "approve" ? "Gostei" : `Descarte (${te.reason || "Outro"})`}
                        </strong>{" "}
                        · {te.orgao} — {te.objeto}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleUndoTriage(te.opportunityKey)}
                        className="text-slate-500 hover:text-rose-700 font-bold shrink-0 cursor-pointer"
                      >
                        Desfazer
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* CONECTORES EXTERNOS + HISTÓRICO DE VARREDURAS */}
      {(connectorsStatus.length > 0 || radarHistory.length > 0) && (
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-xs space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {connectorsStatus.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-slate-700 inline-flex items-center gap-1.5 mr-1">
                  <Globe className="w-3.5 h-3.5 text-[#005FCC]" /> Conectores Externos:
                </span>
                {connectorsStatus.map((c) => {
                  const cls =
                    c.status === "connected"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : c.status === "needs_credentials"
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : "bg-slate-50 border-slate-200 text-slate-700";
                  return (
                    <span
                      key={c.id}
                      title={c.modeLabel || c.status}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${cls}`}
                    >
                      {c.name} · {c.status === "connected" ? "Ativo" : c.status === "needs_credentials" ? "Credencial" : "Manual"}
                    </span>
                  );
                })}
              </div>
            )}

            {radarHistory.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHistoryPanel((p) => !p)}
                className="inline-flex items-center gap-1.5 font-bold text-[#005FCC] hover:underline cursor-pointer whitespace-nowrap ml-auto"
              >
                <History className="w-3.5 h-3.5" />
                {showHistoryPanel
                  ? "Ocultar Histórico de Varreduras"
                  : `Histórico de Varreduras (${radarHistory.length})`}
              </button>
            )}
          </div>

          {showHistoryPanel && radarHistory.length > 0 && (
            <div className="pt-2 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {radarHistory.slice(0, 9).map((h) => (
                <div
                  key={h.id}
                  className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <strong className="text-slate-900 block truncate">
                      {h.uf || "BR"} · {h.modalidade === "8" ? "Dispensa" : h.modalidade === "6" ? "Pregão" : "Todas"}
                      {h.termoBusca ? ` · "${h.termoBusca}"` : ""}
                    </strong>
                    <span className="text-slate-500 tabular-nums">
                      {new Date(h.executadoEm).toLocaleString("pt-BR")} · {h.totalEncontrado} resultado(s)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CARDS DAS OPORTUNIDADES */}
      {enrichedOpportunities.length === 0 && !radarLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
          <p className="text-sm font-bold text-slate-800">
            {onlyFavorites
              ? "Nenhuma oportunidade favoritada corresponde aos filtros selecionados."
              : onlyNewMatches
                ? "Nenhuma nova oportunidade aguardando leitura nos filtros atuais."
                : radarUasg.trim() && uasgLookupError && /não localizada/i.test(uasgLookupError)
                  ? `Código UASG ${radarUasg.trim()} não encontrado no Compras.gov.br (SIASG).`
                  : radarUasg.trim() && uasgInfo
                    ? `UASG ${uasgInfo.codigo} (${uasgInfo.nome}) sem publicações encontradas no período selecionado.`
                    : radarUasg.trim() && uasgScanSummary
                      ? `Nenhum resultado em ${uasgScanSummary.pagesScanned} páginas (últimos ${uasgScanSummary.daysWindow} dias) para a UASG ${radarUasg.trim()}.`
                      : "Nenhuma oportunidade encontrada para os filtros aplicados."}
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            {onlyFavorites
              ? "Clique na estrela de qualquer licitação encontrada para fixá-la nos seus Favoritos."
              : onlyNewMatches
                ? "Desmarque 'Novos' ou clique em Atualizar Agora para consultar o PNCP."
                : radarUasg.trim() && uasgLookupError && /não localizada/i.test(uasgLookupError)
                  ? "Verifique se o código UASG tem 6 dígitos (ex.: com zero à esquerda), se é uma unidade estadual/municipal fora do SIASG, ou busque diretamente pelo nome/CNPJ do órgão."
                  : radarUasg.trim() && uasgInfo
                    ? `A UASG ${uasgInfo.codigo} está cadastrada${uasgInfo.uf ? ` (${uasgInfo.uf})` : ""}, mas não teve editais nos últimos ${uasgScanSummary?.daysWindow || 30} dias${radarModalidade !== "TODOS" ? " nesta modalidade" : ""}. Tente ampliar a janela de datas ou incluir todas as modalidades.`
                    : "Tente ampliar o período de publicação (60 ou 90 dias), ajustar a modalidade ou limpar os filtros."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onlyFavorites && (
              <button
                type="button"
                onClick={() => setOnlyFavorites(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                Voltar à Lista Geral
              </button>
            )}
            {onlyNewMatches && onToggleOnlyNewMatches && (
              <button
                type="button"
                onClick={() => onToggleOnlyNewMatches(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                Exibir Todas as Oportunidades
              </button>
            )}
            {radarUasg.trim() && onSearchRadarWithOverrides && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const endIso = todayLocalISO();
                    const startIso = addLocalDays(endIso, -90);
                    setSelectedDateWindowDays(90);
                    onSearchRadarWithOverrides({ pubStart: startIso, pubEnd: endIso });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-[#005FCC] text-xs font-bold hover:bg-blue-100 cursor-pointer"
                >
                  Ampliar para 90 dias
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const endIso = todayLocalISO();
                    const startIso = addLocalDays(endIso, -180);
                    setSelectedDateWindowDays(180);
                    onSearchRadarWithOverrides({ pubStart: startIso, pubEnd: endIso });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-[#005FCC] text-xs font-bold hover:bg-blue-100 cursor-pointer"
                >
                  Ampliar para 180 dias
                </button>
                {radarModalidade !== "TODOS" && (
                  <button
                    type="button"
                    onClick={() => {
                      onSearchRadarWithOverrides({ modalidade: "TODOS" });
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold hover:bg-emerald-100 cursor-pointer"
                  >
                    Incluir Todas as Modalidades
                  </button>
                )}
                {uasgInfo && (uasgInfo.cnpj || uasgInfo.orgaoNome || uasgInfo.nome) && (
                  <button
                    type="button"
                    onClick={() => {
                      const query = uasgInfo.cnpj || uasgInfo.orgaoNome || uasgInfo.nome;
                      onSearchRadarWithOverrides({ uasg: "", orgao: query });
                    }}
                    className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold hover:bg-amber-100 cursor-pointer"
                  >
                    Buscar por Órgão/CNPJ
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setOnlyFavorites(false);
                setCompatibilityFilter("TODOS");
                setHideExpired(false);
                onClearFilters();
              }}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              Limpar Filtros e Buscar
            </button>
            <button
              type="button"
              onClick={onOpenExternalImport}
              className="px-4 py-2 rounded-xl bg-[#041128] text-white text-xs font-bold hover:bg-[#0A2048] cursor-pointer"
            >
              + Cadastrar / Importar Edital Manualmente
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {enrichedOpportunities.map(({ op, detectedPortal, compat, adherence }) => {
            const portalTheme = getPortalTheme(detectedPortal);
            const resolvedOp =
              op.portal === detectedPortal ? op : { ...op, portal: detectedPortal };
            const feeInfo = getPortalFeeConfig(detectedPortal, portalFees);
            const exactPncpUrl =
              sanitizeHttpUrl(op.linkPncp) ||
              buildExactPncpUrl(
                op.numeroControlePNCP,
                op.cnpjOrgao,
                op.anoCompra,
                op.sequencialCompra
              );
            const safeOriginUrl = sanitizeHttpUrl(op.linkSistemaOrigem);
            const isNew = newIdSet.has(op.id);
            const isFav = isFavoriteOp(op);

            const compatBadgeClass =
              compat.level === "Alto"
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : compat.level === "Médio"
                  ? "bg-blue-50 text-[#005FCC] border-blue-200"
                  : "bg-slate-50 text-slate-600 border-slate-200";

            const adherenceBadgeClass =
              adherence.score >= 75
                ? "bg-emerald-600 text-white border-emerald-700"
                : adherence.score >= 50
                  ? "bg-amber-100 text-amber-900 border-amber-300"
                  : "bg-slate-100 text-slate-700 border-slate-300";

            const deadlineClass =
              compat.deadline.urgency === "expired"
                ? "text-slate-500"
                : compat.deadline.urgency === "critical"
                  ? "text-rose-700 font-extrabold"
                  : compat.deadline.urgency === "soon"
                    ? "text-amber-700 font-bold"
                    : "text-emerald-700 font-semibold";

            return (
              <div
                key={op.id}
                className={`bg-white rounded-2xl border shadow-xs p-5 flex flex-col justify-between gap-4 hover:border-[#0077FF]/60 transition ${portalTheme.topBorderClass} ${
                  compat.level === "Alto" || adherence.score >= 75
                    ? "border-emerald-300 ring-1 ring-emerald-100"
                    : "border-slate-200/90"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2.5 py-1 rounded-md text-xs font-bold border ${portalTheme.badgeClass}`}
                      >
                        {detectedPortal}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-md text-xs font-extrabold border tabular-nums ${adherenceBadgeClass}`}
                        title={adherence.breakdown.motivos.join(" · ")}
                      >
                        Aderência: {adherence.score}/100
                        {adherence.breakdown.usedAiCatalogMatch ? " (IA)" : ""}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-md text-xs font-bold border ${compatBadgeClass}`}
                      >
                        Compatibilidade: {compat.level}
                      </span>
                      {isNew && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-600 text-white uppercase tracking-wide">
                          NOVO
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-500">{op.categoria}</span>
                      {onToggleFavorite && (
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(resolvedOp)}
                          title={isFav ? "Remover dos Favoritos" : "Salvar nos Favoritos"}
                          aria-label={isFav ? "Remover dos Favoritos" : "Salvar nos Favoritos"}
                          className={`p-1.5 rounded-lg border cursor-pointer transition ${
                            isFav
                              ? "bg-amber-50 border-amber-300 text-amber-600"
                              : "bg-white border-slate-200 text-slate-400 hover:text-amber-500 hover:border-amber-200"
                          }`}
                        >
                          <Star className={`w-4 h-4 ${isFav ? "fill-amber-500 text-amber-500" : ""}`} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectOpportunityDetail?.(resolvedOp)}
                      className="text-left group cursor-pointer"
                    >
                      <h3 className="font-bold text-slate-900 text-base group-hover:text-[#005FCC] transition">
                        {op.orgao}
                      </h3>
                    </button>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {op.municipio}/{op.uf} · {op.modalidade} ·{" "}
                      <span className="font-mono text-[11px]">{op.numeroControlePNCP}</span>
                      {op.dataPublicacaoPncp ? ` · Pub. ${formatDate(op.dataPublicacaoPncp)}` : ""}
                    </p>
                    {op.unidadeCodigo && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800 tabular-nums">
                          UASG {op.unidadeCodigo}
                          {op.unidadeNome ? ` · ${op.unidadeNome}` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(String(op.unidadeCodigo));
                              setCopiedUasgId(op.id);
                              onNotifyToast?.(`UASG ${op.unidadeCodigo} copiada!`, "success");
                              setTimeout(() => setCopiedUasgId((cur) => (cur === op.id ? null : cur)), 2000);
                            } catch {
                              onNotifyToast?.("Não foi possível copiar a UASG.", "error");
                            }
                          }}
                          title="Copiar código da UASG"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          {copiedUasgId === op.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" /> Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" /> Copiar
                            </>
                          )}
                        </button>
                        {onFilterByUasg && (
                          <button
                            type="button"
                            onClick={() => onFilterByUasg(String(op.unidadeCodigo))}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 hover:bg-blue-100 text-[11px] font-bold text-[#005FCC] cursor-pointer"
                          >
                            Filtrar por esta UASG
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100 leading-relaxed line-clamp-3">
                    {op.objeto}
                  </p>

                  {/* Matches reais de Estoque, Fornecedores e Termos */}
                  {(compat.matchedInventory.length > 0 ||
                    compat.matchedSuppliers.length > 0 ||
                    compat.matchedKeywords.length > 0) && (
                    <div className="p-2.5 rounded-xl bg-blue-50/80 border border-blue-200 text-[11px] space-y-1">
                      {compat.matchedInventory.length > 0 && (
                        <p className="font-bold text-emerald-800 flex items-start gap-1.5">
                          <Package className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>Estoque: {compat.matchedInventory.join(" · ")}</span>
                        </p>
                      )}
                      {compat.matchedSuppliers.length > 0 && (
                        <p className="font-semibold text-[#041128] flex items-start gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[#005FCC] shrink-0 mt-0.5" />
                          <span>Fornecedores: {compat.matchedSuppliers.join(" · ")}</span>
                        </p>
                      )}
                      {compat.matchedKeywords.length > 0 && (
                        <p className="font-semibold text-[#005FCC]">
                          Palavras-chave: {compat.matchedKeywords.join(", ")}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Score de Aderência detalhado (Catálogo + Margem + Certidões + Prazo) */}
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/90 text-[11px] space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-800">
                      <span>Motivos da Aderência ({adherence.score}/100)</span>
                      <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                        Catálogo {adherence.breakdown.catalogCoverageScore}/35 · Margem{" "}
                        {adherence.breakdown.netMarginScore}/30 · Certidões{" "}
                        {adherence.breakdown.complianceDocsScore}/20 · Prazo{" "}
                        {adherence.breakdown.deadlineScore}/15
                      </span>
                    </div>
                    <ul className="space-y-0.5 text-slate-600 list-disc list-inside">
                      {adherence.breakdown.motivos.slice(0, 4).map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Exigências & Riscos identificados */}
                  <div className="text-[11px] space-y-1 text-slate-600">
                    <p>
                      <strong className="text-slate-700">Exigências identificadas:</strong>{" "}
                      {compat.requirements.join(" · ")}
                    </p>
                    {compat.risks.length > 0 && (
                      <p className="text-amber-800 flex items-start gap-1.5 font-medium">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span>Riscos: {compat.risks.join(" · ")}</span>
                      </p>
                    )}
                    {feeInfo.tipo !== "isento" && compat.risks.every((r) => !r.includes(detectedPortal)) && (
                      <p className="text-amber-800 flex items-center gap-1.5 font-semibold">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Custo do portal: {feeInfo.label}</span>
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-100">
                      <span className="block text-[11px] text-[#0062D6] font-semibold">
                        Valor Estimado
                      </span>
                      <span className="text-base font-extrabold text-[#041128] tabular-nums">
                        {op.valorEstimado > 0 ? formatCurrency(op.valorEstimado) : "Não informado"}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                      <span className="block text-[11px] text-slate-600 font-semibold">
                        Fim Recebimento Propostas
                      </span>
                      <span className="text-xs font-bold text-slate-900 tabular-nums block">
                        {formatDate(op.dataEncerramento)}
                      </span>
                      <span className={`text-[11px] tabular-nums ${deadlineClass}`}>
                        {compat.deadline.label}
                      </span>
                    </div>
                  </div>
                </div>

                {(() => {
                  const opKey = getOpportunityKey(op);
                  const currentTriage = triageByOpKey.get(opKey);
                  const isRejectOpen = rejectPopoverKey === opKey;
                  const rejectReasons: RadarTriageRejectReason[] = [
                    "Fora do ramo",
                    "Serviço/Locação",
                    "Prazo curto",
                    "Margem baixa",
                    "Região distante",
                  ];
                  return (
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              currentTriage?.decision === "approve"
                                ? void handleUndoTriage(opKey)
                                : void handleTriageApprove(resolvedOp)
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold cursor-pointer transition ${
                              currentTriage?.decision === "approve"
                                ? "bg-emerald-600 border-emerald-700 text-white"
                                : "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                            }`}
                          >
                            <ThumbsUp className="w-3 h-3" />
                            {currentTriage?.decision === "approve"
                              ? "Aprovado (Desfazer)"
                              : "Gostei / Participar"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              currentTriage?.decision === "reject"
                                ? void handleUndoTriage(opKey)
                                : setRejectPopoverKey((cur) => (cur === opKey ? null : opKey))
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold cursor-pointer transition ${
                              currentTriage?.decision === "reject"
                                ? "bg-rose-600 border-rose-700 text-white"
                                : "bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100"
                            }`}
                          >
                            <ThumbsDown className="w-3 h-3" />
                            {currentTriage?.decision === "reject"
                              ? `Descartado: ${currentTriage.reason || "Motivo"} (Desfazer)`
                              : "Não serve / Descartar"}
                          </button>
                        </div>
                      </div>

                      {isRejectOpen && (
                        <div className="p-2.5 rounded-xl bg-rose-50/80 border border-rose-200 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-bold text-rose-900 mr-1">Motivo rápido:</span>
                          {rejectReasons.map((reason) => (
                            <button
                              key={reason}
                              type="button"
                              onClick={() => void handleTriageReject(resolvedOp, reason)}
                              className="px-2 py-0.5 rounded bg-white border border-rose-200 hover:bg-rose-100 text-rose-900 font-semibold cursor-pointer"
                            >
                              {reason}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  {onSelectOpportunityDetail && (
                    <button
                      type="button"
                      onClick={() => onSelectOpportunityDetail(resolvedOp)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#00D4AA]" /> Ficha PNCP & Itens
                    </button>
                  )}

                  <a
                    href={exactPncpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Edital Oficial ↗
                  </a>

                  {safeOriginUrl && safeOriginUrl !== exactPncpUrl && (
                    <a
                      href={safeOriginUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-[#005FCC] text-xs font-bold whitespace-nowrap shrink-0"
                    >
                      Disputa ↗
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => onImportOpportunity(resolvedOp)}
                    className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Importar</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* BARRA DE PAGINAÇÃO E CARREGAMENTO EM LOTE */}
      {!onlyFavorites && (opportunities.length > 0 || radarTotalRecords > 0) && (
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-700 font-semibold tabular-nums">
            {(() => {
              const effectiveTotal = Math.max(radarTotalRecords, opportunities.length);
              const startIdx = opportunities.length > 0 ? (radarPage - 1) * radarPageSize + 1 : 0;
              const endIdx = Math.min(
                effectiveTotal,
                opportunities.length > radarPageSize
                  ? opportunities.length
                  : (radarPage - 1) * radarPageSize + opportunities.length
              );
              return (
                <span>
                  Mostrando <strong>{startIdx}–{endIdx}</strong> de{" "}
                  <strong>{effectiveTotal}</strong> registros ({enrichedOpportunities.length} exibidos
                  após filtros locais)
                  {radarTotalPages > 1 ? ` · Página ${radarPage} de ${radarTotalPages}` : ""}
                </span>
              );
            })()}
            {batchLoadingProgress && (
              <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-[#005FCC] border border-blue-200 font-bold inline-flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Carregando página {batchLoadingProgress.current}/{batchLoadingProgress.total}...
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onGoToPage && (
              <>
                <button
                  type="button"
                  disabled={radarLoading || Boolean(batchLoadingProgress) || radarPage <= 1}
                  onClick={() => onGoToPage(radarPage - 1)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 disabled:opacity-45 cursor-pointer"
                >
                  Anterior
                </button>
                <div className="inline-flex items-center gap-1">
                  <span className="text-slate-500 font-medium">Ir para pág:</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, radarTotalPages)}
                    value={jumpPageInput}
                    onChange={(e) => setJumpPageInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const p = Math.max(
                          1,
                          Math.min(Math.max(1, radarTotalPages), Number(jumpPageInput) || 1)
                        );
                        onGoToPage(p);
                      }
                    }}
                    className="w-14 px-2 py-1 rounded-lg border border-slate-300 text-center font-bold tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={radarLoading || Boolean(batchLoadingProgress)}
                    onClick={() => {
                      const p = Math.max(
                        1,
                        Math.min(Math.max(1, radarTotalPages), Number(jumpPageInput) || 1)
                      );
                      onGoToPage(p);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold text-slate-700 disabled:opacity-45 cursor-pointer"
                  >
                    Ir
                  </button>
                </div>
                <button
                  type="button"
                  disabled={radarLoading || Boolean(batchLoadingProgress) || radarPage >= radarTotalPages}
                  onClick={() => onGoToPage(radarPage + 1)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 disabled:opacity-45 cursor-pointer"
                >
                  Próxima
                </button>
              </>
            )}

            {onLoadMorePages && radarPage < radarTotalPages && !batchLoadingProgress && (
              <button
                type="button"
                disabled={radarLoading}
                onClick={onLoadMorePages}
                className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#005FCC] font-bold disabled:opacity-45 cursor-pointer"
              >
                Carregar mais (+1 página)
              </button>
            )}

            {onLoadAllPages && radarTotalPages > 1 && radarPage < radarTotalPages && !batchLoadingProgress && (
              <button
                type="button"
                disabled={radarLoading}
                onClick={onLoadAllPages}
                className="px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold disabled:opacity-45 cursor-pointer"
              >
                Carregar tudo (até 20 págs)
              </button>
            )}

            {batchLoadingProgress && onCancelBatchLoad && (
              <button
                type="button"
                onClick={onCancelBatchLoad}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                Cancelar carregamento
              </button>
            )}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
