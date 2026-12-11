import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
  Workflow,
  Zap,
} from "lucide-react";
import {
  AUTOMATION_STAGE_LABELS,
  HUMAN_AUTHORIZATION_REQUIRED_ACTIONS,
  PLAYBOOK_TRIGGER_LABELS,
  runIntegrationScenarioSuite,
  type IntegrationScenarioCheckResult,
} from "../lib/automationEngine";
import {
  ROBOT_READ_ONLY_GUARD,
  compareRobotSnapshots,
  computeRobotSnapshotHash,
} from "../lib/robotMonitor";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  ActiveRole,
  AutomationRule,
  AutomationStageKey,
  AutomationWorkflowExecution,
  CoreApproval,
  CoreEvent,
  CoreJob,
  CoreNotification,
  NotificationChannelPrefs,
  PlaybookChecklistItem,
  PlaybookExecutionRecord,
  PlaybookTemplate,
  PlaybookTriggerKey,
  RbacUser,
  RobotMonitoredStage,
  RobotMonitoredTender,
  RobotSnapshot,
  Tender,
} from "../types";

interface RobotAutomationViewProps {
  activeRole: ActiveRole;
  authUser: RbacUser;
  tenders: Tender[];
  monitors: RobotMonitoredTender[];
  events: CoreEvent[];
  jobs: CoreJob[];
  rules: AutomationRule[];
  executions: AutomationWorkflowExecution[];
  approvals: CoreApproval[];
  prefs: NotificationChannelPrefs;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onSyncMonitorList: () => void;
  onUpdateMonitor: (monitor: RobotMonitoredTender) => void;
  onAddManualMonitor: (monitor: RobotMonitoredTender) => void;
  onRecordRobotDetection: (params: {
    monitor: RobotMonitoredTender;
    event?: CoreEvent;
    notification?: CoreNotification;
    job: CoreJob;
  }) => void;
  onRetryJob: (job: CoreJob) => void;
  onToggleMuteTender: (licitacaoIdOrMonitorId: string) => void;
  onUpdateRule: (rule: AutomationRule) => void;
  onRunAutomationStage: (stage: AutomationStageKey, tenderId?: string) => void;
  onTestHumanGate: (action: (typeof HUMAN_AUTHORIZATION_REQUIRED_ACTIONS)[number], tenderId?: string) => void;
  playbookTemplates?: PlaybookTemplate[];
  playbookExecutions?: PlaybookExecutionRecord[];
  onSavePlaybookTemplate?: (tpl: PlaybookTemplate) => void;
  onRunPlaybook?: (trigger: PlaybookTriggerKey, entityLabel: string, tenderId?: string) => void;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

type RobotSubTab = "robo" | "automacoes" | "playbooks" | "relatorio";

const MONITOR_STAGES: RobotMonitoredStage[] = [
  "Favorita",
  "Em Análise",
  "Aprovada para Participar",
  "Proposta Enviada",
  "Em Disputa",
  "Aguardando Resultado",
  "Homologada",
  "Contrato / Ata Vinculada",
];

export function RobotAutomationView({
  activeRole,
  authUser,
  tenders,
  monitors,
  events,
  jobs,
  rules,
  executions,
  approvals,
  prefs,
  getAuthHeaders,
  onSyncMonitorList,
  onUpdateMonitor,
  onAddManualMonitor,
  onRecordRobotDetection,
  onRetryJob,
  onToggleMuteTender,
  onUpdateRule,
  onRunAutomationStage,
  onTestHumanGate,
  playbookTemplates = [],
  playbookExecutions = [],
  onSavePlaybookTemplate,
  onRunPlaybook,
  onNotify,
}: RobotAutomationViewProps) {
  const [subTab, setSubTab] = useState<RobotSubTab>("robo");
  const [selectedPlaybookTrigger, setSelectedPlaybookTrigger] =
    useState<PlaybookTriggerKey>("licitacao_ganha");
  const [manualPlaybookLabel, setManualPlaybookLabel] = useState("");
  const [editingPlaybookId, setEditingPlaybookId] = useState<string | null>(null);
  const [newPbItemTitle, setNewPbItemTitle] = useState("");
  const [newPbItemOwner, setNewPbItemOwner] = useState("Analista Técnico / Licitações");
  const [newPbItemDays, setNewPbItemDays] = useState(2);
  const [newPbItemPriority, setNewPbItemPriority] = useState<"baixa" | "media" | "alta" | "critica">("alta");
  const [newPbItemCategory, setNewPbItemCategory] = useState("Operações");
  const [stageFilter, setStageFilter] = useState<string>("TODOS");
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [batchScanning, setBatchScanning] = useState(false);

  // Manual monitor addition
  const [showAddManual, setShowAddManual] = useState(false);
  const [manPregao, setManPregao] = useState("");
  const [manOrgao, setManOrgao] = useState("");
  const [manPortal, setManPortal] = useState("Portal Municipal / BLL / Licitanet");
  const [manUrl, setManUrl] = useState("");
  const [manPncp, setManPncp] = useState("");
  const [manStage, setManStage] = useState<RobotMonitoredStage>("Em Análise");

  // Manual snapshot update modal
  const [snapshotTarget, setSnapshotTarget] = useState<RobotMonitoredTender | null>(null);
  const [snapSituacao, setSnapSituacao] = useState("");
  const [snapDataSessao, setSnapDataSessao] = useState("");
  const [snapResultado, setSnapResultado] = useState("");
  const [snapAtaContrato, setSnapAtaContrato] = useState("");
  const [snapObs, setSnapObs] = useState("");

  // Automation launcher
  const [selectedTenderId, setSelectedTenderId] = useState<string>(tenders[0]?.id || "");
  const [selectedStage, setSelectedStage] = useState<AutomationStageKey>("selecao_oportunidade");
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);

