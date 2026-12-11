import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  BrainCircuit,
  Building2,
  Calculator,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Cloud,
  Compass,
  FileCheck,
  FileSearch,
  FileText,
  FolderOpen,
  Gavel,
  GitBranch,
  History,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Receipt,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  TrendingUp,
  Truck,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { ROLE_LABELS, TAB_TITLES } from "../data/seed";
import { hasUnreadSystemUpdates, subscribeSystemUpdatesSeen } from "../data/systemUpdates";
import {
  AI_SERVER_UNREACHABLE_MSG,
  AI_SERVICE_UNAVAILABLE_MSG,
  checkAiHealth,
  getLongAiCallCount,
  subscribeLongAiCalls,
  type AiHealthStatus,
} from "../lib/safeApiFetch";
import type { ActiveRole, CompanyProfile, EmpresaOption, RbacUser, TabId } from "../types";
import { BrandLogo } from "./BrandLogo";

export interface GlobalSearchItem {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  tab: TabId;
  tenderId?: string;
}

interface TopHeaderProps {
  activeTab: TabId;
  activeRole: ActiveRole;
  authUser: RbacUser;
  company: CompanyProfile;
  pendingCount: number;
  onGoToPending: () => void;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  cloudConnected: boolean;
  cloudEmail?: string | null;
  canChangePassword?: boolean;
  onOpenChangePassword?: () => void;
  onConnectCloud: () => void;
  onDisconnectCloud: () => void;
  onSignOut: () => void;
  globalSearchItems?: GlobalSearchItem[];
  onSelectSearchItem?: (item: GlobalSearchItem) => void;
  onOpenCommandPalette?: () => void;
  dailyDigestCount?: number;
  onOpenDailyDigest?: () => void;
  unreadNotificationsCount?: number;
  onOpenNotifications?: () => void;
  empresas?: EmpresaOption[];
  activeEmpresaId?: string;
  onSwitchEmpresa?: (empresaId: string) => void;
}

