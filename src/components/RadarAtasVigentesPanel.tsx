import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarRange,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Phone,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  X,
} from "lucide-react";
import { formatCurrency, formatDate, INITIAL_COMPANY, sanitizeHttpUrl } from "../data/seed";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import { exportAdhesionCaronaAsDocxBlob } from "../lib/docxExport";
import {
  CARONA_LEGAL_WARNING,
  DEFAULT_CARONA_LIMIT_RULES,
  evaluateCaronaQuota,
} from "../lib/etapa2Intelligence";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import { fetchCaronaRules, loadLocalCaronaRules, saveCaronaRule } from "../services/etapa2Sync";
import type {
  ActiveRole,
  AtaCaronaDetail,
  CaronaLimitRule,
  CompanyProfile,
  PncpHomologatedRecord,
} from "../types";

interface RadarAtasVigentesPanelProps {
  activeRole?: ActiveRole;
  empresaId?: string;
  currentActorName?: string;
  company?: CompanyProfile;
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
  empresaId = "00000000-0000-0000-0000-000000000001",
  currentActorName = "Equipe NEXLIC",
  company = INITIAL_COMPANY,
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

  // Feature 10: Regras configuráveis de adesão (Carona) & Workbench da Ata selecionada
  const [showLimitsEditor, setShowLimitsEditor] = useState(false);
  const [caronaRules, setCaronaRules] = useState<CaronaLimitRule[]>(() =>
    loadLocalCaronaRules(empresaId)
  );
  const [savingRuleId, setSavingRuleId] = useState<string | null>(null);

  const [selectedAta, setSelectedAta] = useState<PncpHomologatedRecord | null>(null);
  const [caronaDetailLoading, setCaronaDetailLoading] = useState(false);
  const [caronaDetail, setCaronaDetail] = useState<AtaCaronaDetail | null>(null);
  const [selectedRuleId, setSelectedRuleId] = useState<string>(
    DEFAULT_CARONA_LIMIT_RULES[0].id
  );
  const [orgaoAderente, setOrgaoAderente] = useState("");
  const [cnpjOrgaoAderente, setCnpjOrgaoAderente] = useState("");
  const [contatoGerenciadorInput, setContatoGerenciadorInput] = useState("");
  const [manualSaldoQtd, setManualSaldoQtd] = useState<number>(100);
  const [qtdSolicitada, setQtdSolicitada] = useState<number>(25);
  const [justificativaVantajosidade, setJustificativaVantajosidade] = useState("");
  const [juridicoConfirmado, setJuridicoConfirmado] = useState(false);
  const [exportingCaronaDocx, setExportingCaronaDocx] = useState(false);

  const canEditRules = activeRole === "admin" || activeRole === "financeiro";

  useEffect(() => {
    setCaronaRules(loadLocalCaronaRules(empresaId));
    void fetchCaronaRules(empresaId).then((loaded) => {
      if (loaded.length > 0) setCaronaRules(loaded);
    });
  }, [empresaId]);

  const activeRule = useMemo(
    () =>
      caronaRules.find((r) => r.id === selectedRuleId) ||
      caronaRules[0] ||
      DEFAULT_CARONA_LIMIT_RULES[0],
    [caronaRules, selectedRuleId]
  );

  const quotaEval = useMemo(() => {
    const firstItem = caronaDetail?.itensResumo?.[0];
    const qtdReg = firstItem?.quantidadeRegistrada || manualSaldoQtd || 100;
    const saldoDisp =
      firstItem !== undefined ? firstItem.saldoEstimado : manualSaldoQtd;
    return evaluateCaronaQuota({
      quantidadeRegistrada: qtdReg,
      saldoDisponivel: saldoDisp,
      quantidadeSolicitada: qtdSolicitada,
      rule: activeRule,
      vigenciaFim: selectedAta?.vigenciaFim || caronaDetail?.vigenciaFim,
    });
  }, [activeRule, caronaDetail, manualSaldoQtd, qtdSolicitada, selectedAta?.vigenciaFim]);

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