  // Integration suite verification
  const [scenarioResults, setScenarioResults] = useState<IntegrationScenarioCheckResult[] | null>(
    null
  );

  const visibleMonitors = useMemo(
    () =>
      monitors.filter(
        (m) => stageFilter === "TODOS" || m.estagioMonitorado === stageFilter
      ),
    [monitors, stageFilter]
  );

  const robotEvents = useMemo(
    () => events.filter((e) => e.origem === "robo"),
    [events]
  );

  const criticalAlertsCount = useMemo(
    () => robotEvents.filter((e) => e.gravidade === "CRITICO").length,
    [robotEvents]
  );

  const failedJobsCount = useMemo(
    () => jobs.filter((j) => j.status === "falhou").length,
    [jobs]
  );

  const totalTimeSavedMin = useMemo(
    () => executions.reduce((acc, ex) => acc + Number(ex.tempoEconomizadoMin || 0), 0),
    [executions]
  );

  const checkSinglePncpTarget = async (monitor: RobotMonitoredTender) => {
    if (!monitor.numeroControlePncp && monitor.modoColeta !== "api_pncp") {
      onNotify(
        "Alvo configurado para acompanhamento manual; clique em 'Atualizar Snapshot Manual'.",
        "info"
      );
      return;
    }

    setScanningId(monitor.id);
    const startedMs = Date.now();
    const nowIso = new Date().toISOString();

    try {
      const headers = await getAuthHeaders();
      const resp = await fetch("/api/robot/check-target", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...headers,
        },
        body: JSON.stringify({
          numeroControle: monitor.numeroControlePncp || monitor.urlManual || "",
        }),
      });
      const payload = await safeParseApiResponse<{
        ok: boolean;
        snapshot: RobotSnapshot;
        numeroControlePNCP?: string;
      }>(resp, { requiredFields: ["snapshot"] });

      const compared = compareRobotSnapshots({
        monitor,
        prevSnapshot: monitor.snapshotAtual,
        prevHash: monitor.ultimoHash,
        nextSnapshot: payload.snapshot,
        prefs,
        targetUserId: authUser.id,
        targetUserName: authUser.nome,
        targetRole: activeRole,
      });

      const updatedMonitor: RobotMonitoredTender = {
        ...monitor,
        numeroControlePncp: payload.numeroControlePNCP || monitor.numeroControlePncp,
        ultimoHash: compared.nextHash,
        snapshotAtual: payload.snapshot,
        ultimaExecucao: nowIso,
        proximaExecucao: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        ultimoErro: undefined,
      };

