import { useMemo, useState } from "react";
import {
  Award,
  Building2,
  ExternalLink,
  MessageCircle,
  Package,
  Search,
  ShoppingBag,
  TrendingUp,
  Warehouse,
} from "lucide-react";
import {
  buildWhatsAppQuoteUrl,
  formatCurrency,
  formatShortDate,
  sanitizeHttpUrl,
} from "../data/seed";
import type { FinancialRecord, InventoryItem, Supplier } from "../types";

interface SupplyIntelligencePanelProps {
  inventory: InventoryItem[];
  suppliers: Supplier[];
  financialRecords: FinancialRecord[];
  mode: "estoque" | "fornecedores";
  onOpenSupplierXRay?: (supplier: Supplier) => void;
}

interface ReverseComparisonRow {
  key: string;
  productKey: string;
  productName: string;
  sku: string;
  ncm: string;
  unidade: string;
  supplierName: string;
  matchedSupplier?: Supplier;
  whatsapp?: string;
  linkCompra?: string;
  lastPrice: number;
  minPrice: number;
  lastPurchaseDate: string;
  totalQtyPurchased: number;
  isBestPrice: boolean;
}

function normalizeStr(val?: string): string {
  return String(val || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function SupplyIntelligencePanel({
  inventory,
  suppliers,
  financialRecords,
  mode,
  onOpenSupplierXRay,
}: SupplyIntelligencePanelProps) {
  const [reverseQuery, setReverseQuery] = useState("");

  const supplierByName = useMemo(() => {
    const map = new Map<string, Supplier>();
    for (const s of suppliers) {
      if (s.nomeFantasia) map.set(normalizeStr(s.nomeFantasia), s);
      if (s.razaoSocial) map.set(normalizeStr(s.razaoSocial), s);
    }
    return map;
  }, [suppliers]);

  // Executive KPIs & Top Summaries
  const overview = useMemo(() => {
    let capitalImobilizado = 0;
    let criticalCount = 0;
    const itemValuation: Array<{ id: string; nome: string; sku: string; qtd: number; valorTotal: number }> = [];

    for (const item of inventory) {
      const qtd = Number(item.quantidadeAtual) || 0;
      const reservado = (item.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
      const disponivel = Math.max(0, qtd - reservado);
      if (disponivel <= (Number(item.estoqueMinimo) || 0)) {
        criticalCount += 1;
      }
      const val = qtd * (Number(item.custoMedioUnitario) || 0);
      capitalImobilizado += val;
      if (val > 0 || qtd > 0) {
        itemValuation.push({
          id: item.id,
          nome: item.nome,
          sku: item.sku,
          qtd,
          valorTotal: val,
        });
      }
    }

    const topHighValueProducts = itemValuation
      .sort((a, b) => b.valorTotal - a.valorTotal)
      .slice(0, 5);

    const entryInvoices = financialRecords.filter(
      (r) =>
        r.tipoRegistro === "entrada" ||
        Boolean(r.numeroNfCompra?.trim()) ||
        (Number(r.valorCompra) || 0) > 0
    );

    const totalVolumeComprado = entryInvoices.reduce(
      (acc, r) => acc + (Number(r.valorCompra) || 0),
      0
    );

    const supplierSpendMap = new Map<
      string,
      { fornecedor: string; volume: number; notas: number; matchedSupplier?: Supplier }
    >();

    for (const rec of entryInvoices) {
      const nome = (rec.fornecedor || "").trim();
      const val = Number(rec.valorCompra) || 0;
      if (!nome && val <= 0) continue;
      const key = normalizeStr(nome || "Fornecedor Avulso");
      const existing = supplierSpendMap.get(key) || {
        fornecedor: nome || "Fornecedor Avulso",
        volume: 0,
        notas: 0,
        matchedSupplier: supplierByName.get(key),
      };
      existing.volume += val;
      existing.notas += 1;
      supplierSpendMap.set(key, existing);
    }

    const topSuppliers = Array.from(supplierSpendMap.values())
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 5);

    const maxSupplierVolume = topSuppliers[0]?.volume || 1;

    return {
      capitalImobilizado,
      totalProducts: inventory.length,
      criticalCount,
      totalSuppliers: suppliers.length,
      totalVolumeComprado,
      entryInvoicesCount: entryInvoices.length,
      topSuppliers,
      maxSupplierVolume,
      topHighValueProducts,
    };
  }, [inventory, suppliers, financialRecords, supplierByName]);

  // Reverse Search Matrix: cross-reference Inventory + Entry Invoices + Supplier Catalog
  const reverseRows = useMemo(() => {
    const q = normalizeStr(reverseQuery);

    type Bucket = {
      productKey: string;
      productName: string;
      sku: string;
      ncm: string;
      unidade: string;
      supplierName: string;
      matchedSupplier?: Supplier;
      whatsapp?: string;
      linkCompra?: string;
      prices: Array<{ price: number; date: string; qty: number }>;
      totalQty: number;
    };

    const buckets = new Map<string, Bucket>();

    const upsertBucket = (
      prodKey: string,
      prodName: string,
      sku: string,
      ncm: string,
      unidade: string,
      supName: string,
      price: number,
      date: string,
      qty: number,
      link?: string
    ) => {
      const cleanSup = supName.trim() || "Fornecedor não informado";
      const supNorm = normalizeStr(cleanSup);
      const matched = supplierByName.get(supNorm);
      const bucketKey = `${prodKey}::${supNorm}`;
      const cur: Bucket = buckets.get(bucketKey) || {
        productKey: prodKey,
        productName: prodName,
        sku,
        ncm,
        unidade,
        supplierName: matched?.nomeFantasia || matched?.razaoSocial || cleanSup,
        matchedSupplier: matched,
        whatsapp: matched?.whatsapp,
        linkCompra: link,
        prices: [] as Array<{ price: number; date: string; qty: number }>,
        totalQty: 0,
      };
      if (!cur.sku && sku) cur.sku = sku;
      if (!cur.ncm && ncm) cur.ncm = ncm;
      if (!cur.linkCompra && link) cur.linkCompra = link;
      if (price > 0) {
        cur.prices.push({ price, date: date || "", qty: qty || 0 });
      }
      if (qty > 0) {
        cur.totalQty += qty;
      }
      buckets.set(bucketKey, cur);
    };

    // 1. Catalog items (principal supplier & link)
    for (const item of inventory) {
      const pKey = normalizeStr(item.sku || item.nome || item.id);
      if (item.fornecedorNome || item.custoMedioUnitario > 0 || item.linkCompra) {
        upsertBucket(
          pKey,
          item.nome,
          item.sku,
          item.ncm || "",
          item.unidade || "UN",
          item.fornecedorNome || "Fornecedor Principal (Catálogo)",
          Number(item.custoMedioUnitario) || 0,
          item.ultimaAtualizacao?.slice(0, 10) || "",
          0,
          item.linkCompra
        );
      }
    }

    // 2. Entry Invoices (NFs de Entrada -> itensEntrada)
    for (const rec of financialRecords) {
      const dateStr = (rec.dataEmissao || rec.dataRegistro || "").slice(0, 10);
      if (Array.isArray(rec.itensEntrada) && rec.itensEntrada.length > 0) {
        for (const line of rec.itensEntrada) {
          const matchedInv = line.inventoryItemId
            ? inventory.find((i) => i.id === line.inventoryItemId)
            : inventory.find(
                (i) =>
                  (line.sku && normalizeStr(i.sku) === normalizeStr(line.sku)) ||
                  normalizeStr(i.nome) === normalizeStr(line.descricao)
              );
          const pKey = normalizeStr(
            matchedInv?.sku || line.sku || line.descricao || line.id
          );
          upsertBucket(
            pKey,
            matchedInv?.nome || line.descricao,
            line.sku || matchedInv?.sku || "",
            line.ncm || matchedInv?.ncm || "",
            line.unidade || matchedInv?.unidade || "UN",
            rec.fornecedor || "Fornecedor NF Entrada",
            Number(line.valorUnitario) || 0,
            dateStr,
            Number(line.qtd) || 0,
            matchedInv?.linkCompra
          );
        }
      } else if (rec.fornecedor && rec.itensCobertos && (Number(rec.valorCompra) || 0) > 0) {
        const pKey = normalizeStr(rec.itensCobertos.slice(0, 50));
        upsertBucket(
          pKey,
          rec.itensCobertos,
          "",
          "",
          "UN",
          rec.fornecedor,
          Number(rec.valorCompra) || 0,
          dateStr,
          1,
          undefined
        );
      }
    }

    // 3. Registered Supplier Products
    for (const sup of suppliers) {
      for (const prod of sup.produtos || []) {
        const matchedInv = inventory.find(
          (i) =>
            (prod.sku && normalizeStr(i.sku) === normalizeStr(prod.sku)) ||
            normalizeStr(i.nome) === normalizeStr(prod.nome)
        );
        const pKey = normalizeStr(matchedInv?.sku || prod.sku || prod.nome);
        upsertBucket(
          pKey,
          matchedInv?.nome || prod.nome,
          prod.sku || matchedInv?.sku || "",
          matchedInv?.ncm || "",
          prod.unidade || matchedInv?.unidade || "UN",
          sup.nomeFantasia || sup.razaoSocial,
          Number(prod.preco) || 0,
          prod.dataCotacao || "",
          0,
          prod.link || matchedInv?.linkCompra
        );
      }
    }

    // Convert buckets & compute best price per productKey
    const minPriceByProduct = new Map<string, number>();
    const rawList: ReverseComparisonRow[] = [];

    for (const [key, b] of buckets.entries()) {
      const sortedByDate = [...b.prices].sort((a, z) => z.date.localeCompare(a.date));
      const lastEntry = sortedByDate[0];
      const positivePrices = b.prices.map((p) => p.price).filter((p) => p > 0);
      const minPrice = positivePrices.length > 0 ? Math.min(...positivePrices) : 0;
      const lastPrice = lastEntry?.price || minPrice;

      if (minPrice > 0) {
        const curBest = minPriceByProduct.get(b.productKey);
        if (curBest === undefined || minPrice < curBest) {
          minPriceByProduct.set(b.productKey, minPrice);
        }
      }

      rawList.push({
        key,
        productKey: b.productKey,
        productName: b.productName,
        sku: b.sku,
        ncm: b.ncm,
        unidade: b.unidade,
        supplierName: b.supplierName,
        matchedSupplier: b.matchedSupplier,
        whatsapp: b.whatsapp,
        linkCompra: b.linkCompra,
        lastPrice,
        minPrice,
        lastPurchaseDate: lastEntry?.date || "",
        totalQtyPurchased: b.totalQty,
        isBestPrice: false,
      });
    }

    const filtered = rawList
      .filter((row) => {
        if (!q) return true;
        const text = normalizeStr(
          `${row.productName} ${row.sku} ${row.ncm} ${row.supplierName}`
        );
        return text.includes(q);
      })
      .map((row) => {
        const best = minPriceByProduct.get(row.productKey);
        return {
          ...row,
          isBestPrice: Boolean(best && row.minPrice > 0 && Math.abs(row.minPrice - best) < 0.01),
        };
      })
      .sort((a, b) => {
        if (a.productKey !== b.productKey) {
          return a.productName.localeCompare(b.productName);
        }
        if (a.minPrice > 0 && b.minPrice > 0) return a.minPrice - b.minPrice;
        return a.supplierName.localeCompare(b.supplierName);
      });

    return filtered;
  }, [inventory, financialRecords, suppliers, supplierByName, reverseQuery]);

  return (
    <div className="space-y-4">
      {/* 4 KPI CARDS DO TOPO EXECUTIVO */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 tabular-nums">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Capital Imobilizado</span>
            <Warehouse className="w-4 h-4 text-[#0077FF]" />
          </div>
          <p className="text-xl font-extrabold text-slate-900">
            {formatCurrency(overview.capitalImobilizado)}
          </p>
          <span className="text-[11px] text-slate-500 block">
            Soma de qtd atual × custo médio
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Saúde do Catálogo</span>
            <Package className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-xl font-extrabold text-slate-900">
            {overview.totalProducts} <span className="text-xs font-bold text-slate-500">produtos</span>
          </p>
          <span
            className={`text-[11px] font-semibold block ${
              overview.criticalCount > 0 ? "text-rose-600" : "text-emerald-700"
            }`}
          >
            {overview.criticalCount > 0
              ? `${overview.criticalCount} em estoque mínimo / crítico`
              : "Todos os itens com saldo saudável"}
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Base de Fornecedores</span>
            <Building2 className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-xl font-extrabold text-slate-900">
            {overview.totalSuppliers}{" "}
            <span className="text-xs font-bold text-slate-500">cadastrados</span>
          </p>
          <span className="text-[11px] text-slate-500 block">
            {overview.topSuppliers.length} fornecedor(es) com compras ativas
          </span>
        </div>

        <div className="bg-[#041128] text-white rounded-2xl border border-[#122B59] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
            <span>Volume Comprado (NFs Entrada)</span>
            <ShoppingBag className="w-4 h-4 text-[#00D4AA]" />
          </div>
          <p className="text-xl font-extrabold text-[#00D4AA]">
            {formatCurrency(overview.totalVolumeComprado)}
          </p>
          <span className="text-[11px] text-slate-300 block">
            {overview.entryInvoicesCount} NF(s) de compra registrada(s)
          </span>
        </div>
      </div>

      {/* RESUMOS VISUAIS: TOP 5 FORNECEDORES & MAIORES VALORES EM ESTOQUE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#0077FF]" />
              Top 5 Fornecedores por Volume de Compras (R$)
            </h3>
            <span className="text-[11px] text-slate-500">NFs de Entrada</span>
          </div>

          {overview.topSuppliers.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              Registre NFs de Entrada na aba Compras & NFs para ranquear o volume comprado por fornecedor.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs tabular-nums">
              {overview.topSuppliers.map((sup, idx) => {
                const widthPct = Math.max(
                  8,
                  Math.round((sup.volume / overview.maxSupplierVolume) * 100)
                );
                return (
                  <div key={`${sup.fornecedor}-${idx}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      {sup.matchedSupplier && onOpenSupplierXRay ? (
                        <button
                          type="button"
                          onClick={() => onOpenSupplierXRay(sup.matchedSupplier!)}
                          className="font-bold text-slate-800 hover:text-[#0077FF] truncate text-left cursor-pointer"
                        >
                          {idx + 1}. {sup.fornecedor}
                        </button>
                      ) : (
                        <span className="font-bold text-slate-800 truncate">
                          {idx + 1}. {sup.fornecedor}
                        </span>
                      )}
                      <span className="font-extrabold text-slate-900 shrink-0">
                        {formatCurrency(sup.volume)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-[#0077FF]" style={{ width: `${widthPct}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {sup.notas} NF(s)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-600" />
              Produtos de Maior Valor em Estoque
            </h3>
            <span className="text-[11px] text-slate-500">
              {mode === "estoque" ? "Capital imobilizado" : "Catálogo conectado"}
            </span>
          </div>

          {overview.topHighValueProducts.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              Cadastre itens no estoque ou registre entradas para acompanhar os ativos de maior valor.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs tabular-nums">
              {overview.topHighValueProducts.map((item) => (
                <div key={item.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 truncate">{item.nome}</p>
                    <span className="text-[10px] text-slate-500">
                      SKU: {item.sku || "-"} · Saldo: {item.qtd}
                    </span>
                  </div>
                  <strong className="text-slate-900 shrink-0">
                    {formatCurrency(item.valorTotal)}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* BUSCA REVERSA: RASTREAR FORNECEDORES POR PRODUTO */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Search className="w-4 h-4 text-[#0077FF]" />
              Rastrear Fornecedores por Produto (Busca Reversa & Comparativo de Preços)
            </h3>
            <p className="text-xs text-slate-500">
              Pesquise por nome, SKU ou NCM para comparar fornecedores principais, histórico de NFs de
              Entrada, links diretos de compra e menor custo pago.
            </p>
          </div>
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar produto, SKU ou NCM..."
              value={reverseQuery}
              onChange={(e) => setReverseQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
            />
          </div>
        </div>

        {reverseRows.length === 0 ? (
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
            {reverseQuery.trim()
              ? `Nenhum registro encontrado para "${reverseQuery}".`
              : "Cadastre produtos com fornecedor principal ou lance NFs de Entrada para comparar fornecedores automaticamente."}
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs min-w-[860px]">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="p-3 font-bold">Produto (SKU / NCM)</th>
                  <th className="p-3 font-bold">Fornecedor & Contato</th>
                  <th className="p-3 font-bold text-right">Último Preço Pago</th>
                  <th className="p-3 font-bold text-right">Menor Preço Histórico</th>
                  <th className="p-3 font-bold">Última Aquisição</th>
                  <th className="p-3 font-bold text-right">Qtd Total Comprada</th>
                  <th className="p-3 font-bold text-right">Compra Direta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {reverseRows.slice(0, reverseQuery.trim() ? 60 : 12).map((row) => {
                  const safeLink = sanitizeHttpUrl(row.linkCompra);
                  return (
                    <tr key={row.key} className="hover:bg-slate-50/70 align-middle">
                      <td className="p-3">
                        <strong className="text-slate-900 block">{row.productName}</strong>
                        <span className="text-[10px] text-slate-500">
                          {row.sku ? `SKU: ${row.sku}` : "Sem SKU"}
                          {row.ncm ? ` · NCM: ${row.ncm}` : ""} · {row.unidade}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {row.matchedSupplier && onOpenSupplierXRay ? (
                            <button
                              type="button"
                              onClick={() => onOpenSupplierXRay(row.matchedSupplier!)}
                              className="font-bold text-slate-800 hover:text-[#0077FF] underline decoration-slate-300 cursor-pointer text-left"
                            >
                              {row.supplierName}
                            </button>
                          ) : (
                            <strong className="text-slate-800">{row.supplierName}</strong>
                          )}
                          {row.whatsapp && (
                            <a
                              href={buildWhatsAppQuoteUrl(
                                row.whatsapp,
                                row.productName,
                                1,
                                row.unidade
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold hover:bg-emerald-100"
                              title="Chamar fornecedor no WhatsApp"
                            >
                              <MessageCircle className="w-3 h-3" /> WhatsApp
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-right font-bold text-slate-900">
                        {row.lastPrice > 0 ? formatCurrency(row.lastPrice) : "—"}
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <span className="font-extrabold text-slate-900">
                            {row.minPrice > 0 ? formatCurrency(row.minPrice) : "—"}
                          </span>
                          {row.isBestPrice && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
                              Melhor Preço
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-slate-600">
                        {row.lastPurchaseDate ? formatShortDate(row.lastPurchaseDate) : "Catálogo"}
                      </td>
                      <td className="p-3 text-right font-bold text-slate-800">
                        {row.totalQtyPurchased > 0
                          ? `${row.totalQtyPurchased} ${row.unidade}`
                          : "—"}
                      </td>
                      <td className="p-3 text-right">
                        {safeLink ? (
                          <a
                            href={safeLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold"
                          >
                            Abrir Link de Compra <ExternalLink className="w-3 h-3 text-[#00D4AA]" />
                          </a>
                        ) : (
                          <span className="text-[10px] text-slate-400">Sem link</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
