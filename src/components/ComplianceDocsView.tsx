import type { ComplianceDoc } from "../types";

interface ComplianceDocsViewProps {
  docs: ComplianceDoc[];
  onUpdateValidity: (docId: string, validade: string) => void;
}

export function ComplianceDocsView({ docs, onUpdateValidity }: ComplianceDocsViewProps) {
  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">
          Compliance Lei 14.133/2021
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Documentos & Certidões de Habilitação
        </h1>
        <p className="text-sm text-slate-600">
          Controle automático de vencimento de certidões para evitar inabilitação na fase de
          habilitação.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[600px]">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="p-3.5">Documento / Certidão</th>
              <th className="p-3.5">Órgão Emissor</th>
              <th className="p-3.5">Validade</th>
              <th className="p-3.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {docs.map((doc) => {
              const diffDays = Math.ceil(
                (new Date(doc.validade).getTime() - Date.now()) / 86400000
              );
              const isExpired = diffDays < 0;
              const isWarning = diffDays >= 0 && diffDays <= 15;
              return (
                <tr key={doc.id}>
                  <td className="p-3.5 font-bold text-slate-900">{doc.nome}</td>
                  <td className="p-3.5 text-slate-600">{doc.orgaoEmissor}</td>
                  <td className="p-3.5">
                    <input
                      type="date"
                      value={doc.validade}
                      onChange={(e) => onUpdateValidity(doc.id, e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                    />
                  </td>
                  <td className="p-3.5">
                    {isExpired ? (
                      <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-bold tabular-nums">
                        Vencido ({Math.abs(diffDays)}d)
                      </span>
                    ) : isWarning ? (
                      <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-bold tabular-nums">
                        Vence em {diffDays} dias
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold tabular-nums">
                        Válido ({diffDays}d)
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
