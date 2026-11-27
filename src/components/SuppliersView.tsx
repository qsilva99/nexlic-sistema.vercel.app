import { useState, type FormEvent } from "react";
import { Loader2, Search, Trash2 } from "lucide-react";
import { formatCurrency, formatShortDate } from "../data/seed";
import type { ReceitaCnpjData, Supplier } from "../types";

interface SuppliersViewProps {
  suppliers: Supplier[];
  onAddSupplier: (supplier: Omit<Supplier, "id" | "produtos" | "ocorrencias">) => void;
  onDeleteSupplier: (supplierId: string) => void;
  onLookupCnpj: (cnpj: string) => Promise<ReceitaCnpjData | null>;
  onAddProduct: (supplierId: string, nome: string, preco: number) => void;
  onAddIncident: (supplierId: string, tipo: string, obs: string) => void;
}

export function SuppliersView({
  suppliers,
  onAddSupplier,
  onDeleteSupplier,
  onLookupCnpj,
  onAddProduct,
  onAddIncident,
}: SuppliersViewProps) {
  const [newSupplier, setNewSupplier] = useState({
    razaoSocial: "",
    nomeFantasia: "",
    cnpj: "",
    categoria: "Material de Escritório",
    whatsapp: "",
    cidadeUf: "",
    prazoEntrega: "3 dias úteis",
    avaliacao: 5,
  });
  const [lookingUpCnpj, setLookingUpCnpj] = useState(false);

  const [newProductBySupplier, setNewProductBySupplier] = useState<
    Record<string, { nome: string; preco: string }>
  >({});
  const [newIncidentBySupplier, setNewIncidentBySupplier] = useState<
    Record<string, { tipo: string; obs: string }>
  >({});

  const handleLookup = async () => {
    const clean = newSupplier.cnpj.replace(/\D/g, "");
    if (clean.length !== 14) return;
    setLookingUpCnpj(true);
    try {
      const data = await onLookupCnpj(clean);
      if (data) {
        setNewSupplier((prev) => ({
          ...prev,
          cnpj: data.cnpj || prev.cnpj,
          razaoSocial: data.razaoSocial || prev.razaoSocial,
          nomeFantasia: data.nomeFantasia || data.razaoSocial || prev.nomeFantasia,
          cidadeUf:
            data.municipio && data.uf ? `${data.municipio}/${data.uf}` : prev.cidadeUf,
          whatsapp: data.telefone ? data.telefone.replace(/\D/g, "") : prev.whatsapp,
        }));
      }
    } finally {
      setLookingUpCnpj(false);
    }
  };

  const handleSubmitSupplier = (e: FormEvent) => {
    e.preventDefault();
    if (!newSupplier.nomeFantasia.trim()) return;
    onAddSupplier(newSupplier);
    setNewSupplier({
      razaoSocial: "",
      nomeFantasia: "",
      cnpj: "",
      categoria: "Material de Escritório",
      whatsapp: "",
      cidadeUf: "",
      prazoEntrega: "3 dias úteis",
      avaliacao: 5,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">
          Operacional
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Fornecedores, Catálogo & Confiabilidade
        </h1>
        <p className="text-sm text-slate-600">
          Fornecedores são cadastrados automaticamente ao inserir uma Nota Fiscal de Compra (ou
          manualmente abaixo via consulta à Receita Federal).
        </p>
      </div>

      <form
        onSubmit={handleSubmitSupplier}
        className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        <input
          type="text"
          required
          placeholder="Nome Fantasia / Razão Social *"
          value={newSupplier.nomeFantasia}
          onChange={(e) => setNewSupplier({ ...newSupplier, nomeFantasia: e.target.value })}
          className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
        />
        <div className="flex gap-1.5">
          <input
            type="text"
            placeholder="CNPJ (14 dígitos)"
            value={newSupplier.cnpj}
            onChange={(e) => setNewSupplier({ ...newSupplier, cnpj: e.target.value })}
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <button
            type="button"
            disabled={lookingUpCnpj}
            onClick={() => void handleLookup()}
            title="Consultar CNPJ na Receita Federal"
            className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1 shrink-0"
          >
            {lookingUpCnpj ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            RFB
          </button>
        </div>
        <input
          type="text"
          placeholder="Cidade/UF"
          value={newSupplier.cidadeUf}
          onChange={(e) => setNewSupplier({ ...newSupplier, cidadeUf: e.target.value })}
          className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
        />
        <select
          value={newSupplier.categoria}
          onChange={(e) => setNewSupplier({ ...newSupplier, categoria: e.target.value })}
          className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
        >
          <option value="Material de Escritório">Material de Escritório</option>
          <option value="Material de Limpeza">Material de Limpeza</option>
          <option value="Eletrônicos / Informática">Eletrônicos / Informática</option>
          <option value="Geral / Suprimentos">Geral / Suprimentos</option>
        </select>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs"
        >
          + Salvar Fornecedor
        </button>
      </form>

      {suppliers.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800">Nenhum fornecedor cadastrado no momento.</p>
          <p className="text-xs text-slate-500 max-w-xl mx-auto">
            Sempre que você registrar ou importar uma Nota Fiscal de Compra na aba{" "}
            <strong>Compras, Custos & NFs</strong>, o fornecedor e os custos dos itens serão
            cadastrados automaticamente aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {suppliers.map((sup) => {
            const hasIncidents = (sup.ocorrencias || []).length > 0;
            return (
              <div
                key={sup.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-bold text-slate-900 text-base">{sup.nomeFantasia}</h4>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">
                        {sup.categoria}
                      </span>
                      {hasIncidents ? (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-xs font-bold">
                          ⚠ {sup.ocorrencias.length} ocorrência(s)
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-bold">
                          ✓ 100% Confiável
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      CNPJ: {sup.cnpj || "Não informado"} • {sup.cidadeUf || "Brasil"} • Prazo:{" "}
                      {sup.prazoEntrega}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteSupplier(sup.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-700 hover:bg-rose-50"
                    title="Excluir fornecedor"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Excluir
                  </button>
                </div>

                {/* PRODUTOS DO FORNECEDOR */}
                <div className="space-y-2">
                  <span className="text-[11px] font-bold uppercase text-slate-400">
                    Tabela de Preços (Alimentam a Cotação Automaticamente)
                  </span>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {sup.produtos.map((p) => (
                      <div
                        key={p.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-800 block">{p.nome}</span>
                          <span className="text-[11px] text-slate-500">
                            Cotado em {formatShortDate(p.dataCotacao)}
                          </span>
                        </div>
                        <span className="font-extrabold text-emerald-700 tabular-nums">
                          {formatCurrency(p.preco)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <input
                      type="text"
                      placeholder="Adicionar produto ao catálogo..."
                      value={newProductBySupplier[sup.id]?.nome || ""}
                      onChange={(e) =>
                        setNewProductBySupplier((prev) => ({
                          ...prev,
                          [sup.id]: {
                            nome: e.target.value,
                            preco: prev[sup.id]?.preco || "",
                          },
                        }))
                      }
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Preço Compra (R$)"
                      value={newProductBySupplier[sup.id]?.preco || ""}
                      onChange={(e) =>
                        setNewProductBySupplier((prev) => ({
                          ...prev,
                          [sup.id]: {
                            nome: prev[sup.id]?.nome || "",
                            preco: e.target.value,
                          },
                        }))
                      }
                      className="w-36 px-3 py-1.5 rounded-lg border border-slate-300 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const prod = newProductBySupplier[sup.id];
                        if (!prod?.nome || !prod?.preco) return;
                        onAddProduct(sup.id, prod.nome, Number(prod.preco));
                        setNewProductBySupplier((prev) => ({
                          ...prev,
                          [sup.id]: { nome: "", preco: "" },
                        }));
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold"
                    >
                      + Salvar Preço
                    </button>
                  </div>
                </div>

                {/* REGISTRO DE OCORRÊNCIAS DO FORNECEDOR */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <span className="text-[11px] font-bold uppercase text-slate-400">
                    Ocorrências & Histórico de Entrega
                  </span>
                  {(sup.ocorrencias || []).map((oc) => (
                    <div
                      key={oc.id}
                      className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950"
                    >
                      <strong>{oc.tipo}</strong> ({formatShortDate(oc.data)} • {oc.edital}):{" "}
                      {oc.observacao}
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={newIncidentBySupplier[sup.id]?.tipo || "Atraso na entrega"}
                      onChange={(e) =>
                        setNewIncidentBySupplier((prev) => ({
                          ...prev,
                          [sup.id]: {
                            tipo: e.target.value,
                            obs: prev[sup.id]?.obs || "",
                          },
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                    >
                      <option value="Atraso na entrega">Atraso na entrega</option>
                      <option value="Produto divergente/avariado">Produto divergente/avariado</option>
                      <option value="Erro na Nota Fiscal">Erro na Nota Fiscal</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Descreva a ocorrência..."
                      value={newIncidentBySupplier[sup.id]?.obs || ""}
                      onChange={(e) =>
                        setNewIncidentBySupplier((prev) => ({
                          ...prev,
                          [sup.id]: {
                            tipo: prev[sup.id]?.tipo || "Atraso na entrega",
                            obs: e.target.value,
                          },
                        }))
                      }
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const inc = newIncidentBySupplier[sup.id];
                        if (!inc?.obs?.trim()) return;
                        onAddIncident(sup.id, inc.tipo || "Atraso na entrega", inc.obs);
                        setNewIncidentBySupplier((prev) => ({
                          ...prev,
                          [sup.id]: { tipo: "Atraso na entrega", obs: "" },
                        }));
                      }}
                      className="px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 text-xs font-bold"
                    >
                      + Registrar Ocorrência
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
