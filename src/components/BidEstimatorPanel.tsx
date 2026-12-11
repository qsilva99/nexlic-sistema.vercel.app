import { useState } from "react";
import {
  AlertTriangle,
  BarChart2,
  Loader2,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { formatCurrency } from "../data/seed";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type { ActiveRole, BidEstimatorResult } from "../types";

interface BidEstimatorPanelProps {
  empresaId: string;
  activeRole: ActiveRole;
  itemDescricao: string;
  orgao?: string;
  uf?: string;
  quantidade?: number;
  floorUnitPrice?: number;
  referenceUnitPrice?: number;
  targetBid?: number;
  apiFetch?: (
    input: string,
    init?: RequestInit & { skipForceLogoutOn401?: boolean }
  ) => Promise<Response>;
  onApplySuggestedBid?: (suggestedBid: number) => void;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
  compact?: boolean;
}

export function BidEstimatorPanel({
  empresaId,
  activeRole,
  itemDescricao,
  orgao = "",
  uf = "",
  quantidade = 1,
  floorUnitPrice,
  referenceUnitPrice,
  targetBid,
  apiFetch,
  onApplySuggestedBid,
  onNotifyToast,
  compact = false,
}: BidEstimatorPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<BidEstimatorResult | null>(null);
  const [expanded, setExpanded] = useState(false);

  const isTecnico = activeRole === "tecnico";

  const handleEstimate = async (forceRefresh = false) => {
    if (!apiFetch) {
      setError("Cliente HTTP autenticado indisponível nesta sessão.");
      return;
    }
    setLoading(true);
    setError("");
    setExpanded(true);
    try {
      const resp = await apiFetch("/api/bidding/estimate-winning-bid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empresaId,
          itemDescricao,
          orgao,
          uf,
          quantidade,
          floorUnitPrice: !isTecnico ? floorUnitPrice : undefined,
          referenceUnitPrice,
          targetBid,
          refresh: forceRefresh,
        }),
      });
      const data = await safeParseApiResponse<BidEstimatorResult>(resp, {
        defaultError: "Não foi possível estimar o lance vencedor.",
      });
      setResult(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao estimar lance vencedor.";
      setError(msg);
      onNotifyToast?.(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  const chanceBadgeClass = (chance: BidEstimatorResult["qualitativeChance"]) => {
    if (chance === "Alta") return "bg-emerald-100 text-emerald-900 border-emerald-300";
    if (chance === "Média") return "bg-amber-100 text-amber-900 border-amber-300";
    return "bg-rose-100 text-rose-900 border-rose-300";
  };

  return (
    <div
      className={`rounded-xl border border-indigo-200/80 bg-indigo-50/40 ${
        compact ? "p-3" : "p-3.5 sm:p-4"
      } space-y-2.5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
          <BarChart2 className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>Estimador de Lance Vencedor</span>
          {result?.cached && (
            <span className="px-1.5 py-0.5 rounded bg-white border border-indigo-200 text-[10px] font-semibold text-indigo-700">
              Cache
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {result && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="px-2.5 py-1 rounded-lg border border-indigo-200 bg-white text-[11px] font-bold text-indigo-800 cursor-pointer"
            >
              {expanded ? "Ocultar Detalhes" : "Ver Estimativa"}
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleEstimate(Boolean(result))}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {loading ? "Calculando..." : result ? "Recalcular" : "Estimar Lance"}
          </button>
        </div>
      </div>

      {error && (
        <p className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
          {error}
        </p>
      )}

      {result && expanded && (
        <div className="space-y-2.5 pt-1">
          {result.smallSampleWarning && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                {result.smallSampleMessage ||
                  `Amostra pequena (${result.sampleSize} registro(s), menor que 5). Use com cautela.`}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            <div className="bg-white rounded-lg border border-slate-200 p-2">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                P25 – P75
              </span>
              <strong className="text-slate-900 tabular-nums text-[11px]">
                {result.sampleSize > 0
                  ? `${formatCurrency(result.p25)} – ${formatCurrency(result.p75)}`
                  : "-"}
              </strong>
            </div>
            <div className="bg-white rounded-lg border border-slate-200 p-2">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Mediana Hist.
              </span>
              <strong className="text-slate-900 tabular-nums">
                {result.sampleSize > 0 ? formatCurrency(result.median) : "-"}
              </strong>
            </div>
            <div className="bg-white rounded-lg border border-slate-200 p-2">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Lance Sugerido
              </span>
              <strong className="text-indigo-700 tabular-nums">
                {result.suggestedBid > 0 ? formatCurrency(result.suggestedBid) : "-"}
              </strong>
            </div>
            <div className="bg-white rounded-lg border border-slate-200 p-2">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Amostras
              </span>
              <strong className="text-slate-900 tabular-nums">
                {result.sampleSize} ({result.sourceBreakdown.bancoPrecos} BP +{" "}
                {result.sourceBreakdown.pncpHomologado} PNCP)
              </strong>
            </div>
            <div className="bg-white rounded-lg border border-slate-200 p-2">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Chance Qualitativa
              </span>
              <span
                className={`inline-block mt-0.5 px-2 py-0.5 rounded border text-[11px] font-extrabold ${chanceBadgeClass(
                  result.qualitativeChance
                )}`}
              >
                {result.qualitativeChance}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg border border-slate-200 px-3 py-2 text-[11px]">
            <div className="flex items-center gap-1.5 text-slate-700">
              {result.trend === "queda" ? (
                <TrendingDown className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <TrendingUp className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              )}
              <span>
                <strong>Tendência:</strong> {result.trendLabel}.{" "}
                {result.qualitativeExplanation}
              </span>
            </div>

            {onApplySuggestedBid && result.suggestedBid > 0 && (
              <button
                type="button"
                onClick={() => {
                  onApplySuggestedBid(result.suggestedBid);
                  onNotifyToast?.(
                    `Lance sugerido (${formatCurrency(result.suggestedBid)}) aplicado ao item!`,
                    "success"
                  );
                }}
                className="px-2.5 py-1 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer whitespace-nowrap"
              >
                Aplicar {formatCurrency(result.suggestedBid)}
              </button>
            )}
          </div>

          <p className="text-[10px] text-slate-500 leading-relaxed">
            {result.disclaimer}
          </p>
        </div>
      )}
    </div>
  );
}
