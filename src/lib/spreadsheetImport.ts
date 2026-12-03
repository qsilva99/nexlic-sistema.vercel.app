import * as XLSX from "xlsx";
import { calcularPrecificacaoItem } from "../data/seed";
import type {
  ActiveRole,
  GlobalParams,
  PortalFeeConfig,
  SupplierColumnMapping,
  Tender,
  TenderItem,
} from "../types";

export const MAX_SPREADSHEET_ROWS = 5000;
const SUPPLIER_MAPPING_STORAGE_KEY = "nexlic_supplier_sheet_mapping_v1";

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Record<string, string>[];
  fileName: string;
  sheetName: string;
  totalRows: number;
}

export interface NormalizedPriceRow {
  rowIndex: number;
  descricao: string;
  sku: string;
  unidade: string;
  preco: number;
  prazo: string;
}

export interface MatchedSpreadsheetRow {
  rowIndex: number;
  descricao: string;
  sku: string;
  unidade: string;
  preco: number;
  prazo: string;
  matchedItemId: string;
  confidence: number;
  confirmed: boolean;
}

export function normalizeTextForMatch(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeForMatch(raw: string): string[] {
  const stopWords = new Set([
    "de",
    "da",
    "do",
    "dos",
    "das",
    "para",
    "com",
    "sem",
    "em",
    "por",
    "que",
    "tipo",
    "unidade",
    "caixa",
    "pacote",
    "item",
  ]);
  return normalizeTextForMatch(raw)
    .split(" ")
    .filter((w) => w.length >= 2 && !stopWords.has(w));
}

export function parseLocalizedNumber(raw: unknown): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const str = String(raw ?? "")
    .replace(/R\$/gi, "")
    .replace(/\s+/g, "")
    .trim();
  if (!str) return NaN;

  // Handle Brazilian format (1.234,56) vs US format (1,234.56 or 123.45)
  const hasComma = str.includes(",");
  const hasDot = str.includes(".");
  let normalized = str;

  if (hasComma && hasDot) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      normalized = str.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = str.replace(/,/g, "");
    }
  } else if (hasComma) {
    normalized = str.replace(",", ".");
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export async function parsePriceSpreadsheetFile(file: File): Promise<ParsedSpreadsheet> {
  if (!file) {
    throw new Error("Selecione um arquivo .xlsx ou .csv.");
  }
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".xls") && !lowerName.endsWith(".csv")) {
    throw new Error("Formato não suportado. Envie uma planilha .xlsx ou .csv válida.");
  }

  let workbook: XLSX.WorkBook;
  try {
    const buffer = await file.arrayBuffer();
    if (lowerName.endsWith(".csv")) {
      const utf8Text = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
      const text = utf8Text.includes("\ufffd")
        ? new TextDecoder("iso-8859-1").decode(buffer)
        : utf8Text;
      workbook = XLSX.read(text, { type: "string", raw: true });
    } else {
      workbook = XLSX.read(buffer, { type: "array" });
    }
  } catch (err) {
    throw new Error(
      `Não foi possível ler o arquivo "${file.name}". Verifique se a planilha não está corrompida ou protegida por senha. (${
        err instanceof Error ? err.message : "erro de leitura"
      })`
    );
  }

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error("A planilha não possui abas legíveis.");
  }
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) {
    throw new Error("A primeira aba da planilha está vazia.");
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    blankrows: false,
  });

  if (!Array.isArray(matrix) || matrix.length < 2) {
    throw new Error("A planilha precisa conter uma linha de cabeçalho e pelo menos 1 linha de dados.");
  }

  const rawHeaders = (matrix[0] || []).map((cell, idx) => {
    const clean = String(cell ?? "").trim();
    return clean || `Coluna_${idx + 1}`;
  });

  const nonEmptyHeaders = rawHeaders.filter((h) => h.length > 0);
  if (nonEmptyHeaders.length === 0) {
    throw new Error("Não foi possível identificar os títulos das colunas na primeira linha.");
  }

  const dataRows = matrix.slice(1).filter((row) =>
    Array.isArray(row) && row.some((cell) => String(cell ?? "").trim() !== "")
  );

  if (dataRows.length === 0) {
    throw new Error("Nenhuma linha preenchida encontrada abaixo do cabeçalho.");
  }

  if (dataRows.length > MAX_SPREADSHEET_ROWS) {
    throw new Error(
      `A planilha possui ${dataRows.length.toLocaleString("pt-BR")} linhas, acima do limite seguro de ${MAX_SPREADSHEET_ROWS.toLocaleString("pt-BR")} linhas. Divida o arquivo e tente novamente.`
    );
  }

  const rows: Record<string, string>[] = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const rowArr = dataRows[i];
    const obj: Record<string, string> = {};
    for (let c = 0; c < rawHeaders.length; c += 1) {
      obj[rawHeaders[c]] = String(rowArr[c] ?? "").trim();
    }
    rows.push(obj);
    if (i > 0 && i % 1000 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return {
    headers: rawHeaders,
    rows,
    fileName: file.name,
    sheetName,
    totalRows: rows.length,
  };
}

