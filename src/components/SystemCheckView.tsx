import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Database,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { formatLocalDateTimeBR } from "../lib/dates";
import {
  buildSanitizedSystemReportText,
  runFullSystemCheck,
  triggerRobotRunNow,
  type DiagnosticApiFetchInit,
  type ProbeStatus,
  type SystemCheckReport,
} from "../services/systemCheckService";
import type { ActiveRole } from "../types";

interface SystemCheckViewProps {
  activeRole: ActiveRole;
  activeEmpresaId?: string;
  apiFetch: (input: string, init?: DiagnosticApiFetchInit) => Promise<Response>;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

const STATUS_BADGE: Record<ProbeStatus, { label: string; badgeClass: string; cardClass: string }> = {
  ok: {
    label: "OK",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-200",
    cardClass: "border-slate-200 bg-white",
  },
  warn: {
    label: "Atenção",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
    cardClass: "border-amber-200 bg-amber-50/30",
  },
  fail: {
    label: "Falha",
    badgeClass: "bg-rose-100 text-rose-900 border-rose-300",
    cardClass: "border-rose-200 bg-rose-50/30",
  },
};

export function SystemCheckView({
  activeRole,
  activeEmpresaId,
  apiFetch,
  onNotifyToast,
}: SystemCheckViewProps) {
  const [loading, setLoading] = useState(false);
  const [runningRobotNow, setRunningRobotNow] = useState(false);
  const [robotRunResult, setRobotRunResult] = useState<string | null>(null);
  const [report, setReport] = useState<SystemCheckReport | null>(null);
  const [copied, setCopied] = useState(false);
  const [tableFilter, setTableFilter] = useState<"all" | "issues">("all");

  const handleRun = async () => {
    if (activeRole !== "admin") return;
    setLoading(true);
    try {
      const result = await runFullSystemCheck({ apiFetch, activeEmpresaId });
      setReport(result);
    } catch (err) {
      onNotifyToast?.(
        err instanceof Error ? err.message : "Erro ao executar verificação do sistema.",
        "error"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeRole === "admin" && !report && !loading) {
      void handleRun();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRole]);

  const handleCopyReport = async () => {
    if (!report) return;
    const text = buildSanitizedSystemReportText(report);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      onNotifyToast?.("Relatório de diagnóstico copiado (sem segredos).", "success");
    } catch {
      onNotifyToast?.("Não foi possível acessar a área de transferência.", "error");
    }
  };

  const handleRunRobotNow = async () => {
    if (activeRole !== "admin" || runningRobotNow) return;
    setRunningRobotNow(true);
    setRobotRunResult(null);
    try {
      const res = await triggerRobotRunNow(apiFetch);
      if (!res.ok) {
        const msg = res.error || "Falha ao executar robô manualmente.";
        setRobotRunResult(`Erro: ${msg}`);
        onNotifyToast?.(msg, "error");
        return;
      }
      const summary = `Robô executado: ${res.checked ?? 0} verificado(s), ${
        res.changed ?? 0
      } alterado(s), ${res.failed ?? 0} falha(s).`;
      setRobotRunResult(summary);
      onNotifyToast?.(summary, "success");
      const refreshed = await runFullSystemCheck({ apiFetch, activeEmpresaId });
      setReport(refreshed);
    } finally {
      setRunningRobotNow(false);
    }
  };

  if (activeRole !== "admin") {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 max-w-xl mx-auto text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-extrabold text-slate-900">
          Acesso restrito ao Administrador
        </h2>
        <p className="text-xs text-slate-600">
          A tela de Verificação do Sistema exibe o status técnico das tabelas, RLS, cron e integrações e é exclusiva para administradores.
        </p>
      </div>
    );
  }

