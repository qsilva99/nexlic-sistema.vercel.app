import * as XLSX from "xlsx";
import { getPortalFeeConfig } from "../data/seed";
import { computeTenderProfitabilityOverview } from "./pricingEngine";
import type {
  DisputePostMortemRecord,
  GlobalParams,
  PortalFee,
  Tender,
} from "../types";

export function isPostMortemOutcomeResult(resultado: string | undefined): boolean {
  const clean = (resultado || "").trim();
  if (!clean) return false;
  return /ganho|venc|homolog|adjudic|perdid|desclassific|fracass/i.test(clean);
}

export function normalizePostMortemOutcomeLabel(resultado: string): string {
  const raw = (resultado || "").trim();
  if (/ganho|venc|homolog|adjudic/i.test(raw)) return "Ganho";
  if (/desclassific/i.test(raw)) return "Desclassificado";
  if (/perdid|fracass/i.test(raw)) return "Perdido";
  return raw || "Perdido";
}

export function buildPostMortemFromTender(
  tender: Tender,
  opts: {
    empresaId?: string;
    globalParams: GlobalParams;
    portalFees: PortalFee[];
    existing?: DisputePostMortemRecord;
    override?: {
      motivoPerda?: string;
      vencedorNome?: string;
      vencedorCnpj?: string;
      precoVencedor?: number;
      licoesAprendidas?: string;
    };
  }
): DisputePostMortemRecord {
  const nowIso = new Date().toISOString();
  const normalizedResult = normalizePostMortemOutcomeLabel(tender.resultado || "");
  const isWin = normalizedResult === "Ganho";

  const sumItemBids = (tender.itens || []).reduce(
    (acc, it) => acc + (Number(it.meuLanceAtual) || 0) * (Number(it.qtd) || 1),
    0
  );
  const sumItemRefs = (tender.itens || []).reduce(
    (acc, it) => acc + (Number(it.valorRef) || 0) * (Number(it.qtd) || 1),
    0
  );

  const meuMenorLance = Number(
    (
      (sumItemBids > 0 ? sumItemBids : 0) ||
      (isWin ? Number(tender.valorFinalVencedor) || 0 : 0) ||
      sumItemRefs ||
      Number(tender.valorEstimado) ||
      0
    ).toFixed(2)
  );

  const precoVencedor = Number(
    (
      opts.override?.precoVencedor ??
      (isWin
        ? Number(tender.valorFinalVencedor) || meuMenorLance
        : Number(tender.valorFinalVencedor) || opts.existing?.precoVencedor || 0)
    ).toFixed(2)
  );

  const diferencaPercentual =
    meuMenorLance > 0 && precoVencedor > 0
      ? Number((((meuMenorLance - precoVencedor) / meuMenorLance) * 100).toFixed(2))
      : 0;

  let margemFinalPerc = 0;
  if ((tender.itens || []).length > 0) {
    const fee = getPortalFeeConfig(tender.portal, opts.portalFees);
    const prof = computeTenderProfitabilityOverview(
      tender,
      opts.globalParams.defaultImposto,
      opts.globalParams.defaultMargem,
      fee,
      Number(opts.globalParams.custoFixoPerc) || 0
    );
    margemFinalPerc = Number((prof.margemLiquidaPerc || 0).toFixed(2));
  }

  const resolvedMotivo = isWin
    ? "Proposta vencedora"
    : opts.override?.motivoPerda ??
      opts.existing?.motivoPerda ??
      (normalizedResult === "Desclassificado"
        ? "Documentação / Desclassificação"
        : "Preço");

  const safeEmpresaSuffix = (opts.empresaId || "default").slice(0, 8);
  return {
    id: opts.existing?.id || `pm-${safeEmpresaSuffix}-${tender.id}`,
    empresaId: opts.empresaId,
    licitacaoId: tender.id,
    numeroPregao: tender.numeroPregao,
    orgao: tender.orgao,
    categoria: tender.categoria || "Geral",
    resultado: normalizedResult,
    motivoPerda: resolvedMotivo,
    vencedorNome:
      opts.override?.vencedorNome ??
      opts.existing?.vencedorNome ??
      (isWin ? "Nossa Empresa" : ""),
    vencedorCnpj: opts.override?.vencedorCnpj ?? opts.existing?.vencedorCnpj ?? "",
    precoVencedor,
    meuMenorLance,
    diferencaPercentual,
    margemFinalPerc,
    licoesAprendidas:
      opts.override?.licoesAprendidas ?? opts.existing?.licoesAprendidas ?? "",
    registradoEm: opts.existing?.registradoEm || nowIso,
  };
}

export function buildPostMortemXlsxBuffer(
  records: DisputePostMortemRecord[],
  hideFinancials = false
): Uint8Array {
  const rows = records.map((r) => ({
    Pregao: r.numeroPregao,
    Orgao: r.orgao,
    Categoria: r.categoria,
    Resultado: r.resultado,
    Motivo_Perda: r.motivoPerda,
    Vencedor: r.vencedorNome || "-",
    CNPJ_Vencedor: r.vencedorCnpj || "-",
    ...(hideFinancials
      ? {}
      : {
          Meu_Menor_Lance_R$: Number(r.meuMenorLance || 0),
          Preco_Vencedor_R$: Number(r.precoVencedor || 0),
          Diferenca_Percentual: Number(r.diferencaPercentual || 0),
          Margem_Final_Percentual: Number(r.margemFinalPerc || 0),
        }),
    Licoes_Aprendidas: r.licoesAprendidas || "",
    Registrado_Em: r.registradoEm ? r.registradoEm.slice(0, 10) : "",
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Pos-Mortem Disputas");
  const out = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new Uint8Array(out);
}

export function downloadPostMortemXlsx(
  records: DisputePostMortemRecord[],
  hideFinancials = false,
  fileName = `nexlic-pos-mortem-${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const bytes = buildPostMortemXlsxBuffer(records, hideFinancials);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