  const handleOpenCaronaPanel = async (rec: PncpHomologatedRecord) => {
    setSelectedAta(rec);
    setCaronaDetail(null);
    setJuridicoConfirmado(false);
    setContatoGerenciadorInput(
      `${rec.orgao}${rec.unidadeCodigo ? ` • UASG ${rec.unidadeCodigo}` : ""} (${[rec.municipio, rec.uf].filter(Boolean).join("/")})`
    );
    if (!apiFetch) return;
    setCaronaDetailLoading(true);
    try {
      const qs = new URLSearchParams({
        numeroControlePNCP: rec.numeroControlePNCP || "",
        numeroAta: rec.numeroAta || "",
        orgao: rec.orgao || "",
        uf: rec.uf || "",
        uasg: rec.unidadeCodigo || "",
        municipio: rec.municipio || "",
        vigenciaFim: rec.vigenciaFim || "",
      });
      const resp = await apiFetch(`/api/pncp/ata-carona-details?${qs.toString()}`, {
        skipForceLogoutOn401: true,
      });
      const data = await safeParseApiResponse<{ detail?: AtaCaronaDetail }>(resp, {
        defaultError: "Não foi possível obter os detalhes de saldo da Ata.",
      });
      if (data.detail) {
        setCaronaDetail(data.detail);
        const cg = data.detail.contatoGerenciador;
        const contactParts = [
          cg.orgao,
          cg.uasg ? `UASG ${cg.uasg}` : "",
          cg.email ? `E-mail: ${cg.email}` : "",
          cg.telefone ? `Tel: ${cg.telefone}` : "",
          cg.municipioUf || "",
        ].filter(Boolean);
        setContatoGerenciadorInput(contactParts.join(" · "));
        if (data.detail.itensResumo.length > 0) {
          const first = data.detail.itensResumo[0];
          setManualSaldoQtd(first.saldoEstimado || first.quantidadeRegistrada || 100);
          setQtdSolicitada(
            Math.max(1, Math.floor((first.saldoEstimado || 10) * (activeRule.limiteIndividualPerc / 100)))
          );
        }
      }
    } catch (err) {
      onNotifyToast?.(
        err instanceof Error
          ? `${err.message} (você ainda pode preencher saldo e contato manualmente para gerar o DOCX)`
          : "Detalhes de item não retornados pelo PNCP; use preenchimento manual.",
        "info"
      );
    } finally {
      setCaronaDetailLoading(false);
    }
  };

  const handleSaveRuleRow = async (rule: CaronaLimitRule) => {
    setSavingRuleId(rule.id);
    try {
      const next = await saveCaronaRule({
        empresaId,
        activeRole,
        actorName: currentActorName,
        rule,
      });
      setCaronaRules(next);
      onNotifyToast?.(
        `Regra de adesão (${rule.esfera}) atualizada! Lembre-se de validar com o jurídico.`,
        "success"
      );
    } catch (err) {
      onNotifyToast?.(err instanceof Error ? err.message : "Erro ao salvar regra.", "error");
    } finally {
      setSavingRuleId(null);
    }
  };