      const job: CoreJob = {
        id: `job-rob-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        tipoJob: "robo_acompanhamento",
        chaveIdempotencia: `rob:${monitor.id}:${nowIso.slice(0, 16)}`,
        licitacaoId: monitor.licitacaoId,
        status: "concluido",
        tentativas: 1,
        maxTentativas: 3,
        agendadoPara: nowIso,
        iniciadoEm: nowIso,
        finalizadoEm: new Date().toISOString(),
        duracaoMs: Date.now() - startedMs,
        resultado: { changed: compared.changed, hash: compared.nextHash },
        criadoPor: authUser.nome,
        criadoEm: nowIso,
      };

      onRecordRobotDetection({
        monitor: updatedMonitor,
        event: compared.event,
        notification: compared.notification,
        job,
      });

      onNotify(
        compared.changed
          ? `Mudança detectada em ${monitor.numeroPregao} (${compared.classification?.gravidade})!`
          : `Nenhuma alteração em ${monitor.numeroPregao} (hash idêntico, sem alerta falso).`,
        compared.changed ? "info" : "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao verificar PNCP";
      const updatedMonitor: RobotMonitoredTender = {
        ...monitor,
        ultimaExecucao: nowIso,
        ultimoErro: msg,
      };
      const job: CoreJob = {
        id: `job-rob-err-${Date.now()}`,
        tipoJob: "robo_acompanhamento",
        chaveIdempotencia: `rob-err:${monitor.id}:${nowIso}`,
        licitacaoId: monitor.licitacaoId,
        status: "falhou",
        tentativas: 1,
        maxTentativas: 3,
        agendadoPara: nowIso,
        iniciadoEm: nowIso,
        finalizadoEm: new Date().toISOString(),
        duracaoMs: Date.now() - startedMs,
        erroDetalhe: msg,
        criadoPor: authUser.nome,
        criadoEm: nowIso,
      };
      onRecordRobotDetection({ monitor: updatedMonitor, job });
      onNotify(msg, "error");
    } finally {
      setScanningId(null);
    }
  };

  const handleBatchScanNow = async () => {
    const targets = monitors.filter(
      (m) => m.ativo && m.modoColeta === "api_pncp" && Boolean(m.numeroControlePncp)
    );
    if (targets.length === 0) {
      onNotify(
        "Nenhum alvo com Número de Controle PNCP ativo para varredura automática. Use acompanhamento manual ou importe do Radar.",
        "info"
      );
      return;
    }
    setBatchScanning(true);
    try {
      for (const target of targets.slice(0, 10)) {
        await checkSinglePncpTarget(target);
      }
    } finally {
      setBatchScanning(false);
    }
  };

  const handleCreateManualMonitor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manPregao.trim() || !manOrgao.trim()) {
      onNotify("Informe número do pregão/edital e órgão.", "error");
      return;
    }
    const nowIso = new Date().toISOString();
    const initialSnap: RobotSnapshot = {
      situacaoNome: "Em acompanhamento manual",
      situacaoEdital: manStage,
      arquivosCount: 0,
      objetoResumo: manPortal,
      verificadoEm: nowIso,
    };
    const isPncp = Boolean(manPncp.trim());
    onAddManualMonitor({
      id: `rob-man-${Date.now()}`,
      numeroControlePncp: manPncp.trim() || undefined,
      numeroPregao: manPregao.trim(),
      orgao: manOrgao.trim(),
      portal: manPortal.trim() || "Portal Externo",
      estagioMonitorado: manStage,
      modoColeta: isPncp ? "api_pncp" : "manual_link_doc",
      urlManual: manUrl.trim() || undefined,
      ultimoHash: computeRobotSnapshotHash(initialSnap),
      snapshotAtual: initialSnap,
      ativo: true,
      ultimaExecucao: nowIso,
    });
    setManPregao("");
    setManOrgao("");
    setManUrl("");
    setManPncp("");
    setShowAddManual(false);
  };

  const handleApplyManualSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshotTarget) return;
    const nowIso = new Date().toISOString();
    const nextSnapshot: RobotSnapshot = {
      ...(snapshotTarget.snapshotAtual || {
        situacaoNome: "Em acompanhamento",
        situacaoEdital: snapshotTarget.estagioMonitorado,
      }),
      situacaoNome: snapSituacao.trim() || snapshotTarget.snapshotAtual?.situacaoNome || "Atualizado",
      dataSessao: snapDataSessao.trim(),
      resultadoHomologado: snapResultado.trim(),
      ataOuContratoRef: snapAtaContrato.trim(),
      observacaoManual: snapObs.trim(),
      verificadoEm: nowIso,
    };

    const compared = compareRobotSnapshots({
      monitor: snapshotTarget,
      prevSnapshot: snapshotTarget.snapshotAtual,
      prevHash: snapshotTarget.ultimoHash,
      nextSnapshot,
      prefs,
      targetUserId: authUser.id,
      targetUserName: authUser.nome,
      targetRole: activeRole,
    });

    const updatedMonitor: RobotMonitoredTender = {
      ...snapshotTarget,
      ultimoHash: compared.nextHash,
      snapshotAtual: nextSnapshot,
      ultimaExecucao: nowIso,
    };

    const job: CoreJob = {
      id: `job-man-${Date.now()}`,
      tipoJob: "robo_acompanhamento",
      chaveIdempotencia: `man:${snapshotTarget.id}:${nowIso}`,
      licitacaoId: snapshotTarget.licitacaoId,
      status: "concluido",
      tentativas: 1,
      maxTentativas: 3,
      agendadoPara: nowIso,
      iniciadoEm: nowIso,
      finalizadoEm: nowIso,
      duracaoMs: 1,
      resultado: { changed: compared.changed, modo: "manual_link_doc" },
      criadoPor: authUser.nome,
      criadoEm: nowIso,
    };

    onRecordRobotDetection({
      monitor: updatedMonitor,
      event: compared.event,
      notification: compared.notification,
      job,
    });

    onNotify(
      compared.changed
        ? `Alteração comparada e registrada (${compared.classification?.gravidade})!`
        : "Snapshot idêntico ao anterior: nenhum alerta falso gerado.",
      compared.changed ? "info" : "success"
    );
    setSnapshotTarget(null);
  };

  return (
    <div className="space-y-6">
      {/* HEADER + SUB-TABS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Bot className="w-5 h-5 text-[#0077FF]" />
            Robô de Acompanhamento & Automação Empresarial NEXLIC
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Arquitetura orientada a eventos/jobs com agendamento nativo via Supabase{" "}
            <span className="font-mono">pg_cron + Edge Function</span> e trava estrita de autorização humana.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab("robo")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === "robo"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Bot className="w-4 h-4" /> Robô de Acompanhamento
          </button>
          <button
            type="button"
            onClick={() => setSubTab("automacoes")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === "automacoes"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Workflow className="w-4 h-4" /> Motor de Automações
          </button>
          <button
            type="button"
            onClick={() => setSubTab("playbooks")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === "playbooks"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Zap className="w-4 h-4" /> Playbooks ({playbookTemplates.filter((p) => p.ativo).length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("relatorio")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === "relatorio"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            <FileText className="w-4 h-4" /> Relatório de Integração
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 1: ROBÔ DE ACOMPANHAMENTO                                   */}
      {/* =================================================================== */}
      {subTab === "robo" && (
        <div className="space-y-5">
          {/* READ-ONLY GOVERNANCE BANNER */}
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-950 space-y-1">
              <p className="font-extrabold">
                Modo Somente Leitura Ativo ({ROBOT_READ_ONLY_GUARD ? "PROTEGIDO" : "OFF"}) — Sem
                Cron no Navegador/AI Studio
              </p>
              <p>
                O Robô NEXLIC monitora fontes oficiais (PNCP e acompanhamento manual por
                link/documento) e <strong>NUNCA</strong> envia propostas, dá lances, aceita
                convocações, assina contratos, envia recursos ou realiza pagamentos. Agendamento em
                produção é executado exclusivamente via{" "}
                <span className="font-mono">pg_cron + nexlic-robot-runner</span> no Supabase.
              </p>
            </div>
          </div>

          {/* KPI CARDS */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Monitoradas</p>
              <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
                {monitors.filter((m) => m.ativo).length}
                <span className="text-xs font-medium text-slate-400 ml-1">/ {monitors.length}</span>
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Mudanças Detectadas</p>
              <p className="text-2xl font-extrabold text-[#0062D6] tabular-nums mt-1">
                {robotEvents.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Alertas Críticos</p>
              <p className="text-2xl font-extrabold text-rose-600 tabular-nums mt-1">
                {criticalAlertsCount}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Falhas em Jobs</p>
              <p className="text-2xl font-extrabold text-amber-600 tabular-nums mt-1">
                {failedJobsCount}
              </p>
            </div>
          </div>

          {/* TOOLBAR */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
              >
                <option value="TODOS">Todos os 8 estágios</option>
                {MONITOR_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={onSyncMonitorList}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sincronizar Licitações & Favoritas
              </button>
              <button
                type="button"
                onClick={() => setShowAddManual((v) => !v)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Monitoramento Manual (Link/Doc)
              </button>
            </div>

            <button
              type="button"
              disabled={batchScanning}
              onClick={() => void handleBatchScanNow()}
              className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {batchScanning ? "Verificando PNCP..." : "Executar Varredura PNCP Agora"}
            </button>
          </div>

          {showAddManual && (
            <form
              onSubmit={handleCreateManualMonitor}
              className="bg-white rounded-2xl border border-blue-200 p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
            >
              <input
                type="text"
                required
                value={manPregao}
                onChange={(e) => setManPregao(e.target.value)}
                placeholder="Nº Pregão / Edital"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="text"
                required
                value={manOrgao}
                onChange={(e) => setManOrgao(e.target.value)}
                placeholder="Órgão Licitante"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <select
                value={manStage}
                onChange={(e) => setManStage(e.target.value as RobotMonitoredStage)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                {MONITOR_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={manPortal}
                onChange={(e) => setManPortal(e.target.value)}
                placeholder="Portal / Fonte"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="text"
                value={manPncp}
                onChange={(e) => setManPncp(e.target.value)}
                placeholder="Controle PNCP opcional (ex: 00000000000191-1-000123/2026)"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="url"
                value={manUrl}
                onChange={(e) => setManUrl(e.target.value)}
                placeholder="Link do portal / documento (acompanhamento manual)"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <div className="md:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddManual(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
                >
                  Adicionar Monitoramento
                </button>
              </div>
            </form>
          )}

          {/* MONITORED TENDERS TABLE */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-3 px-4">Processo / Órgão</th>
                  <th className="py-3 px-4">Estágio</th>
                  <th className="py-3 px-4">Coleta</th>
                  <th className="py-3 px-4">Última Situação & Hash</th>
                  <th className="py-3 px-4">Execução</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleMonitors.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Nenhuma licitação monitorada. Clique em &ldquo;Sincronizar Licitações & Favoritas&rdquo; ou adicione um link manual.
                    </td>
                  </tr>
                ) : (
                  visibleMonitors.map((m) => {
                    const muted = Boolean(
                      m.licitacaoId && prefs.licitacoesSilenciadas.includes(m.licitacaoId)
                    );
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-bold text-slate-900">{m.numeroPregao}</p>
                          <p className="text-[11px] text-slate-500 max-w-xs truncate">{m.orgao}</p>
                          {m.numeroControlePncp && (
                            <p className="text-[10px] font-mono text-slate-400">
                              {m.numeroControlePncp}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-bold">
                            {m.estagioMonitorado}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-[11px] font-semibold text-slate-700">
                            {m.modoColeta === "api_pncp" ? "API PNCP" : "Manual Link/Doc"}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-800 max-w-[210px] truncate">
                            {m.snapshotAtual?.situacaoNome || "Aguardando baseline"}
                          </p>
                          <p className="text-[10px] font-mono text-slate-400">
                            {m.ultimoHash || "sem hash"}
                          </p>
                          {m.ultimoErro && (
                            <p className="text-[10px] text-rose-600 font-semibold">{m.ultimoErro}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-500">
                          <p>
                            Última:{" "}
                            {m.ultimaExecucao
                              ? m.ultimaExecucao.slice(0, 16).replace("T", " ")
                              : "Nunca"}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            Cron Supabase: pg_cron (30m)
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          {m.modoColeta === "api_pncp" && m.numeroControlePncp && (
                            <button
                              type="button"
                              disabled={scanningId === m.id}
                              onClick={() => void checkSinglePncpTarget(m)}
                              className="px-2.5 py-1 rounded-lg bg-[#0077FF] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              {scanningId === m.id ? "Checando..." : "Checar PNCP"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSnapshotTarget(m);
                              setSnapSituacao(m.snapshotAtual?.situacaoNome || "");
                              setSnapDataSessao(m.snapshotAtual?.dataSessao || "");
                              setSnapResultado(m.snapshotAtual?.resultadoHomologado || "");
                              setSnapAtaContrato(m.snapshotAtual?.ataOuContratoRef || "");
                              setSnapObs(m.snapshotAtual?.observacaoManual || "");
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Snapshot Manual
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateMonitor({ ...m, ativo: !m.ativo })}
                            title={m.ativo ? "Pausar monitoramento" : "Ativar monitoramento"}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer inline-flex"
                          >
                            {m.ativo ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          </button>
                          {m.licitacaoId && (
                            <button
                              type="button"
                              onClick={() => onToggleMuteTender(m.licitacaoId!)}
                              title={muted ? "Reativar alertas" : "Silenciar alertas desta licitação"}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer inline-flex"
                            >
                              {muted ? (
                                <VolumeX className="w-3.5 h-3.5 text-rose-600" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* MANUAL SNAPSHOT COMPARE MODAL */}
          {snapshotTarget && (
            <form
              onSubmit={handleApplyManualSnapshot}
              className="bg-white rounded-2xl border-2 border-[#0077FF]/40 p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Comparar Snapshot Manual — {snapshotTarget.numeroPregao}
                </h3>
                <button
                  type="button"
                  onClick={() => setSnapshotTarget(null)}
                  className="text-xs font-bold text-slate-500 cursor-pointer"
                >
                  Fechar
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Use quando o portal não possuir API automatizada. Se nenhum campo mudar, o hash permanece igual e nenhum alerta falso é disparado.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={snapSituacao}
                  onChange={(e) => setSnapSituacao(e.target.value)}
                  placeholder="Situação oficial (ex: Suspensa, Retificação publicada, Homologada)"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  type="text"
                  value={snapDataSessao}
                  onChange={(e) => setSnapDataSessao(e.target.value)}
                  placeholder="Data da sessão / prazo"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  type="text"
                  value={snapResultado}
                  onChange={(e) => setSnapResultado(e.target.value)}
                  placeholder="Resultado / Adjudicação / Convocação"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  type="text"
                  value={snapAtaContrato}
                  onChange={(e) => setSnapAtaContrato(e.target.value)}
                  placeholder="Ata / Contrato / Aditivo"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  type="text"
                  value={snapObs}
                  onChange={(e) => setSnapObs(e.target.value)}
                  placeholder="Observação / trecho alterado do edital"
                  className="md:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
                >
                  Comparar Hash & Registrar Alterações
                </button>
              </div>
            </form>
          )}

          {/* DIFF EVENTS & JOB HISTORY */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-[#0077FF]" />
                Alterações & Diffs Detectados ({robotEvents.length})
              </h3>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {robotEvents.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Nenhuma alteração detectada ainda.
                  </p>
                ) : (
                  robotEvents.slice(0, 25).map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded ${
                            ev.gravidade === "CRITICO"
                              ? "bg-rose-100 text-rose-800"
                              : ev.gravidade === "IMPORTANTE"
                                ? "bg-amber-100 text-amber-900"
                                : "bg-sky-100 text-sky-800"
                          }`}
                        >
                          {ev.gravidade} • {ev.tipoEvento}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {ev.criadoEm.slice(0, 16).replace("T", " ")}
                        </span>
                      </div>
                      <p className="font-bold text-slate-900">{ev.titulo}</p>
                      {ev.diffPayload && ev.diffPayload.length > 0 ? (
                        <div className="space-y-1">
                          {ev.diffPayload.map((d, idx) => (
                            <div
                              key={idx}
                              className="p-2 rounded-lg bg-white border border-slate-200 text-[11px]"
                            >
                              <span className="font-bold text-slate-700">{d.campo}: </span>
                              <span className="line-through text-rose-600">{d.antes}</span>
                              {" → "}
                              <span className="font-bold text-emerald-700">{d.depois}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-600">{ev.detalhe}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#0077FF]" />
                Histórico de Jobs & Filas ({jobs.length})
              </h3>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {jobs.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Nenhum job registrado até o momento.
                  </p>
                ) : (
                  jobs.slice(0, 25).map((j) => (
                    <div
                      key={j.id}
                      className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                              j.status === "concluido"
                                ? "bg-emerald-100 text-emerald-800"
                                : j.status === "falhou"
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {j.status}
                          </span>
                          <span className="font-bold text-slate-800">{j.tipoJob}</span>
                          {j.duracaoMs !== undefined && (
                            <span className="text-[10px] text-slate-400 tabular-nums">
                              {j.duracaoMs}ms
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 font-mono truncate">
                          {j.chaveIdempotencia}
                        </p>
                        {j.erroDetalhe && (
                          <p className="text-[11px] text-rose-600">{j.erroDetalhe}</p>
                        )}
                      </div>
                      {j.status === "falhou" && (
                        <button
                          type="button"
                          onClick={() => onRetryJob(j)}
                          className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-bold hover:bg-amber-100 shrink-0 cursor-pointer"
                        >
                          Reprocessar
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: MOTOR DE AUTOMAÇÕES                                      */}
      {/* =================================================================== */}
      {subTab === "automacoes" && (
        <div className="space-y-5">
          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Regras Ativas</p>
              <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
                {rules.filter((r) => r.ativa).length}/{rules.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Execuções</p>
              <p className="text-2xl font-extrabold text-[#0062D6] tabular-nums mt-1">
                {executions.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Aprovações Pendentes</p>
              <p className="text-2xl font-extrabold text-amber-600 tabular-nums mt-1">
                {approvals.filter((a) => a.status === "pendente").length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Falhas</p>
              <p className="text-2xl font-extrabold text-rose-600 tabular-nums mt-1">
                {executions.filter((e) => e.status === "parcial_com_falha").length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Tempo Economizado</p>
              <p className="text-2xl font-extrabold text-emerald-600 tabular-nums mt-1">
                {totalTimeSavedMin} min
              </p>
            </div>
          </div>

          {/* HUMAN AUTHORIZATION LOCK BOX */}
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
              <Lock className="w-4 h-4 text-amber-700" />
              Trava de Autorização Humana Explícita (Governança NEXLIC)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {HUMAN_AUTHORIZATION_REQUIRED_ACTIONS.map((act) => (
                <button
                  key={act}
                  type="button"
                  onClick={() => onTestHumanGate(act, selectedTenderId || undefined)}
                  title="Testar geração de bloqueio humano para esta operação"
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  🔒 {act.replace(/_/g, " ")}
                </button>
              ))}
            </div>
          </div>

          {/* WORKFLOW LAUNCHER */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <select
              value={selectedStage}
              onChange={(e) => setSelectedStage(e.target.value as AutomationStageKey)}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
            >
              {(Object.keys(AUTOMATION_STAGE_LABELS) as AutomationStageKey[]).map((st) => (
                <option key={st} value={st}>
                  {AUTOMATION_STAGE_LABELS[st]}
                </option>
              ))}
            </select>
            <select
              value={selectedTenderId}
              onChange={(e) => setSelectedTenderId(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
            >
              <option value="">Selecionar licitação do workspace...</option>
              {tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.numeroPregao} — {t.orgao}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onRunAutomationStage(selectedStage, selectedTenderId || undefined)}
              className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Zap className="w-4 h-4" /> Executar Fluxo do Estágio
            </button>
          </div>

          {/* CONFIGURABLE RULES */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Regras de Automação Configuráveis ({rules.length} Estágios)
            </h3>
            <div className="space-y-3">
              {rules.map((r) => (
                <div key={r.id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-[#041128] text-white">
                          {r.codigo}
                        </span>
                        <span className="text-xs font-extrabold text-slate-900">{r.nome}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Gatilho: {r.gatilho} • Condição: {r.condicao}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] text-slate-600">
                        Resp.: <strong>{r.responsavelPadrao}</strong> ({r.prazoDias}d)
                      </span>
                      {activeRole === "admin" && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingRuleId((prev) => (prev === r.id ? null : r.id))
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateRule({
                                ...r,
                                ativa: !r.ativa,
                                atualizadoPor: authUser.nome,
                                atualizadoEm: new Date().toISOString(),
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                              r.ativa
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-slate-200 text-slate-600"
                            }`}
                          >
                            {r.ativa ? "Ativa" : "Pausada"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {editingRuleId === r.id && activeRole === "admin" && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={r.responsavelPadrao}
                        onChange={(e) =>
                          onUpdateRule({ ...r, responsavelPadrao: e.target.value })
                        }
                        placeholder="Responsável padrão"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                      />
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={r.prazoDias}
                        onChange={(e) =>
                          onUpdateRule({ ...r, prazoDias: Number(e.target.value) || 1 })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                      />
                      <label className="inline-flex items-center gap-2 text-xs font-bold px-2">
                        <input
                          type="checkbox"
                          checked={r.requerAprovacao}
                          onChange={(e) =>
                            onUpdateRule({ ...r, requerAprovacao: e.target.checked })
                          }
                        />
                        Exigir aprovação humana
                      </label>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {r.acoes.map((ac, i) => (
                      <span
                        key={i}
                        className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700"
                      >
                        {i + 1}. {ac}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* EXECUTION LOG */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Histórico de Execuções de Automações ({executions.length})
            </h3>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {executions.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Execute um estágio acima ou importe/aprove uma licitação para acompanhar os logs.
                </p>
              ) : (
                executions.map((ex) => (
                  <div
                    key={ex.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900">
                        {ex.ruleCodigo} • {ex.numeroPregao || "Processo"}
                      </span>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                        {ex.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Chave idempotência: <span className="font-mono">{ex.chaveIdempotencia}</span> •{" "}
                      {ex.tarefasGeradas} tarefa(s), {ex.aprovacoesGeradas} aprovação(ões)
                    </p>
                    <div className="space-y-1">
                      {ex.passos.map((p, idx) => (
                        <div key={idx} className="text-[11px] text-slate-700">
                          • <strong>{p.step}</strong> ({p.status}): {p.detalhe}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: PLAYBOOKS OPERACIONAIS AUTOMÁTICOS                     */}
      {/* =================================================================== */}
      {subTab === "playbooks" && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <select
              value={selectedPlaybookTrigger}
              onChange={(e) => setSelectedPlaybookTrigger(e.target.value as PlaybookTriggerKey)}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              aria-label="Gatilho do Playbook"
            >
              {(Object.keys(PLAYBOOK_TRIGGER_LABELS) as PlaybookTriggerKey[]).map((key) => (
                <option key={key} value={key}>
                  {PLAYBOOK_TRIGGER_LABELS[key]}
                </option>
              ))}
            </select>
            <select
              value={selectedTenderId}
              onChange={(e) => setSelectedTenderId(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
              aria-label="Licitação alvo do Playbook"
            >
              <option value="">Selecionar licitação vinculada (opcional)...</option>
              {tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.numeroPregao} — {t.orgao}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={manualPlaybookLabel}
              onChange={(e) => setManualPlaybookLabel(e.target.value)}
              placeholder="Rótulo do processo (ex: Pregão 12/2026)"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const selectedTender = tenders.find((t) => t.id === selectedTenderId);
                const label =
                  manualPlaybookLabel.trim() ||
                  (selectedTender
                    ? `${selectedTender.numeroPregao} (${selectedTender.orgao})`
                    : "Teste Manual de Playbook");
                onRunPlaybook?.(selectedPlaybookTrigger, label, selectedTender?.id);
                setManualPlaybookLabel("");
              }}
              className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Zap className="w-4 h-4" /> Testar / Executar Playbook
            </button>
          </div>

          <div className="space-y-3">
            {playbookTemplates.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                Nenhum playbook carregado neste workspace.
              </div>
            ) : (
              playbookTemplates.map((tpl) => {
                const isEditing = editingPlaybookId === tpl.id && activeRole === "admin";
                return (
                  <div
                    key={tpl.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-blue-50 text-[#0062D6] border border-blue-200">
                            {PLAYBOOK_TRIGGER_LABELS[tpl.gatilho]}
                          </span>
                          <h3 className="text-xs font-extrabold text-slate-900">{tpl.nome}</h3>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">{tpl.descricao}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                          {tpl.itens.length} tarefa(s) padrão
                        </span>
                        {activeRole === "admin" && onSavePlaybookTemplate && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingPlaybookId((prev) => (prev === tpl.id ? null : tpl.id))
                              }
                              className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                            >
                              {isEditing ? "Fechar Edição" : "Editar Checklist"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSavePlaybookTemplate({
                                  ...tpl,
                                  ativo: !tpl.ativo,
                                  atualizadoPor: authUser.nome,
                                  atualizadoEm: new Date().toISOString(),
                                })
                              }
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                                tpl.ativo
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-slate-200 text-slate-600"
                              }`}
                            >
                              {tpl.ativo ? "Ativo" : "Desativado"}
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {tpl.itens.map((item, idx) => (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900">
                              {idx + 1}. {item.titulo}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Categoria: {item.categoria} · Resp.:{" "}
                              <strong className="text-slate-700">{item.responsavelPadrao}</strong> ·{" "}
                              <span className="tabular-nums font-semibold">
                                +{item.prazoDiasUteis} dia(s) útil(eis)
                              </span>{" "}
                              · Prioridade: {item.prioridade.toUpperCase()}
                            </p>
                          </div>
                          {isEditing && onSavePlaybookTemplate && (
                            <button
                              type="button"
                              onClick={() =>
                                onSavePlaybookTemplate({
                                  ...tpl,
                                  itens: tpl.itens.filter((x) => x.id !== item.id),
                                  atualizadoPor: authUser.nome,
                                  atualizadoEm: new Date().toISOString(),
                                })
                              }
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer self-end sm:self-center"
                              title="Remover item do playbook"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {isEditing && onSavePlaybookTemplate && (
                      <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                        <input
                          type="text"
                          value={newPbItemTitle}
                          onChange={(e) => setNewPbItemTitle(e.target.value)}
                          placeholder="Título da nova tarefa do checklist..."
                          className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          type="text"
                          value={newPbItemOwner}
                          onChange={(e) => setNewPbItemOwner(e.target.value)}
                          placeholder="Responsável padrão"
                          className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          type="text"
                          value={newPbItemCategory}
                          onChange={(e) => setNewPbItemCategory(e.target.value)}
                          placeholder="Categoria"
                          className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={newPbItemDays}
                          onChange={(e) => setNewPbItemDays(Math.max(1, Number(e.target.value) || 1))}
                          title="Prazo em dias úteis"
                          className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                        <select
                          value={newPbItemPriority}
                          onChange={(e) =>
                            setNewPbItemPriority(
                              e.target.value as PlaybookChecklistItem["prioridade"]
                            )
                          }
                          className="sm:col-span-1 px-1.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="baixa">Baixa</option>
                          <option value="media">Média</option>
                          <option value="alta">Alta</option>
                          <option value="critica">Crítica</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const titulo = newPbItemTitle.trim();
                            if (!titulo) {
                              onNotify("Informe o título da tarefa do playbook.", "error");
                              return;
                            }
                            const nextItem: PlaybookChecklistItem = {
                              id: crypto.randomUUID(),
                              titulo,
                              categoria: newPbItemCategory.trim() || "Operações",
                              prioridade: newPbItemPriority,
                              responsavelPadrao: newPbItemOwner.trim() || "Equipe NEXLIC",
                              prazoDiasUteis: Math.max(1, Number(newPbItemDays) || 1),
                            };
                            onSavePlaybookTemplate({
                              ...tpl,
                              itens: [...tpl.itens, nextItem],
                              atualizadoPor: authUser.nome,
                              atualizadoEm: new Date().toISOString(),
                            });
                            setNewPbItemTitle("");
                          }}
                          className="sm:col-span-1 px-2.5 py-1.5 rounded-lg bg-[#0077FF] text-white font-bold hover:bg-[#0062D6] cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Histórico de Execuções de Playbooks ({playbookExecutions.length})
            </h3>
            {playbookExecutions.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">
                Nenhum playbook disparado ainda. Os gatilhos disparam automaticamente em licitação ganha, ata assinada, empenho recebido, entrega atrasada e penalidade recebida.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {playbookExecutions.slice(0, 30).map((ex) => (
                  <div
                    key={ex.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-extrabold text-slate-900">
                        {PLAYBOOK_TRIGGER_LABELS[ex.gatilho] || ex.gatilho}
                      </span>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {ex.chaveIdempotencia} · {ex.tarefasGeradas} tarefa(s) gerada(s) · Por{" "}
                        {ex.executadoPor}
                      </p>
                    </div>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {ex.criadoEm.slice(0, 16).replace("T", " ")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 4: RELATÓRIO DE INTEGRAÇÃO GERAL                            */}
      {/* =================================================================== */}
      {subTab === "relatorio" && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Relatório Técnico de Integração NEXLIC
                </h3>
                <p className="text-xs text-slate-500">
                  Consolidação da arquitetura central no Supabase, Robô Read-Only e Motor de Automações em 6 estágios.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScenarioResults(runIntegrationScenarioSuite())}
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" /> Executar Suíte de Cenários
              </button>
            </div>

            {scenarioResults && (
              <div className="space-y-2">
                {scenarioResults.map((r) => (
                  <div
                    key={r.id}
                    className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                      r.passou
                        ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                        : "bg-rose-50 border-rose-200 text-rose-950"
                    }`}
                  >
                    <div>
                      <p className="font-bold">
                        {r.passou ? "✅" : "❌"} {r.nome}
                      </p>
                      <p className="text-[11px] opacity-90">{r.detalhe}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <h4 className="font-extrabold text-slate-900">Arquitetura & Tabelas Centrais</h4>
                <ul className="space-y-1 text-slate-700 list-disc pl-4">
                  <li>
                    SQL idempotente único em{" "}
                    <span className="font-mono">supabase/migrations/nexlic_core_erp.sql</span>{" "}
                    criando <span className="font-mono">eventos</span>,{" "}
                    <span className="font-mono">tarefas</span>,{" "}
                    <span className="font-mono">notificacoes</span>,{" "}
                    <span className="font-mono">aprovacoes</span> e{" "}
                    <span className="font-mono">jobs</span>.
                  </li>
                  <li>
                    RLS por perfil (<span className="font-mono">admin</span>,{" "}
                    <span className="font-mono">financeiro</span>,{" "}
                    <span className="font-mono">tecnico</span>) e view{" "}
                    <span className="font-mono">aprovacoes_seguras</span> ocultando valores/custos/margens do perfil Técnico.
                  </li>
                  <li>
                    Migração automática e compatível com <span className="font-mono">Tender.tasks</span>,{" "}
                    <span className="font-mono">Tender.comments</span> e{" "}
                    <span className="font-mono">Tender.timelineEvents</span>.
                  </li>
                </ul>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <h4 className="font-extrabold text-slate-900">Pendências Externas (Não Testado ao Vivo)</h4>
                <ul className="space-y-1 text-slate-700 list-disc pl-4">
                  <li>
                    Aplicar <span className="font-mono">nexlic_core_erp.sql</span> no SQL Editor do projeto Supabase.
                  </li>
                  <li>
                    Deploy da Edge Function{" "}
                    <span className="font-mono">supabase/functions/nexlic-robot-runner/index.ts</span>{" "}
                    e habilitação do agendamento <span className="font-mono">pg_cron</span>.
                  </li>
                  <li>
                    Credenciais de provedor oficial (Resend/SendGrid/SMTP e WhatsApp Business Cloud API) para envio externo real.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
