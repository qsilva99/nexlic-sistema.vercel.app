import { useCallback, useState, type FormEvent } from "react";
import {
  Building2,
  Calendar,
  CheckCircle2,
  Compass,
  ExternalLink,
  Loader2,
  Search,
  UserPlus,
} from "lucide-react";
import { formatCurrency, sanitizeHttpUrl } from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import { inferOrgEsfera, normalizeOrgKey } from "../lib/enterpriseSuite";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type { PcaPlannedItem, PublicOrgProfile } from "../types";

interface RadarPcaPanelProps {
  apiFetch?: (
    input: string,
    init?: RequestInit & { skipForceLogoutOn401?: boolean }
  ) => Promise<Response>;
  initialKeyword?: string;
  initialUf?: string;
  savedOrgs?: PublicOrgProfile[];
  onFollowOrg?: (org: PublicOrgProfile, goToCrm?: boolean) => void;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

interface PcaQueryResponse {
  ok?: boolean;
  cached?: boolean;
  totalFound?: number;
  items?: PcaPlannedItem[];
  warning?: string;
  error?: string;
}

const UFS = [
  "TODOS",
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA",
  "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN",
  "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

export function RadarPcaPanel({
  apiFetch,
  initialKeyword = "",
  initialUf = "TODOS",
  savedOrgs = [],
  onFollowOrg,
  onNotifyToast,
}: RadarPcaPanelProps) {
  const currentYear = Number(todayLocalISO().slice(0, 4));
  const [anoPca, setAnoPca] = useState(currentYear + 1);
  const [keyword, setKeyword] = useState(initialKeyword);
  const [orgao, setOrgao] = useState("");
  const [cnpjOrgao, setCnpjOrgao] = useState("");
  const [uasg, setUasg] = useState("");
  const [uf, setUf] = useState(initialUf || "TODOS");

  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [warningMsg, setWarningMsg] = useState("");
  const [cachedLabel, setCachedLabel] = useState(false);
  const [items, setItems] = useState<PcaPlannedItem[]>([]);

  const handleSearch = useCallback(
    async (e?: FormEvent) => {
      e?.preventDefault();
      if (!apiFetch) {
        setErrorMsg("Cliente HTTP autenticado indisponível.");
        return;
      }
      setLoading(true);
      setErrorMsg("");
      setWarningMsg("");
      try {
        const qs = new URLSearchParams({ anoPca: String(anoPca) });
        if (keyword.trim()) qs.set("keyword", keyword.trim());
        if (orgao.trim()) qs.set("orgao", orgao.trim());
        const cleanCnpj = cnpjOrgao.replace(/\D/g, "");
        if (cleanCnpj.length === 14) qs.set("cnpjOrgao", cleanCnpj);
        if (uasg.trim()) qs.set("uasg", uasg.replace(/\D/g, ""));
        if (uf && uf !== "TODOS") qs.set("uf", uf);

        const resp = await apiFetch(`/api/pncp/pca?${qs.toString()}`, {
          skipForceLogoutOn401: true,
        });
        const data = await safeParseApiResponse<PcaQueryResponse>(resp, {
          defaultError: "Falha ao consultar PCA no PNCP.",
        });
        const list = Array.isArray(data.items) ? data.items : [];
        setItems(list);
        setWarningMsg(data.warning || "");
        setCachedLabel(Boolean(data.cached));
        setHasSearched(true);
        if (list.length === 0) {
          onNotifyToast?.(
            data.warning || "Nenhum item planejado do PCA encontrado para este filtro.",
            "info"
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao consultar PCA PNCP.";
        setErrorMsg(msg);
        onNotifyToast?.(msg, "error");
      } finally {
        setLoading(false);
      }
    },
    [anoPca, apiFetch, cnpjOrgao, keyword, onNotifyToast, orgao, uasg, uf]
  );

  const isOrgFollowed = (item: PcaPlannedItem) => {
    const key = normalizeOrgKey(item.orgao, item.cnpjOrgao);
    return savedOrgs.some(
      (o) =>
        o.dedupKey === key ||
        (item.cnpjOrgao && o.cnpj.replace(/\D/g, "") === item.cnpjOrgao)
    );
  };

  const handleFollowOrg = (item: PcaPlannedItem, goToCrm = false) => {
    if (!onFollowOrg) return;
    const dedupKey = normalizeOrgKey(item.orgao, item.cnpjOrgao);
    const existing = savedOrgs.find(
      (o) =>
        o.dedupKey === dedupKey ||
        (item.cnpjOrgao && o.cnpj.replace(/\D/g, "") === item.cnpjOrgao)
    );

    const newOpp = {
      id: `pca-${item.id}`,
      titulo: `PCA ${item.anoPca}: ${item.descricao.slice(0, 120)}`,
      categoria: item.categoria || "PCA PNCP",
      previsaoData: item.dataDesejada || `${item.anoPca}-06-30`,
      valorEstimado: item.valorEstimado,
      interesse: "Alto" as const,
      observacao: `Captado via Radar de PCA (${item.periodoPrevisto})${item.uasg ? ` • UASG ${item.uasg}` : ""}`,
      criadoPor: "Radar de PCA",
      criadoEm: new Date().toISOString(),
    };

    const nextOrg: PublicOrgProfile = existing
      ? {
          ...existing,
          uasgCodigo: existing.uasgCodigo || item.uasg || undefined,
          oportunidadesFuturas: existing.oportunidadesFuturas.some((op) => op.id === newOpp.id)
            ? existing.oportunidadesFuturas
            : [newOpp, ...existing.oportunidadesFuturas],
          atualizadoEm: new Date().toISOString(),
        }
      : {
          id: `org-pca-${crypto.randomUUID()}`,
          dedupKey,
          razaoSocial: item.orgao,
          nomeFantasia: item.nomeUnidade || item.orgao,
          cnpj: item.cnpjOrgao || "",
          uasgCodigo: item.uasg || undefined,
          esfera: inferOrgEsfera(item.orgao),
          tipoCliente: "Órgão Público",
          funilEstagio: "Prospecção",
          endereco: "",
          uf: item.uf || "BR",
          municipio: item.municipio || "",
          relevancia: "Prospecção",
          observacoes: `Órgão adicionado via Radar de PCA ${item.anoPca} (PNCP ${item.numeroControlePca}).`,
          contatos: [],
          interacoes: [],
          oportunidadesFuturas: [newOpp],
          criadoEm: new Date().toISOString(),
          atualizadoEm: new Date().toISOString(),
        };

    onFollowOrg(nextOrg, goToCrm);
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
              <Compass className="w-4 h-4 text-[#0077FF]" />
              Radar de PCA — Plano de Contratações Anual (PNCP)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Descubra demandas planejadas pelos órgãos antes da publicação do edital, com valor estimado e período previsto, e acompanhe o órgão diretamente no CRM de Órgãos.
            </p>
          </div>
          {cachedLabel && (
            <span className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              Cache PCA (6h)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block font-bold text-slate-600 mb-1">Ano do PCA</label>
            <select
              value={anoPca}
              onChange={(e) => setAnoPca(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold tabular-nums"
            >
              <option value={currentYear - 1}>{currentYear - 1}</option>
              <option value={currentYear}>{currentYear}</option>
              <option value={currentYear + 1}>{currentYear + 1}</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Palavra-chave / Objeto</label>
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Ex: notebooks, climatização"
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Órgão (Nome)</label>
            <input
              type="text"
              value={orgao}
              onChange={(e) => setOrgao(e.target.value)}
              placeholder="Nome ou sigla..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">CNPJ Órgão / UASG</label>
            <input
              type="text"
              value={cnpjOrgao || uasg}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "");
                if (digits.length > 8) {
                  setCnpjOrgao(digits.slice(0, 14));
                  setUasg("");
                } else {
                  setUasg(digits);
                  setCnpjOrgao("");
                }
              }}
              placeholder="CNPJ 14 díg. ou UASG"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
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
                  {u === "TODOS" ? "Todos" : u}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col justify-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[38px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {loading ? "Consultando..." : "Consultar PCA"}
            </button>
          </div>
        </div>
      </form>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {errorMsg}
        </div>
      )}

      {warningMsg && !errorMsg && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          {warningMsg}
        </div>
      )}

      {!hasSearched ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
          <Compass className="w-8 h-8 text-[#0077FF] mx-auto" />
          <p className="text-sm font-bold text-slate-900">
            Consulte os Planos de Contratações Anuais (PCA) no PNCP
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Filtre por órgão, CNPJ/UASG, UF ou palavra-chave e adicione órgãos estratégicos com previsões futuras diretamente no CRM de Órgãos.
          </p>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-600">
          Nenhum item do PCA encontrado para esta consulta.
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                  <th className="py-3 px-4">PCA / Período Previsto</th>
                  <th className="py-3 px-4">Órgão / UASG</th>
                  <th className="py-3 px-4">Item Planejado / Categoria</th>
                  <th className="py-3 px-4 text-right">Valor Estimado</th>
                  <th className="py-3 px-4 text-right">CRM & Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const followed = isOrgFollowed(item);
                  const safeUrl = sanitizeHttpUrl(item.linkPncp);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold text-[10px]">
                          PCA {item.anoPca}
                        </span>
                        <div className="font-bold text-slate-800 mt-1 flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          {item.periodoPrevisto}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                          {item.numeroControlePca}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[240px]">
                        <div className="font-bold text-slate-900 flex items-start gap-1">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <span>{item.orgao}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {[item.municipio, item.uf, item.uasg ? `UASG ${item.uasg}` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[300px]">
                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px] mb-1">
                          {item.categoria}
                        </span>
                        <p className="text-slate-800 line-clamp-3 leading-relaxed">
                          {item.descricao}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                        <div className="font-extrabold text-[#041128]">
                          {item.valorEstimado > 0 ? formatCurrency(item.valorEstimado) : "A estimar"}
                        </div>
                        {item.quantidade > 1 && (
                          <div className="text-[10px] text-slate-500">
                            Qtd: {item.quantidade}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-y-1.5">
                        {onFollowOrg && (
                          <div className="flex flex-col items-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleFollowOrg(item, !followed)}
                              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                followed
                                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                                  : "bg-[#041128] hover:bg-[#0A2048] text-white"
                              }`}
                            >
                              {followed ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Abrir no CRM
                                </>
                              ) : (
                                <>
                                  <UserPlus className="w-3.5 h-3.5 text-[#00D4AA]" />
                                  Acompanhar Órgão
                                </>
                              )}
                            </button>
                          </div>
                        )}
                        {safeUrl && (
                          <div>
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#005FCC] hover:underline"
                            >
                              PCA PNCP <ExternalLink className="w-3 h-3" />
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
