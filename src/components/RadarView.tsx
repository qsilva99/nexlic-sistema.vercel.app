import { AlertCircle, ChevronRight, ExternalLink, Info, Plus, RefreshCw } from "lucide-react";
import { PORTAL_LINKS, formatCurrency, formatDate, getPortalFeeConfig } from "../data/seed";
import type { PortalFee, RadarOpportunity } from "../types";

interface RadarViewProps {
  opportunities: RadarOpportunity[];
  portalFees: PortalFee[];
  radarMaxVal: number;
  onChangeMaxVal: (v: number) => void;
  radarUf: string;
  onChangeUf: (v: string) => void;
  radarPortalFilter: string;
  onChangePortalFilter: (v: string) => void;
  radarModalidade: string;
  onChangeModalidade: (v: string) => void;
  radarNiche: string;
  onChangeNiche: (v: string) => void;
  radarKeyword: string;
  onChangeKeyword: (v: string) => void;
  radarLoading: boolean;
  radarStatusBanner: { mode: "ready" | "live" | "fallback"; text: string };
  onSearchPNCP: () => void;
  onOpenExternalImport: () => void;
  onImportOpportunity: (op: RadarOpportunity) => void;
}

export function RadarView({
  opportunities,
  portalFees,
  radarMaxVal,
  onChangeMaxVal,
  radarUf,
  onChangeUf,
  radarPortalFilter,
  onChangePortalFilter,
  radarModalidade,
  onChangeModalidade,
  radarNiche,
  onChangeNiche,
  radarKeyword,
  onChangeKeyword,
  radarLoading,
  radarStatusBanner,
  onSearchPNCP,
  onOpenExternalImport,
  onImportOpportunity,
}: RadarViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
            API Pública PNCP • Lei 14.133/2021
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Radar de Oportunidades (Compras.gov / PNCP)
          </h1>
          <p className="text-sm text-slate-600">
            Encontre dispensas eletrônicas de pequeno porte, identifique o portal de disputa e
            importe direto para cotação.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenExternalImport}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
          >
            <Plus className="w-4 h-4 text-[#00D4AA]" /> Importar Portal Externo / PDF
          </button>
          <button
            type="button"
            onClick={onSearchPNCP}
            disabled={radarLoading}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs disabled:opacity-60 cursor-pointer transition"
          >
            <RefreshCw className={`w-4 h-4 ${radarLoading ? "animate-spin" : ""}`} />
            {radarLoading ? "Consultando API PNCP..." : "Consultar API PNCP"}
          </button>
        </div>
      </div>

      {/* BARRA DE ACESSO RÁPIDO AOS PORTAIS */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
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

        {/* FILTROS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Portal de Disputa</label>
            <select
              value={radarPortalFilter}
              onChange={(e) => onChangePortalFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="TODOS">Todos os Portais</option>
              {PORTAL_LINKS.filter((p) => p.name !== "PNCP").map((p) => (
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
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Valor Máximo (R$)
            </label>
            <input
              type="number"
              value={radarMaxVal}
              onChange={(e) => onChangeMaxVal(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Estado / UF</label>
            <select
              value={radarUf}
              onChange={(e) => onChangeUf(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="BA">Bahia (BA)</option>
              <option value="TODOS">Todo o Brasil</option>
              <option value="SP">São Paulo (SP)</option>
              <option value="MG">Minas Gerais (MG)</option>
              <option value="PE">Pernambuco (PE)</option>
              <option value="SE">Sergipe (SE)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Palavra-chave</label>
            <input
              type="text"
              placeholder="Ex: papel, ssd, limpeza..."
              value={radarKeyword}
              onChange={(e) => onChangeKeyword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
        </div>

        {/* NICHOS RÁPIDOS */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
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
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                radarNiche === n
                  ? "bg-[#041128] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {n === "TODOS" ? "Todos os Nichos" : n}
            </button>
          ))}
        </div>
      </div>

      {/* STATUS DA CONEXÃO PNCP */}
      <div
        className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
          radarStatusBanner.mode === "fallback"
            ? "bg-amber-50 border-amber-300 text-amber-900"
            : "bg-emerald-50 border-emerald-200 text-emerald-900"
        }`}
      >
        <span className="font-semibold flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" /> {radarStatusBanner.text}
        </span>
      </div>

      {/* CARDS DAS OPORTUNIDADES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {opportunities.map((op) => {
          const feeInfo = getPortalFeeConfig(op.portal, portalFees);
          return (
            <div
              key={op.id}
              className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                    Disputa no {op.portal}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-50 text-[#0062D6] border border-blue-100">
                    {op.categoria}
                  </span>
                </div>

                <div>
                  <h3 className="font-bold text-slate-900 text-base">{op.orgao}</h3>
                  <p className="text-xs text-slate-500">
                    {op.municipio}/{op.uf} • {op.modalidade}
                  </p>
                </div>

                <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100 leading-relaxed">
                  {op.objeto}
                </p>

                {feeInfo.tipo !== "isento" && (
                  <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Plataforma com custo operacional: {feeInfo.label}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-100">
                    <span className="block text-[11px] text-[#0062D6] font-semibold">
                      Valor Estimado
                    </span>
                    <span className="text-base font-extrabold text-[#041128] tabular-nums">
                      {formatCurrency(op.valorEstimado)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="block text-[11px] text-slate-600 font-semibold">
                      Encerramento
                    </span>
                    <span className="text-xs font-bold text-slate-900 tabular-nums">
                      {formatDate(op.dataEncerramento)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                <a
                  href={op.linkPncp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Portal Oficial
                </a>

                <button
                  type="button"
                  onClick={() => onImportOpportunity(op)}
                  className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs transition cursor-pointer"
                >
                  <span>Importar para Cotação</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
