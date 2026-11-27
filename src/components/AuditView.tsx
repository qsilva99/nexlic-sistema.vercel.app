import { useState } from "react";
import { Download } from "lucide-react";
import { ROLE_LABELS, formatDate } from "../data/seed";
import type { ActiveRole, AuditLog } from "../types";

interface AuditViewProps {
  auditLogs: AuditLog[];
  onExportCSV: () => void;
}

export function AuditView({ auditLogs, onExportCSV }: AuditViewProps) {
  const [auditFilterRole, setAuditFilterRole] = useState<"TODOS" | ActiveRole>("TODOS");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800">
            Governança Exclusiva Admin
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Relatórios & Auditoria de Ações da Equipe
          </h1>
          <p className="text-sm text-slate-600">
            Acompanhe tudo o que o Gestor Técnico e o Gestor Financeiro executaram no sistema.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={auditFilterRole}
            onChange={(e) => setAuditFilterRole(e.target.value as "TODOS" | ActiveRole)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
          >
            <option value="TODOS">Todos os Perfis</option>
            <option value="tecnico">Apenas Gestor Técnico</option>
            <option value="financeiro">Apenas Gestor Financeiro</option>
            <option value="admin">Apenas Administrador</option>
          </select>
          <button
            type="button"
            onClick={onExportCSV}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
          >
            <Download className="w-4 h-4" /> Exportar CSV
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[680px]">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="p-3.5">Data / Hora</th>
              <th className="p-3.5">Usuário</th>
              <th className="p-3.5">Perfil</th>
              <th className="p-3.5">Processo / Módulo</th>
              <th className="p-3.5">Ação Executada</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {auditLogs
              .filter((l) => auditFilterRole === "TODOS" || l.role === auditFilterRole)
              .map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="p-3.5 text-slate-500 whitespace-nowrap tabular-nums">
                    {formatDate(log.timestamp)}
                  </td>
                  <td className="p-3.5 font-bold text-slate-900">{log.user}</td>
                  <td className="p-3.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        ROLE_LABELS[log.role]?.color || "bg-slate-200"
                      }`}
                    >
                      {log.role}
                    </span>
                  </td>
                  <td className="p-3.5 font-semibold text-blue-700">{log.process}</td>
                  <td className="p-3.5 text-slate-700">{log.action}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
