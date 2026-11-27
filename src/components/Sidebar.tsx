import {
  AlertTriangle,
  Award,
  Building2,
  ClipboardCheck,
  Cloud,
  FileCheck,
  FileText,
  Gavel,
  History,
  LayoutDashboard,
  Lock,
  Menu,
  Package,
  Receipt,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import type { ActiveRole, CompanyProfile, TabId } from "../types";

interface TopHeaderProps {
  company: CompanyProfile;
  pendingCount: number;
  onGoToPending: () => void;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  cloudConnected: boolean;
  cloudEmail?: string | null;
  onConnectCloud: () => void;
  onDisconnectCloud: () => void;
}

export function TopHeader({
  company,
  pendingCount,
  onGoToPending,
  mobileMenuOpen,
  onToggleMobileMenu,
  cloudConnected,
  cloudEmail,
  onConnectCloud,
  onDisconnectCloud,
}: TopHeaderProps) {
  return (
    <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 no-print">
      <div className="max-w-[1600px] mx-auto px-4 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-slate-800"
            aria-label="Alternar menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow">
              <Award className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-lg tracking-tight">LicitPro</span>
                <span className="hidden sm:inline-block text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 font-bold">
                  Lei 14.133/2021 • SaaS
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">{company.nomeFantasia}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={onGoToPending}
              className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs font-bold hover:bg-amber-500/30 transition"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              <span className="tabular-nums">{pendingCount} pendente(s) de aprovação</span>
            </button>
          )}

          <div className="flex items-center gap-2 bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-xs">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="font-bold text-white">Administrador</span>
          </div>

          {cloudConnected ? (
            <button
              type="button"
              onClick={onDisconnectCloud}
              title={cloudEmail ? `Nuvem sincronizada (${cloudEmail}) • Clique para desconectar` : "Desconectar nuvem"}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-bold text-emerald-300 transition"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nuvem Sincronizada</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectCloud}
              title="Conectar Google para sincronizar dados na nuvem (opcional)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-blue-900/60 border border-slate-700 hover:border-blue-500/60 text-xs font-bold text-slate-200 transition"
            >
              <Cloud className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden sm:inline">Conectar Nuvem</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

interface SidebarProps {
  activeTab: TabId;
  activeRole: ActiveRole;
  tendersCount: number;
  approvedForBiddingCount: number;
  pendingCount: number;
  mobileMenuOpen: boolean;
  onSelectTab: (tab: TabId) => void;
}

export function Sidebar({
  activeTab,
  activeRole,
  tendersCount,
  approvedForBiddingCount,
  pendingCount,
  mobileMenuOpen,
  onSelectTab,
}: SidebarProps) {
  const operationalItems: Array<{
    id: TabId;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number | string;
    badgeColor?: string;
  }> = [
    { id: "dashboard", label: "Dashboard de Editais", icon: LayoutDashboard, badge: tendersCount },
    { id: "radar", label: "Radar PNCP / Compras.gov", icon: Search, badge: "6k", badgeColor: "bg-blue-100 text-blue-700" },
    { id: "analisador", label: "Analisador & Cotação IA", icon: Sparkles },
    { id: "sala-lances", label: "Sala de Lances (Disputa)", icon: Gavel, badge: approvedForBiddingCount, badgeColor: "bg-rose-100 text-rose-700" },
    { id: "fornecedores", label: "Fornecedores & Catálogo", icon: Package },
    { id: "documentos", label: "Documentos & Habilitação", icon: FileCheck },
    { id: "atas", label: "Radar de Atas & Histórico", icon: History },
  ];

  return (
    <aside
      className={`${
        mobileMenuOpen ? "fixed inset-y-0 left-0 top-16 z-40 block" : "hidden"
      } lg:block w-72 bg-white border-r border-slate-200 shrink-0 p-4 overflow-y-auto no-print`}
    >
      {/* OPERACIONAL */}
      <div className="mb-6">
        <div className="px-3 mb-2 flex items-center justify-between">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
            Operacional
          </span>
          <span className="w-2 h-2 rounded-full bg-sky-500" />
        </div>
        <nav className="space-y-1">
          {operationalItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  activeTab === item.id
                    ? "bg-blue-50 text-blue-700 font-bold"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-bold tabular-nums ${
                      item.badgeColor || "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* FINANCEIRO & ADMIN */}
      <div className="mb-6">
        <div className="px-3 mb-2 flex items-center justify-between">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
            Financeiro & Adm
          </span>
          {activeRole === "tecnico" ? (
            <Lock className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
          )}
        </div>

        {activeRole === "tecnico" ? (
          <div className="mx-2 p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-500 space-y-1">
            <div className="flex items-center gap-1.5 font-bold text-slate-700">
              <Lock className="w-3.5 h-3.5" /> Acesso Restrito (RBAC)
            </div>
            <p>DRE, margens, faturamento, NF-e e taxas são gerenciados pelo Financeiro.</p>
          </div>
        ) : (
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectTab("painel-financeiro")}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                activeTab === "painel-financeiro"
                  ? "bg-emerald-50 text-emerald-700 font-bold"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <TrendingUp className="w-4 h-4" /> Financeiro, Faturamento & DRE
              </span>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-amber-500 text-white tabular-nums">
                  {pendingCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onSelectTab("faturamento-nfe")}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                activeTab === "faturamento-nfe"
                  ? "bg-emerald-50 text-emerald-700 font-bold"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <FileText className="w-4 h-4" /> Emissão NF-e & Certificado
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab("compras-nfs")}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                activeTab === "compras-nfs"
                  ? "bg-emerald-50 text-emerald-700 font-bold"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Receipt className="w-4 h-4" /> Compras, Custos & NFs
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab("perfil-usuarios")}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                activeTab === "perfil-usuarios"
                  ? "bg-emerald-50 text-emerald-700 font-bold"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Building2 className="w-4 h-4" /> Empresa & Equipe
              </span>
            </button>
          </nav>
        )}
      </div>

      {/* GRUPO 3: GOVERNANÇA EXCLUSIVO ADMIN */}
      {activeRole === "admin" && (
        <div className="mb-6">
          <div className="px-3 mb-2 flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-500">
              Governança • Admin
            </span>
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
          </div>
          <button
            type="button"
            onClick={() => onSelectTab("auditoria")}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              activeTab === "auditoria"
                ? "bg-indigo-50 text-indigo-700 font-bold"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <ClipboardCheck className="w-4 h-4" /> Relatórios & Auditoria
            </span>
          </button>
        </div>
      )}
    </aside>
  );
}
