import { useState } from "react";
import { Download, Printer } from "lucide-react";
import { ROLE_LABELS, formatDate } from "../data/seed";
import type { ActiveRole, AuditLog, CompanyProfile } from "../types";
import { BrandLogo } from "./BrandLogo";

interface AuditViewProps {
  company: CompanyProfile;
  auditLogs: AuditLog[];
  onExportCSV: () => void;
}

export function AuditView({ company, auditLogs, onExportCSV }: AuditViewProps) {
  const [auditFilterRole, setAuditFilterRole] = useState<"TODOS" | ActiveRole>("TODOS");
  const filteredLogs = auditLogs.filter(
    (l) => auditFilterRole === "TODOS" || l.role === auditFilterRole
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#041128] text-[#00D4AA]">
            Governança Exclusiva Admin
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Relatórios & Auditoria de Ações da Equipe
          </h1>
          <p className="text-sm text-slate-600">
            Acompanhe todas as ações registradas no sistema e exporte relatórios gerenciais.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={auditFilterRole}
            onChange={(e) => setAuditFilterRole(e.target.value as "TODOS" | ActiveRole)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
          >
            <option value="TODOS">Todos os Registros</option>
            <option value="admin">Administrador</option>
          </select>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#0077FF]" /> Imprimir / PDF
          </button>
          <button
            type="button"
            onClick={onExportCSV}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
          >
            <Download className="w-4 h-4" /> Exportar CSV
          </button>
        </div>
      </div>

      <div id="printable-area" className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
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
              Relatório de Auditoria
            </span>
            <p className="mt-1 text-slate-600 tabular-nums">
              Emitido em {new Date().toLocaleDateString("pt-BR")}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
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
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/80">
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
                  <td className="p-3.5 font-semibold text-[#0062D6]">{log.process}</td>
                  <td className="p-3.5 text-slate-700">{log.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
