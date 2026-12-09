import { useCallback, useState, type FormEvent } from "react";
import {
  Building2,
  CalendarRange,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Search,
  ShieldCheck,
} from "lucide-react";
import { formatCurrency, formatDate, sanitizeHttpUrl } from "../data/seed";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type { ActiveRole, PncpHomologatedRecord } from "../types";

interface RadarAtasVigentesPanelProps {
  activeRole?: ActiveRole;
  apiFetch?: (
    input: string,
    init?: RequestInit & { skipForceLogoutOn401?: boolean }
  ) => Promise<Response>;
  initialKeyword?: string;
  initialUf?: string;
  initialOrgao?: string;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

interface AtasQueryResponse {
  source?: string;
  consultedAt?: string;
  cached?: boolean;
  page?: number;
  totalPages?: number;
  totalRecords?: number;
  records?: PncpHomologatedRecord[];
  summary?: {
    totalRecords?: number;
    minPrice?: number;
    medianPrice?: number;
    maxPrice?: number;
    avgDiscountPerc?: number;
    topSuppliers?: Array<{
      cnpj: string;
      razaoSocial: string;
      winsCount: number;
      totalValorHomologado: number;
      avgDiscountPerc: number;
    }>;
  };
  error?: string;
}

const UFS = [
  "TODOS",
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA",
  "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN",
  "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

export function RadarAtasVigentesPanel({
  activeRole = "admin",
  apiFetch,
  initialKeyword = "",
  initialUf = "TODOS",
  initialOrgao = "",
  onNotifyToast,
}: RadarAtasVigentesPanelProps) {
  const [keyword, setKeyword] = useState(initialKeyword);
  const [uf, setUf] = useState(initialUf || "TODOS");
  const [orgao, setOrgao] = useState(initialOrgao);
  const [somenteVigentes, setSomenteVigentes] = useState(true);
  const [dataInicial, setDataInicial] = useState(() => addLocalDays(todayLocalISO(), -180));
  const [dataFinal, setDataFinal] = useState(() => todayLocalISO());
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [hasSearched, setHasSearched] = useState(false);
  const [records, setRecords] = useState<PncpHomologatedRecord[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [summary, setSummary] = useState<AtasQueryResponse["summary"] | null>(null);
  const [cachedLabel, setCachedLabel] = useState(false);

  const fetchAtas = useCallback(
    async (targetPage = 1) => {
      if (!apiFetch) {
        setErrorMsg("Cliente HTTP autenticado indisponível nesta sessão.");
        return;
      }
      setLoading(true);
      setErrorMsg("");
      try {
        const params = new URLSearchParams({
          tipo: "atas",
          somenteVigentes: somenteVigentes ? "true" : "false",
          pagina: String(targetPage),
          uf,
          dataInicial: dataInicial.replace(/-/g, ""),
          dataFinal: dataFinal.replace(/-/g, ""),
        });
        if (keyword.trim()) params.set("keyword", keyword.trim());
        if (orgao.trim()) params.set("orgao", orgao.trim());

        const res = await apiFetch(`/api/pncp/homologated-prices?${params.toString()}`, {
          skipForceLogoutOn401: true,
        });
        const data = await safeParseApiResponse<AtasQueryResponse>(res, {
          defaultError: "Falha ao consultar Atas Vigentes no PNCP.",
        });
        setRecords(Array.isArray(data.records) ? data.records : []);
        setTotalPages(Math.max(1, Number(data.totalPages) || 1));
        setTotalRecords(Number(data.totalRecords) || (data.records?.length ?? 0));
        setSummary(data.summary || null);
        setCachedLabel(Boolean(data.cached));
        setPage(targetPage);
        setHasSearched(true);
        if ((data.records?.length ?? 0) === 0) {
          onNotifyToast?.("Nenhuma Ata encontrada para os filtros informados no PNCP.", "info");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao consultar Atas no PNCP.";
        setErrorMsg(msg);
        onNotifyToast?.(msg, "error");
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, dataFinal, dataInicial, keyword, onNotifyToast, orgao, somenteVigentes, uf]
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void fetchAtas(1);
  };

  const isTecnico = activeRole === "tecnico";

  return (
    <div className="space-y-4">
      {/* FORMULÁRIO DE BUSCA DE ATAS VIGENTES (PNCP) */}
      <form
        onSubmit={handleSubmit}
        className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#041128] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#0077FF]" />
              Pesquisa de Atas de Registro de Preços Vigentes (PNCP)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Consulte Atas homologadas por objeto, UF e órgão público com fornecedor vencedor, valores e prazo de vigência.
            </p>
          </div>
          {cachedLabel && (
            <span className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 self-start">
              Cache PNCP (24h)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="lg:col-span-2">
            <label className="block font-bold text-slate-600 mb-1">Objeto / Palavra-chave / Nº Ata</label>
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Ex: notebook, papel a4, limpeza, mobiliário..."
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
            <label className="block font-bold text-slate-600 mb-1">Órgão Público</label>
            <input
              type="text"
              value={orgao}
              onChange={(e) => setOrgao(e.target.value)}
              placeholder="Nome ou sigla do órgão..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
            />
          </div>
          <div className="flex flex-col justify-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {loading ? "Consultando..." : "Buscar Atas PNCP"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-slate-700 font-semibold">
              <CalendarRange className="w-3.5 h-3.5 text-slate-500" />
              Publicação:
              <input
                type="date"
                value={dataInicial}
                onChange={(e) => setDataInicial(e.target.value)}
                className="px-2 py-1 rounded-lg border border-slate-300 text-xs tabular-nums"
              />
              <span>até</span>
              <input
                type="date"
                value={dataFinal}
                onChange={(e) => setDataFinal(e.target.value)}
                className="px-2 py-1 rounded-lg border border-slate-300 text-xs tabular-nums"
              />
            </label>
          </div>

          <label className="inline-flex items-center gap-2 font-bold text-[#041128] cursor-pointer">
            <input
              type="checkbox"
              checked={somenteVigentes}
              onChange={(e) => setSomenteVigentes(e.target.checked)}
              className="rounded border-slate-300 text-[#0077FF]"
            />
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Somente Atas Vigentes (ocultar vencidas/canceladas)
          </label>
        </div>
      </form>

      {/* ERRO */}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* KPIS DA CONSULTA */}
      {hasSearched && summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200">
            <p className="text-[11px] font-bold uppercase text-slate-500">Atas Localizadas</p>
            <p className="text-lg font-extrabold text-[#041128] mt-0.5 tabular-nums">
              {records.length} <span className="text-xs font-normal text-slate-500">/ {totalRecords} PNCP</span>
            </p>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-slate-200">
            <p className="text-[11px] font-bold uppercase text-slate-500">Desconto Médio vs Est.</p>
            <p className="text-lg font-extrabold text-emerald-700 mt-0.5 tabular-nums">
              {Number(summary.avgDiscountPerc || 0).toFixed(2)}%
            </p>
          </div>
          {!isTecnico && (
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <p className="text-[11px] font-bold uppercase text-slate-500">Mediana Homologada</p>
              <p className="text-lg font-extrabold text-[#005FCC] mt-0.5 tabular-nums">
                {formatCurrency(Number(summary.medianPrice || 0))}
              </p>
            </div>
          )}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200">
            <p className="text-[11px] font-bold uppercase text-slate-500">Fornecedores Distintos</p>
            <p className="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
              {summary.topSuppliers?.length || 0}
            </p>
          </div>
        </div>
      )}

      {/* RESULTADOS */}
      {!hasSearched ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
          <FileSpreadsheet className="w-8 h-8 text-[#0077FF] mx-auto" />
          <p className="text-sm font-bold text-slate-900">
            Pesquise Atas Vigentes diretamente no Portal Nacional de Contratações Públicas
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Informe o objeto, UF ou órgão desejado acima e clique em &quot;Buscar Atas PNCP&quot; para analisar valores homologados, fornecedores vencedores e períodos de vigência.
          </p>
        </div>
      ) : records.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800">Nenhuma Ata encontrada para esta página/filtro.</p>
          <p className="text-xs text-slate-500">
            Tente ampliar o período de publicação, remover o filtro de palavra-chave ou desmarcar &quot;Somente Atas Vigentes&quot;.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                  <th className="py-3 px-4">Ata / Controle PNCP</th>
                  <th className="py-3 px-4">Órgão / UF</th>
                  <th className="py-3 px-4">Objeto</th>
                  <th className="py-3 px-4">Fornecedor Vencedor</th>
                  <th className="py-3 px-4 text-right">Valor Homologado</th>
                  <th className="py-3 px-4">Vigência</th>
                  <th className="py-3 px-4 text-right">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((rec) => {
                  const safeUrl = sanitizeHttpUrl(rec.linkPncp);
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/80 align-top">
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-800 whitespace-nowrap">
                        <div className="font-bold text-[#041128]">
                          {rec.numeroAta ? `Ata ${rec.numeroAta}` : "ARP PNCP"}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{rec.numeroControlePNCP}</div>
                        {rec.situacao && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-sans text-[10px] font-bold">
                            {rec.situacao}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-[220px]">
                        <div className="font-bold text-slate-900 flex items-start gap-1">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <span>{rec.orgao}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {[rec.municipio, rec.uf, rec.unidadeCodigo ? `UASG ${rec.unidadeCodigo}` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[300px]">
                        <p className="text-slate-700 line-clamp-3 leading-relaxed">{rec.objeto}</p>
                      </td>
                      <td className="py-3 px-4 max-w-[200px]">
                        <div className="font-bold text-slate-900">{rec.razaoSocialVencedor}</div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {rec.cnpjVencedor || "CNPJ não informado"}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                        <div className="font-extrabold text-[#041128]">
                          {formatCurrency(rec.valorHomologado)}
                        </div>
                        {rec.valorEstimado > 0 && rec.valorEstimado !== rec.valorHomologado && (
                          <div className="text-[10px] text-slate-500">
                            Est.: {formatCurrency(rec.valorEstimado)}
                          </div>
                        )}
                        {rec.descontoPerc > 0 && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px]">
                            -{rec.descontoPerc.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-[11px] text-slate-700 tabular-nums">
                        {rec.vigenciaInicio || rec.vigenciaFim ? (
                          <>
                            <div>Início: {rec.vigenciaInicio ? formatDate(rec.vigenciaInicio) : "-"}</div>
                            <div className="font-bold text-[#041128]">
                              Fim: {rec.vigenciaFim ? formatDate(rec.vigenciaFim) : "Não inf."}
                            </div>
                          </>
                        ) : (
                          <span>Publ.: {formatDate(rec.dataPublicacao)}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 text-[#005FCC] font-bold"
                          >
                            PNCP <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
              <span className="text-slate-600 tabular-nums">
                Página <strong>{page}</strong> de <strong>{totalPages}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loading || page <= 1}
                  onClick={() => void fetchAtas(page - 1)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 disabled:opacity-45 cursor-pointer"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={loading || page >= totalPages}
                  onClick={() => void fetchAtas(page + 1)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 disabled:opacity-45 cursor-pointer"
                >
                  Próxima
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
