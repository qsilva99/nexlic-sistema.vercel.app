import { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  Loader2,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { formatCurrency } from "../data/seed";
import { exportFeasibilityMemoryAsDocxBlob } from "../lib/docxExport";
import { printElementById } from "../lib/printArea";
import type {
  ActiveRole,
  CompanyProfile,
  FeasibilityMemorySummary,
  Tender,
} from "../types";

interface FeasibilityBreakdownPanelProps {
  activeRole: ActiveRole;
  tender: Tender;
  company: CompanyProfile;
  memory: FeasibilityMemorySummary;
  cenarioNome?: string;
  compact?: boolean;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

export function FeasibilityBreakdownPanel({
  activeRole,
  tender,
  company,
  memory,
  cenarioNome = "Proposta Comercial",
  compact = false,
  onNotifyToast,
}: FeasibilityBreakdownPanelProps) {
  const [exportingDocx, setExportingDocx] = useState(false);

  // RBAC estrito: perfil técnico nunca visualiza composição financeira, lucro ou memória de exequibilidade.
  if (activeRole === "tecnico") {
    return null;
  }

  const printElementId = `nexlic-feasibility-print-${tender.id}`;

  const handleDownloadDocx = async () => {
    setExportingDocx(true);
    try {
      const blob = await exportFeasibilityMemoryAsDocxBlob(memory, tender, company, {
        cenarioNome,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeSlug = String(tender.numeroPregao || tender.id).replace(/[^a-zA-Z0-9_-]/g, "_");
      a.download = `Memoria_Exequibilidade_${safeSlug}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotifyToast?.("Memória de Exequibilidade (.DOCX) exportada com sucesso!", "success");
    } catch (err) {
      onNotifyToast?.(
        err instanceof Error ? err.message : "Erro ao gerar planilha de exequibilidade em Word.",
        "error"
      );
    } finally {
      setExportingDocx(false);
    }
  };

  const handlePrint = () => {
    const ok = printElementById(
      printElementId,
      `Memória de Exequibilidade — ${tender.numeroPregao}`
    );
    if (!ok) {
      onNotifyToast?.("Não foi possível preparar a impressão da memória de custos.", "error");
    }
  };

  return (
    <div
      id={printElementId}
      className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 print:border-none print:rounded-none print:p-0"
    >
      {/* CABEÇALHO EXCLUSIVO DE IMPRESSÃO */}
      <div className="hidden print:block border-b border-slate-300 pb-3 mb-3 space-y-1 text-xs">
        <p className="text-sm font-extrabold text-slate-950 uppercase">
          {company.razaoSocial} — CNPJ {company.cnpj || "-"}
        </p>
        <p className="text-slate-700">
          Planilha Analítica de Composição de Custos & Memória de Exequibilidade (Lei nº 14.133/2021)
        </p>
        <p className="text-slate-600">
          Certame: <strong>{tender.numeroPregao}</strong> · Órgão: <strong>{tender.orgao}</strong> ·
          Cenário: {cenarioNome} · Regime: {memory.regimeTributario}
        </p>
      </div>

      {/* HEADER EM TELA */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#0077FF]" />
            Planilha de Composição de Custos & Memória de Exequibilidade
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Decomposição unitária e global (aquisição, logística, tributos, taxas do portal, despesas operacionais e garantias) para comprovação perante o pregoeiro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            disabled={exportingDocx}
            onClick={() => void handleDownloadDocx()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {exportingDocx ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[#00D4AA]" />
            )}
            Baixar Memória .DOCX
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir / PDF
          </button>
        </div>
      </div>

      {/* KPI CONSOLIDADOS */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 tabular-nums text-xs">
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span className="block text-[10px] font-bold uppercase text-slate-500">
            Receita Ofertada
          </span>
          <strong className="text-sm font-extrabold text-slate-900">
            {formatCurrency(memory.receitaGlobal)}
          </strong>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span className="block text-[10px] font-bold uppercase text-slate-500">
            Aquisição + Logística
          </span>
          <strong className="text-sm font-extrabold text-slate-900">
            {formatCurrency(memory.custoAquisicaoGlobal + memory.freteSeguroGlobal)}
          </strong>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span className="block text-[10px] font-bold uppercase text-slate-500">
            Tributos + Portal
          </span>
          <strong className="text-sm font-extrabold text-slate-900">
            {formatCurrency(memory.impostosGlobal + memory.taxaPortalGlobal)}
          </strong>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span className="block text-[10px] font-bold uppercase text-slate-500">
            Operac. + Garantias
          </span>
          <strong className="text-sm font-extrabold text-slate-900">
            {formatCurrency(memory.despesasOperacionaisGlobal + memory.custoGarantiasGlobal)}
          </strong>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span className="block text-[10px] font-bold uppercase text-slate-500">
            Break-Even Global
          </span>
          <strong className="text-sm font-extrabold text-slate-900">
            {formatCurrency(memory.breakEvenGlobal)}
          </strong>
        </div>
        <div
          className={`p-3 rounded-xl border ${
            memory.lucroLiquidoGlobal > 0
              ? "bg-emerald-50 border-emerald-200"
              : "bg-rose-50 border-rose-200"
          }`}
        >
          <span className="block text-[10px] font-bold uppercase text-slate-600">
            Lucro Líq. ({memory.margemLiquidaGlobalPerc.toFixed(1)}%)
          </span>
          <strong
            className={`text-sm font-extrabold ${
              memory.lucroLiquidoGlobal > 0 ? "text-emerald-800" : "text-rose-700"
            }`}
          >
            {formatCurrency(memory.lucroLiquidoGlobal)}
          </strong>
        </div>
      </div>

      {/* RESUMO DO SEMÁFORO DE EXEQUIBILIDADE */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold tabular-nums">
          <CheckCircle2 className="w-3.5 h-3.5" /> Exequíveis: {memory.itensExequiveis}
        </span>
        {memory.itensDiligencia > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-300 font-bold tabular-nums">
            <AlertTriangle className="w-3.5 h-3.5" /> Atenção / Diligência (&lt;50% ou sem custo):{" "}
            {memory.itensDiligencia}
          </span>
        )}
        {memory.itensInexequiveis > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-300 font-bold tabular-nums">
            <AlertOctagon className="w-3.5 h-3.5" /> Inexequíveis / Deficitários:{" "}
            {memory.itensInexequiveis}
          </span>
        )}
        <span className="ml-auto text-slate-500 font-medium">
          Regime: <strong className="text-slate-700">{memory.regimeTributario}</strong>
        </span>
      </div>

      {/* TABELA ANALÍTICA POR ITEM */}
      {memory.rows.length === 0 ? (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
          Nenhum item cadastrado nesta licitação para compor a memória de exequibilidade.
        </div>
      ) : (
        <div className="overflow-x-auto print:overflow-visible border border-slate-200 rounded-xl">
          <table className="w-full text-[11px] text-left">
            <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
              <tr>
                <th className="px-2.5 py-2">Item</th>
                {!compact && <th className="px-2.5 py-2 text-right">Aquisição</th>}
                {!compact && <th className="px-2.5 py-2 text-right">Frete+Seg</th>}
                <th className="px-2.5 py-2 text-right">Trib.+Portal</th>
                {!compact && <th className="px-2.5 py-2 text-right">Op.+Gar.</th>}
                <th className="px-2.5 py-2 text-right">Custo Total Un.</th>
                <th className="px-2.5 py-2 text-right">Break-Even Un.</th>
                <th className="px-2.5 py-2 text-right">Ofertado Un.</th>
                <th className="px-2.5 py-2 text-right">Desc. Edital</th>
                <th className="px-2.5 py-2 text-right">Lucro Líq. Total</th>
                <th className="px-2.5 py-2 text-right">Margem</th>
                <th className="px-2.5 py-2">Exequibilidade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {memory.rows.map((row) => {
                const logUnit =
                  row.freteUnitario + row.seguroUnitario + row.entregaAdicionalUnitario;
                const tribPortalUnit = row.impostoUnitario + row.taxaPortalUnitario;
                const opGarUnit = row.despesaOperacionalUnitario + row.garantiaRateadaUnitario;

                return (
                  <tr key={row.itemId} className="hover:bg-slate-50/70">
                    <td className="px-2.5 py-2">
                      <span className="font-bold text-slate-900">#{row.numero}</span>{" "}
                      <span className="text-slate-700">
                        {row.descricao.length > 44
                          ? `${row.descricao.slice(0, 44)}…`
                          : row.descricao}
                      </span>
                      <span className="block text-[10px] text-slate-500">
                        {row.qtd} {row.unidade}
                      </span>
                    </td>
                    {!compact && (
                      <td className="px-2.5 py-2 text-right">
                        {formatCurrency(row.custoUnitarioAquisicao)}
                      </td>
                    )}
                    {!compact && (
                      <td className="px-2.5 py-2 text-right">{formatCurrency(logUnit)}</td>
                    )}
                    <td className="px-2.5 py-2 text-right">
                      <span>{formatCurrency(tribPortalUnit)}</span>
                      <span className="block text-[10px] text-slate-400">
                        ({row.impostoPerc.toFixed(1)}%)
                      </span>
                    </td>
                    {!compact && (
                      <td className="px-2.5 py-2 text-right">{formatCurrency(opGarUnit)}</td>
                    )}
                    <td className="px-2.5 py-2 text-right font-semibold text-slate-800">
                      {formatCurrency(row.custoTotalUnitario)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold text-slate-700">
                      {formatCurrency(row.breakEvenUnitario)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-extrabold text-slate-900">
                      {formatCurrency(row.precoOfertadoUnitario)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {row.descontoSobreEditalPerc !== null
                        ? `${row.descontoSobreEditalPerc.toFixed(1)}%`
                        : "—"}
                    </td>
                    <td
                      className={`px-2.5 py-2 text-right font-extrabold ${
                        row.lucroLiquidoTotal > 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatCurrency(row.lucroLiquidoTotal)}
                    </td>
                    <td
                      className={`px-2.5 py-2 text-right font-bold ${
                        row.margemLiquidaPerc > 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {row.margemLiquidaPerc.toFixed(1)}%
                    </td>
                    <td className="px-2.5 py-2">
                      <span
                        title={row.alertaDetalhe}
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${
                          row.statusExequibilidade === "Exequível"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : row.statusExequibilidade === "Atenção / Diligência (<50% Ref.)"
                              ? "bg-amber-50 text-amber-900 border-amber-300"
                              : "bg-rose-50 text-rose-800 border-rose-300"
                        }`}
                      >
                        {row.statusExequibilidade}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* NOTA JURÍDICO-CONTÁBIL */}
      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2 text-[11px] text-slate-600">
        <ShieldCheck className="w-4 h-4 text-[#0077FF] shrink-0 mt-0.5" />
        <p>
          <strong>Nota Técnica (Art. 59, § 4º, Lei nº 14.133/2021):</strong> Esta planilha de composição de custos demonstra analiticamente que o valor ofertado cobre integralmente aquisição, logística, tributos incidentes, taxas de portal, rateio operacional e garantias contratuais, servindo como memória formal de exequibilidade em diligência ou recurso.
        </p>
      </div>
    </div>
  );
}
