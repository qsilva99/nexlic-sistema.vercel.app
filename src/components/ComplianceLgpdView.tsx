import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
} from "lucide-react";
import { getComplianceDocSemaphore } from "../data/seed";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  ActiveRole,
  AuditLog,
  CompanyProfile,
  ComplianceDoc,
  ComplianceSanctionCheckRecord,
  LgpdGovernanceConfig,
  TabId,
} from "../types";

interface ComplianceLgpdViewProps {
  activeRole: ActiveRole;
  company: CompanyProfile;
  complianceDocs: ComplianceDoc[];
  auditLogs: AuditLog[];
  sanctionsChecks: ComplianceSanctionCheckRecord[];
  lgpdConfig: LgpdGovernanceConfig;
  onSaveSanctionCheck: (check: ComplianceSanctionCheckRecord) => void;
  onSaveLgpdConfig: (config: LgpdGovernanceConfig) => void;
  onNavigateTab: (tab: TabId) => void;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function ComplianceLgpdView({
  activeRole,
  company,
  complianceDocs,
  auditLogs,
  sanctionsChecks,
  lgpdConfig,
  onSaveSanctionCheck,
  onSaveLgpdConfig,
  onNavigateTab,
  apiFetch,
  onNotifyToast,
}: ComplianceLgpdViewProps) {
  const [cnpjToCheck, setCnpjToCheck] = useState(company.cnpj || "");
  const [checkingSanctions, setCheckingSanctions] = useState(false);

  const [dpoName, setDpoName] = useState(lgpdConfig.encarregadoDpo || company.representante || "");
  const [dpoEmail, setDpoEmail] = useState(lgpdConfig.emailDpo || company.email || "");
  const [retLogs, setRetLogs] = useState(lgpdConfig.retencaoDiasLogs || 365);
  const [retProps, setRetProps] = useState(lgpdConfig.retencaoDiasPropostas || 1825);
  const [anonExport, setAnonExport] = useState(Boolean(lgpdConfig.anonimizarDadosPessoaisExport));
  const [obsPolitica, setObsPolitica] = useState(lgpdConfig.observacoesPolitica || "");

  const docsSummary = useMemo(() => {
    const expired = complianceDocs.filter(
      (d) => getComplianceDocSemaphore(d).status === "Vencido"
    ).length;
    const warning = complianceDocs.filter((d) =>
      getComplianceDocSemaphore(d).status.startsWith("Vence em")
    ).length;
    const valid = Math.max(0, complianceDocs.length - expired - warning);
    return { expired, warning, valid, total: complianceDocs.length };
  }, [complianceDocs]);

  const registryInconsistencies = useMemo(() => {
    const issues: string[] = [];
    if (!company.cnpj || company.cnpj.replace(/\D/g, "").length !== 14) {
      issues.push("CNPJ da empresa ausente ou inválido na aba Empresa & Usuários.");
    }
    if (!company.cnaePrincipal?.trim()) {
      issues.push("CNAE principal não informado (necessário para aderência automática no Radar).");
    }
    if (!company.banco?.trim() || !company.conta?.trim()) {
      issues.push("Dados bancários PJ incompletos para emissão de propostas e recebimentos.");
    }
    if (!dpoEmail.trim()) {
      issues.push("E-mail do Encarregado LGPD (DPO) ainda não definido.");
    }
    if (docsSummary.expired > 0) {
      issues.push(`${docsSummary.expired} certidão(ões) vencida(s) no Cofre de Documentos.`);
    }
    return issues;
  }, [company.banco, company.cnaePrincipal, company.cnpj, company.conta, dpoEmail, docsSummary.expired]);

  const handleCheckSanctions = async () => {
    const clean = cnpjToCheck.replace(/\D/g, "");
    if (clean.length !== 14) {
      onNotifyToast("Informe um CNPJ válido com 14 dígitos para consulta CGU CEIS/CNEP.", "error");
      return;
    }
    setCheckingSanctions(true);
    try {
      const res = await apiFetch("/api/connectors/compliance-sanctions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cnpj: clean }),
      });
      const parsed = await safeParseApiResponse<{
        status: "ok" | "needs_credentials" | "error";
        source: string;
        message: string;
        data?: {
          impedimentoEncontrado: boolean | null;
          ceisCount: number;
          cnepCount: number;
        };
        error?: string;
      }>(res);
      if (parsed.error) {
        throw new Error(parsed.error);
      }

      const record: ComplianceSanctionCheckRecord = {
        id: `sanc-${Date.now()}`,
        cnpj: cnpjToCheck,
        razaoSocial:
          clean === (company.cnpj || "").replace(/\D/g, "") ? company.razaoSocial : `CNPJ ${clean}`,
        consultadoEm: new Date().toISOString(),
        fonte: parsed.source || "Portal da Transparência CGU",
        status: parsed.status,
        impedimentoEncontrado: parsed.data?.impedimentoEncontrado ?? null,
        ceisCount: parsed.data?.ceisCount ?? 0,
        cnepCount: parsed.data?.cnepCount ?? 0,
        mensagem: parsed.message,
      };
      onSaveSanctionCheck(record);
      onNotifyToast(
        parsed.status === "ok"
          ? "Consulta oficial CGU concluída!"
          : parsed.message,
        parsed.status === "ok" ? "success" : "info"
      );
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao consultar CEIS/CNEP.",
        "error"
      );
    } finally {
      setCheckingSanctions(false);
    }
  };

  const handleExportAnonymizedAudit = () => {
    const maskEmail = (txt: string) =>
      anonExport
        ? txt.replace(/([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+)/g, "***@$2")
        : txt;
    const payload = {
      geradoEm: new Date().toISOString(),
      lgpdAnonimizado: anonExport,
      dpo: { nome: dpoName, email: dpoEmail },
      retencaoDiasLogs: retLogs,
      logs: auditLogs.slice(0, 200).map((l) => ({
        timestamp: l.timestamp,
        user: anonExport ? `User-${l.user.slice(0, 2)}***` : l.user,
        modulo: l.modulo,
        operacao: l.operacao,
        action: maskEmail(l.action),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LGPD_Compliance_NEXLIC_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotifyToast("Pacote de governança LGPD exportado!");
  };

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="bg-gradient-to-r from-[#041128] via-[#0A2048] to-[#0D2E66] text-white rounded-2xl p-6 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#00D4AA] text-xs font-extrabold uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              M12 — Compliance, Sanções Oficiais & Governança LGPD
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Integridade Cadastral, CEIS/CNEP e Proteção de Dados (Lei 13.709/2018)
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Monitore certidões, execute consultas reais de idoneidade junto à CGU, detecte
              inconsistências cadastrais e configure políticas de retenção LGPD.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab("documentos")}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              Abrir Cofre de Certidões
            </button>
            {activeRole === "admin" && (
              <button
                type="button"
                onClick={() => onNavigateTab("auditoria")}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                Ver Logs de Auditoria
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SUMMARY CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">Certidões Válidas</span>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
            {docsSummary.valid}/{docsSummary.total}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">Vencendo / Vencidas</span>
          <p className="text-2xl font-extrabold text-rose-600 mt-1 tabular-nums">
            {docsSummary.expired}{" "}
            <span className="text-xs font-semibold text-amber-700">(+{docsSummary.warning} alerta)</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Inconsistências Cadastrais
          </span>
          <p className="text-2xl font-extrabold text-amber-700 mt-1 tabular-nums">
            {registryInconsistencies.length}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Retenção Logs LGPD
          </span>
          <p className="text-2xl font-extrabold text-[#0077FF] mt-1 tabular-nums">
            {retLogs} dias
          </p>
        </div>
      </div>

      {/* SANCTIONS CHECK + INCONSISTENCIES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-[#0077FF]" />
            <h2 className="text-sm font-extrabold text-slate-900">
              Consulta Oficial CGU — CEIS & CNEP (Portal da Transparência)
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            Consulta real via API do Portal da Transparência para verificar impedimentos de licitar
            (CNPJ próprio, fornecedor ou concorrente). Exige{" "}
            <code className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px]">
              PORTAL_TRANSPARENCIA_API_KEY
            </code>{" "}
            no servidor para resposta automática; nunca simula aprovação.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={cnpjToCheck}
              onChange={(e) => setCnpjToCheck(e.target.value)}
              placeholder="00.000.000/0001-00"
              className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
            />
            <button
              type="button"
              disabled={checkingSanctions}
              onClick={() => void handleCheckSanctions()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {checkingSanctions ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4 text-[#00D4AA]" />}
              {checkingSanctions ? "Consultando CGU..." : "Consultar CEIS/CNEP"}
            </button>
          </div>

          {sanctionsChecks.length > 0 && (
            <div className="space-y-2 max-h-56 overflow-y-auto pt-1">
              {sanctionsChecks.slice(0, 8).map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-xl border text-xs ${
                    sc.status === "ok" && !sc.impedimentoEncontrado
                      ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                      : sc.status === "needs_credentials"
                        ? "bg-amber-50 border-amber-200 text-amber-950"
                        : "bg-rose-50 border-rose-200 text-rose-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span>
                      {sc.cnpj} • {sc.fonte}
                    </span>
                    <span className="text-[11px]">
                      {sc.status === "ok"
                        ? sc.impedimentoEncontrado
                          ? `CEIS: ${sc.ceisCount} | CNEP: ${sc.cnepCount}`
                          : "Nada Consta"
                        : sc.status === "needs_credentials"
                          ? "Credencial Pendente"
                          : "Erro"}
                    </span>
                  </div>
                  <p className="text-[11px] mt-1">{sc.mensagem}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* INCONSISTENCIES */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#0077FF]" />
            <h2 className="text-sm font-extrabold text-slate-900">
              Verificação de Inconsistências Cadastrais
            </h2>
          </div>
          {registryInconsistencies.length === 0 ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              Cadastro empresarial, dados bancários, DPO e certidões sem inconsistências.
            </div>
          ) : (
            <ul className="space-y-2 text-xs">
              {registryInconsistencies.map((issue, idx) => (
                <li
                  key={idx}
                  className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{issue}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* LGPD GOVERNANCE */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#0077FF]" />
            <h2 className="text-sm font-extrabold text-slate-900">
              Centro de Governança LGPD (Política de Retenção & Encarregado)
            </h2>
          </div>
          <button
            type="button"
            onClick={handleExportAnonymizedAudit}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Pacote LGPD (JSON)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Encarregado de Dados (DPO)
            </label>
            <input
              type="text"
              value={dpoName}
              onChange={(e) => setDpoName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">E-mail DPO</label>
            <input
              type="email"
              value={dpoEmail}
              onChange={(e) => setDpoEmail(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Retenção Logs (dias)
            </label>
            <input
              type="number"
              min={90}
              max={3650}
              value={retLogs}
              onChange={(e) => setRetLogs(Number(e.target.value) || 365)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Retenção Propostas (dias)
            </label>
            <input
              type="number"
              min={180}
              max={3650}
              value={retProps}
              onChange={(e) => setRetProps(Number(e.target.value) || 1825)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={anonExport}
              onChange={(e) => setAnonExport(e.target.checked)}
              className="rounded border-slate-300 text-[#0077FF]"
            />
            Anonimizar identificadores pessoais (e-mail/CPF) nas exportações LGPD
          </label>
          <button
            type="button"
            onClick={() =>
              onSaveLgpdConfig({
                encarregadoDpo: dpoName,
                emailDpo: dpoEmail,
                retencaoDiasLogs: retLogs,
                retencaoDiasPropostas: retProps,
                anonimizarDadosPessoaisExport: anonExport,
                ultimoChecklistEm: new Date().toISOString(),
                observacoesPolitica: obsPolitica,
              })
            }
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            Salvar Política LGPD
          </button>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">
            Diretrizes / Observações de Privacidade
          </label>
          <textarea
            rows={2}
            value={obsPolitica}
            onChange={(e) => setObsPolitica(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            placeholder="Descreva base legal de tratamento (execução contratual / obrigação legal Lei 14.133/2021)..."
          />
        </div>
      </div>
    </div>
  );
}
