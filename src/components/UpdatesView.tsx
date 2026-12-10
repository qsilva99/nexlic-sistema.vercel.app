import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  FileCode2,
  GitCommitHorizontal,
  RefreshCw,
  Search,
  Sparkles,
  Wrench,
} from "lucide-react";
import {
  getSystemUpdatesSnapshot,
  markSystemUpdatesSeen,
  type SystemUpdateEntry,
  type SystemUpdateKind,
} from "../data/systemUpdates";
import { formatLocalDateTimeBR } from "../lib/dates";
import type { ActiveRole, TabId } from "../types";

interface UpdatesViewProps {
  activeRole: ActiveRole;
  onSelectTab: (tab: TabId) => void;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

const TECNICO_RESTRICTED_TABS = new Set<TabId>([
  "painel-financeiro",
  "faturamento-nfe",
  "compras-nfs",
  "perfil-usuarios",
  "auditoria",
  "verificacao-sistema",
]);

export function UpdatesView({ activeRole, onSelectTab, onNotifyToast }: UpdatesViewProps) {
  const [snapshot, setSnapshot] = useState(() => getSystemUpdatesSnapshot());
  const [kindFilter, setKindFilter] = useState<"TODAS" | SystemUpdateKind>("TODAS");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllChangedFiles, setShowAllChangedFiles] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastCheckedLabel, setLastCheckedLabel] = useState<string>(() =>
    formatLocalDateTimeBR(new Date())
  );

  // Marca o build atual como visualizado ao abrir a aba Atualizações
  useEffect(() => {
    markSystemUpdatesSeen(snapshot.buildInfo.buildId);
    setSnapshot(getSystemUpdatesSnapshot());
  }, []);

  const handleVerifyAndRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      try {
        await fetch("/api/health?deep=0", { cache: "no-store" });
      } catch {
        // Offline ou sem backend: segue com leitura local do build
      }
      const fresh = getSystemUpdatesSnapshot();
      markSystemUpdatesSeen(fresh.buildInfo.buildId);
      setSnapshot(getSystemUpdatesSnapshot());
      setLastCheckedLabel(formatLocalDateTimeBR(new Date()));
      onNotifyToast?.(
        `Lista sincronizada com o build ${fresh.buildInfo.version} (${fresh.buildInfo.buildDateTimeBR}).`,
        "success"
      );
    } finally {
      setIsRefreshing(false);
    }
  }, [onNotifyToast]);

  const counts = useMemo(() => {
    const novidades = snapshot.updates.filter((u) => u.tipo === "NOVIDADE").length;
    const correcoes = snapshot.updates.filter((u) => u.tipo === "CORREÇÃO").length;
    return { total: snapshot.updates.length, novidades, correcoes };
  }, [snapshot.updates]);

  const filteredUpdates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.updates.filter((item) => {
      if (kindFilter !== "TODAS" && item.tipo !== kindFilter) return false;
      if (!q) return true;
      const fileMatch = (item.changedFiles || []).some(
        (f) => f.path.toLowerCase().includes(q) || f.module.toLowerCase().includes(q)
      );
      return (
        fileMatch ||
        item.titulo.toLowerCase().includes(q) ||
        item.resumo.toLowerCase().includes(q) ||
        item.moduloLabel.toLowerCase().includes(q) ||
        item.versao.toLowerCase().includes(q) ||
        item.data.toLowerCase().includes(q)
      );
    });
  }, [snapshot.updates, kindFilter, searchQuery]);

  const handleOpenFeature = (item: SystemUpdateEntry) => {
    if (!item.targetTab) return;
    if (activeRole === "tecnico" && TECNICO_RESTRICTED_TABS.has(item.targetTab)) {
      onNotifyToast?.(
        `O módulo "${item.moduloLabel}" é restrito aos perfis Financeiro e Administrador.`,
        "info"
      );
      return;
    }
    if (
      activeRole === "financeiro" &&
      (item.targetTab === "auditoria" || item.targetTab === "verificacao-sistema")
    ) {
      onNotifyToast?.("Módulo exclusivo do perfil Administrador.", "info");
      return;
    }
    onSelectTab(item.targetTab);
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[#005FCC] uppercase tracking-wider">
              <Bell className="w-4 h-4" />
              Changelog & Evolução da Plataforma
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              Atualizações do Sistema NEXLIC
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">
              Acompanhe automaticamente cada compilação, novas funcionalidades e correções
              operacionais entregues na plataforma, com atalho direto para abrir cada recurso.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 shrink-0 text-xs tabular-nums">
            <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-center">
              <span className="block text-[10px] font-bold uppercase text-slate-500">Registros</span>
              <strong className="text-lg font-extrabold text-slate-900">{counts.total}</strong>
            </div>
            <div className="px-3.5 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-center">
              <span className="block text-[10px] font-bold uppercase text-emerald-700">Novidades</span>
              <strong className="text-lg font-extrabold text-emerald-900">{counts.novidades}</strong>
            </div>
            <div className="px-3.5 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-center">
              <span className="block text-[10px] font-bold uppercase text-amber-700">Correções</span>
              <strong className="text-lg font-extrabold text-amber-900">{counts.correcoes}</strong>
            </div>
          </div>
        </div>

        {/* Barra de Build Ativo e Sincronização */}
        <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#041128] text-white font-mono font-bold tabular-nums">
              {snapshot.buildInfo.version}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-[#005FCC] border border-blue-200 font-semibold tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              Build de {snapshot.buildInfo.buildDateTimeBR} (America/Bahia)
            </span>
            <span className="font-mono text-[11px] text-slate-500 bg-slate-100 px-2 py-1 rounded-lg border border-slate-200 tabular-nums">
              ID: {snapshot.buildInfo.buildId}
            </span>
            {snapshot.buildInfo.commitShort && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700 bg-slate-100 px-2 py-1 rounded-lg border border-slate-200">
                <GitCommitHorizontal className="w-3.5 h-3.5 text-slate-500" />
                {snapshot.buildInfo.commitShort}
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Visualizado · Última verificação: {lastCheckedLabel}
            </span>
          </div>

          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => void handleVerifyAndRefresh()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#005FCC] text-white text-xs font-bold transition cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            {isRefreshing ? "Verificando build..." : "Verificar / Atualizar Lista Agora"}
          </button>
        </div>
      </div>

      {/* Barra de Filtros e Busca */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setKindFilter("TODAS")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
              kindFilter === "TODAS"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
          >
            Todas ({counts.total})
          </button>
          <button
            type="button"
            onClick={() => setKindFilter("NOVIDADE")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition cursor-pointer ${
              kindFilter === "NOVIDADE"
                ? "bg-emerald-700 text-white border-emerald-700"
                : "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Somente NOVIDADE ({counts.novidades})
          </button>
          <button
            type="button"
            onClick={() => setKindFilter("CORREÇÃO")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition cursor-pointer ${
              kindFilter === "CORREÇÃO"
                ? "bg-amber-600 text-white border-amber-600"
                : "bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100"
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            Somente CORREÇÃO ({counts.correcoes})
          </button>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por módulo, versão ou recurso..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
      </div>

      {/* Lista em ordem cronológica reversa */}
      {filteredUpdates.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800">
            Nenhuma atualização encontrada para os filtros aplicados.
          </p>
          <button
            type="button"
            onClick={() => {
              setKindFilter("TODAS");
              setSearchQuery("");
            }}
            className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Limpar filtros
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredUpdates.map((item) => {
            const isNovidade = item.tipo === "NOVIDADE";
            const blockedForRole =
              item.targetTab !== undefined &&
              ((activeRole === "tecnico" && TECNICO_RESTRICTED_TABS.has(item.targetTab)) ||
                (activeRole === "financeiro" &&
                  (item.targetTab === "auditoria" || item.targetTab === "verificacao-sistema")));

            return (
              <article
                key={item.id}
                className={`rounded-2xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition ${
                  item.isAutoBuild
                    ? "bg-blue-50/40 border-blue-200 hover:border-blue-300"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md font-extrabold border text-[11px] ${
                        isNovidade
                          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                          : "bg-amber-50 text-amber-900 border-amber-300"
                      }`}
                    >
                      {isNovidade ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <Wrench className="w-3 h-3" />
                      )}
                      {item.tipo}
                    </span>
                    {item.isAutoBuild && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-extrabold bg-[#0077FF] text-white text-[10px] uppercase tracking-wider">
                        Build Atual
                      </span>
                    )}
                    <span className="font-mono font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-[11px] tabular-nums">
                      {item.versao}
                    </span>
                    <span className="text-slate-500 font-semibold tabular-nums">{item.data}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-bold text-[#005FCC]">{item.moduloLabel}</span>
                  </div>

                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {item.titulo}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{item.resumo}</p>

                  {item.changedFiles && item.changedFiles.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#041128]">
                          <FileCode2 className="w-3.5 h-3.5 text-[#005FCC]" />
                          Arquivos detectados automaticamente nesta compilação (
                          {item.totalChangedCount ?? item.changedFiles.length}):
                        </span>
                        {item.changedFiles.length > 6 && (
                          <button
                            type="button"
                            onClick={() => setShowAllChangedFiles((prev) => !prev)}
                            className="text-[11px] font-bold text-[#005FCC] hover:underline cursor-pointer"
                          >
                            {showAllChangedFiles
                              ? "Mostrar menos"
                              : `Ver todos (${item.changedFiles.length})`}
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                        {(showAllChangedFiles
                          ? item.changedFiles
                          : item.changedFiles.slice(0, 6)
                        ).map((file) => (
                          <div
                            key={file.path}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-blue-100 text-[11px]"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                                  file.status === "NOVO"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-blue-100 text-[#005FCC]"
                                }`}
                              >
                                {file.status}
                              </span>
                              <span className="font-mono text-slate-800 truncate" title={file.path}>
                                {file.path}
                              </span>
                            </div>
                            <span className="text-[10px] font-semibold text-slate-500 whitespace-nowrap shrink-0">
                              {file.module}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {item.targetTab && (
                  <div className="shrink-0 flex items-center">
                    <button
                      type="button"
                      onClick={() => handleOpenFeature(item)}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition ${
                        blockedForRole
                          ? "bg-slate-100 text-slate-500 border border-slate-200 hover:bg-slate-200"
                          : "bg-[#041128] hover:bg-[#0A2048] text-white"
                      }`}
                      title={
                        blockedForRole
                          ? "Acesso restrito ao seu perfil RBAC"
                          : `Ir para ${item.moduloLabel}`
                      }
                    >
                      Abrir funcionalidade
                      <ArrowRight className="w-3.5 h-3.5 text-[#00D4AA]" />
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
