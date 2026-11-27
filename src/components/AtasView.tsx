import { formatCurrency, formatShortDate } from "../data/seed";
import type { HomologatedAta } from "../types";

export function AtasView({ atas }: { atas: HomologatedAta[] }) {
  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">
          Inteligência de Mercado
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Radar de Atas & Melhores Lances Homologados
        </h1>
        <p className="text-sm text-slate-600">
          Consulte valores vencedores já homologados por órgãos públicos para calibrar o lance
          inicial das próximas disputas.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[680px]">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="p-3.5">Órgão Comprador</th>
              <th className="p-3.5">Item Homologado</th>
              <th className="p-3.5 text-center">Qtd</th>
              <th className="p-3.5 text-right">Estimado Unit.</th>
              <th className="p-3.5 text-right">Melhor Lance Vencedor</th>
              <th className="p-3.5">Data</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {atas.map((ata) => (
              <tr key={ata.id}>
                <td className="p-3.5 font-bold text-slate-800">
                  {ata.orgao} ({ata.uf})
                </td>
                <td className="p-3.5 text-slate-700">{ata.item}</td>
                <td className="p-3.5 text-center tabular-nums">{ata.qtd}</td>
                <td className="p-3.5 text-right text-slate-500 tabular-nums">
                  {formatCurrency(ata.valorRef)}
                </td>
                <td className="p-3.5 text-right font-extrabold text-emerald-700 tabular-nums">
                  {formatCurrency(ata.valorHomologado)}
                </td>
                <td className="p-3.5 text-slate-500 tabular-nums">{formatShortDate(ata.data)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