export function inferColumnMapping(headers: string[]): SupplierColumnMapping {
  const findCol = (patterns: RegExp[]): string | undefined =>
    headers.find((h) => {
      const norm = normalizeTextForMatch(h);
      return patterns.some((rx) => rx.test(norm));
    });

  return {
    descricao: findCol([/^desc/, /produto/, /material/, /especific/, /item/, /nome/]),
    sku: findCol([/sku/, /codigo/, /^cod\b/, /ref/, /ean/, /gtin/, /partnumber/]),
    unidade: findCol([/^un/, /unidade/, /medida/, /embalagem/]),
    preco: findCol([/preco/, /valor/, /custo/, /unit/, /^vlr/, /^p\b/]),
    prazo: findCol([/prazo/, /entrega/, /lead/, /dias/]),
  };
}

export function loadSupplierColumnMapping(supplierId: string): SupplierColumnMapping | null {
  if (!supplierId) return null;
  try {
    const raw = localStorage.getItem(SUPPLIER_MAPPING_STORAGE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, SupplierColumnMapping>;
    return all[supplierId] || null;
  } catch {
    return null;
  }
}

export function saveSupplierColumnMapping(
  supplierId: string,
  mapping: SupplierColumnMapping
): void {
  if (!supplierId) return;
  try {
    const raw = localStorage.getItem(SUPPLIER_MAPPING_STORAGE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, SupplierColumnMapping>) : {};
    all[supplierId] = mapping;
    localStorage.setItem(SUPPLIER_MAPPING_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

export async function buildMatchedRowsAsync(
  parsed: ParsedSpreadsheet,
  mapping: SupplierColumnMapping,
  tenderItems: TenderItem[]
): Promise<{
  matchedRows: MatchedSpreadsheetRow[];
  invalidPriceCount: number;
  emptyDescCount: number;
}> {
  if (!mapping.descricao || !mapping.preco) {
    throw new Error("Mapeie obrigatoriamente as colunas de Descrição e Preço antes de continuar.");
  }

  const indexedItems = tenderItems.map((item) => ({
    item,
    normDesc: normalizeTextForMatch(`${item.descricao} ${item.marcaModelo || ""}`),
    tokens: tokenizeForMatch(`${item.descricao} ${item.termoBusca || ""} ${item.marcaModelo || ""}`),
    normUnit: normalizeTextForMatch(item.unidade),
  }));

  const matchedRows: MatchedSpreadsheetRow[] = [];
  let invalidPriceCount = 0;
  let emptyDescCount = 0;

  for (let i = 0; i < parsed.rows.length; i += 1) {
    const row = parsed.rows[i];
    const desc = String(row[mapping.descricao] || "").trim();
    if (!desc) {
      emptyDescCount += 1;
      continue;
    }

    const price = parseLocalizedNumber(row[mapping.preco]);
    if (!Number.isFinite(price) || price <= 0) {
      invalidPriceCount += 1;
      continue;
    }

    const sku = mapping.sku ? String(row[mapping.sku] || "").trim() : "";
    const unidade = mapping.unidade ? String(row[mapping.unidade] || "UN").trim() || "UN" : "UN";
    const prazo = mapping.prazo ? String(row[mapping.prazo] || "").trim() : "";

    let bestItemId = "";
    let bestConfidence = 0;

    if (indexedItems.length > 0) {
      const rowNorm = normalizeTextForMatch(desc);
      const rowTokens = tokenizeForMatch(desc);
      const rowUnit = normalizeTextForMatch(unidade);
      const skuNorm = normalizeTextForMatch(sku);

      for (const candidate of indexedItems) {
        let score = 0;
        if (skuNorm && skuNorm.length >= 3 && candidate.normDesc.includes(skuNorm)) {
          score = Math.max(score, 92);
        }
        if (rowNorm === candidate.normDesc) {
          score = 100;
        } else if (rowTokens.length > 0 && candidate.tokens.length > 0) {
          const candSet = new Set(candidate.tokens);
          let overlap = 0;
          for (const t of rowTokens) {
            if (candSet.has(t)) {
              overlap += 1;
            } else {
              for (const ct of candidate.tokens) {
                if (ct.length >= 4 && t.length >= 4 && (ct.includes(t) || t.includes(ct))) {
                  overlap += 0.6;
                  break;
                }
              }
            }
          }
          const unionSize = new Set([...rowTokens, ...candidate.tokens]).size || 1;
          const jaccard = overlap / unionSize;
          const recall = overlap / candidate.tokens.length;
          score = Math.max(score, Math.round((jaccard * 0.55 + recall * 0.45) * 90));
        }

        if (rowUnit && candidate.normUnit && rowUnit === candidate.normUnit && score >= 25) {
          score = Math.min(100, score + 10);
        }

        if (score > bestConfidence) {
          bestConfidence = score;
          bestItemId = candidate.item.id;
        }
      }
    }

    const finalMatchId = bestConfidence >= 28 ? bestItemId : "";
    matchedRows.push({
      rowIndex: i + 2,
      descricao: desc,
      sku,
      unidade,
      preco: Number(price.toFixed(2)),
      prazo,
      matchedItemId: finalMatchId,
      confidence: bestConfidence,
      confirmed: bestConfidence >= 65 && Boolean(finalMatchId),
    });

    if (i > 0 && i % 350 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return { matchedRows, invalidPriceCount, emptyDescCount };
}

export function exportTenderQuoteToExcel(
  tender: Tender,
  portalFee: PortalFeeConfig,
  globalParams: GlobalParams,
  activeRole: ActiveRole
): void {
  const canViewFinance = activeRole !== "tecnico";
  const rows = tender.itens.map((item) => {
    const calc = calcularPrecificacaoItem(
      item,
      globalParams.defaultImposto,
      globalParams.defaultMargem,
      activeRole,
      portalFee,
      tender.itens.length,
      { alertaMargemMinimaPerc: globalParams.alertaMargemMinimaPerc }
    );

    const bestQuote = Array.isArray(item.cotacoes) && item.cotacoes.length > 0
      ? [...item.cotacoes].sort((a, b) => a.precoUnitario + a.frete - (b.precoUnitario + b.frete))[0]
      : null;

    if (!canViewFinance) {
      return {
        Item: item.numero,
        Descrição: item.descricao,
        Qtd: item.qtd,
        Unidade: item.unidade,
        "Marca/Modelo": item.marcaModelo || "",
        "Ref. Edital (R$)": Number(item.valorRef) || 0,
        "Custo Fornecedor (R$)": Number(item.custoFornecedor) || 0,
        "Frete Unitário (R$)": Number(item.frete) || 0,
        "Fornecedor Cotado": bestQuote?.fornecedor || "",
        "Preço Mín. Lance Unit. (R$)": Number(calc.precoMinimoUnitario.toFixed(2)),
        "Preço Mín. Lance Total (R$)": Number(calc.precoMinimoTotal.toFixed(2)),
      };
    }

    return {
      Item: item.numero,
      Descrição: item.descricao,
      Qtd: item.qtd,
      Unidade: item.unidade,
      "Marca/Modelo": item.marcaModelo || "",
      "Fornecedor Cotado": bestQuote?.fornecedor || "",
      "Ref. Edital Unit. (R$)": Number(item.valorRef) || 0,
      "Custo Unit. (R$)": Number(item.custoFornecedor) || 0,
      "Frete Unit. (R$)": Number(item.frete) || 0,
      "Seguro + Adic. (R$)": Number(
        ((Number(item.seguroUnitario) || 0) + (Number(item.custoEntregaAdicional) || 0)).toFixed(2)
      ),
      "Imposto (%)": calc.impostoPerc,
      "Taxa Portal (%)": calc.portalPerc,
      "Margem (%)": calc.margemPerc,
      "Preço Final Mín. Unit. (R$)": Number(calc.precoMinimoUnitario.toFixed(2)),
      "Preço Final Total (R$)": Number(calc.precoMinimoTotal.toFixed(2)),
      "Lucro Estimado Total (R$)": Number(calc.lucroTotal.toFixed(2)),
    };
  });

  const totalRef = tender.itens.reduce(
    (s, it) => s + (Number(it.valorRef) || 0) * (Number(it.qtd) || 1),
    0
  );
  const totalCost = tender.itens.reduce(
    (s, it) =>
      s +
      ((Number(it.custoFornecedor) || 0) +
        (Number(it.frete) || 0) +
        (Number(it.seguroUnitario) || 0) +
        (Number(it.custoEntregaAdicional) || 0)) *
        (Number(it.qtd) || 1),
    0
  );
  const totalFinal = tender.itens.reduce((s, it) => {
    const c = calcularPrecificacaoItem(
      it,
      globalParams.defaultImposto,
      globalParams.defaultMargem,
      activeRole,
      portalFee,
      tender.itens.length
    );
    return s + c.precoMinimoTotal;
  }, 0);
  const totalLucro = tender.itens.reduce((s, it) => {
    const c = calcularPrecificacaoItem(
      it,
      globalParams.defaultImposto,
      globalParams.defaultMargem,
      activeRole,
      portalFee,
      tender.itens.length
    );
    return s + c.lucroTotal;
  }, 0);

  if (canViewFinance) {
    rows.push({
      Item: 0,
      Descrição: "TOTAIS GERAIS DA COTAÇÃO",
      Qtd: tender.itens.reduce((s, it) => s + (Number(it.qtd) || 0), 0),
      Unidade: "-",
      "Marca/Modelo": "",
      "Fornecedor Cotado": "",
      "Ref. Edital Unit. (R$)": Number(totalRef.toFixed(2)),
      "Custo Unit. (R$)": Number(totalCost.toFixed(2)),
      "Frete Unit. (R$)": 0,
      "Seguro + Adic. (R$)": 0,
      "Imposto (%)": 0,
      "Taxa Portal (%)": 0,
      "Margem (%)": 0,
      "Preço Final Mín. Unit. (R$)": 0,
      "Preço Final Total (R$)": Number(totalFinal.toFixed(2)),
      "Lucro Estimado Total (R$)": Number(totalLucro.toFixed(2)),
    });
  } else {
    rows.push({
      Item: 0,
      Descrição: "TOTAIS GERAIS DA COTAÇÃO",
      Qtd: tender.itens.reduce((s, it) => s + (Number(it.qtd) || 0), 0),
      Unidade: "-",
      "Marca/Modelo": "",
      "Ref. Edital (R$)": Number(totalRef.toFixed(2)),
      "Custo Fornecedor (R$)": Number(totalCost.toFixed(2)),
      "Frete Unitário (R$)": 0,
      "Fornecedor Cotado": "",
      "Preço Mín. Lance Unit. (R$)": 0,
      "Preço Mín. Lance Total (R$)": Number(totalFinal.toFixed(2)),
    });
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Cotação");
  const safePregao = (tender.numeroPregao || tender.id || "cotacao")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 40);
  XLSX.writeFile(wb, `NEXLIC_Cotacao_${safePregao}.xlsx`);
}
