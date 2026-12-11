import { useCallback, useState, type FormEvent } from "react";
import {
  ArrowRightCircle,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Search,
} from "lucide-react";
import { formatCurrency, formatDate, sanitizeHttpUrl } from "../data/seed";
import { convertExpiringContractToRadarOpportunity } from "../lib/etapa2Intelligence";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import {
  loadCreatedOpportunityContractIds,
  markThirdPartyContractOpportunityCreated,
  syncExpiringContractAlertsToHub,
} from "../services/etapa2Sync";
import type { ExpiringThirdPartyContract, RadarOpportunity } from "../types";

// Ícone fallback caso AlertClock não exista em lucide-react: usamos Clock + CalendarClock já padronizados

interface RadarExpiringContractsPanelProps {
  empresaId: string;
  apiFetch?: (
    input: string,
    init?: RequestInit & { skipForceLogoutOn401?: boolean }
  ) => Promise<Response>;
  initialKeyword?: string;
  initialUf?: string;
  onImportOpportunity: (op: RadarOpportunity) => void;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

interface ExpiringContractsResponse {
  ok?: boolean;
  cached?: boolean;
  totalScanned?: number;
  d90Count?: number;
  d120Count?: number;
  d180Count?: number;
  contracts?: ExpiringThirdPartyContract[];
  error?: string;
}

const UFS = [
  "TODOS",
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA",
  "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN",
  "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

export function RadarExpiringContractsPanel({
  empresaId,
  apiFetch,
  initialKeyword = "",
  initialUf = "TODOS",
  onImportOpportunity,
  onNotifyToast,
}: RadarExpiringContractsPanelProps) {
  const [keyword, setKeyword] = useState(initialKeyword);
  const [orgao, setOrgao] = useState("");
  const [uf, setUf] = useState(initialUf || "TODOS");
  const [maxDaysAhead, setMaxDaysAhead] = useState(180);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [contracts, setContracts] = useState<ExpiringThirdPartyContract[]>([]);
  const [counts, setCounts] = useState({ d90: 0, d120: 0, d180: 0, totalScanned: 0 });
  const [cachedLabel, setCachedLabel] = useState(false);
  const [createdMap, setCreatedMap] = useState<Record<string, string>>(() =>
    loadCreatedOpportunityContractIds(empresaId)
  );

  const handleSearch = useCallback(
    async (e?: FormEvent) => {
      e?.preventDefault();
      if (!apiFetch) {
        setErrorMsg("Cliente HTTP autenticado indisponível.");
        return;
      }
      setLoading(true);
      setErrorMsg("");
      try {
        const qs = new URLSearchParams({
          maxDaysAhead: String(maxDaysAhead),
        });
        if (keyword.trim()) qs.set("keyword", keyword.trim());
        if (orgao.trim()) qs.set("orgao", orgao.trim());
        if (uf && uf !== "TODOS") qs.set("uf", uf);

        const resp = await apiFetch(`/api/pncp/expiring-contracts?${qs.toString()}`, {
          skipForceLogoutOn401: true,
        });
        const data = await safeParseApiResponse<ExpiringContractsResponse>(resp, {
          defaultError: "Falha ao consultar contratos vencendo no PNCP.",
        });

        const list = Array.isArray(data.contracts) ? data.contracts : [];
        setContracts(list);
        setCounts({
          d90: Number(data.d90Count || 0),
          d120: Number(data.d120Count || 0),
          d180: Number(data.d180Count || 0),
          totalScanned: Number(data.totalScanned || list.length),
        });
        setCachedLabel(Boolean(data.cached));
        setHasSearched(true);

        const sentAlerts = await syncExpiringContractAlertsToHub(empresaId, list);
        onNotifyToast?.(
          list.length > 0
            ? `${list.length} contrato(s) vencendo em até ${maxDaysAhead} dias${sentAlerts > 0 ? ` (${sentAlerts} alerta(s) D-180/D-120/D-90 enviado(s))` : ""}.`
            : "Nenhum contrato próximo ao vencimento encontrado para este recorte.",
          list.length > 0 ? "success" : "info"
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao buscar contratos PNCP.";
        setErrorMsg(msg);
        onNotifyToast?.(msg, "error");
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, empresaId, keyword, maxDaysAhead, onNotifyToast, orgao, uf]
  );

  const handleCreateOpportunity = async (contract: ExpiringThirdPartyContract) => {
    const opp = convertExpiringContractToRadarOpportunity(contract);
    onImportOpportunity(opp);
    const updatedMap = { ...createdMap, [contract.numeroControlePNCP]: opp.id };
    setCreatedMap(updatedMap);
    await markThirdPartyContractOpportunityCreated({
      empresaId,
      contract,
      opportunityId: opp.id,
    });
    onNotifyToast?.(
      `Oportunidade criada no funil para substituição do contrato ${contract.numeroContrato}!`,
      "success"
    );
  };

  const windowBadge = (w: ExpiringThirdPartyContract["alertWindow"]) => {
    if (w === "D-90") return "bg-rose-100 text-rose-900 border-rose-300";
    if (w === "D-120") return "bg-amber-100 text-amber-900 border-amber-300";
    if (w === "D-180") return "bg-blue-100 text-blue-900 border-blue-300";
    return "bg-slate-100 text-slate-700 border-slate-300";
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handleSearch(e)}
        className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#041128] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#0077FF]" />
              Radar de Contratos de Terceiros Vencendo (PNCP)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Antecipe renovações e novas licitações monitorando contratos públicos próximos do término (janelas D-180, D-120 e D-90), com fornecedor atual, valor e criação direta de oportunidade no funil.
            </p>
          </div>
          {cachedLabel && (
            <span className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              Cache PNCP (30 min)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block font-bold text-slate-600 mb-1">Objeto / Palavra-chave</label>
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Ex: manutenção, informática, limpeza"
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Órgão Público</label>
            <input
              type="text"
              value={orgao}
              onChange={(e) => setOrgao(e.target.value)}
              placeholder="Nome ou sigla do órgão"
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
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
            <label className="block font-bold text-slate-600 mb-1">Horizonte de Vencimento</label>
            <select
              value={maxDaysAhead}
              onChange={(e) => setMaxDaysAhead(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
            >
              <option value={90}>Até 90 dias (D-90 Crítico)</option>
              <option value={120}>Até 120 dias (D-120)</option>
              <option value={180}>Até 180 dias (D-180)</option>
              <option value={365}>Até 365 dias</option>
            </select>
          </div>
          <div className="flex flex-col justify-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[38px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {loading ? "Buscando..." : "Buscar Contratos"}
            </button>
          </div>
        </div>
      </form>

      {hasSearched && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200">
            <span className="text-[11px] font-bold uppercase text-slate-500">Contratos Listados</span>
            <p className="text-lg font-extrabold text-[#041128] tabular-nums">{contracts.length}</p>
          </div>
          <div className="bg-rose-50/70 p-3.5 rounded-xl border border-rose-200">
            <span className="text-[11px] font-bold uppercase text-rose-700">Janela D-90</span>
            <p className="text-lg font-extrabold text-rose-900 tabular-nums">{counts.d90}</p>
          </div>
          <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200">
            <span className="text-[11px] font-bold uppercase text-amber-700">Janela D-120</span>
            <p className="text-lg font-extrabold text-amber-900 tabular-nums">{counts.d120}</p>
          </div>
          <div className="bg-blue-50/70 p-3.5 rounded-xl border border-blue-200">
            <span className="text-[11px] font-bold uppercase text-blue-700">Janela D-180</span>
            <p className="text-lg font-extrabold text-blue-900 tabular-nums">{counts.d180}</p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {errorMsg}
        </div>
      )}

      {!hasSearched ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
          <Clock className="w-8 h-8 text-[#0077FF] mx-auto" />
          <p className="text-sm font-bold text-slate-900">
            Mapeie contratos vigentes próximos do vencimento no PNCP
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Informe o segmento ou UF e clique em &quot;Buscar Contratos&quot; para identificar fornecedores atuais e gerar oportunidades antes da publicação do novo edital.
          </p>
        </div>
      ) : contracts.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600">
          Nenhum contrato próximo ao vencimento encontrado com os filtros atuais.
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                  <th className="py-3 px-4">Janela / Fim Vigência</th>
                  <th className="py-3 px-4">Órgão / UF</th>
                  <th className="py-3 px-4">Fornecedor Atual</th>
                  <th className="py-3 px-4">Objeto do Contrato</th>
                  <th className="py-3 px-4 text-right">Valor Global</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contracts.map((c) => {
                  const oppCreated = Boolean(createdMap[c.numeroControlePNCP]);
                  const safeUrl = sanitizeHttpUrl(c.linkPncp);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/80 align-top">
                      <td className="py-3 px-4 whitespace-nowrap tabular-nums">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[10px] font-extrabold ${windowBadge(
                            c.alertWindow
                          )}`}
                        >
                          {c.alertWindow} ({c.diasRestantes ?? "?"}d)
                        </span>
                        <div className="font-bold text-[#041128] mt-1">
                          {formatDate(c.dataVigenciaFim)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Ctr: {c.numeroContrato}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[220px]">
                        <div className="font-bold text-slate-900 flex items-start gap-1">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <span>{c.orgao}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {[c.municipio, c.uf].filter(Boolean).join("/")}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[200px]">
                        <div className="font-bold text-slate-900">{c.fornecedorNome}</div>
                        <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                          {c.fornecedorCnpj || "CNPJ N/I"}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[280px]">
                        <p className="text-slate-700 line-clamp-3 leading-relaxed">{c.objeto}</p>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap font-extrabold text-[#041128] tabular-nums">
                        {formatCurrency(c.valorGlobal)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-y-1.5">
                        <div>
                          <button
                            type="button"
                            onClick={() => void handleCreateOpportunity(c)}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                              oppCreated
                                ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                                : "bg-[#041128] hover:bg-[#0A2048] text-white"
                            }`}
                          >
                            {oppCreated ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Oportunidade Criada
                              </>
                            ) : (
                              <>
                                <ArrowRightCircle className="w-3.5 h-3.5 text-[#00D4AA]" />
                                Criar Oportunidade
                              </>
                            )}
                          </button>
                        </div>
                        {safeUrl && (
                          <div>
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#005FCC] hover:underline"
                            >
                              Ver no PNCP <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