export function TopHeader({
  activeTab,
  activeRole,
  authUser,
  company,
  pendingCount,
  onGoToPending,
  mobileMenuOpen,
  onToggleMobileMenu,
  cloudConnected,
  cloudEmail,
  canChangePassword = false,
  onOpenChangePassword,
  onConnectCloud,
  onDisconnectCloud,
  onSignOut,
  globalSearchItems = [],
  onSelectSearchItem,
  onOpenCommandPalette,
  dailyDigestCount = 0,
  onOpenDailyDigest,
  unreadNotificationsCount = 0,
  onOpenNotifications,
  empresas = [],
  activeEmpresaId,
  onSwitchEmpresa,
}: TopHeaderProps) {
  const tabMeta = TAB_TITLES[activeTab] || {
    title: "Dashboard Executivo",
    group: "1. Visão Geral",
  };
  const shortRoleLabel =
    activeRole === "admin"
      ? "Administrador"
      : activeRole === "financeiro"
        ? "Financeiro"
        : "Técnico";

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [aiHealth, setAiHealth] = useState<AiHealthStatus | null>(null);
  const [checkingAiHealth, setCheckingAiHealth] = useState(false);
  const [longAiInFlight, setLongAiInFlight] = useState<boolean>(() => getLongAiCallCount() > 0);
  const aiHealthRef = useRef<AiHealthStatus | null>(null);
  const consecutiveHealthFailuresRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    aiHealthRef.current = aiHealth;
  }, [aiHealth]);

  useEffect(() => {
    return subscribeLongAiCalls((count) => {
      setLongAiInFlight(count > 0);
    });
  }, []);

  const applyHealthResult = (next: AiHealthStatus, manual = false): boolean => {
    if (next.serverReachable) {
      consecutiveHealthFailuresRef.current = 0;
      setAiHealth(next);
      return true;
    }

    if (next.htmlReturned) {
      consecutiveHealthFailuresRef.current = 3;
      setAiHealth(next);
      return true;
    }

    consecutiveHealthFailuresRef.current += 1;
    // Só considera servidor fora do ar após 3 falhas seguidas (ou confirmação manual após falhas)
    if (consecutiveHealthFailuresRef.current >= 3 || (manual && !aiHealthRef.current?.serverReachable)) {
      setAiHealth(next);
      return true;
    }
    return false;
  };

  const refreshAiHealth = async (manual = false) => {
    setCheckingAiHealth(true);
    try {
      const next = await checkAiHealth({ retries: 0, timeoutMs: 10_000, deep: true });
      applyHealthResult(next, manual);
    } finally {
      setCheckingAiHealth(false);
    }
  };

  useEffect(() => {
    let active = true;

    const clearPendingRetry = () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };

    const runCheck = async () => {
      if (!active) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      const next = await checkAiHealth({ retries: 0, timeoutMs: 10_000, deep: true });
      if (!active) return;

      const settled = applyHealthResult(next, false);
      if (!settled) {
        // Falha 1 ou 2: aguarda 15s antes da próxima tentativa sem exibir banner ainda
        clearPendingRetry();
        retryTimerRef.current = window.setTimeout(() => {
          void runCheck();
        }, 15_000);
      }
    };

    void runCheck();
    const intervalId = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void runCheck();
    }, 60_000);

    const handleVisibilityOrFocus = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void runCheck();
    };
    const handleOnline = () => {
      void runCheck();
    };

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);
    window.addEventListener("online", handleOnline);

    return () => {
      active = false;
      clearPendingRetry();
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (onOpenCommandPalette) {
          onOpenCommandPalette();
          return;
        }
        setMobileSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 30);
      } else if (e.key === "Escape") {
        setSearchFocused(false);
        setMobileSearchOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onOpenCommandPalette]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return globalSearchItems
      .filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.subtitle.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [globalSearchItems, searchQuery]);

  const handleChooseResult = (item: GlobalSearchItem) => {
    onSelectSearchItem?.(item);
    setSearchQuery("");
    setSearchFocused(false);
    setMobileSearchOpen(false);
  };

  return (
    <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/90 sticky top-0 z-30 no-print">
      <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="lg:hidden p-2 -ml-1 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
            aria-label="Alternar menu lateral"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-50 text-[#0062D6] border border-blue-200/80 shrink-0">
                {tabMeta.group}
              </span>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {tabMeta.title}
              </h2>
            </div>
            <p className="text-[11px] text-slate-500 truncate hidden sm:block">
              {company.nomeFantasia || company.razaoSocial} • Lei 14.133/2021
            </p>
          </div>
        </div>

        {/* GLOBAL SEARCH (Desktop md+) */}
        <div
          ref={searchContainerRef}
          className="hidden md:block relative flex-1 max-w-sm lg:max-w-md mx-2"
        >
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onFocus={(e) => {
                if (onOpenCommandPalette) {
                  e.currentTarget.blur();
                  onOpenCommandPalette();
                  return;
                }
                setSearchFocused(true);
              }}
              onChange={(e) => {
                if (onOpenCommandPalette) {
                  onOpenCommandPalette();
                  return;
                }
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Busca global: edital, órgão, SKU, fornecedor... (Ctrl+K)"
              aria-label="Busca global no sistema"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/80 hover:bg-white focus:bg-white text-xs text-slate-800 placeholder:text-slate-400 transition"
            />
          </div>

          {searchFocused && searchQuery.trim().length > 0 && (
            <div
              role="listbox"
              aria-label="Resultados da busca global"
              className="absolute left-0 right-0 mt-1.5 bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden z-50 max-h-80 overflow-y-auto"
            >
              {searchResults.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  Nenhum registro encontrado para &ldquo;{searchQuery.trim()}&rdquo;.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {searchResults.map((item) => (
                    <button
                      key={`${item.category}-${item.id}`}
                      type="button"
                      onClick={() => handleChooseResult(item)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/70 transition flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">{item.subtitle}</p>
                      </div>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                        {item.category}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {empresas.length > 1 && onSwitchEmpresa && activeEmpresaId && (
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50">
              <Building2 className="w-3.5 h-3.5 text-[#0077FF] shrink-0" />
              <select
                aria-label="Selecionar empresa ativa"
                value={activeEmpresaId}
                onChange={(e) => onSwitchEmpresa(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 max-w-[160px] truncate focus:outline-none cursor-pointer"
              >
                {empresas.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.nome}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (onOpenCommandPalette) {
                onOpenCommandPalette();
              } else {
                setMobileSearchOpen((prev) => !prev);
              }
            }}
            className="md:hidden p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
            aria-label="Abrir busca global"
          >
            <Search className="w-4 h-4" />
          </button>

          {onOpenDailyDigest && (
            <button
              type="button"
              onClick={onOpenDailyDigest}
              title="Abrir Resumo do Dia"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-200 text-slate-700 hover:text-[#0062D6] text-xs font-bold transition whitespace-nowrap cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Resumo</span>
              {dailyDigestCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#0077FF] text-white text-[10px] tabular-nums">
                  {dailyDigestCount}
                </span>
              )}
            </button>
          )}

          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              title="Central de Tarefas, Notificações & Aprovações"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                unreadNotificationsCount > 0
                  ? "bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100"
                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Central</span>
              {unreadNotificationsCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] tabular-nums">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>
          )}

          {aiHealth && (
            <button
              type="button"
              disabled={checkingAiHealth}
              onClick={() => {
                void refreshAiHealth(true);
              }}
              title={
                aiHealth.serverReachable
                  ? aiHealth.aiAvailable
                    ? `Servidor Express & IA online${aiHealth.geminiModel ? ` (${aiHealth.geminiModel})` : ""}${aiHealth.message ? ` • ${aiHealth.message}` : ""} • Clique para atualizar`
                    : aiHealth.message || AI_SERVICE_UNAVAILABLE_MSG
                  : aiHealth.message || AI_SERVER_UNREACHABLE_MSG
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition whitespace-nowrap cursor-pointer disabled:opacity-70 ${
                aiHealth.serverReachable
                  ? aiHealth.aiAvailable && !(aiHealth.missingEnvVars && aiHealth.missingEnvVars.length > 0)
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                    : "bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100"
                  : "bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  aiHealth.serverReachable
                    ? aiHealth.aiAvailable && !(aiHealth.missingEnvVars && aiHealth.missingEnvVars.length > 0)
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                    : "bg-rose-500 animate-pulse"
                }`}
              />
              <span className="hidden sm:inline">
                {aiHealth.serverReachable
                  ? aiHealth.aiAvailable
                    ? "Servidor & IA: online"
                    : aiHealth.aiConfigured
                      ? "Servidor ON • IA indisponível"
                      : "Servidor ON • IA sem chave"
                  : "Servidor fora do ar"}
              </span>
              <span className="sm:hidden">
                {aiHealth.serverReachable ? (aiHealth.aiAvailable ? "IA: on" : "IA: alerta") : "Srv: off"}
              </span>
            </button>
          )}

          {pendingCount > 0 && (
            <button
              type="button"
              onClick={onGoToPending}
              className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100 transition whitespace-nowrap cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="tabular-nums">{pendingCount} pendente(s)</span>
            </button>
          )}

          {cloudConnected ? (
            <button
              type="button"
              onClick={onDisconnectCloud}
              title={
                cloudEmail
                  ? `Supabase Realtime ativo (${cloudEmail}) • Clique para desconectar`
                  : "Nuvem Conectada (Tempo Real) • Clique para desconectar"
              }
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] sm:text-xs font-bold text-emerald-800 transition whitespace-nowrap cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="hidden xl:inline">Supabase Tempo Real</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectCloud}
              title="Conectar ao Supabase"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-50/90 hover:bg-blue-50 border border-amber-200 hover:border-blue-300 text-[11px] sm:text-xs font-bold text-amber-900 hover:text-[#0062D6] transition whitespace-nowrap cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <Cloud className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="hidden xl:inline">Reconectar Supabase</span>
            </button>
          )}

          <div
            className="hidden sm:flex items-center gap-2.5 pl-2.5 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/90"
            title={ROLE_LABELS[activeRole]?.title || shortRoleLabel}
          >
            <div className="w-7 h-7 rounded-lg bg-[#041128] text-[#00D4AA] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="leading-tight text-left">
              <span className="block text-xs font-bold text-slate-900 max-w-[120px] truncate">
                {authUser?.nome || "Usuário"}
              </span>
              <span className="block text-[10px] font-semibold text-slate-500">
                {shortRoleLabel}
              </span>
            </div>
          </div>

          {canChangePassword && onOpenChangePassword && (
            <button
              type="button"
              onClick={onOpenChangePassword}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-200 text-slate-700 hover:text-[#0062D6] text-xs font-bold transition whitespace-nowrap cursor-pointer"
              title="Minha Conta • Alterar Senha"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline">Alterar Senha</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-700 hover:text-rose-700 text-xs font-bold transition whitespace-nowrap cursor-pointer"
            title="Sair / Trocar usuário Supabase"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Sair</span>
          </button>
        </div>
      </div>

      {/* MOBILE SEARCH DRAWER */}
      {mobileSearchOpen && (
        <div className="md:hidden px-4 pb-3 border-t border-slate-100 bg-white space-y-2">
          <div className="relative pt-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-4.5 pointer-events-none" />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar edital, órgão, SKU, fornecedor..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
          {searchQuery.trim().length > 0 && (
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-56 overflow-y-auto bg-white">
              {searchResults.length === 0 ? (
                <p className="p-3 text-xs text-slate-500 text-center">Nenhum resultado encontrado.</p>
              ) : (
                searchResults.map((item) => (
                  <button
                    key={`mob-${item.category}-${item.id}`}
                    type="button"
                    onClick={() => handleChooseResult(item)}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">{item.subtitle}</p>
                    </div>
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                      {item.category}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
      {/* AVISO CLARO QUANDO SERVIDOR ESTIVER FORA DO AR (oculto durante chamada longa de IA) */}
      {!longAiInFlight && aiHealth && !aiHealth.serverReachable && (
        <div className="px-4 sm:px-6 lg:px-8 py-1.5 bg-rose-50 border-t border-rose-200 text-rose-900 text-[11px] flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            {aiHealth.message || AI_SERVER_UNREACHABLE_MSG}
          </span>
          <button
            type="button"
            disabled={checkingAiHealth}
            onClick={() => void refreshAiHealth(true)}
            className="text-[11px] font-bold underline text-rose-800 hover:text-rose-950 cursor-pointer disabled:opacity-60"
          >
            {checkingAiHealth ? "Verificando..." : "Testar conexão novamente"}
          </button>
        </div>
      )}
      {!longAiInFlight &&
        aiHealth &&
        aiHealth.serverReachable &&
        (!aiHealth.aiAvailable ||
          (aiHealth.missingEnvVars && aiHealth.missingEnvVars.length > 0) ||
          (aiHealth.supabaseKeyDiagnostics as { connection?: { status?: string } } | undefined)?.connection?.status === "invalid_key") && (
          <div className="px-4 sm:px-6 lg:px-8 py-1.5 bg-amber-50 border-t border-amber-200 text-amber-950 text-[11px] flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              {aiHealth.message ||
                (!aiHealth.aiAvailable
                  ? AI_SERVICE_UNAVAILABLE_MSG
                  : `Servidor no ar, porém faltam Secrets no servidor: ${(aiHealth.missingEnvVars || []).join(", ")}.`)}
            </span>
            <button
              type="button"
              disabled={checkingAiHealth}
              onClick={() => void refreshAiHealth(true)}
              className="text-[11px] font-bold underline text-amber-900 hover:text-amber-950 cursor-pointer disabled:opacity-60"
            >
              {checkingAiHealth ? "Verificando..." : "Reverificar servidor"}
            </button>
          </div>
        )}
    </header>
  );
}

interface NavItemConfig {
  id: TabId;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number | string;
  badgeAccent?: "blue" | "rose" | "amber" | "neutral";
}

interface SidebarProps {
  company: CompanyProfile;
  activeTab: TabId;
  activeRole: ActiveRole;
  tendersCount: number;
  approvedForBiddingCount: number;
  pendingCount: number;
  lowStockCount?: number;
  expiringArpCount?: number;
  unreadNotificationsCount?: number;
  robotAlertsCount?: number;
  mobileMenuOpen: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectTab: (tab: TabId) => void;
}

export function Sidebar({
  company,
  activeTab,
  activeRole,
  tendersCount,
  approvedForBiddingCount,
  pendingCount,
  lowStockCount = 0,
  expiringArpCount = 0,
  unreadNotificationsCount = 0,
  robotAlertsCount = 0,
  mobileMenuOpen,
  collapsed,
  onToggleCollapse,
  onCloseMobile,
  onSelectTab,
}: SidebarProps) {
  const [unreadUpdates, setUnreadUpdates] = useState<boolean>(() => hasUnreadSystemUpdates());

  useEffect(() => {
    setUnreadUpdates(hasUnreadSystemUpdates());
    return subscribeSystemUpdatesSeen(() => {
      setUnreadUpdates(hasUnreadSystemUpdates());
    });
  }, [activeTab]);

  const visaoGeralItems: NavItemConfig[] = [
    {
      id: "dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
      badge: tendersCount,
      badgeAccent: "neutral",
    },
    {
      id: "esteira-integrada",
      label: "Esteira 360°",
      icon: GitBranch,
    },
    {
      id: "agenda",
      label: "Agenda Unificada",
      icon: Calendar,
    },
    {
      id: "atualizacoes",
      label: "Atualizações",
      icon: Bell,
      badge: unreadUpdates ? "Novo" : undefined,
      badgeAccent: "blue",
    },
  ];

  const licitacoesItems: NavItemConfig[] = [
    { id: "radar", label: "Radar", icon: Search },
    { id: "analise-cnpj", label: "Análise de CNPJ", icon: FileCheck },
    { id: "analisador", label: "Analisador de Editais", icon: Sparkles },
    { id: "analisador-oferta", label: "Analisador de Ofertas", icon: FileSearch },
    { id: "gestao-risco", label: "Gestão de Riscos", icon: ShieldAlert },
    { id: "propostas-margem", label: "Propostas & Margem", icon: Calculator },
    {
      id: "sala-lances",
      label: "Sala de Disputa",
      icon: Gavel,
      badge: approvedForBiddingCount > 0 ? approvedForBiddingCount : undefined,
      badgeAccent: "rose",
    },
    { id: "crm-orgaos", label: "CRM de Órgãos", icon: Landmark },
    { id: "recursos-impugnacoes", label: "Recursos & Impugnações", icon: Scale },
    { id: "inteligencia-competitiva", label: "Inteligência Competitiva", icon: Swords },
  ];

  const operacoesItems: NavItemConfig[] = [
    { id: "fornecedores", label: "Fornecedores", icon: Package },
    { id: "catalogo-produtos", label: "Catálogo de Produtos", icon: Layers },
    ...(activeRole !== "tecnico"
      ? [{ id: "compras-nfs" as TabId, label: "Compras", icon: Receipt }]
      : []),
    {
      id: "estoque",
      label: "Estoque",
      icon: Warehouse,
      badge: lowStockCount > 0 ? lowStockCount : undefined,
      badgeAccent: lowStockCount > 0 ? "amber" : "neutral",
    },
    { id: "logistica-entregas", label: "Logística & Entregas", icon: Truck },
    { id: "garantias-pos-venda", label: "Garantias & Pós-Venda", icon: ShieldCheck },
    { id: "documentos", label: "Documentos", icon: FileCheck },
    { id: "documentos-internos", label: "Docs & Aprovações", icon: FolderOpen },
    {
      id: "atas",
      label: "Atas e Contratos",
      icon: History,
      badge: expiringArpCount > 0 ? expiringArpCount : undefined,
      badgeAccent: expiringArpCount > 0 ? "amber" : "neutral",
    },
    {
      id: "tarefas-notificacoes",
      label: "Tarefas & Alertas",
      icon: ClipboardList,
      badge: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
      badgeAccent: unreadNotificationsCount > 0 ? "rose" : "neutral",
    },
  ];

  const financeiroItems: NavItemConfig[] = [
    {
      id: "painel-financeiro",
      label: "Painel Financeiro",
      icon: TrendingUp,
      badge: pendingCount > 0 ? pendingCount : undefined,
      badgeAccent: "amber",
    },
    { id: "faturamento-nfe", label: "Faturamento e NF-e", icon: FileText },
    { id: "bi-executivo", label: "BI Executivo", icon: BarChart3 },
  ];

  const adminItems: NavItemConfig[] = [
    { id: "desempenho-equipe", label: "Desempenho da Equipe", icon: Users },
    { id: "compliance-lgpd", label: "Compliance & LGPD", icon: ShieldCheck },
    ...(activeRole !== "tecnico"
      ? [{ id: "perfil-usuarios" as TabId, label: "Usuários & Empresa", icon: Building2 }]
      : []),
    ...(activeRole === "admin"
      ? [
          { id: "consolidado-grupo" as TabId, label: "Consolidado Grupo", icon: Building2 },
          { id: "auditoria" as TabId, label: "Auditoria", icon: ClipboardCheck },
          { id: "verificacao-sistema" as TabId, label: "Verificação do Sistema", icon: Activity },
        ]
      : []),
  ];

  const getBadgeStyle = (
    accent: "blue" | "rose" | "amber" | "neutral" | undefined,
    active: boolean
  ) => {
    if (active) return "bg-white/20 text-white";
    if (accent === "blue") return "bg-[#0077FF]/20 text-[#66B2FF]";
    if (accent === "rose") return "bg-rose-500/20 text-rose-300";
    if (accent === "amber") return "bg-amber-500/25 text-amber-300";
    return "bg-white/10 text-slate-300";
  };

  const renderNavGroup = (
    title: string,
    accentClass: string,
    items: NavItemConfig[],
    activeGradient = "from-[#0077FF] to-[#005FCC]",
    headerExtra?: React.ReactNode
  ) => {
    if (items.length === 0) return null;
    return (
      <div>
        {!collapsed && (
          <div className="px-3 mb-1.5 flex items-center justify-between">
            <span className={`text-[10px] font-extrabold uppercase tracking-[0.14em] ${accentClass}`}>
              {title}
            </span>
            {headerExtra}
          </div>
        )}
        <nav className="space-y-1" aria-label={title}>
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center ${
                  collapsed ? "lg:justify-center lg:px-2" : "justify-between px-3"
                } py-2.5 rounded-xl text-[13px] font-medium transition cursor-pointer relative ${
                  active
                    ? `bg-gradient-to-r ${activeGradient} text-white font-bold shadow-sm`
                    : "text-slate-300 hover:bg-[#0A2048] hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? "text-white" : "text-slate-400"}`}
                  />
                  <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>{item.label}</span>
                </span>
                {item.badge !== undefined && !collapsed && (
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-md font-bold tabular-nums shrink-0 ${getBadgeStyle(
                      item.badgeAccent,
                      active
                    )}`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    );
  };

  return (
    <>
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden no-print"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        } fixed inset-y-0 left-0 z-50 lg:sticky lg:top-0 lg:h-screen flex flex-col bg-[#041128] text-slate-200 border-r border-[#122B59] shrink-0 transition-all duration-200 no-print ${
          collapsed ? "w-72 lg:w-20" : "w-72"
        }`}
      >
        {/* TOP LOGO SLOT */}
        <div className="h-16 px-4 border-b border-[#122B59] flex items-center justify-between gap-2 shrink-0">
          <div
            className={`flex items-center min-w-0 ${
              collapsed ? "lg:justify-center lg:w-full" : ""
            }`}
          >
            <BrandLogo
              logoUrl={company.logoUrl}
              companyName={company.nomeFantasia || "NEXLIC"}
              surface="dark"
              compact={collapsed}
              className={collapsed ? "" : "!h-11"}
            />
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#0A2048] cursor-pointer"
            aria-label="Fechar menu"
          >
            <X className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#0A2048] transition cursor-pointer shrink-0"
            title={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* 5 NAVIGATION GROUPS + NEXLIC INTELIGÊNCIA */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {renderNavGroup("1. Visão Geral", "text-[#66B2FF]", visaoGeralItems)}
          {renderNavGroup("2. Licitações", "text-[#66B2FF]", licitacoesItems)}
          {renderNavGroup("3. Operações", "text-sky-300", operacoesItems)}

          {/* 4. FINANCEIRO */}
          {activeRole === "tecnico" ? (
            <div>
              {!collapsed && (
                <div className="px-3 mb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#00D4AA]">
                    4. Financeiro
                  </span>
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                </div>
              )}
              {!collapsed && (
                <div className="mx-1 p-3 rounded-xl bg-[#0A2048] border border-[#132D5E] text-xs text-slate-300 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-white">
                    <Lock className="w-3.5 h-3.5 text-[#00D4AA]" /> Acesso Restrito
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Financeiro, NF-e e governança são exclusivos dos perfis Financeiro e Admin.
                  </p>
                </div>
              )}
            </div>
          ) : (
            renderNavGroup(
              "4. Financeiro",
              "text-[#00D4AA]",
              financeiroItems,
              "from-[#0077FF] to-[#00A896]"
            )
          )}

          {/* 5. ADMINISTRAÇÃO */}
          {adminItems.length > 0 &&
            renderNavGroup(
              "5. Administração",
              "text-slate-400",
              adminItems,
              "from-[#0077FF] to-[#005FCC]",
              activeRole === "admin" ? (
                <Building2 className="w-3.5 h-3.5 text-[#00D4AA]" />
              ) : undefined
            )}

          {/* NEXLIC INTELIGÊNCIA & AUTOMAÇÃO */}
          <div className="pt-2 border-t border-[#122B59] space-y-1.5">
            {!collapsed && (
              <div className="px-3 mb-1.5 flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#00D4AA]">
                  NEXLIC Inteligência
                </span>
                <BrainCircuit className="w-3.5 h-3.5 text-[#00D4AA]" />
              </div>
            )}
            <button
              type="button"
              title={collapsed ? "NEXLIC Inteligência" : undefined}
              aria-current={activeTab === "inteligencia" ? "page" : undefined}
              onClick={() => onSelectTab("inteligencia")}
              className={`w-full flex items-center ${
                collapsed ? "lg:justify-center lg:px-2" : "justify-between px-3"
              } py-2.5 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                activeTab === "inteligencia"
                  ? "bg-gradient-to-r from-[#0077FF] to-[#00D4AA] text-white shadow-sm"
                  : "bg-[#0A2048]/80 border border-[#132D5E] text-slate-100 hover:bg-[#0F2A5B] hover:text-white"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <BrainCircuit
                  className={`w-4 h-4 shrink-0 ${
                    activeTab === "inteligencia" ? "text-white" : "text-[#00D4AA]"
                  }`}
                />
                <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                  NEXLIC Inteligência
                </span>
              </span>
            </button>

            <button
              type="button"
              title={collapsed ? "Metas & Estratégia" : undefined}
              aria-current={activeTab === "metas-estrategicas" ? "page" : undefined}
              onClick={() => onSelectTab("metas-estrategicas")}
              className={`w-full flex items-center ${
                collapsed ? "lg:justify-center lg:px-2" : "justify-between px-3"
              } py-2.5 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                activeTab === "metas-estrategicas"
                  ? "bg-gradient-to-r from-[#0077FF] to-[#005FCC] text-white shadow-sm"
                  : "bg-[#0A2048]/60 border border-[#132D5E] text-slate-200 hover:bg-[#0F2A5B] hover:text-white"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Compass
                  className={`w-4 h-4 shrink-0 ${
                    activeTab === "metas-estrategicas" ? "text-white" : "text-[#00D4AA]"
                  }`}
                />
                <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                  Metas & Estratégia
                </span>
              </span>
            </button>

            <button
              type="button"
              title={collapsed ? "Robô & Automações" : undefined}
              aria-current={activeTab === "robo-automacoes" ? "page" : undefined}
              onClick={() => onSelectTab("robo-automacoes")}
              className={`w-full flex items-center ${
                collapsed ? "lg:justify-center lg:px-2" : "justify-between px-3"
              } py-2.5 rounded-xl text-[13px] font-bold transition cursor-pointer ${
                activeTab === "robo-automacoes"
                  ? "bg-gradient-to-r from-[#0077FF] to-[#005FCC] text-white shadow-sm"
                  : "bg-[#0A2048]/60 border border-[#132D5E] text-slate-200 hover:bg-[#0F2A5B] hover:text-white"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Bot
                  className={`w-4 h-4 shrink-0 ${
                    activeTab === "robo-automacoes" ? "text-white" : "text-[#66B2FF]"
                  }`}
                />
                <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                  Robô & Automações
                </span>
              </span>
              {robotAlertsCount > 0 && !collapsed && (
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-md font-bold tabular-nums shrink-0 ${getBadgeStyle(
                    "amber",
                    activeTab === "robo-automacoes"
                  )}`}
                >
                  {robotAlertsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* FOOTER COMPANY BADGE */}
        {!collapsed && (
          <div className="p-3 border-t border-[#122B59] text-[11px] text-slate-400 shrink-0">
            <p className="font-bold text-slate-200 truncate">{company.razaoSocial}</p>
            <p className="tabular-nums text-slate-400">CNPJ: {company.cnpj}</p>
          </div>
        )}
      </aside>
    </>
  );
}

export function MobileBottomNav({
  activeTab,
  onSelectTab,
  onOpenMenu,
}: {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onOpenMenu: () => void;
}) {
  const items: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard }> = [
    { id: "dashboard", label: "Início", icon: LayoutDashboard },
    { id: "radar", label: "Radar", icon: Search },
    { id: "esteira-integrada", label: "Esteira", icon: GitBranch },
    { id: "sala-lances", label: "Disputa", icon: Gavel },
  ];

  return (
    <nav
      aria-label="Navegação rápida móvel"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#041128] text-slate-200 border-t border-[#122B59] px-2 py-1 flex items-center justify-around no-print"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`min-h-[44px] min-w-[56px] px-2 py-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition cursor-pointer ${
              active ? "text-[#00D4AA] bg-white/10" : "text-slate-300 hover:text-white"
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{item.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onOpenMenu}
        className="min-h-[44px] min-w-[56px] px-2 py-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-slate-300 hover:text-white transition cursor-pointer"
      >
        <Menu className="w-4 h-4" />
        <span>Mais</span>
      </button>
    </nav>
  );
}

