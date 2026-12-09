import { useMemo, useState } from "react";
import {
  Download,
  Eye,
  Filter,
  Lock,
  Printer,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { ROLE_LABELS, formatDate } from "../data/seed";
import { computeAuditDiffRows, enrichAuditLog } from "../lib/auditUtils";
import { printElementById } from "../lib/printArea";
import type {
  ActiveRole,
  AuditLog,
  AuditModule,
  AuditOperation,
  CompanyProfile,
} from "../types";
import { BrandLogo } from "./BrandLogo";

interface AuditViewProps {
  company: CompanyProfile;
  auditLogs: AuditLog[];
  onExportCSV: (filteredLogs?: AuditLog[]) => void;
}

const AUDIT_MODULES: AuditModule[] = [
  "Autenticação",
  "Licitações",
  "Disputa",
  "Fornecedores",
  "Estoque",
  "Documentação",
  "Contratos",
  "Financeiro",
  "NF-e",
  "Empresa & Usuários",
  "Sistema",
];

const AUDIT_OPERATIONS: AuditOperation[] = [
  "CREATE",
  "UPDATE",
  "DELETE",
  "APPROVE",
  "REJECT",
  "CANCEL",
  "STATUS",
  "LOGIN",
  "LOGOUT",
  "EXPORT",
  "SYSTEM",
];

function getOperationBadgeClass(op?: AuditOperation): string {
  switch (op) {
    case "DELETE":
    case "CANCEL":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "APPROVE":
    case "CREATE":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "REJECT":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "LOGIN":
    case "LOGOUT":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "EXPORT":
      return "bg-sky-50 text-sky-700 border-sky-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export function AuditView({ company, auditLogs, onExportCSV }: AuditViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [auditFilterRole, setAuditFilterRole] = useState<"TODOS" | ActiveRole>("TODOS");
  const [filterModule, setFilterModule] = useState<"TODOS" | AuditModule>("TODOS");
  const [filterOperation, setFilterOperation] = useState<"TODOS" | AuditOperation>("TODOS");
  const [filterResult, setFilterResult] = useState<"TODOS" | "sucesso" | "bloqueado" | "erro">(
    "TODOS"
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [inspectedLog, setInspectedLog] = useState<AuditLog | null>(null);

  const enrichedLogs = useMemo(() => auditLogs.map((l) => enrichAuditLog(l)), [auditLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedLogs.filter((l) => {
      if (auditFilterRole !== "TODOS" && l.role !== auditFilterRole) return false;
      if (filterModule !== "TODOS" && l.modulo !== filterModule) return false;
      if (filterOperation !== "TODOS" && l.operacao !== filterOperation) return false;
      if (filterResult !== "TODOS" && (l.resultado || "sucesso") !== filterResult) return false;

      if (dateFrom) {
        const logDate = (l.timestamp || "").slice(0, 10);
        if (logDate && logDate < dateFrom) return false;
      }
      if (dateTo) {
        const logDate = (l.timestamp || "").slice(0, 10);
        if (logDate && logDate > dateTo) return false;
      }

      if (!q) return true;
      const hay = `${l.user} ${l.role} ${l.process} ${l.action} ${l.modulo || ""} ${
        l.operacao || ""
      } ${l.registro_id || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [
    enrichedLogs,
    searchQuery,
    auditFilterRole,
    filterModule,
    filterOperation,
    filterResult,
    dateFrom,
    dateTo,
  ]);

  const stats = useMemo(() => {
    const total = enrichedLogs.length;
    const criticas = enrichedLogs.filter(
      (l) => l.operacao === "DELETE" || l.operacao === "CANCEL"
    ).length;
    const aprovacoes = enrichedLogs.filter(
      (l) => l.operacao === "APPROVE" || l.operacao === "REJECT"
    ).length;
    const bloqueados = enrichedLogs.filter(
      (l) => l.resultado === "bloqueado" || l.resultado === "erro"
    ).length;
    return { total, criticas, aprovacoes, bloqueados };
  }, [enrichedLogs]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      auditFilterRole !== "TODOS" ||
      filterModule !== "TODOS" ||
      filterOperation !== "TODOS" ||
      filterResult !== "TODOS" ||
      dateFrom ||
      dateTo
  );

  const handleClearFilters = () => {
    setSearchQuery("");
    setAuditFilterRole("TODOS");
    setFilterModule("TODOS");
    setFilterOperation("TODOS");
    setFilterResult("TODOS");
    setDateFrom("");
    setDateTo("");
  };

  const diffRows = useMemo(
    () => (inspectedLog ? computeAuditDiffRows(inspectedLog.antes, inspectedLog.depois) : []),
    [inspectedLog]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#041128] text-[#00D4AA]">
            <Lock className="w-3 h-3" /> Governança Exclusiva Admin · Trilha Imutável
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Auditoria Completa & Rastreabilidade Corporativa
          </h1>
          <p className="text-sm text-slate-600">
            Registro cronológico somente leitura de todas as operações críticas, alterações de estado e acessos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => printElementById("printable-area", "Auditoria Corporativa — NEXLIC")}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4 text-[#0077FF]" /> Imprimir / PDF
          </button>
          <button
            type="button"
            onClick={() => onExportCSV(filteredLogs)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" /> Exportar CSV ({filteredLogs.length})
          </button>
        </div>
      </div>

      {/* KPIs DE AUDITORIA + AVISO DE IMUTABILIDADE */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums no-print">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90">
          <span className="text-[11px] font-bold text-slate-500 uppercase">Total de Eventos</span>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{stats.total}</p>
          <span className="text-[11px] text-slate-500">
            Exibindo {filteredLogs.length} registro(s) no filtro atual
          </span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90">
          <span className="text-[11px] font-bold text-rose-700 uppercase">
            Exclusões & Cancelamentos
          </span>
          <p className="text-2xl font-extrabold text-rose-700 mt-1">{stats.criticas}</p>
          <span className="text-[11px] text-slate-500">Operações DELETE / CANCEL</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90">
          <span className="text-[11px] font-bold text-emerald-700 uppercase">
            Aprovações & Decisões
          </span>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{stats.aprovacoes}</p>
          <span className="text-[11px] text-slate-500">Operações APPROVE / REJECT</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90">
          <span className="text-[11px] font-bold text-amber-700 uppercase">
            Bloqueios & Falhas
          </span>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">{stats.bloqueados}</p>
          <span className="text-[11px] text-slate-500">Acessos bloqueados ou erros capturados</span>
        </div>
      </div>

      {/* BARRA DE FILTROS AVANÇADOS */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-800 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#0077FF]" />
            Filtros de Auditoria (Módulo, Operação, Usuário, Período e Resultado)
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
            >
              Limpar Filtros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="lg:col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar usuário, processo, ação ou ID..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
            />
          </div>

          <select
            value={filterModule}
            onChange={(e) => setFilterModule(e.target.value as "TODOS" | AuditModule)}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="TODOS">Todos os Módulos</option>
            {AUDIT_MODULES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={filterOperation}
            onChange={(e) => setFilterOperation(e.target.value as "TODOS" | AuditOperation)}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="TODOS">Todas as Operações</option>
            {AUDIT_OPERATIONS.map((op) => (
              <option key={op} value={op}>
                {op}
              </option>
            ))}
          </select>

          <select
            value={auditFilterRole}
            onChange={(e) => setAuditFilterRole(e.target.value as "TODOS" | ActiveRole)}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="TODOS">Todos os Perfis</option>
            <option value="admin">Administrador</option>
            <option value="financeiro">Financeiro</option>
            <option value="tecnico">Técnico</option>
          </select>

          <select
            value={filterResult}
            onChange={(e) =>
              setFilterResult(e.target.value as "TODOS" | "sucesso" | "bloqueado" | "erro")
            }
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="TODOS">Todos Resultados</option>
            <option value="sucesso">Sucesso</option>
            <option value="bloqueado">Bloqueado (RBAC)</option>
            <option value="erro">Erro</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-600">De:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-600">Até:</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
            />
          </div>
          <span className="text-[11px] text-slate-500 flex items-center gap-1 ml-auto">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            Registros protegidos contra edição ou exclusão (sem credenciais, tokens ou senhas).
          </span>
        </div>
      </div>

      {/* TABELA IMUTÁVEL DE AUDITORIA */}
      <div
        id="printable-area"
        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
      >
        {/* Institutional Header shown cleanly in Print/PDF */}
        <div className="hidden print:flex items-center justify-between gap-4 p-6 border-b-2 border-[#041128] mb-4">
          <div className="flex items-center gap-4">
            <BrandLogo
              logoUrl={company.logoUrl}
              companyName={company.nomeFantasia || company.razaoSocial}
              surface="light"
            />
            <div className="text-xs">
              <p className="font-extrabold text-slate-900 uppercase">{company.razaoSocial}</p>
              <p className="text-slate-600">CNPJ: {company.cnpj}</p>
              <p className="text-slate-500">{company.endereco}</p>
            </div>
          </div>
          <div className="text-right text-xs">
            <span className="inline-block px-3 py-1 rounded bg-[#041128] text-white font-bold uppercase">
              Relatório Oficial de Auditoria
            </span>
            <p className="mt-1 text-slate-600 tabular-nums">
              Emitido em {new Date().toLocaleDateString("pt-BR")} · {filteredLogs.length} registro(s)
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[880px]">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="p-3.5">Data / Hora</th>
                <th className="p-3.5">Usuário & Perfil</th>
                <th className="p-3.5">Módulo / Operação</th>
                <th className="p-3.5">Processo / Registro</th>
                <th className="p-3.5">Ação Executada</th>
                <th className="p-3.5 text-center">Status</th>
                <th className="p-3.5 text-right no-print">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    Nenhum registro encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 align-top">
                    <td className="p-3.5 text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDate(log.timestamp)}
                    </td>
                    <td className="p-3.5">
                      <span className="font-bold text-slate-900 block">{log.user}</span>
                      <span
                        className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          ROLE_LABELS[log.role as ActiveRole]?.color || "bg-slate-200"
                        }`}
                      >
                        {log.role}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <span className="font-semibold text-slate-800 block">
                        {log.modulo || "Sistema"}
                      </span>
                      <span
                        className={`inline-block mt-0.5 px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase ${getOperationBadgeClass(
                          log.operacao
                        )}`}
                      >
                        {log.operacao || "UPDATE"}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <span className="font-semibold text-[#0062D6] block">{log.process}</span>
                      {log.registro_id && (
                        <span className="text-[10px] font-mono text-slate-500">
                          ID: {log.registro_id}
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 text-slate-700 leading-relaxed">{log.action}</td>
                    <td className="p-3.5 text-center">
                      {log.resultado === "bloqueado" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold uppercase">
                          <ShieldAlert className="w-3 h-3" /> Bloqueado
                        </span>
                      ) : log.resultado === "erro" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold uppercase">
                          Erro
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold uppercase">
                          Sucesso
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 text-right no-print">
                      <button
                        type="button"
                        onClick={() => setInspectedLog(log)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3 h-3 text-[#0077FF]" />
                        {log.antes || log.depois ? "Ver Diff" : "Inspecionar"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL INSPETOR ANTES / DEPOIS */}
      {inspectedLog && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="bg-[#041128] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-bold text-[#00D4AA]">
                  Registro Imutável de Auditoria · {inspectedLog.modulo || "Sistema"}
                </span>
                <h3 className="text-sm font-bold text-white mt-0.5">{inspectedLog.process}</h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedLog(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">Usuário</span>
                  <strong className="text-slate-900">{inspectedLog.user}</strong>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">Operação</span>
                  <strong className="text-slate-900">{inspectedLog.operacao || "UPDATE"}</strong>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">Origem</span>
                  <strong className="text-slate-900 uppercase">{inspectedLog.origem || "web"}</strong>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">Data/Hora</span>
                  <strong className="text-slate-900 tabular-nums">
                    {formatDate(inspectedLog.timestamp)}
                  </strong>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
                <span className="block text-[10px] font-bold text-[#005FCC] uppercase mb-1">
                  Descrição Completa da Ação
                </span>
                <p className="text-slate-900 font-medium">{inspectedLog.action}</p>
                {inspectedLog.registro_id && (
                  <p className="text-[11px] font-mono text-slate-600 mt-1">
                    Registro ID: {inspectedLog.registro_id}
                  </p>
                )}
              </div>

              {diffRows.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="font-bold text-slate-900">
                    Comparativo de Estado (Antes × Depois)
                  </h4>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="p-2.5 font-bold">Campo</th>
                          <th className="p-2.5 font-bold text-rose-700">Antes</th>
                          <th className="p-2.5 font-bold text-emerald-700">Depois</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {diffRows.map((row) => (
                          <tr key={row.campo} className={row.changed ? "bg-amber-50/50" : ""}>
                            <td className="p-2.5 font-bold text-slate-800">{row.campo}</td>
                            <td className="p-2.5 text-slate-600 break-all">{row.valorAntes}</td>
                            <td className="p-2.5 text-slate-900 font-semibold break-all">
                              {row.valorDepois}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <p className="text-slate-500 bg-slate-50 p-3 rounded-xl border border-dashed border-slate-200">
                  Evento registrado sem payload estruturado de Antes/Depois (log resumido ou evento legado).
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