  const visibleTables = (report?.rpcStatus?.tables || []).filter((t) => {
    if (tableFilter === "issues") {
      return !t.exists || !t.rls_enabled || t.policy_count === 0;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* CABEÇALHO */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#0077FF]" />
            Verificação do Sistema (Diagnóstico em Tempo Real)
          </h2>
          <p className="text-xs text-slate-500">
            Testa sessão Supabase, servidor Express, IA Gemini, PNCP, BrasilAPI, Storage (envio e remoção real), tabelas/RLS, Vault (somente nomes) e Robô. Nenhum segredo é exibido ou copiado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {report && (
            <button
              type="button"
              onClick={handleCopyReport}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? (
                <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-600" />
              )}
              {copied ? "Relatório copiado!" : "Copiar relatório"}
            </button>
          )}
          <button
            type="button"
            disabled={runningRobotNow}
            onClick={handleRunRobotNow}
            className="px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 text-[#005FCC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {runningRobotNow ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Bot className="w-3.5 h-3.5" />
            )}
            {runningRobotNow ? "Executando robô..." : "Testar Robô Agora"}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleRun}
            className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            {loading ? "Verificando integrações..." : "Executar verificação completa"}
          </button>
        </div>
      </div>

      {loading && !report && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 flex flex-col items-center justify-center gap-3 text-xs text-slate-600">
          <Loader2 className="w-7 h-7 animate-spin text-[#0077FF]" />
          <p className="font-semibold">
            Executando testes reais (Supabase, Storage, IA Gemini, PNCP e BrasilAPI)...
          </p>
        </div>
      )}

      {report && (
        <>
          {/* KPIs DE RESUMO */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div
              className={`rounded-2xl border p-4 ${
                report.overallStatus === "ok"
                  ? "bg-emerald-50 border-emerald-200"
                  : report.overallStatus === "warn"
                    ? "bg-amber-50 border-amber-200"
                    : "bg-rose-50 border-rose-200"
              }`}
            >
              <span className="text-[10px] font-bold uppercase text-slate-600">Status Geral</span>
              <p className="text-lg font-extrabold text-slate-900 mt-1">
                {report.overallStatus === "ok"
                  ? "Sistema Saudável"
                  : report.overallStatus === "warn"
                    ? "Atenção Pendente"
                    : "Ação Necessária"}
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                {formatLocalDateTimeBR(report.checkedAt)}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <span className="text-[10px] font-bold uppercase text-slate-500">Semáforo</span>
              <p className="text-sm font-extrabold mt-1 tabular-nums flex items-center gap-2">
                <span className="text-emerald-700">{report.summary.okCount} OK</span>
                <span className="text-amber-700">{report.summary.warnCount} Atenção</span>
                <span className="text-rose-700">{report.summary.failCount} Falha</span>
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                Tabelas no Banco
              </span>
              <p className="text-lg font-extrabold text-slate-900 mt-1 tabular-nums">
                {report.summary.tablesPresent}/{report.summary.tablesExpected}
              </p>
              <p className="text-[11px] text-slate-500">
                RLS ativo em {report.summary.tablesWithRls}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                Agendamento Robô
              </span>
              <p className="text-sm font-extrabold text-slate-900 mt-1">
                {report.rpcStatus?.cron_job.exists
                  ? report.rpcStatus.cron_job.active
                    ? `Ativo (${report.rpcStatus.cron_job.schedule || "*/30 * * * *"})`
                    : "Inativo"
                  : "Não agendado"}
              </p>
              <p className="text-[11px] text-slate-500">
                {report.rpcStatus?.robot.active_monitors_count ?? 0} processo(s) monitorado(s)
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                Segredos Vault
              </span>
              <p className="text-sm font-extrabold text-slate-900 mt-1 tabular-nums">
                {report.rpcStatus
                  ? `${report.rpcStatus.vault.present_names.length}/${report.rpcStatus.vault.expected_names.length} encontrados`
                  : "Indisponível"}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {report.rpcStatus?.vault.present_names.length
                  ? report.rpcStatus.vault.present_names.join(", ")
                  : "Apenas nomes são lidos"}
              </p>
            </div>
          </div>

          {/* CHECKLIST DE SERVIÇOS E TESTES AO VIVO */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report.probes.map((probe) => {
              const style = STATUS_BADGE[probe.status];
              return (
                <div
                  key={probe.id}
                  className={`rounded-2xl border p-4 space-y-2 shadow-2xs ${style.cardClass}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      {probe.status === "ok" ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : probe.status === "warn" ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      {probe.title}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${style.badgeClass}`}
                    >
                      {style.label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{probe.detail}</p>
                  {probe.howToFix && (
                    <div className="p-2.5 rounded-xl bg-white/90 border border-slate-200 text-[11px] text-slate-700">
                      <strong className="text-slate-900">Como corrigir:</strong> {probe.howToFix}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* DETALHES DE VAULT, CRON, ROBÔ E STORAGE */}
          {report.rpcStatus && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <h3 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-[#0077FF]" />
                  Vault (Nomes Cadastrados)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Valores nunca são lidos ou exibidos por esta tela.
                </p>
                <div className="space-y-1.5 pt-1">
                  {report.rpcStatus.vault.expected_names.map((name) => {
                    const present = report.rpcStatus!.vault.present_names.includes(name);
                    return (
                      <div
                        key={name}
                        className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200"
                      >
                        <code className="text-[11px] font-bold text-slate-800">{name}</code>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                            present
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-rose-100 text-rose-900"
                          }`}
                        >
                          {present ? "Presente" : "Ausente"}
                        </span>
                      </div>
                    );
                  })}
                  {report.rpcStatus.vault.error && (
                    <p className="text-[11px] text-rose-700 font-semibold pt-1">
                      Erro Vault: {report.rpcStatus.vault.error}
                    </p>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <h3 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Bot className="w-4 h-4 text-[#0077FF]" />
                  Robô &amp; pg_cron
                </h3>
                <div className="space-y-1 text-[11px] text-slate-700">
                  <p>
                    <strong>Extensões:</strong> pg_cron (
                    {report.rpcStatus.cron_job.extension_pg_cron ? "ON" : "OFF"}) · pg_net (
                    {report.rpcStatus.cron_job.extension_pg_net ? "ON" : "OFF"})
                  </p>
                  {report.rpcStatus.cron_job.error && (
                    <p className="text-rose-700 font-semibold">
                      Erro pg_cron: {report.rpcStatus.cron_job.error}
                    </p>
                  )}
                  <p>
                    <strong>Última execução pg_cron:</strong>{" "}
                    {report.rpcStatus.cron_job.last_run_at
                      ? `${formatLocalDateTimeBR(report.rpcStatus.cron_job.last_run_at)} (${
                          report.rpcStatus.cron_job.last_run_status || "-"
                        })`
                      : "Ainda não executada"}
                  </p>
                  <p>
                    <strong>Último job do Robô:</strong>{" "}
                    {report.rpcStatus.robot.last_job
                      ? `${report.rpcStatus.robot.last_job.status} em ${formatLocalDateTimeBR(
                          report.rpcStatus.robot.last_job.finalizado_em ||
                            report.rpcStatus.robot.last_job.iniciado_em
                        )}`
                      : "Nenhum job registrado"}
                  </p>
                  {report.rpcStatus.robot.last_job && (
                    <p className="tabular-nums">
                      <strong>Métricas do job:</strong>{" "}
                      verificados={report.rpcStatus.robot.last_job.resultado?.checked ?? 0} · alterados=
                      {report.rpcStatus.robot.last_job.resultado?.changed ?? 0} · falhas=
                      {report.rpcStatus.robot.last_job.resultado?.failed ?? 0}
                      {typeof report.rpcStatus.robot.last_job.duracao_ms === "number"
                        ? ` · duração=${report.rpcStatus.robot.last_job.duracao_ms}ms`
                        : ""}
                    </p>
                  )}
                  {robotRunResult && (
                    <p className="text-[#005FCC] font-semibold">{robotRunResult}</p>
                  )}
                  {report.rpcStatus.robot.last_job?.erro_detalhe && (
                    <p className="text-rose-700 font-semibold">
                      Erro recente: {report.rpcStatus.robot.last_job.erro_detalhe}
                    </p>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <h3 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-[#0077FF]" />
                  Bucket Storage ({report.rpcStatus.storage.bucket})
                </h3>
                <div className="space-y-1 text-[11px] text-slate-700">
                  <p>
                    <strong>Bucket existe:</strong>{" "}
                    {report.rpcStatus.storage.exists ? "Sim" : "Não encontrado"}
                  </p>
                  <p>
                    <strong>Visibilidade:</strong>{" "}
                    {report.rpcStatus.storage.public
                      ? "Público (recomendado tornar privado)"
                      : "Privado (correto)"}
                  </p>
                  <p>
                    <strong>Teste real:</strong> envio de arquivo temporário e exclusão imediata verificados acima.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* MATRIZ DE TABELAS E RLS */}
          {report.rpcStatus && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-[#0077FF]" />
                  Tabelas, RLS e Políticas no Supabase ({report.rpcStatus.tables.length})
                </h3>
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setTableFilter("all")}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                      tableFilter === "all"
                        ? "bg-[#041128] text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    Todas ({report.rpcStatus.tables.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableFilter("issues")}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                      tableFilter === "issues"
                        ? "bg-rose-600 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    Com pendência (
                    {
                      report.rpcStatus.tables.filter(
                        (t) => !t.exists || !t.rls_enabled || t.policy_count === 0
                      ).length
                    }
                    )
                  </button>
                </div>
              </div>

              {visibleTables.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-700 font-semibold flex items-center justify-center gap-2">
                  <ShieldAlert className="w-4 h-4" />
                  Todas as tabelas existem, estão com RLS ativo e possuem políticas configuradas.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="p-3 font-bold">Tabela</th>
                        <th className="p-3 font-bold">Existe</th>
                        <th className="p-3 font-bold">RLS</th>
                        <th className="p-3 font-bold">Políticas</th>
                        <th className="p-3 font-bold text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {visibleTables.map((t) => {
                        const rowOk = t.exists && t.rls_enabled && t.policy_count > 0;
                        const rowStatus: ProbeStatus = !t.exists || !t.rls_enabled ? "fail" : rowOk ? "ok" : "warn";
                        return (
                          <tr key={t.name} className="hover:bg-slate-50">
                            <td className="p-3 font-mono font-bold text-slate-900">
                              public.{t.name}
                            </td>
                            <td className="p-3">
                              <span
                                className={
                                  t.exists ? "text-emerald-700 font-bold" : "text-rose-700 font-bold"
                                }
                              >
                                {t.exists ? "Sim" : "Ausente"}
                              </span>
                            </td>
                            <td className="p-3">
                              <span
                                className={
                                  t.rls_enabled
                                    ? "text-emerald-700 font-bold"
                                    : "text-rose-700 font-bold"
                                }
                              >
                                {t.rls_enabled ? "Ativo" : "Inativo"}
                              </span>
                            </td>
                            <td className="p-3 tabular-nums text-slate-700 font-semibold">
                              {t.policy_count} política(s)
                            </td>
                            <td className="p-3 text-right">
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${STATUS_BADGE[rowStatus].badgeClass}`}
                              >
                                {STATUS_BADGE[rowStatus].label}
                              </span>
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
        </>
      )}
    </div>
  );
}
