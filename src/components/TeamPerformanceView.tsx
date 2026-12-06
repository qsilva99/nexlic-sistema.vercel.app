import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ShieldCheck,
  Users,
} from "lucide-react";
import { formatDate } from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import { computeTeamProductivity } from "../lib/enterpriseSuite";
import type {
  ActiveRole,
  AuditLog,
  CoreTask,
  CorporateDocument,
  LegalProcedure,
  RbacUser,
  Tender,
} from "../types";

interface TeamPerformanceViewProps {
  activeRole: ActiveRole;
  currentActorName: string;
  users: RbacUser[];
  tenders: Tender[];
  tasks: CoreTask[];
  auditLogs: AuditLog[];
  legalProcedures: LegalProcedure[];
  corporateDocs: CorporateDocument[];
}

export function TeamPerformanceView({
  activeRole,
  currentActorName,
  users,
  tenders,
  tasks,
  auditLogs,
  legalProcedures,
  corporateDocs,
}: TeamPerformanceViewProps) {
  const isAdmin = activeRole === "admin";
  const [periodDays, setPeriodDays] = useState<number>(30);
  const [moduleFilter, setModuleFilter] = useState("Todos");
  const [userFilter, setUserFilter] = useState("Todos");
  const [selectedUserKey, setSelectedUserKey] = useState("");

  const availableModules = useMemo(() => {
    const mods = new Set<string>();
    for (const l of auditLogs) {
      if (l.modulo) mods.add(l.modulo);
    }
    return ["Todos", ...[...mods].sort()];
  }, [auditLogs]);

  const knownUsers = useMemo(
    () =>
      users.map((u) => ({
        id: u.id,
        nome: u.nome,
        role: u.role,
      })),
    [users]
  );

  const productivity = useMemo(
    () =>
      computeTeamProductivity({
        tenders,
        tasks,
        auditLogs,
        legalProcedures,
        corporateDocs,
        periodDays,
        moduleFilter,
        userFilter: isAdmin ? userFilter : currentActorName,
        activeRole,
        currentUserName: currentActorName,
        knownUsers,
      }),
    [
      tenders,
      tasks,
      auditLogs,
      legalProcedures,
      corporateDocs,
      periodDays,
      moduleFilter,
      isAdmin,
      userFilter,
      activeRole,
      currentActorName,
      knownUsers,
    ]
  );

  const selectedRow = useMemo(
    () =>
      productivity.rows.find((r) => r.userKey === selectedUserKey) ||
      productivity.rows[0] ||
      null,
    [productivity.rows, selectedUserKey]
  );

  const handleExportCsv = () => {
    const header = [
      "Colaborador",
      "Perfil",
      "Licitacoes_Analisadas",
      "Decisoes_Registradas",
      "Propostas_Preparadas",
      "Tarefas_Concluidas",
      "Tarefas_Atrasadas",
      "Tarefas_Pendentes",
      "Tempo_Medio_Conclusao_Horas",
      "Recursos_e_Documentos",
    ].join(";");
    const lines = productivity.rows.map((r) =>
      [
        r.userName,
        r.roleLabel,
        r.licitacoesAnalisadas,
        r.decisoesRegistradas,
        r.propostasPreparadas,
        r.tarefasConcluidas,
        r.tarefasAtrasadas,
        r.tarefasPendentes,
        r.tempoMedioConclusaoHoras ?? "",
        r.recursosEDocsElaborados,
      ].join(";")
    );
    const blob = new Blob(["\uFEFF" + [header, ...lines].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `desempenho_equipe_nexlic_${todayLocalISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="w-5 h-5 text-[#0077FF]" />
            Desempenho & Produtividade da Equipe
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Indicadores calculados exclusivamente sobre entregas, tarefas, decisões, recursos, documentos e logs reais auditados ({isAdmin ? "visão completa Admin" : "visão individual restrita"}).
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-4 h-4" /> Exportar Relatório CSV
        </button>
      </div>

      {/* GOVERNANCE NOTICE */}
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#0077FF] shrink-0 mt-0.5" />
        <span>
          <strong>Governança Ética NEXLIC:</strong> Este painel mede entregas operacionais auditadas (sem contagem de cliques, sem rastreamento de tempo de tela, sem alteração retroativa de histórico e sem notas ou punições automáticas).
        </span>
      </div>

      {/* FILTERS */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-3 items-center text-xs">
        <select
          value={periodDays}
          onChange={(e) => setPeriodDays(Number(e.target.value))}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
        >
          <option value={7}>Últimos 7 dias</option>
          <option value={30}>Últimos 30 dias</option>
          <option value={90}>Últimos 90 dias</option>
          <option value={0}>Todo o histórico</option>
        </select>

        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
        >
          {availableModules.map((m) => (
            <option key={m} value={m}>
              Módulo: {m}
            </option>
          ))}
        </select>

        {isAdmin ? (
          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
          >
            <option value="Todos">Todos os usuários</option>
            {knownUsers.map((u) => (
              <option key={u.nome} value={u.nome}>
                {u.nome}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-slate-500 font-medium">
            Exibindo apenas métricas individuais de <strong>{currentActorName}</strong>
          </span>
        )}
      </div>

      {/* KPI SUMMARY */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Licitações Analisadas</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {productivity.totals.licitacoesAnalisadas}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Decisões Registradas</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {productivity.totals.decisoesRegistradas}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tarefas Concluídas</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
            {productivity.totals.tarefasConcluidas}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tarefas Atrasadas</p>
          <p className="text-2xl font-extrabold text-rose-700 mt-1 tabular-nums">
            {productivity.totals.tarefasAtrasadas}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {productivity.totals.tarefasPendentes} pendentes
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Recursos & Documentos</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {productivity.totals.recursosEDocs}
          </p>
        </div>
      </div>

      {/* BOTTLENECK ALERT (ADMIN) */}
      {isAdmin && productivity.bottlenecks.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Gargalos operacionais detectados:</strong>{" "}
            {productivity.bottlenecks
              .map(
                (b) =>
                  `${b.userName} (${b.tarefasAtrasadas} atrasada(s), ${b.tarefasPendentes} pendente(s))`
              )
              .join(" · ")}
          </div>
        </div>
      )}

      {/* TABLE + RECENT ACTIVITIES */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                <th className="py-3 px-4">Colaborador</th>
                <th className="py-3 px-3 text-right">Editais</th>
                <th className="py-3 px-3 text-right">Decisões</th>
                <th className="py-3 px-3 text-right">Propostas</th>
                <th className="py-3 px-3 text-right">Concluídas</th>
                <th className="py-3 px-3 text-right">Atrasadas</th>
                <th className="py-3 px-3 text-right">Prazo Médio</th>
                <th className="py-3 px-4 text-right">Peças/Docs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {productivity.rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Nenhuma entrega registrada no período selecionado.
                  </td>
                </tr>
              ) : (
                productivity.rows.map((r) => (
                  <tr
                    key={r.userKey}
                    onClick={() => setSelectedUserKey(r.userKey)}
                    className={`cursor-pointer transition ${
                      selectedRow?.userKey === r.userKey ? "bg-blue-50/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{r.userName}</p>
                      <p className="text-[11px] text-slate-500">{r.roleLabel}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-semibold">{r.licitacoesAnalisadas}</td>
                    <td className="py-3 px-3 text-right">{r.decisoesRegistradas}</td>
                    <td className="py-3 px-3 text-right">{r.propostasPreparadas}</td>
                    <td className="py-3 px-3 text-right font-bold text-emerald-700">
                      {r.tarefasConcluidas}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-rose-700">
                      {r.tarefasAtrasadas}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-600">
                      {r.tempoMedioConclusaoHoras !== null ? `${r.tempoMedioConclusaoHoras}h` : "—"}
                    </td>
                    <td className="py-3 px-4 text-right">{r.recursosEDocsElaborados}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
          <h3 className="font-extrabold text-slate-900 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#0077FF]" />
            Atividades Recentes {selectedRow ? `— ${selectedRow.userName}` : ""}
          </h3>
          {!selectedRow || selectedRow.ultimasAtividades.length === 0 ? (
            <p className="text-slate-500">Nenhuma atividade auditada encontrada para este filtro.</p>
          ) : (
            <div className="space-y-2 max-h-[480px] overflow-y-auto">
              {selectedRow.ultimasAtividades.map((act, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span className="font-bold text-slate-700">{act.modulo}</span>
                    <span className="tabular-nums">{formatDate(act.dataHora)}</span>
                  </div>
                  <p className="text-slate-800 mt-1 flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{act.acao}</span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
