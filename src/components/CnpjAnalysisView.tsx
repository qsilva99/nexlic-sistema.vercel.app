import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCheck,
  FileSearch,
  Gavel,
  History,
  Loader2,
  PackageCheck,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCheck,
} from "lucide-react";
import { formatCurrency, formatDate, sanitizeHttpUrl } from "../data/seed";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import { getSupabaseClient } from "../lib/supabaseClient";
import type {
  ActiveRole,
  CnpjAnalysisDossier,
  CnpjCertificationLink,
  CnpjConsultHistoryItem,
  CnpjSanctionRegistryResult,
  CompanyProfile,
  Supplier,
} from "../types";

type DossierSubTab =
  | "resumo"
  | "sancoes"
  | "contratos"
  | "itens-ganhos"
  | "sessao-publica"
  | "cadastro";

interface CnpjAnalysisViewProps {
  company: CompanyProfile;
  suppliers: Supplier[];
  activeEmpresaId: string;
  activeRole: ActiveRole;
  currentUserId?: string;
  currentUserName?: string;
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

interface ReceitaApiExtendedPayload {
  cnpj?: string;
  razaoSocial?: string;
  nomeFantasia?: string;
  situacaoCadastral?: string;
  dataAbertura?: string;
  cnaePrincipal?: string;
  naturezaJuridica?: string;
  porte?: string;
  simplesNacional?: boolean | null;
  mei?: boolean | null;
  logradouro?: string;
  numero?: string;
  bairro?: string;
  municipio?: string;
  uf?: string;
  cep?: string;
  telefone?: string;
  email?: string;
  capitalSocial?: number;
  cnaesSecundarios?: Array<{ codigo: string; descricao: string }>;
  socios?: Array<{ nome: string; qualificacao?: string }>;
  fonte?: string;
  consultadoEm?: string;
}

interface SanctionsApiResponse {
  status: "ok" | "needs_credentials" | "error";
  impedimentoEncontrado: boolean | null;
  mensagem: string;
  consultadoEm?: string;
  cadastros?: CnpjSanctionRegistryResult[];
  certidoesOficiais?: CnpjCertificationLink[];
}

interface PncpSupplierDossierResponse {
  cnpj: string;
  contratosCount: number;
  valorTotalContratos: number;
  itensGanhos5AnosCount: number;
  sessoesPublicasCount: number;
  partialData?: boolean;
  aviso?: string;
  contratos: CnpjAnalysisDossier["pncp"]["contratos"];
  itensGanhos: CnpjAnalysisDossier["pncp"]["itensGanhos"];
  sessoesPublicas: CnpjAnalysisDossier["pncp"]["sessoesPublicas"];
  consultadoEm?: string;
}

function cleanCnpjDigits(raw: string): string {
  return String(raw || "")
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase()
    .slice(0, 14);
}

function formatCnpjDisplay(raw: string): string {
  const digits = cleanCnpjDigits(raw);
  if (digits.length !== 14) return raw || "CNPJ não informado";
  return digits.replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9A-Z]{2})$/, "$1.$2.$3/$4-$5");
}

function historyStorageKey(empresaId: string): string {
  return `nexlic_cnpj_consultas_historico_${empresaId || "00000000-0000-0000-0000-000000000001"}`;
}

function readLocalHistory(empresaId: string): CnpjConsultHistoryItem[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(historyStorageKey(empresaId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CnpjConsultHistoryItem[]) : [];
  } catch {
    return [];
  }
}

function writeLocalHistory(empresaId: string, list: CnpjConsultHistoryItem[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(historyStorageKey(empresaId), JSON.stringify(list.slice(0, 40)));
  } catch {
    // Silencioso
  }
}

function buildFallbackCertidoes(cnpj: string): CnpjCertificationLink[] {
  return [
    {
      id: "tcu-inidoneos",
      orgao: "TCU · Inidôneos",
      certidao: "Licitantes Inidôneos (TCU)",
      status: "Verificar",
      detalhe: "Emissão consolidada oficial no portal do TCU.",
      urlEmissao: "https://certidoes-apf.apps.tcu.gov.br/",
    },
    {
      id: "cnj-cnia",
      orgao: "CNJ · CNIA",
      certidao: "Improbidade Administrativa e Inelegibilidade",
      status: "Verificar",
      detalhe: "Consulta oficial no Cadastro Nacional do CNJ.",
      urlEmissao: "https://www.cnj.jus.br/improbidade_adm/consultar_requerido.php",
    },
    {
      id: "cgu-ceis",
      orgao: "Portal da Transparência · CEIS",
      certidao: "Empresas Inidôneas e Suspensas",
      status: "Aguardando consulta",
      detalhe: "Clique em Consultar para verificar sanções no CEIS.",
      urlEmissao: `https://portaldatransparencia.gov.br/sancoes/consulta?cadastro=1&cpfCnpj=${cnpj}`,
    },
    {
      id: "cgu-cnep",
      orgao: "Portal da Transparência · CNEP",
      certidao: "Empresas Punidas (Lei Anticorrupção)",
      status: "Aguardando consulta",
      detalhe: "Clique em Consultar para verificar punições no CNEP.",
      urlEmissao: `https://portaldatransparencia.gov.br/sancoes/consulta?cadastro=2&cpfCnpj=${cnpj}`,
    },
  ];
}

