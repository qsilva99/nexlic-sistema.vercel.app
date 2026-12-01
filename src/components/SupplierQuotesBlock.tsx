import { useState } from "react";
import { Check, MessageSquare, Plus, Trash2, Trophy } from "lucide-react";
import { buildWhatsAppQuoteUrl, formatCurrency } from "../data/seed";
import type { Supplier, SupplierQuoteOption, TenderItem } from "../types";

interface SupplierQuotesBlockProps {
  item: TenderItem;
  suppliers: Supplier[];
  deliveryCity?: string;
  disabled?: boolean;
  onUpdateQuotes: (quotes: SupplierQuoteOption[]) => void;
  onApplyQuote: (precoUnitario: number, frete: number, fornecedor: string) => void;
}

export function SupplierQuotesBlock({
  item,
  suppliers,
  deliveryCity,
  disabled = false,
  onUpdateQuotes,
  onApplyQuote,
}: SupplierQuotesBlockProps) {
  const quotes = Array.isArray(item.cotacoes) ? item.cotacoes : [];
  const [expanded, setExpanded] = useState(quotes.length > 0);
  const [fornecedor, setFornecedor] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [precoUnitario, setPrecoUnitario] = useState("");
  const [frete, setFrete] = useState("0");
  const [prazoEntrega, setPrazoEntrega] = useState("5 dias");

  const minTotal =
    quotes.length > 0
      ? Math.min(...quotes.map((q) => (Number(q.precoUnitario) || 0) + (Number(q.frete) || 0)))
      : null;

  const genericWaUrl = buildWhatsAppQuoteUrl(
    undefined,
    item.descricao,
    item.qtd,
    item.unidade,
    deliveryCity
  );

  const handleSelectKnownSupplier = (name: string) => {
    setFornecedor(name);
    const matched = suppliers.find(
      (s) =>
        s.nomeFantasia.toLowerCase() === name.toLowerCase() ||
        s.razaoSocial.toLowerCase() === name.toLowerCase()
    );
    if (matched) {
      if (matched.whatsapp) setWhatsapp(matched.whatsapp);
      if (matched.prazoEntrega) setPrazoEntrega(matched.prazoEntrega);
    }
  };

  const handleAddQuote = () => {
    if (quotes.length >= 3) return;
    const price = Number(precoUnitario);
    if (!fornecedor.trim() || !Number.isFinite(price) || price <= 0) return;
    const nextQuote: SupplierQuoteOption = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fornecedor: fornecedor.trim(),
      whatsapp: whatsapp.trim() || undefined,
      precoUnitario: price,
      frete: Number(frete) || 0,
      prazoEntrega: prazoEntrega.trim() || "A combinar",
    };
    onUpdateQuotes([...quotes, nextQuote]);
    setFornecedor("");
    setWhatsapp("");
    setPrecoUnitario("");
    setFrete("0");
    setPrazoEntrega("5 dias");
  };

  const handleRemoveQuote = (id: string) => {
    onUpdateQuotes(quotes.filter((q) => q.id !== id));
  };

  const datalistId = `sup-quotes-${item.id}`;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <a
          href={genericWaUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
        >
          <MessageSquare className="w-3 h-3" /> Cotar no WhatsApp
        </a>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold text-[11px] cursor-pointer transition ${
            quotes.length > 0
              ? "bg-indigo-50 border-indigo-200 text-indigo-900 hover:bg-indigo-100"
              : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
          }`}
        >
          Cotações Fornecedores ({quotes.length}/3)
          {minTotal !== null && (
            <span className="text-emerald-700 ml-1 tabular-nums">
              · Menor: {formatCurrency(minTotal)}
            </span>
          )}
        </button>
      </div>

      {expanded && (
        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-[11px]">
          {quotes.length > 0 && (
            <div className="space-y-1.5">
              {quotes.map((q) => {
                const totalUnit = (Number(q.precoUnitario) || 0) + (Number(q.frete) || 0);
                const isBest = minTotal !== null && Math.abs(totalUnit - minTotal) < 0.001;
                const waDirect = q.whatsapp
                  ? buildWhatsAppQuoteUrl(
                      q.whatsapp,
                      item.descricao,
                      item.qtd,
                      item.unidade,
                      deliveryCity
                    )
                  : null;

                return (
                  <div
                    key={q.id}
                    className={`p-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 ${
                      isBest
                        ? "bg-emerald-50 border-emerald-300"
                        : "bg-white border-slate-200"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900">{q.fornecedor}</span>
                        {isBest && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-extrabold uppercase">
                            <Trophy className="w-2.5 h-2.5" /> Menor Oferta
                          </span>
                        )}
                      </div>
                      <div className="text-slate-600 tabular-nums mt-0.5">
                        Unit: <strong>{formatCurrency(q.precoUnitario)}</strong> + Frete:{" "}
                        <strong>{formatCurrency(q.frete)}</strong> = Total:{" "}
                        <strong className={isBest ? "text-emerald-800" : "text-[#041128]"}>
                          {formatCurrency(totalUnit)}
                        </strong>{" "}
                        · Prazo: {q.prazoEntrega}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {waDirect && (
                        <a
                          href={waDirect}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Enviar mensagem no WhatsApp do fornecedor"
                          className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                        >
                          <MessageSquare className="w-3 h-3" />
                        </a>
                      )}
                      {!disabled && (
                        <button
                          type="button"
                          onClick={() => onApplyQuote(q.precoUnitario, q.frete, q.fornecedor)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> Aplicar
                        </button>
                      )}
                      {!disabled && (
                        <button
                          type="button"
                          onClick={() => handleRemoveQuote(q.id)}
                          title="Remover cotação"
                          className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!disabled && quotes.length < 3 && (
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 pt-1 border-t border-slate-200/80">
              <datalist id={datalistId}>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.nomeFantasia || s.razaoSocial} />
                ))}
              </datalist>
              <input
                type="text"
                list={datalistId}
                placeholder="Fornecedor *"
                value={fornecedor}
                onChange={(e) => handleSelectKnownSupplier(e.target.value)}
                className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px]"
              />
              <input
                type="text"
                placeholder="WhatsApp (DDD)"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] tabular-nums"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Preço Unit *"
                value={precoUnitario}
                onChange={(e) => setPrecoUnitario(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] tabular-nums font-bold"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Frete Unit"
                value={frete}
                onChange={(e) => setFrete(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] tabular-nums"
              />
              <div className="flex gap-1">
                <input
                  type="text"
                  placeholder="Prazo"
                  value={prazoEntrega}
                  onChange={(e) => setPrazoEntrega(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleAddQuote}
                  title="Adicionar cotação"
                  className="px-2.5 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
