import { useState, type FormEvent } from "react";
import { formatCurrency } from "../data/seed";
import type { FinancialRecord, Tender } from "../types";

interface PurchasesViewProps {
  tenders: Tender[];
  financialRecords: FinancialRecord[];
  defaultImposto: number;
  onAddFinancialRecord: (record: FinancialRecord) => void;
  onUpdateRecordStatus: (recordId: string, status: string) => void;
}

export function PurchasesView({
  tenders,
  financialRecords,
  defaultImposto,
  onAddFinancialRecord,
  onUpdateRecordStatus,
}: PurchasesViewProps) {
  const [nfWarrantySearch, setNfWarrantySearch] = useState("");
  const [newPurchase, setNewPurchase] = useState({
    licitacaoId: "",
    fornecedor: "",
    itensCobertos: "",
    garantiaMeses: 12,
    numeroNfCompra: "",
    nfCompraNome: "",
    numeroNfVenda: "",
    nfVendaNome: "",
    numeroEmpenho: "",
    valorVenda: "",
    valorCompra: "",
    freteTotal: "",
    custoParticipacao: "",
    statusRecebimento: "NF Emitida",
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const linked = tenders.find((t) => t.id === newPurchase.licitacaoId);
    const venda = Number(newPurchase.valorVenda) || 0;
    const impostosValor = venda * (Number(defaultImposto) / 100);

    const record: FinancialRecord = {
      id: `fin-${Date.now()}`,
      licitacaoId: newPurchase.licitacaoId,
      numeroPregao: linked?.numeroPregao || "Dispensa Avulsa",
      orgao: linked?.orgao || "Órgão Público",
      fornecedor: newPurchase.fornecedor,
      itensCobertos: newPurchase.itensCobertos || linked?.objeto || "Itens da licitação",
      garantiaMeses: Number(newPurchase.garantiaMeses) || 12,
      numeroNfCompra: newPurchase.numeroNfCompra || "S/N",
      nfCompraNome: newPurchase.nfCompraNome || "Anexo_NF_Entrada.pdf",
      numeroNfVenda: newPurchase.numeroNfVenda || "Pendente",
      nfVendaNome: newPurchase.nfVendaNome || "Pendente",
      numeroEmpenho: newPurchase.numeroEmpenho || linked?.empenho?.numero || "-",
      valorVenda: venda,
      valorCompra: Number(newPurchase.valorCompra) || 0,
      freteTotal: Number(newPurchase.freteTotal) || 0,
      custoParticipacao: Number(newPurchase.custoParticipacao) || 0,
      impostosValor,
      statusRecebimento: newPurchase.statusRecebimento,
      dataRegistro: new Date().toISOString().slice(0, 10),
    };

    onAddFinancialRecord(record);
    setNewPurchase({
      licitacaoId: "",
      fornecedor: "",
      itensCobertos: "",
      garantiaMeses: 12,
      numeroNfCompra: "",
      nfCompraNome: "",
      numeroNfVenda: "",
      nfVendaNome: "",
      numeroEmpenho: "",
      valorVenda: "",
      valorCompra: "",
      freteTotal: "",
      custoParticipacao: "",
      statusRecebimento: "NF Emitida",
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
          Financeiro & Fiscal
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Cofre de Notas Fiscais (Garantia & Faturamento ao Órgão)
        </h1>
        <p className="text-sm text-slate-600">
          Anexe NFs de compra vinculadas aos itens e editais (para troca/garantia) e NFs de venda
          emitidas para o órgão público.
        </p>
      </div>

      {/* FORMULÁRIO DE REGISTRO DE COMPRA, GARANTIA E NFs */}
      <form
        onSubmit={handleSubmit}
        className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4"
      >
        <h3 className="text-sm font-bold text-slate-900">
          Registrar Compra de Fornecedor & Faturamento ao Órgão
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Edital / Licitação Vinculada *
            </label>
            <select
              value={newPurchase.licitacaoId}
              onChange={(e) => setNewPurchase({ ...newPurchase, licitacaoId: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
            >
              <option value="">Selecione...</option>
              {tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.numeroPregao} - {t.orgao.slice(0, 24)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Fornecedor da Compra *
            </label>
            <input
              type="text"
              required
              placeholder="Nome do fornecedor"
              value={newPurchase.fornecedor}
              onChange={(e) => setNewPurchase({ ...newPurchase, fornecedor: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-600 mb-1">
              Itens / Equipamentos Cobertos pela NF (Garantia) *
            </label>
            <input
              type="text"
              required
              placeholder="Ex: 15x SSD Kingston 480GB, 14x Kit Teclado Logitech"
              value={newPurchase.itensCobertos}
              onChange={(e) => setNewPurchase({ ...newPurchase, itensCobertos: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Nº NF Compra (Entrada)
            </label>
            <input
              type="text"
              placeholder="Ex: 004891"
              value={newPurchase.numeroNfCompra}
              onChange={(e) => setNewPurchase({ ...newPurchase, numeroNfCompra: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Anexar NF Compra (PDF/XML)
            </label>
            <input
              type="file"
              accept=".pdf,.xml"
              onChange={(e) =>
                setNewPurchase({
                  ...newPurchase,
                  nfCompraNome: e.target.files?.[0]?.name || "",
                })
              }
              className="w-full text-xs"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Nº NF Venda (Saída Órgão)
            </label>
            <input
              type="text"
              placeholder="Ex: 000105"
              value={newPurchase.numeroNfVenda}
              onChange={(e) => setNewPurchase({ ...newPurchase, numeroNfVenda: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Anexar NF Venda Órgão (PDF/XML)
            </label>
            <input
              type="file"
              accept=".pdf,.xml"
              onChange={(e) =>
                setNewPurchase({
                  ...newPurchase,
                  nfVendaNome: e.target.files?.[0]?.name || "",
                })
              }
              className="w-full text-xs"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Valor Faturado Órgão (R$)
            </label>
            <input
              type="number"
              step="0.01"
              required
              value={newPurchase.valorVenda}
              onChange={(e) => setNewPurchase({ ...newPurchase, valorVenda: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Custo Produtos Compra (R$)
            </label>
            <input
              type="number"
              step="0.01"
              required
              value={newPurchase.valorCompra}
              onChange={(e) => setNewPurchase({ ...newPurchase, valorCompra: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Frete + Custos Portal (R$)
            </label>
            <input
              type="number"
              step="0.01"
              value={newPurchase.freteTotal}
              onChange={(e) => setNewPurchase({ ...newPurchase, freteTotal: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              + Salvar Notas Fiscais
            </button>
          </div>
        </div>
      </form>

      {/* BUSCA RÁPIDA DE NF PARA GARANTIA */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            Arquivo de NFs (Consulta Rápida para Garantia, Troca ou Manutenção)
          </h3>
          <input
            type="text"
            placeholder="Buscar por equipamento, item, edital ou fornecedor..."
            value={nfWarrantySearch}
            onChange={(e) => setNfWarrantySearch(e.target.value)}
            className="sm:w-80 px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[780px]">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="p-3">Edital / Órgão</th>
                <th className="p-3">Fornecedor & Itens Cobertos (Garantia)</th>
                <th className="p-3">NF Compra (Entrada)</th>
                <th className="p-3">NF Venda (Saída Órgão)</th>
                <th className="p-3 text-right">Faturamento</th>
                <th className="p-3">Status Pagamento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {financialRecords
                .filter((r) => {
                  if (!nfWarrantySearch.trim()) return true;
                  const q = nfWarrantySearch.toLowerCase();
                  return `${r.itensCobertos} ${r.fornecedor} ${r.numeroPregao} ${r.orgao}`
                    .toLowerCase()
                    .includes(q);
                })
                .map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50">
                    <td className="p-3">
                      <strong className="text-slate-900 block">{rec.numeroPregao}</strong>
                      <span className="text-slate-500">{rec.orgao}</span>
                    </td>
                    <td className="p-3">
                      <strong className="text-indigo-700 block">
                        {rec.fornecedor} ({rec.garantiaMeses}m garantia)
                      </strong>
                      <span className="text-slate-700">{rec.itensCobertos}</span>
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-bold">
                        NF #{rec.numeroNfCompra}
                      </span>
                      <span className="block text-[11px] text-blue-600 mt-0.5">
                        {rec.nfCompraNome}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold">
                        NF #{rec.numeroNfVenda}
                      </span>
                      <span className="block text-[11px] text-emerald-700 mt-0.5">
                        {rec.nfVendaNome}
                      </span>
                    </td>
                    <td className="p-3 text-right font-extrabold text-slate-900 tabular-nums">
                      {formatCurrency(rec.valorVenda)}
                    </td>
                    <td className="p-3">
                      <select
                        value={rec.statusRecebimento}
                        onChange={(e) => onUpdateRecordStatus(rec.id, e.target.value)}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                      >
                        <option value="Aguardando Empenho">Aguardando Empenho</option>
                        <option value="NF Emitida">NF Emitida</option>
                        <option value="Enviada ao Órgão">Enviada ao Órgão</option>
                        <option value="Atestada">Atestada</option>
                        <option value="Pago">Pago</option>
                      </select>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