export function CnpjAnalysisView({
  company,
  suppliers,
  activeEmpresaId,
  currentUserId = "",
  currentUserName = "Equipe",
  apiFetch,
  onNotifyToast,
}: CnpjAnalysisViewProps) {
  const myCnpjDigits = cleanCnpjDigits(company.cnpj || "");
  const [cnpjInput, setCnpjInput] = useState<string>(() =>
    myCnpjDigits.length === 14 ? formatCnpjDisplay(myCnpjDigits) : ""
  );
  const [subTab, setSubTab] = useState<DossierSubTab>("resumo");
  const [historyFilter, setHistoryFilter] = useState<string>("");
  const [onlyFavoriteHistory, setOnlyFavoriteHistory] = useState<boolean>(false);
  const [history, setHistory] = useState<CnpjConsultHistoryItem[]>(() =>
    readLocalHistory(activeEmpresaId)
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [sanctionsLoading, setSanctionsLoading] = useState<boolean>(false);
  const [pncpLoading, setPncpLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sectionWarnings, setSectionWarnings] = useState<string[]>([]);
  const [dossier, setDossier] = useState<CnpjAnalysisDossier | null>(null);

  useEffect(() => {
    setHistory(readLocalHistory(activeEmpresaId));
    const client = getSupabaseClient();
    if (!client) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await client
          .from("cnpj_consultas_historico")
          .select("*")
          .eq("empresa_id", activeEmpresaId)
          .order("consultado_em", { ascending: false })
          .limit(35);
        if (!active || error || !Array.isArray(data)) return;
        const remote: CnpjConsultHistoryItem[] = data.map((row) => ({
          id: String(row.id),
          cnpj: String(row.cnpj || ""),
          razaoSocial: String(row.razao_social || ""),
          nomeFantasia: String(row.nome_fantasia || ""),
          uf: String(row.uf || ""),
          situacao: String(row.situacao || ""),
          aptidaoStatus: (row.aptidao_status || "pendente") as CnpjConsultHistoryItem["aptidaoStatus"],
          contratosPncp: Number(row.contratos_pncp) || 0,
          itensGanhos5Anos: Number(row.itens_ganhos_5a) || 0,
          favorito: Boolean(row.favorito),
          isMeuCnpj: Boolean(row.is_meu_cnpj),
          consultadoEm: String(row.consultado_em || new Date().toISOString()),
        }));
        const local = readLocalHistory(activeEmpresaId);
        const byCnpj = new Map<string, CnpjConsultHistoryItem>();
        for (const item of [...remote, ...local]) {
          const clean = cleanCnpjDigits(item.cnpj);
          if (clean && !byCnpj.has(clean)) {
            byCnpj.set(clean, item);
          }
        }
        const merged = Array.from(byCnpj.values()).sort((a, b) =>
          b.consultadoEm.localeCompare(a.consultadoEm)
        );
        setHistory(merged);
        writeLocalHistory(activeEmpresaId, merged);
      } catch {
        // Silencioso se a tabela ainda não foi migrada
      }
    })();
    return () => {
      active = false;
    };
  }, [activeEmpresaId]);

  const persistHistoryItem = async (entry: CnpjConsultHistoryItem) => {
    setHistory((prev) => {
      const cleanTarget = cleanCnpjDigits(entry.cnpj);
      const existing = prev.find((h) => cleanCnpjDigits(h.cnpj) === cleanTarget);
      const mergedEntry: CnpjConsultHistoryItem = {
        ...entry,
        id: existing?.id || entry.id,
        favorito: existing?.favorito ?? entry.favorito,
      };
      const next = [
        mergedEntry,
        ...prev.filter((h) => cleanCnpjDigits(h.cnpj) !== cleanTarget),
      ].slice(0, 40);
      writeLocalHistory(activeEmpresaId, next);
      return next;
    });

    const client = getSupabaseClient();
    if (!client) return;
    try {
      await client.from("cnpj_consultas_historico").upsert({
        id: entry.id,
        empresa_id: activeEmpresaId,
        cnpj: cleanCnpjDigits(entry.cnpj),
        razao_social: entry.razaoSocial,
        nome_fantasia: entry.nomeFantasia,
        uf: entry.uf,
        situacao: entry.situacao,
        aptidao_status: entry.aptidaoStatus,
        contratos_pncp: entry.contratosPncp,
        itens_ganhos_5a: entry.itensGanhos5Anos,
        favorito: entry.favorito,
        is_meu_cnpj: Boolean(entry.isMeuCnpj),
        consultado_por_id: currentUserId,
        consultado_por_nome: currentUserName,
        consultado_em: entry.consultadoEm,
        atualizado_em: new Date().toISOString(),
      });
    } catch {
      // Silencioso
    }
  };

  const toggleFavorite = async (cnpjDigits: string) => {
    let updatedItem: CnpjConsultHistoryItem | null = null;
    setHistory((prev) => {
      const next = prev.map((item) => {
        if (cleanCnpjDigits(item.cnpj) !== cnpjDigits) return item;
        updatedItem = { ...item, favorito: !item.favorito };
        return updatedItem;
      });
      writeLocalHistory(activeEmpresaId, next);
      return next;
    });

    const client = getSupabaseClient();
    if (client && updatedItem) {
      const rowToSave = updatedItem as CnpjConsultHistoryItem;
      try {
        await client
          .from("cnpj_consultas_historico")
          .update({ favorito: rowToSave.favorito, atualizado_em: new Date().toISOString() })
          .eq("empresa_id", activeEmpresaId)
          .eq("id", rowToSave.id);
      } catch {
        // Silencioso
      }
    }
  };

  const runFullDossierLookup = async (rawCnpj: string, forceRefresh = false) => {
    const clean = cleanCnpjDigits(rawCnpj);
    if (clean.length !== 14) {
      onNotifyToast("Informe um CNPJ válido com 14 dígitos.", "error");
      return;
    }
    if (!apiFetch) {
      onNotifyToast("Cliente HTTP indisponível para consultar CNPJ.", "error");
      return;
    }

    setCnpjInput(formatCnpjDisplay(clean));
    setLoading(true);
    setSanctionsLoading(true);
    setPncpLoading(true);
    setErrorMsg(null);
    setSectionWarnings([]);

    try {
      const isNumericCnpj = /^\d{14}$/.test(clean);
      const [receitaRes, sanctionsRes, pncpRes] = await Promise.allSettled([
        apiFetch(`/api/receita/cnpj/${clean}${forceRefresh ? "?refresh=1" : ""}`).then((r) =>
          safeParseApiResponse<ReceitaApiExtendedPayload>(r, {
            defaultError: "Falha ao consultar cadastro na Receita Federal.",
          })
        ),
        apiFetch(`/api/connectors/compliance-sanctions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cnpj: clean }),
        }).then((r) =>
          safeParseApiResponse<SanctionsApiResponse>(r, {
            defaultError: "Falha ao consultar sanções no Portal da Transparência.",
          })
        ),
        isNumericCnpj
          ? apiFetch(
              `/api/pncp/supplier-dossier?cnpj=${clean}${forceRefresh ? "&refresh=1" : ""}`
            ).then((r) =>
              safeParseApiResponse<PncpSupplierDossierResponse>(r, {
                defaultError: "Falha ao consultar histórico no PNCP.",
              })
            )
          : Promise.resolve({
              cnpj: clean,
              contratosCount: 0,
              valorTotalContratos: 0,
              itensGanhos5AnosCount: 0,
              sessoesPublicasCount: 0,
              partialData: true,
              aviso: "Consulta PNCP de contratos aplica-se a CNPJ numérico padrão.",
              contratos: [],
              itensGanhos: [],
              sessoesPublicas: [],
            } as PncpSupplierDossierResponse),
      ]);

      setSanctionsLoading(false);
      setPncpLoading(false);

      const receitaOk = receitaRes.status === "fulfilled" ? receitaRes.value : null;
      const sanctionsOk = sanctionsRes.status === "fulfilled" ? sanctionsRes.value : null;
      const pncpOk = pncpRes.status === "fulfilled" ? pncpRes.value : null;

      const warnings: string[] = [];
      if (receitaRes.status === "rejected") {
        const reason =
          receitaRes.reason instanceof Error
            ? receitaRes.reason.message
            : "Falha ao consultar Receita Federal.";
        warnings.push(`Receita Federal: ${reason}`);
      }
      if (sanctionsRes.status === "rejected") {
        const reason =
          sanctionsRes.reason instanceof Error
            ? sanctionsRes.reason.message
            : "Falha ao consultar CEIS/CNEP.";
        warnings.push(`Cadastros Federais: ${reason}`);
      }
      if (pncpRes.status === "rejected") {
        const reason =
          pncpRes.reason instanceof Error
            ? pncpRes.reason.message
            : "Falha ao consultar histórico no PNCP.";
        warnings.push(`PNCP: ${reason}`);
      }
      setSectionWarnings(warnings);

      if (!receitaOk && !sanctionsOk && !pncpOk) {
        const firstErr =
          receitaRes.status === "rejected"
            ? receitaRes.reason
            : new Error("Não foi possível consultar este CNPJ nas fontes oficiais.");
        throw firstErr;
      }

      if (!receitaOk && receitaRes.status === "rejected") {
        const receitaErrMsg =
          receitaRes.reason instanceof Error
            ? receitaRes.reason.message
            : "Não foi possível obter os dados cadastrais da Receita Federal.";
        onNotifyToast(`Receita Federal: ${receitaErrMsg}`, "error");
      }

      const cnaeFull = String(receitaOk?.cnaePrincipal || "");
      const [cnaeCodigo = "", ...cnaeDescParts] = cnaeFull.split(" - ");
      const situacaoStr = String(receitaOk?.situacaoCadastral || "Não confirmada");
      const situacaoAtiva = /ativa/i.test(situacaoStr);

      const hasSanction = Boolean(sanctionsOk?.impedimentoEncontrado === true);
      let aptidaoStatus: "apta" | "atencao" | "impedida" | "pendente" = "pendente";
      let aptidaoLabel = "Conferência pendente";
      if (hasSanction || (receitaOk && !situacaoAtiva)) {
        aptidaoStatus = "impedida";
        aptidaoLabel = hasSanction
          ? "Impedimento em Cadastro Federal"
          : `Situação Cadastral: ${situacaoStr}`;
      } else if (sanctionsOk?.status === "ok" && situacaoAtiva) {
        aptidaoStatus = "apta";
        aptidaoLabel = "Apta (Cadastro Ativo e Sem Sanções CGU)";
      } else if (situacaoAtiva) {
        aptidaoStatus = "atencao";
        aptidaoLabel = "Cadastro Ativo · Conferir Certidões";
      }

      const addrParts = [
        receitaOk?.logradouro,
        receitaOk?.numero,
        receitaOk?.bairro,
        receitaOk?.municipio ? `${receitaOk.municipio}/${receitaOk.uf || ""}` : receitaOk?.uf,
      ].filter(Boolean);

      const builtDossier: CnpjAnalysisDossier = {
        cnpj: formatCnpjDisplay(clean),
        consultadoEm: new Date().toISOString(),
        cadastro: {
          razaoSocial:
            receitaOk?.razaoSocial ||
            (clean === myCnpjDigits ? company.razaoSocial : "") ||
            `CNPJ ${formatCnpjDisplay(clean)}`,
          nomeFantasia:
            receitaOk?.nomeFantasia ||
            (clean === myCnpjDigits ? company.nomeFantasia : "") ||
            "",
          situacao: situacaoStr,
          dataAbertura: receitaOk?.dataAbertura || "",
          porte: receitaOk?.porte || (clean === myCnpjDigits ? company.enquadramento : ""),
          naturezaJuridica: receitaOk?.naturezaJuridica || "",
          capitalSocial: receitaOk?.capitalSocial || 0,
          simplesNacional: receitaOk?.simplesNacional ?? null,
          mei: receitaOk?.mei ?? null,
          cnaePrincipalCodigo: cnaeCodigo.trim(),
          cnaePrincipalDescricao: cnaeDescParts.join(" - ").trim() || cnaeFull,
          cnaesSecundarios: Array.isArray(receitaOk?.cnaesSecundarios)
            ? receitaOk!.cnaesSecundarios
            : [],
          endereco:
            addrParts.join(", ") || (clean === myCnpjDigits ? company.endereco : "Não informado"),
          municipio: receitaOk?.municipio || "",
          uf: receitaOk?.uf || "",
          cep: receitaOk?.cep || "",
          telefone: receitaOk?.telefone || "",
          email: receitaOk?.email || "",
          qsa: (receitaOk?.socios || []).map((s) => ({
            nome: s.nome,
            qualificacao: s.qualificacao || "Sócio / Administrador",
          })),
          fonte: receitaOk?.fonte || "Consulta indisponível na Receita agora",
        },
        sancoes: {
          statusApi:
            sanctionsOk?.status === "ok"
              ? "ok"
              : sanctionsOk?.status === "needs_credentials"
                ? "needs_credentials"
                : "unavailable",
          mensagemApi:
            sanctionsOk?.mensagem ||
            (sanctionsRes.status === "rejected"
              ? "Não foi possível consultar CEIS/CNEP no momento."
              : "Aguardando consulta."),
          cadastros: sanctionsOk?.cadastros || [],
          certidoes: sanctionsOk?.certidoesOficiais || buildFallbackCertidoes(clean),
          aptidaoStatus,
          aptidaoLabel,
        },
        pncp: {
          contratosCount: pncpOk?.contratosCount || 0,
          valorTotalContratos: pncpOk?.valorTotalContratos || 0,
          itensGanhos5AnosCount: pncpOk?.itensGanhos5AnosCount || 0,
          sessoesPublicasCount: pncpOk?.sessoesPublicasCount || 0,
          partialData: Boolean(pncpOk?.partialData || pncpRes.status === "rejected"),
          aviso:
            pncpOk?.aviso ||
            (pncpRes.status === "rejected"
              ? "Consulta ao PNCP oscilou para este CNPJ. Tente atualizar novamente."
              : undefined),
          contratos: pncpOk?.contratos || [],
          itensGanhos: pncpOk?.itensGanhos || [],
          sessoesPublicas: pncpOk?.sessoesPublicas || [],
        },
      };

      setDossier(builtDossier);

      const prevHistory = history.find((h) => cleanCnpjDigits(h.cnpj) === clean);
      await persistHistoryItem({
        id: prevHistory?.id || crypto.randomUUID(),
        cnpj: formatCnpjDisplay(clean),
        razaoSocial: builtDossier.cadastro.razaoSocial,
        nomeFantasia: builtDossier.cadastro.nomeFantasia,
        uf: builtDossier.cadastro.uf || "",
        situacao: builtDossier.cadastro.situacao,
        aptidaoStatus,
        contratosPncp: builtDossier.pncp.contratosCount,
        itensGanhos5Anos: builtDossier.pncp.itensGanhos5AnosCount,
        favorito: prevHistory?.favorito || false,
        isMeuCnpj: clean === myCnpjDigits,
        consultadoEm: builtDossier.consultadoEm,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao gerar Raio-X do CNPJ.";
      setErrorMsg(msg);
      onNotifyToast(msg, "error");
    } finally {
      setLoading(false);
      setSanctionsLoading(false);
      setPncpLoading(false);
    }
  };

  const handleRefreshSanctionsOnly = async () => {
    if (!dossier || !apiFetch) return;
    const clean = cleanCnpjDigits(dossier.cnpj);
    setSanctionsLoading(true);
    try {
      const resp = await apiFetch("/api/connectors/compliance-sanctions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cnpj: clean }),
      });
      const data = await safeParseApiResponse<SanctionsApiResponse>(resp, {
        defaultError: "Falha ao reconsultar sanções.",
      });
      setDossier((prev) => {
        if (!prev) return prev;
        const hasSanction = data.impedimentoEncontrado === true;
        const situacaoAtiva = /ativa/i.test(prev.cadastro.situacao);
        const aptidaoStatus =
          hasSanction || !situacaoAtiva
            ? "impedida"
            : data.status === "ok"
              ? "apta"
              : "atencao";
        return {
          ...prev,
          sancoes: {
            statusApi:
              data.status === "ok"
                ? "ok"
                : data.status === "needs_credentials"
                  ? "needs_credentials"
                  : "unavailable",
            mensagemApi: data.mensagem,
            cadastros: data.cadastros || prev.sancoes.cadastros,
            certidoes: data.certidoesOficiais || prev.sancoes.certidoes,
            aptidaoStatus,
            aptidaoLabel: hasSanction
              ? "Impedimento em Cadastro Federal"
              : data.status === "ok" && situacaoAtiva
                ? "Apta (Cadastro Ativo e Sem Sanções CGU)"
                : "Cadastro Ativo · Conferir Certidões",
          },
        };
      });
      onNotifyToast("Cadastros federais e certidões atualizados.", "success");
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao consultar cadastros federais.",
        "error"
      );
    } finally {
      setSanctionsLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runFullDossierLookup(cnpjInput, false);
  };

  const filteredHistory = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    return history.filter((item) => {
      if (onlyFavoriteHistory && !item.favorito) return false;
      if (!q) return true;
      return (
        item.cnpj.toLowerCase().includes(q) ||
        item.razaoSocial.toLowerCase().includes(q) ||
        item.nomeFantasia.toLowerCase().includes(q)
      );
    });
  }, [history, historyFilter, onlyFavoriteHistory]);

  const activeIsFavorite = useMemo(() => {
    if (!dossier) return false;
    const clean = cleanCnpjDigits(dossier.cnpj);
    return Boolean(history.find((h) => cleanCnpjDigits(h.cnpj) === clean)?.favorito);
  }, [dossier, history]);

  const subTabs: Array<{ id: DossierSubTab; label: string }> = [
    { id: "resumo", label: "Resumo" },
    { id: "sancoes", label: "Sanções e certidões" },
    { id: "contratos", label: `Contratos${dossier ? ` (${dossier.pncp.contratosCount})` : ""}` },
    { id: "itens-ganhos", label: `Itens ganhos${dossier ? ` (${dossier.pncp.itensGanhos5AnosCount})` : ""}` },
    { id: "sessao-publica", label: `Sessão pública${dossier ? ` (${dossier.pncp.sessoesPublicasCount})` : ""}` },
    { id: "cadastro", label: "Cadastro" },
  ];

  return (
    <div className="space-y-5">
      {/* Barra superior: CNPJ selecionado + 3 KPIs rápidos */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#0077FF]">
                <FileSearch className="w-4 h-4" /> Análise de CNPJ / Raio-X do Licitante
              </span>
              {dossier && (
                <span className="text-xs text-slate-400 font-mono tabular-nums">
                  Consultado em {formatDate(dossier.consultadoEm)}
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#041128] mt-1 truncate">
              {dossier ? dossier.cadastro.razaoSocial : "Selecione ou pesquise um CNPJ"}
            </h1>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-slate-600">
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {dossier ? dossier.cnpj : cnpjInput || "00.000.000/0000-00"}
              </span>
              {dossier?.cadastro.nomeFantasia && (
                <span>• Fantasia: {dossier.cadastro.nomeFantasia}</span>
              )}
              {dossier?.cadastro.uf && (
                <span>• {dossier.cadastro.municipio ? `${dossier.cadastro.municipio}/${dossier.cadastro.uf}` : dossier.cadastro.uf}</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {myCnpjDigits.length === 14 && (
              <button
                type="button"
                onClick={() => void runFullDossierLookup(myCnpjDigits, false)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#005FCC] text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Building2 className="w-3.5 h-3.5" /> Meu CNPJ
              </button>
            )}
            {dossier && (
              <>
                <button
                  type="button"
                  onClick={() => void toggleFavorite(cleanCnpjDigits(dossier.cnpj))}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    activeIsFavorite
                      ? "bg-amber-50 border-amber-300 text-amber-800"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${activeIsFavorite ? "fill-amber-500 text-amber-500" : ""}`} />
                  {activeIsFavorite ? "Favoritado" : "Favoritar"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(dossier.cnpj);
                    onNotifyToast("CNPJ copiado para a área de transferência!");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Copiar CNPJ
                </button>
                <button
                  type="button"
                  onClick={() => void runFullDossierLookup(dossier.cnpj, true)}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  Atualizar Raio-X
                </button>
              </>
            )}
          </div>
        </div>

        {/* 3 KPIs rápidos do topo */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Aptidão para licitar
              </span>
              <strong
                className={`block text-sm font-extrabold mt-0.5 truncate ${
                  !dossier
                    ? "text-slate-400"
                    : dossier.sancoes.aptidaoStatus === "apta"
                      ? "text-emerald-700"
                      : dossier.sancoes.aptidaoStatus === "impedida"
                        ? "text-rose-700"
                        : "text-amber-700"
                }`}
              >
                {dossier ? dossier.sancoes.aptidaoLabel : "Aguardando consulta"}
              </strong>
            </div>
            {dossier?.sancoes.aptidaoStatus === "apta" ? (
              <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" />
            ) : dossier?.sancoes.aptidaoStatus === "impedida" ? (
              <ShieldAlert className="w-6 h-6 text-rose-600 shrink-0" />
            ) : (
              <UserCheck className="w-6 h-6 text-slate-400 shrink-0" />
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 tabular-nums">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Contratos no PNCP
              </span>
              <strong className="block text-lg font-extrabold text-[#041128] mt-0.5">
                {dossier ? dossier.pncp.contratosCount : "—"}
              </strong>
              <span className="text-[11px] text-slate-500">
                {dossier
                  ? `Total: ${formatCurrency(dossier.pncp.valorTotalContratos)}`
                  : "Últimos 5 anos"}
              </span>
            </div>
            <FileCheck className="w-6 h-6 text-[#0077FF] shrink-0" />
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 tabular-nums">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Itens ganhos nos últimos 5 anos
              </span>
              <strong className="block text-lg font-extrabold text-[#041128] mt-0.5">
                {dossier ? dossier.pncp.itensGanhos5AnosCount : "—"}
              </strong>
              <span className="text-[11px] text-slate-500">
                {dossier
                  ? `${dossier.pncp.sessoesPublicasCount} sessão(ões) vinculada(s)`
                  : "Base oficial PNCP"}
              </span>
            </div>
            <PackageCheck className="w-6 h-6 text-emerald-600 shrink-0" />
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-900 text-xs flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!errorMsg && sectionWarnings.length > 0 && (
        <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              {sectionWarnings.map((w, idx) => (
                <p key={idx} className="font-medium">
                  {w}
                </p>
              ))}
            </div>
          </div>
          {dossier && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void runFullDossierLookup(dossier.cnpj, true)}
              className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 font-bold text-[11px] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Reconsultar agora
            </button>
          )}
        </div>
      )}

      {/* Layout Dossiê: Principal (8 col) + Consultas Recentes (4 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Abas internas */}
          <div className="px-4 pt-3 border-b border-slate-200 flex items-center gap-1 overflow-x-auto bg-slate-50/60">
            {subTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3.5 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === t.id
                    ? "border-[#0077FF] text-[#005FCC] bg-white rounded-t-lg"
                    : "border-transparent text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-5">
            {loading && !dossier ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 text-xs">
                <Loader2 className="w-7 h-7 animate-spin text-[#0077FF]" />
                <span>Consultando Receita Federal, Portal da Transparência (CGU) e PNCP...</span>
              </div>
            ) : !dossier ? (
              <div className="py-14 text-center space-y-3">
                <FileSearch className="w-10 h-10 text-slate-300 mx-auto" />
                <h2 className="text-sm font-bold text-slate-800">
                  Raio-X completo de Concorrentes, Fornecedores ou do seu próprio CNPJ
                </h2>
                <p className="text-xs text-slate-500 max-w-lg mx-auto">
                  Digite um CNPJ no painel à direita ou clique em <strong>Meu CNPJ</strong> para
                  consultar situação cadastral, QSA, sanções federais (CEIS/CNEP/CEPIM/CEAF),
                  certidões e histórico real de contratos no PNCP.
                </p>
              </div>
            ) : (
              <>
                {/* ABA 1: RESUMO */}
                {subTab === "resumo" && (
                  <div className="space-y-5 text-xs">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                        <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                          Perfil Cadastral & Tributário
                        </h3>
                        <div className="space-y-1.5 text-slate-700">
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Situação na Receita:</span>
                            <strong
                              className={
                                /ativa/i.test(dossier.cadastro.situacao)
                                  ? "text-emerald-700"
                                  : "text-rose-700"
                              }
                            >
                              {dossier.cadastro.situacao}
                            </strong>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Porte / Enquadramento:</span>
                            <strong className="text-slate-900">
                              {dossier.cadastro.porte || "Não informado"}
                            </strong>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Simples Nacional / MEI:</span>
                            <strong className="text-slate-900">
                              {dossier.cadastro.simplesNacional === null
                                ? "Não informado"
                                : dossier.cadastro.simplesNacional
                                  ? dossier.cadastro.mei
                                    ? "Optante (MEI)"
                                    : "Optante Simples"
                                  : "Não optante"}
                            </strong>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Abertura:</span>
                            <strong className="text-slate-900 tabular-nums">
                              {dossier.cadastro.dataAbertura || "—"}
                            </strong>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-200">
                          <span className="block text-[11px] font-bold text-slate-500">
                            CNAE Principal
                          </span>
                          <p className="text-slate-800 font-medium mt-0.5">
                            {dossier.cadastro.cnaePrincipalCodigo
                              ? `${dossier.cadastro.cnaePrincipalCodigo} — ${dossier.cadastro.cnaePrincipalDescricao}`
                              : "Não informado"}
                          </p>
                        </div>
                      </div>

                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                            Integridade & Atuação Pública
                          </h3>
                          <button
                            type="button"
                            onClick={() => setSubTab("sancoes")}
                            className="text-[11px] font-bold text-[#0077FF] hover:underline cursor-pointer"
                          >
                            Ver sanções →
                          </button>
                        </div>
                        <p className="text-slate-700 leading-relaxed">
                          {dossier.sancoes.mensagemApi}
                        </p>
                        <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
                          <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                            <span className="block text-[10px] font-bold uppercase text-slate-500">
                              Volume Contratos PNCP
                            </span>
                            <strong className="text-sm font-extrabold text-slate-900">
                              {formatCurrency(dossier.pncp.valorTotalContratos)}
                            </strong>
                          </div>
                          <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                            <span className="block text-[10px] font-bold uppercase text-slate-500">
                              Sócios no QSA
                            </span>
                            <strong className="text-sm font-extrabold text-slate-900">
                              {dossier.cadastro.qsa.length}
                            </strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    {dossier.pncp.aviso && (
                      <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>{dossier.pncp.aviso}</span>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-slate-900">
                          Últimos Contratos Publicados no PNCP
                        </h3>
                        <button
                          type="button"
                          onClick={() => setSubTab("contratos")}
                          className="text-[11px] font-bold text-[#0077FF] hover:underline cursor-pointer"
                        >
                          Ver todos ({dossier.pncp.contratosCount})
                        </button>
                      </div>
                      {dossier.pncp.contratos.length === 0 ? (
                        <p className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
                          Nenhum contrato localizado no PNCP para este CNPJ nos últimos 5 anos.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {dossier.pncp.contratos.slice(0, 4).map((c) => (
                            <div
                              key={c.id}
                              className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1">
                                <strong className="block text-slate-900 truncate">
                                  {c.orgao} {c.uf ? `(${c.uf})` : ""}
                                </strong>
                                <p className="text-slate-600 line-clamp-1">{c.objeto}</p>
                              </div>
                              <div className="text-right tabular-nums shrink-0">
                                <strong className="block text-[#005FCC]">
                                  {formatCurrency(c.valorGlobal)}
                                </strong>
                                <span className="text-[11px] text-slate-500">
                                  {c.dataAssinatura || "—"}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* ABA 2: SANÇÕES E CERTIDÕES */}
                {subTab === "sancoes" && (
                  <div className="space-y-5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          Cadastros Federais de Sanções (CGU / Portal da Transparência)
                        </h3>
                        <p className="text-slate-500">{dossier.sancoes.mensagemApi}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRefreshSanctionsOnly()}
                        disabled={sanctionsLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${sanctionsLoading ? "animate-spin" : ""}`}
                        />
                        Consultar Agora
                      </button>
                    </div>

                    {/* Grade 2x2: CEIS, CNEP, CEPIM, CEAF */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {dossier.sancoes.cadastros.map((cad) => {
                        const isImpedido = cad.status === "sancao_encontrada";
                        const isClean = cad.status === "nada_consta";
                        return (
                          <div
                            key={cad.cadastro}
                            className={`p-4 rounded-xl border space-y-2 ${
                              isImpedido
                                ? "bg-rose-50/70 border-rose-200"
                                : isClean
                                  ? "bg-emerald-50/50 border-emerald-200"
                                  : "bg-slate-50 border-slate-200"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <strong className="text-slate-900">{cad.titulo}</strong>
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                                  isImpedido
                                    ? "bg-rose-100 text-rose-800"
                                    : isClean
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {isImpedido
                                  ? `${cad.totalRegistros} registro(s)`
                                  : isClean
                                    ? "Nada consta"
                                    : cad.status === "sem_credencial"
                                      ? "Sem chave CGU"
                                      : "Verificar"}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600">{cad.descricao}</p>
                            {cad.observacao && (
                              <p className="text-[11px] text-amber-800">{cad.observacao}</p>
                            )}
                            {cad.registros.length > 0 && (
                              <div className="space-y-1.5 pt-1 border-t border-rose-200">
                                {cad.registros.slice(0, 3).map((reg, idx) => (
                                  <div
                                    key={`${cad.cadastro}-reg-${idx}`}
                                    className="p-2 rounded bg-white border border-rose-200 text-[11px]"
                                  >
                                    <strong className="block text-rose-900">
                                      {reg.orgaoSancionador}
                                    </strong>
                                    <span className="text-slate-700">{reg.tipoSancao}</span>
                                    {(reg.dataInicio || reg.dataFim) && (
                                      <span className="block text-slate-500 tabular-nums">
                                        Vigência: {reg.dataInicio || "?"} até{" "}
                                        {reg.dataFim || "indeterminado"}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Lista de Certidões & Órgãos */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-200">
                      <h3 className="text-sm font-bold text-slate-900">
                        Certidões & Consultas em Órgãos de Controle
                      </h3>
                      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 overflow-hidden">
                        {dossier.sancoes.certidoes.map((cert) => {
                          const safeUrl = sanitizeHttpUrl(cert.urlEmissao);
                          return (
                            <div
                              key={cert.id}
                              className="p-3.5 bg-white flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <strong className="text-slate-900">{cert.orgao}</strong>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                      cert.status === "Nada consta"
                                        ? "bg-emerald-100 text-emerald-800"
                                        : cert.status === "Impedimento"
                                          ? "bg-rose-100 text-rose-800"
                                          : "bg-amber-100 text-amber-800"
                                    }`}
                                  >
                                    {cert.status}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-600 mt-0.5">
                                  {cert.certidao} — {cert.detalhe}
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => void handleRefreshSanctionsOnly()}
                                  disabled={sanctionsLoading}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                                >
                                  Consultar
                                </button>
                                {safeUrl && (
                                  <a
                                    href={safeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold whitespace-nowrap"
                                  >
                                    <ExternalLink className="w-3 h-3" /> Emitir certidão oficial
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* ABA 3: CONTRATOS PNCP */}
                {subTab === "contratos" && (
                  <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        Contratos Administrativos Localizados no PNCP (Últimos 5 Anos)
                      </h3>
                      {pncpLoading && (
                        <span className="inline-flex items-center gap-1 text-[#0077FF] font-bold">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Consultando PNCP...
                        </span>
                      )}
                    </div>
                    {dossier.pncp.contratos.length === 0 ? (
                      <p className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 text-center">
                        Nenhum contrato público registrado no PNCP para este CNPJ no período analisado.
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left border-collapse">
                          <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                            <tr>
                              <th className="p-3 font-bold">Contrato / Órgão</th>
                              <th className="p-3 font-bold">Objeto</th>
                              <th className="p-3 font-bold">Vigência</th>
                              <th className="p-3 font-bold text-right">Valor Global</th>
                              <th className="p-3 font-bold text-right">PNCP</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {dossier.pncp.contratos.map((c) => {
                              const safeLink = sanitizeHttpUrl(c.linkPncp);
                              return (
                                <tr key={c.id} className="hover:bg-slate-50/70">
                                  <td className="p-3 align-top">
                                    <strong className="block text-slate-900">
                                      {c.numeroContrato}
                                    </strong>
                                    <span className="text-[11px] text-slate-600">
                                      {c.orgao} {c.uf ? `(${c.uf})` : ""}
                                    </span>
                                  </td>
                                  <td className="p-3 align-top max-w-xs text-slate-700">
                                    {c.objeto}
                                  </td>
                                  <td className="p-3 align-top tabular-nums whitespace-nowrap text-slate-600">
                                    {c.vigenciaInicio || c.dataAssinatura || "—"} até{" "}
                                    {c.vigenciaFim || "—"}
                                  </td>
                                  <td className="p-3 align-top text-right font-bold text-[#005FCC] tabular-nums whitespace-nowrap">
                                    {formatCurrency(c.valorGlobal)}
                                  </td>
                                  <td className="p-3 align-top text-right whitespace-nowrap">
                                    {safeLink && (
                                      <a
                                        href={safeLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[#0077FF] font-bold hover:underline"
                                      >
                                        Abrir <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* ABA 4: ITENS GANHOS */}
                {subTab === "itens-ganhos" && (
                  <div className="space-y-3 text-xs">
                    <h3 className="text-sm font-bold text-slate-900">
                      Fornecimentos e Objetos Homologados no PNCP (5 Anos)
                    </h3>
                    {dossier.pncp.itensGanhos.length === 0 ? (
                      <p className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 text-center">
                        Nenhum item homologado retornado para este CNPJ nas janelas consultadas.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {dossier.pncp.itensGanhos.map((it) => (
                          <div
                            key={it.id}
                            className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-slate-700">
                                  Contrato {it.contratoNumero}
                                </span>
                                <span className="text-slate-500">• {it.orgao}</span>
                              </div>
                              <p className="text-slate-800 mt-1">{it.objeto}</p>
                            </div>
                            <div className="text-right tabular-nums shrink-0">
                              <strong className="block text-sm font-extrabold text-emerald-700">
                                {formatCurrency(it.valorHomologado)}
                              </strong>
                              <span className="text-[11px] text-slate-500">
                                {it.dataReferencia || "—"}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ABA 5: SESSÃO PÚBLICA */}
                {subTab === "sessao-publica" && (
                  <div className="space-y-3 text-xs">
                    <h3 className="text-sm font-bold text-slate-900">
                      Sessões Públicas & Processos Vinculados no PNCP
                    </h3>
                    {dossier.pncp.sessoesPublicas.length === 0 ? (
                      <p className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 text-center">
                        Nenhuma sessão pública associada localizada neste período.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {dossier.pncp.sessoesPublicas.map((s) => {
                          const safeLink = sanitizeHttpUrl(s.linkPncp);
                          return (
                            <div
                              key={s.id}
                              className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Gavel className="w-3.5 h-3.5 text-[#0077FF]" />
                                  <strong className="text-slate-900">{s.orgao}</strong>
                                  {s.uf && (
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                                      {s.uf}
                                    </span>
                                  )}
                                </div>
                                <p className="text-slate-600 mt-0.5">
                                  Processo: {s.processo} • {s.modalidade}
                                </p>
                              </div>
                              <div className="flex items-center gap-3 tabular-nums shrink-0">
                                <div className="text-right">
                                  <strong className="block text-[#005FCC]">
                                    {formatCurrency(s.valorHomologado)}
                                  </strong>
                                  <span className="text-[11px] text-slate-500">
                                    {s.dataSessao || "—"}
                                  </span>
                                </div>
                                {safeLink && (
                                  <a
                                    href={safeLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold"
                                  >
                                    <ExternalLink className="w-3 h-3" /> PNCP
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* ABA 6: CADASTRO (RECEITA / QSA / CNAES) */}
                {subTab === "cadastro" && (
                  <div className="space-y-5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        Dados Oficiais da Receita Federal
                      </h3>
                      <span className="text-[11px] text-slate-500">{dossier.cadastro.fonte}</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
                        <span className="text-[11px] font-bold uppercase text-slate-500">
                          Endereço & Contato
                        </span>
                        <p className="text-slate-900 font-medium">{dossier.cadastro.endereco}</p>
                        {dossier.cadastro.cep && (
                          <p className="text-slate-600 tabular-nums">CEP: {dossier.cadastro.cep}</p>
                        )}
                        {(dossier.cadastro.telefone || dossier.cadastro.email) && (
                          <p className="text-slate-600">
                            {dossier.cadastro.telefone} {dossier.cadastro.email ? `• ${dossier.cadastro.email}` : ""}
                          </p>
                        )}
                      </div>

                      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
                        <span className="text-[11px] font-bold uppercase text-slate-500">
                          Natureza Jurídica & Capital
                        </span>
                        <p className="text-slate-900 font-medium">
                          {dossier.cadastro.naturezaJuridica || "Não informada"}
                        </p>
                        <p className="text-slate-700 tabular-nums">
                          Capital Social:{" "}
                          <strong>
                            {dossier.cadastro.capitalSocial
                              ? formatCurrency(dossier.cadastro.capitalSocial)
                              : "Não informado"}
                          </strong>
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h4 className="font-bold text-slate-900">
                        Quadro de Sócios e Administradores (QSA)
                      </h4>
                      {dossier.cadastro.qsa.length === 0 ? (
                        <p className="text-slate-500">
                          Nenhum sócio retornado na consulta pública da Receita.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {dossier.cadastro.qsa.map((s, idx) => (
                            <div
                              key={`${s.nome}-${idx}`}
                              className="p-3 rounded-xl border border-slate-200 bg-white flex items-center gap-2.5"
                            >
                              <CheckCircle2 className="w-4 h-4 text-[#0077FF] shrink-0" />
                              <div className="min-w-0">
                                <strong className="block text-slate-900 truncate">{s.nome}</strong>
                                <span className="text-[11px] text-slate-500">{s.qualificacao}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <h4 className="font-bold text-slate-900">
                        CNAE Principal & Secundários ({dossier.cadastro.cnaesSecundarios.length})
                      </h4>
                      <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/50">
                        <span className="text-[10px] font-bold uppercase text-[#005FCC]">
                          Principal
                        </span>
                        <p className="text-slate-900 font-bold mt-0.5">
                          {dossier.cadastro.cnaePrincipalCodigo
                            ? `${dossier.cadastro.cnaePrincipalCodigo} — ${dossier.cadastro.cnaePrincipalDescricao}`
                            : "Não informado"}
                        </p>
                      </div>
                      {dossier.cadastro.cnaesSecundarios.length > 0 && (
                        <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-xl">
                          {dossier.cadastro.cnaesSecundarios.map((cn, idx) => (
                            <div key={`${cn.codigo}-${idx}`} className="p-2.5 bg-white text-[11px]">
                              <strong className="font-mono text-slate-800">{cn.codigo}</strong> —{" "}
                              <span className="text-slate-600">{cn.descricao}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Barra lateral direita: Pesquisar CNPJ + Meu CNPJ + Fornecedores + Consultas recentes */}
        <aside className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3"
          >
            <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Nova Análise de CNPJ
            </h2>
            <div className="space-y-2">
              <input
                type="text"
                value={cnpjInput}
                onChange={(e) => setCnpjInput(e.target.value)}
                placeholder="00.000.000/0001-00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  Analisar CNPJ
                </button>
                {myCnpjDigits.length === 14 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void runFullDossierLookup(myCnpjDigits, false)}
                    className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#005FCC] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Building2 className="w-3.5 h-3.5" /> Meu CNPJ
                  </button>
                )}
              </div>
            </div>

            {suppliers.some((s) => cleanCnpjDigits(s.cnpj || "").length === 14) && (
              <div className="pt-2 border-t border-slate-100">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Atalho: Fornecedores Cadastrados
                </label>
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) void runFullDossierLookup(e.target.value, false);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700"
                >
                  <option value="">Selecionar fornecedor para auditar...</option>
                  {suppliers
                    .filter((s) => cleanCnpjDigits(s.cnpj || "").length === 14)
                    .slice(0, 30)
                    .map((s) => (
                      <option key={s.id} value={cleanCnpjDigits(s.cnpj || "")}>
                        {s.nomeFantasia || s.razaoSocial} ({formatCnpjDisplay(s.cnpj || "")})
                      </option>
                    ))}
                </select>
              </div>
            )}
          </form>

          {/* Consultas recentes */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#0077FF]" /> Consultas recentes ({history.length})
              </h2>
              <button
                type="button"
                onClick={() => setOnlyFavoriteHistory((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                  onlyFavoriteHistory
                    ? "bg-amber-50 border-amber-300 text-amber-800"
                    : "bg-slate-50 border-slate-200 text-slate-600"
                }`}
              >
                <Star className={`w-3 h-3 ${onlyFavoriteHistory ? "fill-amber-500 text-amber-500" : ""}`} />
                Favoritos
              </button>
            </div>

            <input
              type="text"
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              placeholder="Filtrar histórico por razão ou CNPJ..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
            />

            {filteredHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Nenhuma consulta salva neste filtro ainda.
              </p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-0.5">
                {filteredHistory.map((item) => {
                  const clean = cleanCnpjDigits(item.cnpj);
                  const isActive = dossier && cleanCnpjDigits(dossier.cnpj) === clean;
                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-xl border transition ${
                        isActive
                          ? "bg-blue-50/70 border-blue-300"
                          : "bg-slate-50/60 border-slate-200 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void runFullDossierLookup(clean, false)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            <strong className="text-xs text-slate-900 truncate block">
                              {item.razaoSocial}
                            </strong>
                            {item.isMeuCnpj && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-100 text-[#005FCC] text-[10px] font-bold shrink-0">
                                Meu CNPJ
                              </span>
                            )}
                          </div>
                          <span className="block text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                            {formatCnpjDisplay(clean)} {item.uf ? `· ${item.uf}` : ""}
                          </span>
                          <span className="block text-[10px] text-slate-500 mt-1 tabular-nums">
                            {item.contratosPncp} contrato(s) PNCP ·{" "}
                            <span
                              className={
                                item.aptidaoStatus === "apta"
                                  ? "text-emerald-700 font-bold"
                                  : item.aptidaoStatus === "impedida"
                                    ? "text-rose-700 font-bold"
                                    : "text-amber-700 font-bold"
                              }
                            >
                              {item.aptidaoStatus === "apta"
                                ? "Apta"
                                : item.aptidaoStatus === "impedida"
                                  ? "Impedida"
                                  : "Verificar"}
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void toggleFavorite(clean)}
                          title={item.favorito ? "Remover dos favoritos" : "Favoritar CNPJ"}
                          className="p-1 rounded-lg hover:bg-slate-200/70 cursor-pointer shrink-0"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              item.favorito ? "fill-amber-500 text-amber-500" : "text-slate-400"
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
