import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Command, CornerDownLeft, Loader2, Search, X } from "lucide-react";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type { ActiveRole, GlobalSearchApiItem, TabId } from "../types";
import type { GlobalSearchItem } from "./Sidebar";

interface GlobalCommandPaletteProps {
  open: boolean;
  activeRole: ActiveRole;
  localItems: GlobalSearchItem[];
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
  onSelectItem: (item: GlobalSearchItem) => void;
  onNavigateTab: (tab: TabId) => void;
}

interface QuickNavShortcut {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  tab: TabId;
  restrictedToFinance?: boolean;
}

const QUICK_SHORTCUTS: QuickNavShortcut[] = [
  {
    id: "nav-radar",
    title: "Radar de Oportunidades PNCP",
    subtitle: "Pesquisar pregões, dispensas e editais por UF, UASG e CNAE",
    category: "Atalho",
    tab: "radar",
  },
  {
    id: "nav-esteira",
    title: "Esteira Integrada 360°",
    subtitle: "Acompanhar ciclo completo da captação ao faturamento",
    category: "Atalho",
    tab: "esteira-integrada",
  },
  {
    id: "nav-atas",
    title: "Atas, Contratos & Garantias Financeiras",
    subtitle: "Saldos ARP, fluxo de empenho e apólices/cauções",
    category: "Atalho",
    tab: "atas",
  },
  {
    id: "nav-recursos",
    title: "Recursos, Impugnações & Penalidades",
    subtitle: "Peças jurídicas e controle de prazos de defesa em dias úteis",
    category: "Atalho",
    tab: "recursos-impugnacoes",
  },
  {
    id: "nav-competitiva",
    title: "Inteligência Competitiva & Pós-Mortem",
    subtitle: "Concorrentes, taxa de vitórias e análise pós-disputa com exportação Excel",
    category: "Atalho",
    tab: "inteligencia-competitiva",
  },
  {
    id: "nav-crm",
    title: "CRM de Órgãos Públicos",
    subtitle: "Histórico por órgão, contatos, volume negociado e penalidades",
    category: "Atalho",
    tab: "crm-orgaos",
  },
  {
    id: "nav-financeiro",
    title: "Painel Financeiro & DRE",
    subtitle: "Contas a pagar/receber, conciliação PIX e comparativo de margem",
    category: "Atalho",
    tab: "painel-financeiro",
    restrictedToFinance: true,
  },
];

function normalizeSearchText(value: string): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function GlobalCommandPalette({
  open,
  activeRole,
  localItems,
  apiFetch,
  onClose,
  onSelectItem,
  onNavigateTab,
}: GlobalCommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [remoteItems, setRemoteItems] = useState<GlobalSearchApiItem[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setRemoteItems([]);
    setActiveIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Busca remota debounced na API /api/search
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteItems([]);
      setLoadingRemote(false);
      return;
    }

    let cancelled = false;
    setLoadingRemote(true);
    const timer = window.setTimeout(() => {
      void apiFetch(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then((res) =>
          safeParseApiResponse<{ query: string; results: GlobalSearchApiItem[] }>(res)
        )
        .then((data) => {
          if (!cancelled && Array.isArray(data?.results)) {
            setRemoteItems(data.results);
          }
        })
        .catch(() => {
          if (!cancelled) setRemoteItems([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingRemote(false);
        });
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [apiFetch, open, query]);

  const combinedResults = useMemo<Array<GlobalSearchItem & { source?: "local" | "server" }>>(() => {
    const qNorm = normalizeSearchText(query.trim());
    if (!qNorm) {
      return QUICK_SHORTCUTS.filter(
        (s) => !s.restrictedToFinance || activeRole !== "tecnico"
      ).map((s) => ({
        id: s.id,
        title: s.title,
        subtitle: s.subtitle,
        category: s.category,
        tab: s.tab,
        source: "local" as const,
      }));
    }

    const merged: Array<GlobalSearchItem & { source?: "local" | "server" }> = [];
    const seenKeys = new Set<string>();

    for (const item of localItems) {
      const hay = normalizeSearchText(`${item.title} ${item.subtitle} ${item.category}`);
      if (!hay.includes(qNorm)) continue;
      const dedupKey = `${item.tab}:${item.id}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      merged.push({ ...item, source: "local" });
      if (merged.length >= 20) break;
    }

    for (const rItem of remoteItems) {
      const dedupKey = `${rItem.tab}:${rItem.id}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      merged.push({
        id: rItem.id,
        title: rItem.title,
        subtitle: rItem.subtitle,
        category: rItem.category,
        tab: rItem.tab,
        tenderId: rItem.tenderId,
        source: "server",
      });
      if (merged.length >= 28) break;
    }

    return merged;
  }, [activeRole, localItems, query, remoteItems]);

  useEffect(() => {
    setActiveIndex(0);
  }, [combinedResults.length, query]);

  if (!open) return null;

  const chooseEntry = (entry: GlobalSearchItem & { source?: "local" | "server" }) => {
    if (entry.category === "Atalho") {
      onNavigateTab(entry.tab);
      onClose();
      return;
    }
    onSelectItem(entry);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center pt-[8vh] p-4 no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Busca Global Rápida"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[80vh]"
      >
        {/* SEARCH INPUT BAR */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <Search className="w-4 h-4 text-[#0077FF] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((prev) =>
                  combinedResults.length === 0 ? 0 : (prev + 1) % combinedResults.length
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((prev) =>
                  combinedResults.length === 0
                    ? 0
                    : (prev - 1 + combinedResults.length) % combinedResults.length
                );
              } else if (e.key === "Enter" && combinedResults[activeIndex]) {
                e.preventDefault();
                chooseEntry(combinedResults[activeIndex]);
              }
            }}
            placeholder="Buscar licitações, fornecedores, atas/contratos, produtos, penalidades..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {loadingRemote && <Loader2 className="w-4 h-4 text-[#0077FF] animate-spin shrink-0" />}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
            aria-label="Fechar busca global"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* RESULTS */}
        <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
          {combinedResults.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhum registro encontrado para &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            combinedResults.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={`${item.category}-${item.tab}-${item.id}`}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => chooseEntry(item)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition cursor-pointer ${
                    selected ? "bg-blue-50/90" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900 truncate">{item.title}</p>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{item.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.source === "server" && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Nuvem
                      </span>
                    )}
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {item.category}
                    </span>
                    <ArrowRight
                      className={`w-3.5 h-3.5 ${
                        selected ? "text-[#0077FF]" : "text-slate-300"
                      }`}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* FOOTER HINTS */}
        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3" /> Enter para abrir
            </span>
            <span>↑↓ navegar</span>
            <span>Esc fechar</span>
          </div>
          <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
            <Command className="w-3 h-3" /> Ctrl+K / Cmd+K
          </span>
        </div>
      </div>
    </div>
  );
}
