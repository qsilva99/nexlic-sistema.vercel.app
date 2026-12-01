import { useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  BellRing,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  Info,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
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
import type { PortalFee, RadarKeyword, RadarOpportunity } from "../types";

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
  radarLoading: boolean;
  radarStatusBanner: { mode: "ready" | "live" | "fallback"; text: string };
  onSearchPNCP: () => void;
  onClearFilters: () => void;
  onOpenExternalImport: () => void;
  onImportOpportunity: (op: RadarOpportunity) => void;
  // Novos recursos: "O que Eu Vendo", Auto-Refresh, Selo NOVO e Ficha PNCP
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
}: RadarViewProps) {
  const [newKwTerm, setNewKwTerm] = useState("");
  const [newKwCat, setNewKwCat] = useState("Geral");
  const [showKeywordsPanel, setShowKeywordsPanel] = useState(true);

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

  const activeKeywords = radarKeywords.filter((k) => k.ativo);
  const newIdSet = new Set(newOpportunityIds);

  const getMatchedKeywords = (op: RadarOpportunity): string[] => {
    if (activeKeywords.length === 0) return [];
    const haystack = `${op.objeto} ${op.categoria} ${op.orgao}`
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return activeKeywords
      .filter((kw) => {
        const needle = kw.termo
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .trim();
        return needle.length > 0 && haystack.includes(needle);
      })
      .map((kw) => kw.termo);
  };

  const handleAddKeywordSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newKwTerm.trim() || !onAddRadarKeyword) return;
    onAddRadarKeyword(newKwTerm.trim(), newKwCat);
    setNewKwTerm("");
  };

  const displayedOpportunities = opportunities.filter((op) => {
    if (onlyNewMatches && !newIdSet.has(op.id)) return false;
    if (radarPortalFilter !== "TODOS") {
      const detected = detectarPortalProposta(op);
      if (detected !== radarPortalFilter && op.portal !== radarPortalFilter) {
        return false;
      }
    }
    return true;
  });

  const newMatchesCount = opportunities.filter(
    (op) => newIdSet.has(op.id) && (activeKeywords.length === 0 || getMatchedKeywords(op).length > 0)
  ).length;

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
            Monitore oportunidades alinhadas ao que você vende, abra a ficha oficial do PNCP com
            itens e editais e importe com 1 clique.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenExternalImport}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
          >
            <Plus className="w-4 h-4 text-[#00D4AA]" />+ Cadastrar / Importar Edital Manualmente
          </button>
          <button
            type="button"
            onClick={onSearchPNCP}
            disabled={radarLoading}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs disabled:opacity-60 cursor-pointer transition"
          >
            <RefreshCw className={`w-4 h-4 ${radarLoading ? "animate-spin" : ""}`} />
            {radarLoading ? "Buscando..." : "Atualizar Agora"}
          </button>
        </div>
      </div>

      {/* MONITORAMENTO AUTOMÁTICO & NOVIDADES */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#005FCC]" />
            <span className="font-bold text-slate-800">Monitoramento Automático:</span>
            {onChangeAutoRefreshMinutes && (
              <select
                value={autoRefreshMinutes}
                onChange={(e) => onChangeAutoRefreshMinutes(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
              >
                <option value={0}>Desligado (Manual)</option>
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

          {lastScanTimeLabel && (
            <span className="text-slate-500 font-medium tabular-nums">
              Última verificação: <strong className="text-slate-700">{lastScanTimeLabel}</strong>
            </span>
          )}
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
                onChange={(e) => onToggleOnlyNewMatches(e.target.checked)}
                className="rounded border-slate-300 text-[#0077FF]"
              />
              Apenas Novos Matches ({newOpportunityIds.length})
            </label>
          )}
        </div>
      </div>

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
                  O Radar destaca automaticamente editais compatíveis com os termos ativos abaixo.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowKeywordsPanel((p) => !p)}
              className="text-xs font-bold text-[#005FCC] hover:underline cursor-pointer"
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
                  placeholder="Ex: papel a4, detergente, notebook, ssd, tonner, limpeza..."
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
                  className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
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
            </div>
          )}
        </div>
      )}

      {/* BARRA DE ACESSO RÁPIDO AOS PORTAIS + FILTROS */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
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
                    : "Digite para buscar a cidade"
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

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClearFilters}
              disabled={radarLoading}
              className="px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Limpar Filtros
            </button>
            <button
              type="submit"
              disabled={radarLoading}
              className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-60 cursor-pointer transition"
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
      {displayedOpportunities.length === 0 && !radarLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
          <p className="text-sm font-bold text-slate-800">
            {onlyNewMatches
              ? "Nenhuma nova oportunidade aguardando leitura nos filtros atuais."
              : "Nenhuma oportunidade encontrada para os filtros aplicados."}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {onlyNewMatches
              ? "Desmarque 'Apenas Novos Matches' ou clique em Atualizar Agora para consultar o PNCP."
              : "Tente ampliar a faixa de valores, selecionar 'Todo o Brasil' ou importar manualmente um edital."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onlyNewMatches && onToggleOnlyNewMatches && (
              <button
                type="button"
                onClick={() => onToggleOnlyNewMatches(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                Exibir Todas as Oportunidades
              </button>
            )}
            <button
              type="button"
              onClick={onClearFilters}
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
          {displayedOpportunities.map((op) => {
            const detectedPortal = detectarPortalProposta(op);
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
            const matchedTerms = getMatchedKeywords(op);

            return (
              <div
                key={op.id}
                className={`bg-white rounded-2xl border shadow-xs p-5 flex flex-col justify-between gap-4 hover:border-[#0077FF]/60 transition ${portalTheme.topBorderClass} ${
                  matchedTerms.length > 0
                    ? "border-blue-300 ring-1 ring-blue-100"
                    : "border-slate-200/90"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2.5 py-1 rounded-md text-xs font-bold border ${portalTheme.badgeClass}`}
                      >
                        Disputa no {detectedPortal}
                      </span>
                      {isNew && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-600 text-white uppercase tracking-wide">
                          NOVO
                        </span>
                      )}
                    </div>
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-50 text-[#0062D6] border border-blue-100">
                      {op.categoria}
                    </span>
                  </div>

                  {matchedTerms.length > 0 && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-[11px] font-bold text-[#005FCC] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>Match com o que você vende: {matchedTerms.join(", ")}</span>
                    </div>
                  )}

                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectOpportunityDetail?.(op)}
                      className="text-left group cursor-pointer"
                    >
                      <h3 className="font-bold text-slate-900 text-base group-hover:text-[#005FCC] transition">
                        {op.orgao}
                      </h3>
                    </button>
                    <p className="text-xs text-slate-500">
                      {op.municipio}/{op.uf} · {op.modalidade} ·{" "}
                      <span className="font-mono text-[11px]">{op.numeroControlePNCP}</span>
                    </p>
                  </div>

                  <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100 leading-relaxed line-clamp-3">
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
                        {op.valorEstimado > 0 ? formatCurrency(op.valorEstimado) : "Não informado"}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                      <span className="block text-[11px] text-slate-600 font-semibold">
                        Fim Recebimento Propostas
                      </span>
                      <span className="text-xs font-bold text-slate-900 tabular-nums">
                        {formatDate(op.dataEncerramento)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                  {onSelectOpportunityDetail && (
                    <button
                      type="button"
                      onClick={() => onSelectOpportunityDetail(resolvedOp)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#00D4AA]" /> Ficha PNCP & Itens
                    </button>
                  )}

                  <a
                    href={exactPncpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Abrir Página Oficial ↗
                  </a>

                  {safeOriginUrl && safeOriginUrl !== exactPncpUrl && (
                    <a
                      href={safeOriginUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-[#005FCC] text-xs font-bold"
                    >
                      Proposta / Disputa ↗
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => onImportOpportunity(resolvedOp)}
                    className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs transition cursor-pointer"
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
    </div>
  );
}
