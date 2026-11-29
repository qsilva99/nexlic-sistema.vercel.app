import {
  AlertTriangle,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  FileCheck,
  FileText,
  Gavel,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Receipt,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Warehouse,
  X,
} from "lucide-react";
import { ROLE_LABELS, TAB_TITLES } from "../data/seed";
import type { ActiveRole, CompanyProfile, RbacUser, TabId } from "../types";
import { BrandLogo } from "./BrandLogo";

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
}: TopHeaderProps) {
  const tabMeta = TAB_TITLES[activeTab] || {
    title: "Painel Executivo",
    group: "Operacional",
  };
  const shortRoleLabel =
    activeRole === "admin"
      ? "Administrador"
      : activeRole === "financeiro"
        ? "Financeiro"
        : "Técnico";

  return (
    <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/90 sticky top-0 z-30 no-print">
      <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="lg:hidden p-2 -ml-1 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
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

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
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
              <span className="hidden sm:inline">Nuvem Conectada (Tempo Real)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectCloud}
              title="Configurar ou entrar com sua conta Supabase para sincronizar em tempo real"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-50/90 hover:bg-blue-50 border border-amber-200 hover:border-blue-300 text-[11px] sm:text-xs font-bold text-amber-900 hover:text-[#0062D6] transition whitespace-nowrap cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <Cloud className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="hidden sm:inline">Modo Local / Aguardando Supabase</span>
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
              <span className="block text-xs font-bold text-slate-900 max-w-[130px] truncate">
                {authUser?.nome || "Administrador"}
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
              <span className="hidden md:inline">Alterar Senha</span>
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
    </header>
  );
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
  mobileMenuOpen,
  collapsed,
  onToggleCollapse,
  onCloseMobile,
  onSelectTab,
}: SidebarProps) {
  const operationalItems: Array<{
    id: TabId;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number | string;
    badgeAccent?: "blue" | "rose" | "amber" | "neutral";
  }> = [
    { id: "dashboard", label: "Dashboard de Editais", icon: LayoutDashboard, badge: tendersCount, badgeAccent: "neutral" },
    { id: "radar", label: "Radar PNCP / Compras.gov", icon: Search, badge: "6k", badgeAccent: "blue" },
    { id: "analisador", label: "Analisador & Cotação IA", icon: Sparkles },
    { id: "sala-lances", label: "Sala de Lances (Disputa)", icon: Gavel, badge: approvedForBiddingCount, badgeAccent: "rose" },
    { id: "fornecedores", label: "Fornecedores & Catálogo", icon: Package },
    {
      id: "estoque",
      label: "Estoque",
      icon: Warehouse,
      badge: lowStockCount > 0 ? lowStockCount : undefined,
      badgeAccent: lowStockCount > 0 ? "amber" : "neutral",
    },
    { id: "documentos", label: "Documentos & Habilitação", icon: FileCheck },
    {
      id: "atas",
      label: "Atas & Contratos (ARP)",
      icon: History,
      badge: expiringArpCount > 0 ? expiringArpCount : undefined,
      badgeAccent: expiringArpCount > 0 ? "amber" : "neutral",
    },
  ];

  const financialItems: Array<{
    id: TabId;
    label: string;
    icon: typeof TrendingUp;
    badge?: number;
  }> = [
    {
      id: "painel-financeiro",
      label: "Financeiro, Faturamento & DRE",
      icon: TrendingUp,
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    { id: "faturamento-nfe", label: "Emissão NF-e & Certificado", icon: FileText },
    { id: "compras-nfs", label: "Compras, Custos & NFs", icon: Receipt },
    { id: "perfil-usuarios", label: "Empresa & Usuários", icon: Building2 },
  ];

  const getBadgeStyle = (accent: "blue" | "rose" | "amber" | "neutral" | undefined, active: boolean) => {
    if (active) return "bg-white/15 text-white";
    if (accent === "blue") return "bg-[#0077FF]/20 text-[#66B2FF]";
    if (accent === "rose") return "bg-rose-500/20 text-rose-300";
    if (accent === "amber") return "bg-amber-500/25 text-amber-300";
    return "bg-white/10 text-slate-300";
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
          <div className={`flex items-center min-w-0 ${collapsed ? "lg:justify-center lg:w-full" : ""}`}>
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
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#0A2048]"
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
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* NAVIGATION GROUPS */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {/* OPERACIONAL */}
          <div>
            {!collapsed && (
              <div className="px-3 mb-2">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#66B2FF]">
                  Operacional
                </span>
              </div>
            )}
            <nav className="space-y-1">
              {operationalItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={collapsed ? item.label : undefined}
                    onClick={() => onSelectTab(item.id)}
                    className={`w-full flex items-center ${
                      collapsed ? "lg:justify-center lg:px-2" : "justify-between px-3"
                    } py-2.5 rounded-xl text-[13px] font-medium transition cursor-pointer relative ${
                      active
                        ? "bg-gradient-to-r from-[#0077FF] to-[#005FCC] text-white font-bold shadow-sm"
                        : "text-slate-300 hover:bg-[#0A2048] hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? "text-white" : "text-slate-400"
                        }`}
                      />
                      <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                        {item.label}
                      </span>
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

          {/* FINANCEIRO & ADM */}
          <div>
            {!collapsed && (
              <div className="px-3 mb-2 flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#00D4AA]">
                  Financeiro & Adm
                </span>
                {activeRole === "tecnico" && <Lock className="w-3.5 h-3.5 text-slate-400" />}
              </div>
            )}

            {activeRole === "tecnico" ? (
              !collapsed && (
                <div className="mx-1 p-3 rounded-xl bg-[#0A2048] border border-[#132D5E] text-xs text-slate-300 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-white">
                    <Lock className="w-3.5 h-3.5 text-[#00D4AA]" /> Acesso Restrito
                  </div>
                  <p className="text-[11px] text-slate-400">
                    DRE, NF-e e taxas são gerenciados pelo Financeiro.
                  </p>
                </div>
              )
            ) : (
              <nav className="space-y-1">
                {financialItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      onClick={() => onSelectTab(item.id)}
                      className={`w-full flex items-center ${
                        collapsed ? "lg:justify-center lg:px-2" : "justify-between px-3"
                      } py-2.5 rounded-xl text-[13px] font-medium transition cursor-pointer ${
                        active
                          ? "bg-gradient-to-r from-[#0077FF] to-[#00A896] text-white font-bold shadow-sm"
                          : "text-slate-300 hover:bg-[#0A2048] hover:text-white"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? "text-white" : "text-slate-400"
                          }`}
                        />
                        <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                          {item.label}
                        </span>
                      </span>
                      {item.badge !== undefined && !collapsed && (
                        <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-amber-500 text-slate-950 tabular-nums shrink-0">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            )}
          </div>

          {/* GOVERNANÇA • ADMIN */}
          {activeRole === "admin" && (
            <div>
              {!collapsed && (
                <div className="px-3 mb-2 flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                    Governança • Admin
                  </span>
                  <ShieldCheck className="w-3.5 h-3.5 text-[#00D4AA]" />
                </div>
              )}
              <button
                type="button"
                title={collapsed ? "Relatórios & Auditoria" : undefined}
                onClick={() => onSelectTab("auditoria")}
                className={`w-full flex items-center ${
                  collapsed ? "lg:justify-center lg:px-2" : "justify-between px-3"
                } py-2.5 rounded-xl text-[13px] font-medium transition cursor-pointer ${
                  activeTab === "auditoria"
                    ? "bg-gradient-to-r from-[#0077FF] to-[#005FCC] text-white font-bold shadow-sm"
                    : "text-slate-300 hover:bg-[#0A2048] hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <ClipboardCheck
                    className={`w-4 h-4 shrink-0 ${
                      activeTab === "auditoria" ? "text-white" : "text-slate-400"
                    }`}
                  />
                  <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                    Relatórios & Auditoria
                  </span>
                </span>
              </button>
            </div>
          )}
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
