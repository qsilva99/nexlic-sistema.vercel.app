import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  BellRing,
  CheckCircle2,
  CircleDot,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  MapPin,
  Newspaper,
  Search,
  Upload,
} from "lucide-react";
import { formatDate, sanitizeHttpUrl } from "../data/seed";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import { deduplicateGazetteMatches } from "../lib/etapa2Intelligence";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import {
  loadLocalGazetteAlerts,
  notifyUnreadGazetteMatches,
  saveLocalGazetteAlerts,
} from "../services/etapa2Sync";
import type { DouConnectorStatus, GazetteSearchMatch, RadarKeyword } from "../types";

interface RadarGazettesPanelProps {
  empresaId: string;
  apiFetch?: (
    input: string,
    init?: RequestInit & { skipForceLogoutOn401?: boolean }
  ) => Promise<Response>;
  radarKeywords?: RadarKeyword[];
  initialUf?: string;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

interface GazetteSearchResponse {
  ok?: boolean;
  cached?: boolean;
  sourceLabel?: string;
  totalFound?: number;
  queridodiarioTotal?: number;
  douStatus?: DouConnectorStatus;
  matches?: GazetteSearchMatch[];
  error?: string;
}

const UFS = [
  "TODOS",
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA",
  "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN",
  "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

export function RadarGazettesPanel({
  empresaId,
  apiFetch,
  radarKeywords = [],
  initialUf = "TODOS",
  onNotifyToast,
}: RadarGazettesPanelProps) {
  const activeRadarTerms = useMemo(
    () =>
      radarKeywords
        .filter((k) => k.ativo)
        .map((k) => k.termo.trim())
        .filter(Boolean),
    [radarKeywords]
  );

  const [queryText, setQueryText] = useState(
    () => activeRadarTerms.slice(0, 3).join(", ") || "pregão, licitação"
  );
  const [uf, setUf] = useState(initialUf || "TODOS");
  const [ibgeCode, setIbgeCode] = useState("");
  const [since, setSince] = useState(() => addLocalDays(todayLocalISO(), -30));
  const [until, setUntil] = useState(() => todayLocalISO());
  const [onlyUnread, setOnlyUnread] = useState(false);

  const [loading, setLoading] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [sourceLabel, setSourceLabel] = useState("Querido Diário (API Oficial OKBR)");
  const [cachedLabel, setCachedLabel] = useState(false);
  const [douStatus, setDouStatus] = useState<DouConnectorStatus | null>(null);
  const [matches, setMatches] = useState<GazetteSearchMatch[]>(() =>
    loadLocalGazetteAlerts(empresaId)
  );

  useEffect(() => {
    setMatches(loadLocalGazetteAlerts(empresaId));
  }, [empresaId]);

  const handleSearch = useCallback(
    async (e?: FormEvent, forceRefresh = false) => {
      e?.preventDefault();
      if (!apiFetch) {
        setErrorMsg("Cliente HTTP autenticado indisponível nesta sessão.");
        return;
      }
      const trimmed = queryText.trim();
      if (!trimmed && ibgeCode.replace(/\D/g, "").length !== 7) {
        onNotifyToast?.("Informe palavras-chave ou um código IBGE de 7 dígitos.", "error");
        return;
      }

      setLoading(true);
      setErrorMsg("");
      try {
        const qs = new URLSearchParams({
          empresaId,
          querystring: trimmed,
          since,
          until,
          includeDou: "true",
        });
        if (uf && uf !== "TODOS") qs.set("uf", uf);
        const cleanIbge = ibgeCode.replace(/\D/g, "");
        if (cleanIbge.length === 7) qs.set("territory_ids", cleanIbge);
        if (forceRefresh) qs.set("refresh", "1");

        const resp = await apiFetch(`/api/gazettes/search?${qs.toString()}`, {
          skipForceLogoutOn401: true,
        });
        const data = await safeParseApiResponse<GazetteSearchResponse>(resp, {
          defaultError: "Falha ao consultar Diários Oficiais.",
        });

        const incoming = Array.isArray(data.matches) ? data.matches : [];
        const merged = deduplicateGazetteMatches([...incoming, ...matches]);
        setMatches(merged);
        saveLocalGazetteAlerts(empresaId, merged);
        if (data.sourceLabel) setSourceLabel(data.sourceLabel);
        if (data.douStatus) setDouStatus(data.douStatus);
        setCachedLabel(Boolean(data.cached));

        const notified = await notifyUnreadGazetteMatches(empresaId, incoming);
        onNotifyToast?.(
          incoming.length > 0
            ? `${incoming.length} ocorrência(s) localizada(s) nos Diários Oficiais${notified > 0 ? ` (${notified} alerta(s) enviado(s) ao Hub)` : ""}.`
            : "Nenhuma nova publicação encontrada para este período/filtro.",
          incoming.length > 0 ? "success" : "info"
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao buscar Diários Oficiais.";
        setErrorMsg(msg);
        onNotifyToast?.(msg, "error");
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, empresaId, ibgeCode, matches, onNotifyToast, queryText, since, uf, until]
  );

  const handleMarkRead = async (item: GazetteSearchMatch, nextRead = !item.lido) => {
    setMarkingId(item.dedupKey);
    const updatedList = matches.map((m) =>
      m.dedupKey === item.dedupKey
        ? {
            ...m,
            lido: nextRead,
            lidoEm: nextRead ? new Date().toISOString() : undefined,
          }
        : m
    );
    setMatches(updatedList);
    saveLocalGazetteAlerts(empresaId, updatedList);

    if (apiFetch) {
      try {
        await apiFetch("/api/gazettes/mark-read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ empresaId, match: item, lido: nextRead }),
        });
      } catch {
        // Persistência local garantida
      }
    }
    setMarkingId(null);
  };

  const handleUploadDouXml = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !apiFetch) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const xmlContent = await file.text();
      const resp = await apiFetch("/api/gazettes/dou-xml", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empresaId,
          xmlContent,
          keywords: queryText,
          uf: uf !== "TODOS" ? uf : "",
        }),
      });
      const data = await safeParseApiResponse<GazetteSearchResponse>(resp, {
        defaultError: "Falha ao processar XML oficial do DOU.",
      });
      const found = Array.isArray(data.matches) ? data.matches : [];
      const merged = deduplicateGazetteMatches([...found, ...matches]);
      setMatches(merged);
      saveLocalGazetteAlerts(empresaId, merged);
      await notifyUnreadGazetteMatches(empresaId, found);
      onNotifyToast?.(
        found.length > 0
          ? `${found.length} matéria(s) do XML oficial do DOU combinou(aram) com as palavras-chave!`
          : "XML processado sem correspondências para os termos informados.",
        found.length > 0 ? "success" : "info"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao ler XML DOU.";
      setErrorMsg(msg);
      onNotifyToast?.(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  const visibleMatches = useMemo(
    () => (onlyUnread ? matches.filter((m) => !m.lido) : matches),
    [matches, onlyUnread]
  );

  const unreadCount = useMemo(() => matches.filter((m) => !m.lido).length, [matches]);

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handleSearch(e, false)}
        className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#041128] flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-[#0077FF]" />
              Monitor de Diários Oficiais (Querido Diário + Conector DOU)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Monitore citações das palavras-chave do Radar em diários municipais oficiais e pacotes XML de Dados Abertos da Imprensa Nacional, com deduplicação e alertas automáticos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {cachedLabel && (
              <span className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                Cache 30 min
              </span>
            )}
            <span className="px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-[11px] font-bold text-[#005FCC] tabular-nums">
              {unreadCount} não lido(s)
            </span>
          </div>
        </div>

        {activeRadarTerms.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-bold text-slate-500">Palavras do Radar:</span>
            {activeRadarTerms.slice(0, 8).map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQueryText(term)}
                className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-[#005FCC] text-slate-700 font-semibold cursor-pointer"
              >
                {term}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <div className="lg:col-span-2">
            <label className="block font-bold text-slate-600 mb-1">
              Palavras-chave do Radar
            </label>
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Ex: notebook, mobiliário, registro de preços"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">UF</label>
            <select
              value={uf}
              onChange={(e) => setUf(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
            >
              {UFS.map((u) => (
                <option key={u} value={u}>
                  {u === "TODOS" ? "Todos os Estados" : u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">
              IBGE Município (opc.)
            </label>
            <input
              type="text"
              value={ibgeCode}
              onChange={(e) => setIbgeCode(e.target.value.replace(/\D/g, "").slice(0, 7))}
              placeholder="Ex: 3550308"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Período Inicial</label>
            <input
              type="date"
              value={since}
              onChange={(e) => setSince(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div className="flex flex-col justify-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[38px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {loading ? "Varrendo..." : "Buscar Diários"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-slate-700 font-semibold">
              Até:
              <input
                type="date"
                value={until}
                onChange={(e) => setUntil(e.target.value)}
                className="px-2 py-1 rounded-lg border border-slate-300 text-xs tabular-nums"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnread}
                onChange={(e) => setOnlyUnread(e.target.checked)}
                className="rounded border-slate-300 text-[#0077FF]"
              />
              Mostrar somente não lidos
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#0077FF]" />
              Importar XML Oficial DOU
              <input
                type="file"
                accept=".xml,text/xml,application/xml"
                onChange={(e) => void handleUploadDouXml(e)}
                className="hidden"
              />
            </label>
            <a
              href={douStatus?.portalManualUrl || "https://www.in.gov.br/leiturajornal"}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 text-[#005FCC] font-bold inline-flex items-center gap-1"
            >
              Portal Oficial DOU <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Status honesto do conector plugável DOU / Imprensa Nacional */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 flex items-start gap-2">
          <Info className="w-4 h-4 text-[#0077FF] shrink-0 mt-0.5" />
          <div>
            <strong className="text-slate-800">Fonte ativa: {sourceLabel}.</strong>{" "}
            {douStatus?.message ||
              "O Querido Diário consulta diários municipais abertos via API oficial. Para o Diário Oficial da União (DOU/Imprensa Nacional), utilize o conector plugável XML (DOU_OPEN_DATA_FEED_URL) ou importe o XML diário oficial — sem scraping proibido."}
          </div>
        </div>
      </form>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {errorMsg}
        </div>
      )}

      {visibleMatches.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
          <BellRing className="w-8 h-8 text-[#0077FF] mx-auto" />
          <p className="text-sm font-bold text-slate-900">
            {matches.length === 0
              ? "Pesquise seus termos nos Diários Oficiais"
              : "Todas as ocorrências visíveis já foram marcadas como lidas"}
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Clique em &quot;Buscar Diários&quot; para consultar publicações recentes e receber alertas deduplicados no Hub de Notificações.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleMatches.map((m) => {
            const safeUrl = sanitizeHttpUrl(m.urlOficial);
            return (
              <article
                key={m.dedupKey}
                className={`rounded-2xl border p-4 transition ${
                  m.lido
                    ? "bg-slate-50/70 border-slate-200 opacity-85"
                    : "bg-white border-blue-200 shadow-xs"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          m.lido
                            ? "bg-slate-200 text-slate-700"
                            : "bg-blue-100 text-[#005FCC]"
                        }`}
                      >
                        {m.lido ? "Lido" : "Novo"}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        {m.fonteNome}
                      </span>
                      <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                        <MapPin className="w-3 h-3 text-[#0077FF]" />
                        {m.municipio}/{m.uf}
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {formatDate(m.dataPublicacao)}
                      </span>
                      {m.edicao && (
                        <span className="text-slate-500">Ed. {m.edicao}</span>
                      )}
                    </div>

                    <h3 className="text-sm font-extrabold text-[#041128]">
                      {m.titulo}
                    </h3>

                    <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 rounded-xl p-3 border border-slate-100">
                      <FileText className="w-3.5 h-3.5 text-slate-400 inline mr-1.5" />
                      {m.trecho}
                    </p>
                  </div>

                  <div className="flex sm:flex-col items-end gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={markingId === m.dedupKey}
                      onClick={() => void handleMarkRead(m, !m.lido)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border ${
                        m.lido
                          ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      }`}
                    >
                      {m.lido ? (
                        <>
                          <CircleDot className="w-3.5 h-3.5" />
                          Marcar não lido
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Marcar como lido
                        </>
                      )}
                    </button>

                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 text-[#005FCC] text-xs font-bold inline-flex items-center gap-1"
                      >
                        Abrir Diário Oficial <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