  const handleDownloadCaronaDocx = async () => {
    if (!selectedAta) return;
    if (!orgaoAderente.trim()) {
      onNotifyToast?.("Informe o nome do Órgão Aderente interessado antes de gerar o DOCX.", "error");
      return;
    }
    if (!juridicoConfirmado) {
      onNotifyToast?.(
        "Confirme a ciência de que a minuta deve ser validada com o setor jurídico.",
        "error"
      );
      return;
    }
    setExportingCaronaDocx(true);
    try {
      const firstItem = caronaDetail?.itensResumo?.[0];
      const itensPayload =
        caronaDetail && caronaDetail.itensResumo.length > 0
          ? caronaDetail.itensResumo.slice(0, 10).map((it, idx) => ({
              numero: it.numero,
              descricao: it.descricao,
              unidade: it.unidade,
              quantidadeRegistrada: it.quantidadeRegistrada || manualSaldoQtd,
              saldoDisponivel: it.saldoEstimado,
              quantidadeSolicitada: idx === 0 ? qtdSolicitada : Math.min(it.saldoEstimado, qtdSolicitada),
              valorUnitario: it.valorUnitarioHomologado || selectedAta.valorHomologado,
            }))
          : [
              {
                numero: 1,
                descricao: selectedAta.objeto,
                unidade: "UN",
                quantidadeRegistrada: manualSaldoQtd,
                saldoDisponivel: manualSaldoQtd,
                quantidadeSolicitada: qtdSolicitada,
                valorUnitario: firstItem?.valorUnitarioHomologado || selectedAta.valorHomologado,
              },
            ];

      const blob = await exportAdhesionCaronaAsDocxBlob({
        company,
        numeroAta: selectedAta.numeroAta || caronaDetail?.numeroAta || "ARP PNCP",
        numeroControlePNCP: selectedAta.numeroControlePNCP || "-",
        orgaoGerenciador: selectedAta.orgao,
        cnpjOrgaoGerenciador: caronaDetail?.contatoGerenciador.cnpjOrgao,
        contatoGerenciador: contatoGerenciadorInput,
        orgaoAderente: orgaoAderente.trim(),
        cnpjOrgaoAderente: cnpjOrgaoAderente.trim() || undefined,
        objeto: selectedAta.objeto,
        vigenciaFim: selectedAta.vigenciaFim ? formatDate(selectedAta.vigenciaFim) : undefined,
        fornecedorBeneficiario: selectedAta.razaoSocialVencedor,
        cnpjFornecedor: selectedAta.cnpjVencedor,
        regraLimiteAplicada: activeRule.nomeRegra,
        limiteIndividualPerc: activeRule.limiteIndividualPerc,
        limiteGlobalPerc: activeRule.limiteGlobalPerc,
        itens: itensPayload,
        justificativaVantajosidade,
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const slug = (selectedAta.numeroAta || "Ata_PNCP").replace(/[^a-zA-Z0-9_-]/g, "_");
      a.download = `Pedido_Adesao_Carona_${slug}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      onNotifyToast?.("Pedido formal de adesão (Carona) exportado em .DOCX!", "success");
    } catch (err) {
      onNotifyToast?.(err instanceof Error ? err.message : "Erro ao gerar DOCX de adesão.", "error");
    } finally {
      setExportingCaronaDocx(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void fetchAtas(1);
  };

  const isTecnico = activeRole === "tecnico";

  return (
    <div className="space-y-4">
      {/* BANNER PERMANENTE DE CONFORMIDADE JURÍDICA + TABELA EDITÁVEL DE LIMITES DE CARONA */}
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <Scale className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong className="block font-extrabold">
                Adesão a Ata (Carona) — Validar com o Jurídico
              </strong>
              <span className="text-[11px]">{CARONA_LEGAL_WARNING}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowLimitsEditor((v) => !v)}
            className="px-3 py-1.5 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/50 text-amber-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" />
            {showLimitsEditor ? "Ocultar Tabela de Limites" : "Tabela de Limites de Adesão"}
          </button>
        </div>

        {showLimitsEditor && (
          <div className="bg-white rounded-xl border border-amber-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                Parâmetros Editáveis de Adesão / Carona (saldo, prazos e tetos percentuais)
              </span>
              {!canEditRules && (
                <span className="text-[11px] text-slate-500">
                  Somente leitura para perfil Técnico
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                    <th className="py-2 px-3">Esfera</th>
                    <th className="py-2 px-3">Regra / Observação</th>
                    <th className="py-2 px-3 text-right">Limite Indiv. (%)</th>
                    <th className="py-2 px-3 text-right">Teto Global (%)</th>
                    <th className="py-2 px-3 text-right">Vigência Mín. (dias)</th>
                    {canEditRules && <th className="py-2 px-3 text-right">Salvar</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {caronaRules.map((rule) => (
                    <tr key={rule.id}>
                      <td className="py-2 px-3 font-bold text-[#041128]">{rule.esfera}</td>
                      <td className="py-2 px-3 min-w-[240px]">
                        <input
                          type="text"
                          disabled={!canEditRules}
                          value={rule.nomeRegra}
                          onChange={(e) =>
                            setCaronaRules((prev) =>
                              prev.map((r) =>
                                r.id === rule.id ? { ...r, nomeRegra: e.target.value } : r
                              )
                            )
                          }
                          className="w-full px-2 py-1 rounded border border-slate-200 text-xs disabled:bg-slate-50"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          disabled={!canEditRules}
                          value={rule.limiteIndividualPerc}
                          onChange={(e) =>
                            setCaronaRules((prev) =>
                              prev.map((r) =>
                                r.id === rule.id
                                  ? { ...r, limiteIndividualPerc: Number(e.target.value) || 0 }
                                  : r
                              )
                            )
                          }
                          className="w-20 text-right px-2 py-1 rounded border border-slate-200 tabular-nums disabled:bg-slate-50"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          max={500}
                          disabled={!canEditRules}
                          value={rule.limiteGlobalPerc}
                          onChange={(e) =>
                            setCaronaRules((prev) =>
                              prev.map((r) =>
                                r.id === rule.id
                                  ? { ...r, limiteGlobalPerc: Number(e.target.value) || 0 }
                                  : r
                              )
                            )
                          }
                          className="w-20 text-right px-2 py-1 rounded border border-slate-200 tabular-nums disabled:bg-slate-50"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          max={365}
                          disabled={!canEditRules}
                          value={rule.prazoMinimoVigenciaDias}
                          onChange={(e) =>
                            setCaronaRules((prev) =>
                              prev.map((r) =>
                                r.id === rule.id
                                  ? { ...r, prazoMinimoVigenciaDias: Number(e.target.value) || 0 }
                                  : r
                              )
                            )
                          }
                          className="w-20 text-right px-2 py-1 rounded border border-slate-200 tabular-nums disabled:bg-slate-50"
                        />
                      </td>
                      {canEditRules && (
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            disabled={savingRuleId === rule.id}
                            onClick={() => void handleSaveRuleRow(rule)}
                            className="px-2.5 py-1 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {savingRuleId === rule.id ? "Salvando..." : "Salvar"}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* FORMULÁRIO DE BUSCA DE ATAS VIGENTES (PNCP) */}
      <form
        onSubmit={handleSubmit}
        className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#041128] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#0077FF]" />
              Pesquisa de Atas Vigentes & Oportunidades de Adesão (Carona)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Consulte Atas homologadas no PNCP, confira saldo disponível, vigência e contato do gerenciador, e gere a minuta formal de adesão (.DOCX).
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

      {/* WORKBENCH DE ADESÃO À ATA SELECIONADA (CARONA + EXPORT DOCX) */}
      {selectedAta && (
        <div className="bg-white rounded-2xl border-2 border-[#0077FF]/40 shadow-sm p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <span className="inline-block px-2 py-0.5 rounded bg-blue-50 text-[#005FCC] font-extrabold text-[10px] uppercase">
                Oportunidade de Adesão a Ata (Carona)
              </span>
              <h3 className="text-sm font-extrabold text-[#041128] mt-1">
                {selectedAta.numeroAta ? `Ata ${selectedAta.numeroAta}` : "ARP PNCP"} — {selectedAta.orgao}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">{selectedAta.objeto}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAta(null)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Fechar painel de adesão"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {caronaDetailLoading ? (
            <div className="flex items-center gap-2 text-xs text-slate-600 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#0077FF]" />
              Consultando saldo de itens e órgão gerenciador no PNCP...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-500">
                  Saldo Estimado da Ata
                </span>
                <p className="font-bold text-[#041128]">
                  {caronaDetail?.saldoTexto ||
                    "Confirmar saldo disponível diretamente com o órgão gerenciador."}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-500">
                  Vigência Restante
                </span>
                <p className="font-bold text-[#041128] tabular-nums">
                  {selectedAta.vigenciaFim
                    ? `Até ${formatDate(selectedAta.vigenciaFim)} (${quotaEval.diasVigenciaRestantes ?? "?"} dia(s))`
                    : "Vigência não informada no cabeçalho PNCP"}
                </p>
                {!quotaEval.vigenciaOk && (
                  <span className="text-[11px] font-bold text-rose-700 block">
                    Abaixo do mínimo configurado ({activeRule.prazoMinimoVigenciaDias}d).
                  </span>
                )}
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                  <Phone className="w-3 h-3" /> Contato do Órgão Gerenciador
                </span>
                <input
                  type="text"
                  value={contatoGerenciadorInput}
                  onChange={(e) => setContatoGerenciadorInput(e.target.value)}
                  className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Órgão Aderente (Solicitante da Carona) *
              </label>
              <input
                type="text"
                value={orgaoAderente}
                onChange={(e) => setOrgaoAderente(e.target.value)}
                placeholder="Ex: Prefeitura Municipal de..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                CNPJ Órgão Aderente (opc.)
              </label>
              <input
                type="text"
                value={cnpjOrgaoAderente}
                onChange={(e) => setCnpjOrgaoAderente(e.target.value)}
                placeholder="00.000.000/0001-00"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Regra de Limite Aplicada
              </label>
              <select
                value={activeRule.id}
                onChange={(e) => setSelectedRuleId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
              >
                {caronaRules.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.esfera} ({r.limiteIndividualPerc}% ind. / {r.limiteGlobalPerc}% glob.)
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Saldo Reg.
                </label>
                <input
                  type="number"
                  min={1}
                  value={manualSaldoQtd}
                  onChange={(e) => setManualSaldoQtd(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Qtd Carona
                </label>
                <input
                  type="number"
                  min={1}
                  value={qtdSolicitada}
                  onChange={(e) => setQtdSolicitada(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span
              className={`px-2.5 py-1 rounded-lg border font-bold tabular-nums ${
                quotaEval.dentroDoLimiteIndividual && quotaEval.dentroDoSaldoDisponivel
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-rose-50 border-rose-200 text-rose-800"
              }`}
            >
              Teto individual ({activeRule.limiteIndividualPerc}%): até{" "}
              {quotaEval.limiteIndividualPermitido} unid. | Saldo efetivo:{" "}
              {quotaEval.saldoEfetivoDisponivel} unid.
            </span>
            <span className="text-slate-600">
              Fornecedor beneficiário: <strong>{selectedAta.razaoSocialVencedor}</strong>
            </span>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Justificativa de Vantajosidade Econômica (compõe o DOCX)
            </label>
            <textarea
              rows={2}
              value={justificativaVantajosidade}
              onChange={(e) => setJustificativaVantajosidade(e.target.value)}
              placeholder="Descreva a economia comparada à pesquisa de preços vigente e compatibilidade técnica..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-start gap-2 text-xs text-amber-950 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={juridicoConfirmado}
                onChange={(e) => setJuridicoConfirmado(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-[#0077FF]"
              />
              <span>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 inline mr-1" />
                Ciente: esta minuta é apenas apoio operacional e devo <strong>validar com o jurídico</strong> os limites, decretos aplicáveis e anuências antes do protocolo.
              </span>
            </label>

            <button
              type="button"
              disabled={exportingCaronaDocx}
              onClick={() => void handleDownloadCaronaDocx()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {exportingCaronaDocx ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4 text-[#00D4AA]" />
              )}
              {exportingCaronaDocx
                ? "Gerando .DOCX..."
                : "Gerar Solicitação de Adesão (.DOCX)"}
            </button>
          </div>
        </div>
      )}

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
            Pesquise Atas Vigentes e gere pedidos de Adesão (Carona)
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Informe o objeto, UF ou órgão desejado acima e clique em &quot;Buscar Atas PNCP&quot; para analisar valores homologados, vigência, saldo estimado e gerar o Ofício de Adesão em Word (.docx).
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
                  <th className="py-3 px-4 text-right">Adesão (Carona) & Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((rec) => {
                  const safeUrl = sanitizeHttpUrl(rec.linkPncp);
                  const isSelected = selectedAta?.id === rec.id;
                  return (
                    <tr
                      key={rec.id}
                      className={`hover:bg-slate-50/80 align-top ${
                        isSelected ? "bg-blue-50/50" : ""
                      }`}
                    >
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
                      <td className="py-3 px-4 text-right whitespace-nowrap space-y-1.5">
                        <div>
                          <button
                            type="button"
                            onClick={() => void handleOpenCaronaPanel(rec)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                              isSelected
                                ? "bg-emerald-600 text-white"
                                : "bg-[#041128] hover:bg-[#0A2048] text-white"
                            }`}
                          >
                            {isSelected ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Aberta p/ Adesão
                              </>
                            ) : (
                              <>
                                <Scale className="w-3.5 h-3.5 text-[#00D4AA]" />
                                Analisar Carona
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
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-blue-50 text-[#005FCC] font-bold"
                            >
                              PNCP <ExternalLink className="w-3 h-3" />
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
