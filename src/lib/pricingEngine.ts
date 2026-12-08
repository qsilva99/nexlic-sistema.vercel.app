import type {
  ActiveRole,
  CompanyTaxConfig,
  FinancialGuarantee,
  FinancialRecord,
  IssuedNfe,
  ItemTaxBreakdown,
  PortalFee,
  PortalFeeConfig,
  PricingCalculation,
  Supplier,
  TaxOperationType,
  Tender,
  TenderItem,
  ViabilitySemaphore,
} from "../types";
import { getGuaranteeCostForTarget } from "./financialGuarantees";
import { calculateTaxBreakdownAndNetMargin } from "./taxEngine";

export interface PricingAlertOptions {
  alertaMargemMinimaPerc?: number;
  alertaDesvioMaximoRefPerc?: number;
  taxConfig?: CompanyTaxConfig;
  ufDestino?: string;
  tipoOperacao?: TaxOperationType;
  possuiIcmsSt?: boolean;
  comissaoPerc?: number;
  useTaxEngine?: boolean;
}

export interface BidSimulationResult {
  lanceUnitario: number;
  lanceTotal: number;
  custoBaseUnitario: number;
  breakEvenUnitario: number;
  impostoValorUnitario: number;
  portalValorUnitario: number;
  despesaOperacionalValorUnitario: number;
  lucroUnitario: number;
  lucroTotal: number;
  margemEfetivaPerc: number;
  descontoSobreEditalPerc: number | null;
  abaixoDoMinimo: boolean;
  abaixoDoBreakEven: boolean;
  acimaDoEdital: boolean;
  riscoInexequibilidade: boolean;
  viabilitySemaphore: ViabilitySemaphore;
  viabilityReason: string;
  taxBreakdown?: ItemTaxBreakdown;
}

export interface BidScenarioOption {
  id: "conservador" | "competitivo" | "agressivo";
  label: string;
  descricao: string;
  precoUnitario: number;
  simulacao: BidSimulationResult;
}

export interface SupplierQuoteComparisonRow {
  id: string;
  origem: "cotacao-item" | "catalogo-fornecedor";
  fornecedor: string;
  whatsapp?: string;
  precoUnitario: number;
  frete: number;
  custoLandedUnitario: number;
  prazoEntrega: string;
  precoMinimoResultante: number;
  lucroUnitarioResultante: number;
  economiaVsCustoAtual: number;
  isMelhorCusto: boolean;
}

export interface EstimatedVsRealizedRow {
  tenderId: string;
  numeroPregao: string;
  orgao: string;
  status: string;
  receitaEstimada: number;
  custoEstimado: number;
  lucroEstimado: number;
  receitaRealizada: number;
  custoRealizado: number;
  lucroRealizado: number;
  desvioReceita: number;
  desvioLucro: number;
  margemEstimadaPerc: number;
  margemRealizadaPerc: number;
  possuiRealizado: boolean;
}

export interface EstimatedVsRealizedSummary {
  rows: EstimatedVsRealizedRow[];
  totais: {
    receitaEstimada: number;
    custoEstimado: number;
    lucroEstimado: number;
    receitaRealizada: number;
    custoRealizado: number;
    lucroRealizado: number;
    desvioLucro: number;
    margemEstimadaPerc: number;
    margemRealizadaPerc: number;
    qtdLicitacoesComRealizado: number;
  };
}

function getPortalFeeConfigLocal(
  portalName: string | undefined,
  portalFees: PortalFee[]
): PortalFeeConfig {
  const safeName = (portalName || "").toLowerCase();
  const found = portalFees.find(
    (pf) =>
      safeName.includes(pf.portal.toLowerCase()) ||
      (pf.portal.toLowerCase().includes("bll") && safeName.includes("bll")) ||
      (pf.portal.toLowerCase().includes("bnc") && safeName.includes("bnc")) ||
      (pf.portal.toLowerCase().includes("comprasnet") &&
        (safeName.includes("compras") || safeName.includes("pncp"))) ||
      (pf.portal.toLowerCase().includes("licitanet") && safeName.includes("licitanet")) ||
      (pf.portal.toLowerCase().includes("licitacoes-e") &&
        (safeName.includes("bb") || safeName.includes("banco do brasil")))
  );
  if (!found || found.tipo === "isento") {
    return { tipo: "isento", valor: 0, label: "Portal Isento de Taxa" };
  }
  if (found.tipo === "percentual") {
    return {
      tipo: "percentual",
      valor: Number(found.valor),
      label: `Taxa de ${found.valor}% sobre o valor ganho`,
    };
  }
  return {
    tipo: "fixo",
    valor: Number(found.valor),
    label: `Custo fixo estimado de R$ ${Number(found.valor).toFixed(2)} por disputa`,
  };
}

export function calculateItemPricing(
  item: TenderItem,
  defaultImposto: number,
  defaultMargem: number,
  role: ActiveRole,
  portalFeeConfig: PortalFeeConfig,
  totalItemsCount = 1,
  options?: PricingAlertOptions
): PricingCalculation {
  const custo = Number(item.custoFornecedor) || 0;
  const frete = Number(item.frete) || 0;
  const seguroUnitario = Math.max(0, Number(item.seguroUnitario) || 0);
  const custoEntregaAdicional = Math.max(0, Number(item.custoEntregaAdicional) || 0);
  const qtd = Number(item.qtd) || 1;
  const valorRef = Number(item.valorRef) || 0;

  const margemPerc =
    role === "tecnico" ? Number(defaultMargem) : Number(item.margemPerc ?? defaultMargem);
  const despesaOperacionalPerc =
    role === "tecnico" ? 0 : Math.max(0, Number(item.despesaOperacionalPerc) || 0);

  if (options?.taxConfig && (options.useTaxEngine || item.impostoPerc === undefined)) {
    const tb = calculateTaxBreakdownAndNetMargin({
      custoUnitario: custo,
      freteUnitario: frete,
      seguroUnitario,
      custoEntregaAdicional,
      qtd,
      tipoOperacao: options.tipoOperacao,
      ufDestino: options.ufDestino,
      possuiIcmsSt: options.possuiIcmsSt,
      impostoFixoOverridePerc:
        !options.useTaxEngine && item.impostoPerc !== undefined ? Number(item.impostoPerc) : undefined,
      margemLiquidaAlvoPerc: margemPerc,
      despesaOperacionalPerc,
      comissaoPerc: role === "tecnico" ? 0 : options.comissaoPerc,
      portalFeeConfig,
      totalItemsCount,
      taxConfig: options.taxConfig,
    });

    const acimaDoEdital = valorRef > 0 && tb.precoMinimoMargemAlvoUnitario > valorRef;
    const riscoInexequibilidade = valorRef > 0 && tb.precoMinimoMargemAlvoUnitario < valorRef * 0.5;
    const minAlertMargem = Math.max(0, Number(options?.alertaMargemMinimaPerc ?? 8));

    let viabilitySemaphore: ViabilitySemaphore = "verde";
    let viabilityReason = `Margem líquida real de ${tb.margemLiquidaRealPerc.toFixed(1)}% (${tb.regime}) dentro da meta.`;

    if (tb.custoDiretoTotalUnitario <= 0) {
      viabilitySemaphore = "amarelo";
      viabilityReason = "Informe o custo do fornecedor/estoque para validar a viabilidade.";
    } else if (tb.isPrejuizo || tb.lucroLiquidoUnitario <= 0) {
      viabilitySemaphore = "vermelho";
      viabilityReason = tb.alertaTexto || "Este lance gera prejuízo";
    } else if (acimaDoEdital) {
      viabilitySemaphore = "vermelho";
      viabilityReason = `Preço mínimo (${tb.precoMinimoMargemAlvoUnitario.toFixed(2)}) ultrapassa a referência do edital (${valorRef.toFixed(2)}).`;
    } else if (riscoInexequibilidade) {
      viabilitySemaphore = "amarelo";
      viabilityReason =
        "Preço abaixo de 50% do valor de referência do edital — risco de diligência por inexequibilidade.";
    } else if (tb.margemLiquidaRealPerc < minAlertMargem) {
      viabilitySemaphore = "amarelo";
      viabilityReason = `Margem líquida (${tb.margemLiquidaRealPerc.toFixed(1)}%) abaixo do piso mínimo recomendado (${minAlertMargem.toFixed(1)}%).`;
    }

    return {
      custoBaseUnitario: tb.custoDiretoTotalUnitario,
      precoMinimoUnitario: tb.precoMinimoMargemAlvoUnitario,
      precoMinimoTotal: tb.precoMinimoMargemAlvoUnitario * qtd,
      lucroUnitario: tb.lucroLiquidoUnitario,
      lucroTotal: tb.lucroLiquidoTotal,
      impostoPerc: tb.cargaTributariaEfetivaPerc,
      margemPerc,
      portalPerc: portalFeeConfig?.tipo === "percentual" ? Number(portalFeeConfig.valor) : 0,
      acimaDoEdital,
      riscoInexequibilidade,
      seguroUnitario,
      custoEntregaAdicional,
      despesaOperacionalPerc,
      impostoValorUnitario: tb.cargaTributariaUnitario,
      portalValorUnitario: tb.taxaPortalUnitario,
      despesaOperacionalValorUnitario: tb.despesaOperacionalUnitario,
      breakEvenUnitario: tb.precoZeroAZeroUnitario,
      viabilitySemaphore,
      viabilityReason,
      taxBreakdown: tb,
    };
  }

  const impostoPerc =
    role === "tecnico" ? Number(defaultImposto) : Number(item.impostoPerc ?? defaultImposto);
  const portalPerc = portalFeeConfig?.tipo === "percentual" ? Number(portalFeeConfig.valor) : 0;
  const portalFixoUnit =
    portalFeeConfig?.tipo === "fixo"
      ? Number(portalFeeConfig.valor) / Math.max(1, totalItemsCount) / qtd
      : 0;

  const custoBaseUnitario =
    custo + frete + seguroUnitario + custoEntregaAdicional + portalFixoUnit;
  const divisor = 1 - (impostoPerc + margemPerc + portalPerc + despesaOperacionalPerc) / 100;
  const precoMinimoUnitario =
    divisor > 0.05 ? custoBaseUnitario / divisor : custoBaseUnitario * 1.35;
  const precoMinimoTotal = precoMinimoUnitario * qtd;

  const impostoValorUnitario = precoMinimoUnitario * (impostoPerc / 100);
  const despesaOperacionalValorUnitario = precoMinimoUnitario * (despesaOperacionalPerc / 100);
  const portalValorUnitario = precoMinimoUnitario * (portalPerc / 100) + portalFixoUnit;
  const lucroUnitario =
    precoMinimoUnitario -
    (custo + frete + seguroUnitario + custoEntregaAdicional) -
    impostoValorUnitario -
    portalValorUnitario -
    despesaOperacionalValorUnitario;
  const lucroTotal = lucroUnitario * qtd;
  const acimaDoEdital = valorRef > 0 && precoMinimoUnitario > valorRef;
  const riscoInexequibilidade = valorRef > 0 && precoMinimoUnitario < valorRef * 0.5;

  const breakEvenDenom = 1 - (impostoPerc + portalPerc + despesaOperacionalPerc) / 100;
  const breakEvenUnitario =
    breakEvenDenom > 0.05 ? custoBaseUnitario / breakEvenDenom : custoBaseUnitario * 1.25;

  const minAlertMargem = Math.max(0, Number(options?.alertaMargemMinimaPerc ?? 8));
  let viabilitySemaphore: ViabilitySemaphore = "verde";
  let viabilityReason = `Margem líquida de ${margemPerc.toFixed(1)}% dentro da meta e abaixo do teto do edital.`;

  if (custoBaseUnitario <= 0) {
    viabilitySemaphore = "amarelo";
    viabilityReason = "Informe o custo do fornecedor/estoque para validar a viabilidade.";
  } else if (divisor <= 0.05 || lucroUnitario <= 0) {
    viabilitySemaphore = "vermelho";
    viabilityReason = "Carga de impostos, taxas e margem excede o limite operacional (prejuízo).";
  } else if (acimaDoEdital) {
    viabilitySemaphore = "vermelho";
    viabilityReason = `Preço mínimo (${precoMinimoUnitario.toFixed(2)}) ultrapassa a referência do edital (${valorRef.toFixed(2)}).`;
  } else if (riscoInexequibilidade) {
    viabilitySemaphore = "amarelo";
    viabilityReason =
      "Preço abaixo de 50% do valor de referência do edital — risco de diligência por inexequibilidade.";
  } else if (margemPerc < minAlertMargem) {
    viabilitySemaphore = "amarelo";
    viabilityReason = `Margem (${margemPerc.toFixed(1)}%) abaixo do piso mínimo recomendado (${minAlertMargem.toFixed(1)}%).`;
  }

  return {
    custoBaseUnitario,
    precoMinimoUnitario,
    precoMinimoTotal,
    lucroUnitario,
    lucroTotal,
    impostoPerc,
    margemPerc,
    portalPerc,
    acimaDoEdital,
    riscoInexequibilidade,
    seguroUnitario,
    custoEntregaAdicional,
    despesaOperacionalPerc,
    impostoValorUnitario,
    portalValorUnitario,
    despesaOperacionalValorUnitario,
    breakEvenUnitario,
    viabilitySemaphore,
    viabilityReason,
  };
}

export function simulateBidPrice(
  item: TenderItem,
  lanceUnitarioRaw: number,
  defaultImposto: number,
  defaultMargem: number,
  role: ActiveRole,
  portalFeeConfig: PortalFeeConfig,
  totalItemsCount = 1,
  options?: PricingAlertOptions
): BidSimulationResult {
  const calc = calculateItemPricing(
    item,
    defaultImposto,
    defaultMargem,
    role,
    portalFeeConfig,
    totalItemsCount,
    options
  );
  const qtd = Math.max(1, Number(item.qtd) || 1);
  const valorRef = Number(item.valorRef) || 0;
  const lanceUnitario = Math.max(0, Number(lanceUnitarioRaw) || 0);
  const lanceTotal = lanceUnitario * qtd;

  if (options?.taxConfig && (options.useTaxEngine || item.impostoPerc === undefined)) {
    const tb = calculateTaxBreakdownAndNetMargin({
      custoUnitario: Number(item.custoFornecedor) || 0,
      freteUnitario: Number(item.frete) || 0,
      seguroUnitario: Math.max(0, Number(item.seguroUnitario) || 0),
      custoEntregaAdicional: Math.max(0, Number(item.custoEntregaAdicional) || 0),
      qtd,
      tipoOperacao: options.tipoOperacao,
      ufDestino: options.ufDestino,
      possuiIcmsSt: options.possuiIcmsSt,
      impostoFixoOverridePerc:
        !options.useTaxEngine && item.impostoPerc !== undefined ? Number(item.impostoPerc) : undefined,
      margemLiquidaAlvoPerc: calc.margemPerc,
      despesaOperacionalPerc: calc.despesaOperacionalPerc || 0,
      comissaoPerc: role === "tecnico" ? 0 : options.comissaoPerc,
      portalFeeConfig,
      totalItemsCount,
      lanceUnitario,
      taxConfig: options.taxConfig,
    });

    const descontoSobreEditalPerc =
      valorRef > 0 && lanceUnitario > 0 ? ((valorRef - lanceUnitario) / valorRef) * 100 : null;
    const abaixoDoMinimo = lanceUnitario > 0 && lanceUnitario < tb.precoMinimoMargemAlvoUnitario;
    const abaixoDoBreakEven = tb.isPrejuizo;
    const acimaDoEdital = valorRef > 0 && lanceUnitario > valorRef;
    const riscoInexequibilidade =
      valorRef > 0 && lanceUnitario > 0 && lanceUnitario < valorRef * 0.5;
    const minAlertMargem = Math.max(0, Number(options?.alertaMargemMinimaPerc ?? 8));

    let viabilitySemaphore: ViabilitySemaphore = "verde";
    let viabilityReason = "Lance seguro dentro ou acima da meta de rentabilidade líquida.";

    if (lanceUnitario <= 0) {
      viabilitySemaphore = "amarelo";
      viabilityReason = "Informe um valor de lance para simular.";
    } else if (abaixoDoBreakEven) {
      viabilitySemaphore = "vermelho";
      viabilityReason = "Este lance gera prejuízo";
    } else if (acimaDoEdital) {
      viabilitySemaphore = "vermelho";
      viabilityReason = "Lance acima do valor de referência do edital (risco de desclassificação).";
    } else if (riscoInexequibilidade) {
      viabilitySemaphore = "amarelo";
      viabilityReason =
        "Desconto superior a 50% do edital: atenção para comprovação de exequibilidade.";
    } else if (abaixoDoMinimo || tb.margemLiquidaRealPerc < minAlertMargem) {
      viabilitySemaphore = "amarelo";
      viabilityReason = `Margem líquida real (${tb.margemLiquidaRealPerc.toFixed(1)}%) abaixo da meta desejada (${calc.margemPerc.toFixed(1)}%).`;
    }

    return {
      lanceUnitario,
      lanceTotal,
      custoBaseUnitario: tb.custoDiretoTotalUnitario,
      breakEvenUnitario: tb.precoZeroAZeroUnitario,
      impostoValorUnitario: tb.cargaTributariaUnitario,
      portalValorUnitario: tb.taxaPortalUnitario,
      despesaOperacionalValorUnitario: tb.despesaOperacionalUnitario,
      lucroUnitario: tb.lucroLiquidoUnitario,
      lucroTotal: tb.lucroLiquidoTotal,
      margemEfetivaPerc: tb.margemLiquidaRealPerc,
      descontoSobreEditalPerc,
      abaixoDoMinimo,
      abaixoDoBreakEven,
      acimaDoEdital,
      riscoInexequibilidade,
      viabilitySemaphore,
      viabilityReason,
      taxBreakdown: tb,
    };
  }

  const impostoValorUnitario = lanceUnitario * (calc.impostoPerc / 100);
  const despesaOperacionalValorUnitario =
    lanceUnitario * ((calc.despesaOperacionalPerc || 0) / 100);
  const portalFixoUnit =
    portalFeeConfig?.tipo === "fixo"
      ? Number(portalFeeConfig.valor) / Math.max(1, totalItemsCount) / qtd
      : 0;
  const portalValorUnitario = lanceUnitario * (calc.portalPerc / 100) + portalFixoUnit;

  const custoProdutosDireto =
    (Number(item.custoFornecedor) || 0) +
    (Number(item.frete) || 0) +
    (Number(item.seguroUnitario) || 0) +
    (Number(item.custoEntregaAdicional) || 0);

  const lucroUnitario =
    lanceUnitario > 0
      ? lanceUnitario -
        custoProdutosDireto -
        impostoValorUnitario -
        portalValorUnitario -
        despesaOperacionalValorUnitario
      : 0;
  const lucroTotal = lucroUnitario * qtd;
  const margemEfetivaPerc = lanceUnitario > 0 ? (lucroUnitario / lanceUnitario) * 100 : 0;
  const descontoSobreEditalPerc =
    valorRef > 0 && lanceUnitario > 0 ? ((valorRef - lanceUnitario) / valorRef) * 100 : null;

  const abaixoDoMinimo = lanceUnitario > 0 && lanceUnitario < calc.precoMinimoUnitario;
  const abaixoDoBreakEven = lanceUnitario > 0 && lucroUnitario <= 0;
  const acimaDoEdital = valorRef > 0 && lanceUnitario > valorRef;
  const riscoInexequibilidade = valorRef > 0 && lanceUnitario > 0 && lanceUnitario < valorRef * 0.5;
  const minAlertMargem = Math.max(0, Number(options?.alertaMargemMinimaPerc ?? 8));

  let viabilitySemaphore: ViabilitySemaphore = "verde";
  let viabilityReason = "Lance seguro dentro ou acima da meta de rentabilidade.";

  if (lanceUnitario <= 0) {
    viabilitySemaphore = "amarelo";
    viabilityReason = "Informe um valor de lance para simular.";
  } else if (abaixoDoBreakEven) {
    viabilitySemaphore = "vermelho";
    viabilityReason = "Este lance gera prejuízo";
  } else if (acimaDoEdital) {
    viabilitySemaphore = "vermelho";
    viabilityReason = "Lance acima do valor de referência do edital (risco de desclassificação).";
  } else if (riscoInexequibilidade) {
    viabilitySemaphore = "amarelo";
    viabilityReason =
      "Desconto superior a 50% do edital: atenção para comprovação de exequibilidade.";
  } else if (abaixoDoMinimo || margemEfetivaPerc < minAlertMargem) {
    viabilitySemaphore = "amarelo";
    viabilityReason = `Margem efetiva (${margemEfetivaPerc.toFixed(1)}%) abaixo da meta desejada (${calc.margemPerc.toFixed(1)}%).`;
  }

  return {
    lanceUnitario,
    lanceTotal,
    custoBaseUnitario: calc.custoBaseUnitario,
    breakEvenUnitario: calc.breakEvenUnitario ?? calc.custoBaseUnitario,
    impostoValorUnitario,
    portalValorUnitario,
    despesaOperacionalValorUnitario,
    lucroUnitario,
    lucroTotal,
    margemEfetivaPerc,
    descontoSobreEditalPerc,
    abaixoDoMinimo,
    abaixoDoBreakEven,
    acimaDoEdital,
    riscoInexequibilidade,
    viabilitySemaphore,
    viabilityReason,
  };
}

export function buildBidScenarios(
  item: TenderItem,
  defaultImposto: number,
  defaultMargem: number,
  role: ActiveRole,
  portalFeeConfig: PortalFeeConfig,
  totalItemsCount = 1,
  options?: PricingAlertOptions
): BidScenarioOption[] {
  const calc = calculateItemPricing(
    item,
    defaultImposto,
    defaultMargem,
    role,
    portalFeeConfig,
    totalItemsCount,
    options
  );
  const valorRef = Number(item.valorRef) || 0;
  const breakEven = calc.breakEvenUnitario || calc.precoMinimoUnitario;

  const precoConservador =
    valorRef > 0
      ? Number(Math.max(calc.precoMinimoUnitario, Math.min(valorRef * 0.96, calc.precoMinimoUnitario * 1.08)).toFixed(2))
      : Number((calc.precoMinimoUnitario * 1.08).toFixed(2));
  const precoCompetitivo = Number(calc.precoMinimoUnitario.toFixed(2));
  const precoAgressivo = Number(
    ((breakEven + calc.precoMinimoUnitario) / 2).toFixed(2)
  );

  return [
    {
      id: "conservador",
      label: "Conservador",
      descricao: "Preserva folga de margem próxima ao teto do edital.",
      precoUnitario: precoConservador,
      simulacao: simulateBidPrice(
        item,
        precoConservador,
        defaultImposto,
        defaultMargem,
        role,
        portalFeeConfig,
        totalItemsCount,
        options
      ),
    },
    {
      id: "competitivo",
      label: "Competitivo (Meta)",
      descricao: `Mantém exatamente a margem meta (${calc.margemPerc.toFixed(1)}%).`,
      precoUnitario: precoCompetitivo,
      simulacao: simulateBidPrice(
        item,
        precoCompetitivo,
        defaultImposto,
        defaultMargem,
        role,
        portalFeeConfig,
        totalItemsCount,
        options
      ),
    },
    {
      id: "agressivo",
      label: "Agressivo (Piso)",
      descricao: "Meio-termo entre o ponto de equilíbrio e a meta mínima.",
      precoUnitario: precoAgressivo,
      simulacao: simulateBidPrice(
        item,
        precoAgressivo,
        defaultImposto,
        defaultMargem,
        role,
        portalFeeConfig,
        totalItemsCount,
        options
      ),
    },
  ];
}

export function compareSupplierQuotes(
  item: TenderItem,
  suppliers: Supplier[],
  defaultImposto: number,
  defaultMargem: number,
  role: ActiveRole,
  portalFeeConfig: PortalFeeConfig,
  totalItemsCount = 1
): SupplierQuoteComparisonRow[] {
  const atualLanded = (Number(item.custoFornecedor) || 0) + (Number(item.frete) || 0);
  const rows: Omit<SupplierQuoteComparisonRow, "isMelhorCusto">[] = [];

  for (const q of item.cotacoes || []) {
    const precoUnitario = Number(q.precoUnitario) || 0;
    const frete = Number(q.frete) || 0;
    const custoLandedUnitario = precoUnitario + frete;
    const simCalc = calculateItemPricing(
      { ...item, custoFornecedor: precoUnitario, frete },
      defaultImposto,
      defaultMargem,
      role,
      portalFeeConfig,
      totalItemsCount
    );
    rows.push({
      id: q.id,
      origem: "cotacao-item",
      fornecedor: q.fornecedor,
      whatsapp: q.whatsapp,
      precoUnitario,
      frete,
      custoLandedUnitario,
      prazoEntrega: q.prazoEntrega || "A combinar",
      precoMinimoResultante: simCalc.precoMinimoUnitario,
      lucroUnitarioResultante: simCalc.lucroUnitario,
      economiaVsCustoAtual: atualLanded > 0 ? atualLanded - custoLandedUnitario : 0,
    });
  }

  const descTokens = (item.descricao || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);

  if (descTokens.length > 0) {
    for (const sup of suppliers) {
      for (const prod of sup.produtos || []) {
        const pNorm = (prod.nome || "")
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        const matches = descTokens.filter((tk) => pNorm.includes(tk)).length;
        if (matches >= 2 || (descTokens.length === 1 && matches === 1)) {
          const alreadyQuoted = rows.some(
            (r) =>
              r.fornecedor.toLowerCase() === (sup.nomeFantasia || sup.razaoSocial).toLowerCase() &&
              Math.abs(r.precoUnitario - Number(prod.preco || 0)) < 0.01
          );
          if (alreadyQuoted) continue;
          const precoUnitario = Number(prod.preco) || 0;
          if (precoUnitario <= 0) continue;
          const simCalc = calculateItemPricing(
            { ...item, custoFornecedor: precoUnitario, frete: Number(item.frete) || 0 },
            defaultImposto,
            defaultMargem,
            role,
            portalFeeConfig,
            totalItemsCount
          );
          rows.push({
            id: `cat-${sup.id}-${prod.id}`,
            origem: "catalogo-fornecedor",
            fornecedor: sup.nomeFantasia || sup.razaoSocial,
            whatsapp: sup.whatsapp,
            precoUnitario,
            frete: Number(item.frete) || 0,
            custoLandedUnitario: precoUnitario + (Number(item.frete) || 0),
            prazoEntrega: prod.prazoEntrega || sup.prazoEntrega || "Catálogo",
            precoMinimoResultante: simCalc.precoMinimoUnitario,
            lucroUnitarioResultante: simCalc.lucroUnitario,
            economiaVsCustoAtual:
              atualLanded > 0 ? atualLanded - (precoUnitario + (Number(item.frete) || 0)) : 0,
          });
        }
      }
    }
  }

  rows.sort((a, b) => a.custoLandedUnitario - b.custoLandedUnitario);
  const bestVal = rows.length > 0 ? rows[0].custoLandedUnitario : null;
  return rows.map((r) => ({
    ...r,
    isMelhorCusto: bestVal !== null && Math.abs(r.custoLandedUnitario - bestVal) < 0.005,
  }));
}

export function buildEstimatedVsRealizedComparison(
  tenders: Tender[],
  portalFees: PortalFee[],
  globalParams: { defaultImposto: number; defaultMargem: number },
  financialRecords: FinancialRecord[],
  issuedNfes: IssuedNfe[],
  financialGuarantees: FinancialGuarantee[] = []
): EstimatedVsRealizedSummary {
  const rows: EstimatedVsRealizedRow[] = [];

  for (const t of tenders) {
    const fee = getPortalFeeConfigLocal(t.portal, portalFees);
    const est = t.itens.reduce(
      (acc, it) => {
        const calc = calculateItemPricing(
          it,
          globalParams.defaultImposto,
          globalParams.defaultMargem,
          "admin",
          fee,
          t.itens.length
        );
        const unitTarget =
          Number(it.meuLanceAtual) > 0 ? Number(it.meuLanceAtual) : calc.precoMinimoUnitario;
        const qtd = Math.max(1, Number(it.qtd) || 1);
        const sim = simulateBidPrice(
          it,
          unitTarget,
          globalParams.defaultImposto,
          globalParams.defaultMargem,
          "admin",
          fee,
          t.itens.length
        );
        acc.receita += unitTarget * qtd;
        acc.custo +=
          (calc.custoBaseUnitario +
            sim.impostoValorUnitario +
            sim.portalValorUnitario +
            sim.despesaOperacionalValorUnitario) *
          qtd;
        acc.lucro += sim.lucroTotal;
        return acc;
      },
      { receita: 0, custo: 0, lucro: 0 }
    );

    const isWon =
      t.resultado === "Vencida" ||
      t.resultado === "Ganho / Homologado" ||
      Number(t.valorFinalVencedor) > 0 ||
      Boolean(t.empenho?.numero);

    const custoGarantias = getGuaranteeCostForTarget(financialGuarantees, {
      licitacaoId: t.id,
      numeroPregao: t.numeroPregao,
    });

    const receitaEstimada =
      Number(t.valorFinalVencedor) > 0 ? Number(t.valorFinalVencedor) : est.receita;
    const custoEstimado = est.custo + custoGarantias;
    const lucroEstimado =
      (Number(t.valorFinalVencedor) > 0 ? Number(t.valorFinalVencedor) - est.custo : est.lucro) -
      custoGarantias;

    const matchingRecords = financialRecords.filter(
      (r) => r.licitacaoId === t.id || (r.numeroPregao && r.numeroPregao === t.numeroPregao)
    );
    const matchingNfes = issuedNfes.filter(
      (n) =>
        (n.licitacaoId === t.id || (n.numeroPregao && n.numeroPregao === t.numeroPregao)) &&
        n.status !== "Cancelada" &&
        n.status !== "Rejeitada"
    );

    let receitaRealizada = 0;
    let custoRealizado = 0;
    let lucroRealizado = 0;
    let possuiRealizado = false;

    if (matchingRecords.length > 0) {
      possuiRealizado = true;
      for (const rec of matchingRecords) {
        const v = Number(rec.valorVenda) || 0;
        const c =
          (Number(rec.valorCompra) || 0) +
          (Number(rec.freteTotal) || 0) +
          (Number(rec.custoParticipacao) || 0) +
          (Number(rec.impostosValor) || 0);
        receitaRealizada += v;
        custoRealizado += c;
        lucroRealizado += v - c;
      }
      custoRealizado += custoGarantias;
      lucroRealizado -= custoGarantias;
    } else if (matchingNfes.length > 0) {
      possuiRealizado = true;
      for (const nf of matchingNfes) {
        const v = Number(nf.valorTotal) || 0;
        const imp = Number(nf.valorImpostosEstimados) || 0;
        const custoItens = nf.itens.reduce(
          (s, ni) => s + (Number(ni.custoCompraUnitario) || 0) * (Number(ni.qtd) || 0),
          0
        );
        receitaRealizada += v;
        custoRealizado += custoItens + imp;
        lucroRealizado += v - (custoItens + imp);
      }
      custoRealizado += custoGarantias;
      lucroRealizado -= custoGarantias;
    }

    if (!isWon && !possuiRealizado && receitaEstimada <= 0) continue;

    rows.push({
      tenderId: t.id,
      numeroPregao: t.numeroPregao,
      orgao: t.orgao,
      status: t.resultado || t.status,
      receitaEstimada,
      custoEstimado,
      lucroEstimado,
      receitaRealizada,
      custoRealizado,
      lucroRealizado,
      desvioReceita: possuiRealizado ? receitaRealizada - receitaEstimada : 0,
      desvioLucro: possuiRealizado ? lucroRealizado - lucroEstimado : 0,
      margemEstimadaPerc: receitaEstimada > 0 ? (lucroEstimado / receitaEstimada) * 100 : 0,
      margemRealizadaPerc: receitaRealizada > 0 ? (lucroRealizado / receitaRealizada) * 100 : 0,
      possuiRealizado,
    });
  }

  const withRealized = rows.filter((r) => r.possuiRealizado);
  const estPool = withRealized.length > 0 ? withRealized : rows;
  const receitaEstimadaTotal = estPool.reduce((s, r) => s + r.receitaEstimada, 0);
  const custoEstimadoTotal = estPool.reduce((s, r) => s + r.custoEstimado, 0);
  const lucroEstimadoTotal = estPool.reduce((s, r) => s + r.lucroEstimado, 0);
  const receitaRealizadaTotal = withRealized.reduce((s, r) => s + r.receitaRealizada, 0);
  const custoRealizadoTotal = withRealized.reduce((s, r) => s + r.custoRealizado, 0);
  const lucroRealizadoTotal = withRealized.reduce((s, r) => s + r.lucroRealizado, 0);

  return {
    rows: rows.sort((a, b) => Number(b.possuiRealizado) - Number(a.possuiRealizado)),
    totais: {
      receitaEstimada: receitaEstimadaTotal,
      custoEstimado: custoEstimadoTotal,
      lucroEstimado: lucroEstimadoTotal,
      receitaRealizada: receitaRealizadaTotal,
      custoRealizado: custoRealizadoTotal,
      lucroRealizado: lucroRealizadoTotal,
      desvioLucro: withRealized.length > 0 ? lucroRealizadoTotal - lucroEstimadoTotal : 0,
      margemEstimadaPerc:
        receitaEstimadaTotal > 0 ? (lucroEstimadoTotal / receitaEstimadaTotal) * 100 : 0,
      margemRealizadaPerc:
        receitaRealizadaTotal > 0 ? (lucroRealizadoTotal / receitaRealizadaTotal) * 100 : 0,
      qtdLicitacoesComRealizado: withRealized.length,
    },
  };
}

export interface ItemProfitabilityDetail {
  itemId: string;
  numero: number;
  descricao: string;
  qtd: number;
  valorRefUnitario: number;
  precoOfertadoUnitario: number;
  receitaTotal: number;
  custoDiretoVariavelTotal: number;
  impostoETaxasTotal: number;
  margemContribuicaoValor: number;
  margemContribuicaoPerc: number;
  lucroLiquidoTotal: number;
  margemLiquidaPerc: number;
  deficitario: boolean;
  motivoAlerta: string | null;
}

export interface TenderProfitabilityOverview {
  receitaTotal: number;
  custoDiretoVariavelTotal: number;
  impostoETaxasTotal: number;
  despesaOperacionalFixaTotal: number;
  custoGarantiasTotal?: number;
  margemContribuicaoValor: number;
  margemContribuicaoPerc: number;
  lucroLiquidoTotal: number;
  margemLiquidaPerc: number;
  valorReferenciaEditalTotal: number;
  economiaVsEditalPerc: number | null;
  alertaDeficitGlobal: boolean;
  itensDeficitariosCount: number;
  itens: ItemProfitabilityDetail[];
}

export function computeTenderProfitabilityOverview(
  tender: Tender,
  defaultImposto: number,
  defaultMargem: number,
  portalFeeConfig: PortalFeeConfig,
  custoFixoEmpresaPerc = 0,
  overrideUnitPrices?: Record<string, number>,
  overrideImpostoPerc?: number,
  overrideMargemPerc?: number,
  overrideDespesaOpPerc?: number,
  custoGarantiasTotal = 0
): TenderProfitabilityOverview {
  const itensDetalhes: ItemProfitabilityDetail[] = [];

  let receitaTotal = 0;
  let custoDiretoVariavelTotal = 0;
  let impostoETaxasTotal = 0;
  let despesaOperacionalFixaTotal = 0;
  let valorReferenciaEditalTotal = 0;

  for (const item of tender.itens || []) {
    const effItem: TenderItem = {
      ...item,
      impostoPerc: overrideImpostoPerc ?? item.impostoPerc,
      margemPerc: overrideMargemPerc ?? item.margemPerc,
      despesaOperacionalPerc: overrideDespesaOpPerc ?? item.despesaOperacionalPerc,
    };

    const calc = calculateItemPricing(
      effItem,
      defaultImposto,
      defaultMargem,
      "financeiro",
      portalFeeConfig,
      tender.itens.length
    );

    const qtd = Math.max(1, Number(item.qtd) || 1);
    const chosenUnit =
      overrideUnitPrices && overrideUnitPrices[item.id] !== undefined
        ? Math.max(0, Number(overrideUnitPrices[item.id]) || 0)
        : Number(item.meuLanceAtual) > 0
          ? Number(item.meuLanceAtual)
          : calc.precoMinimoUnitario;

    const sim = simulateBidPrice(
      effItem,
      chosenUnit,
      defaultImposto,
      defaultMargem,
      "financeiro",
      portalFeeConfig,
      tender.itens.length
    );

    const custoDiretoUnit =
      (Number(item.custoFornecedor) || 0) +
      (Number(item.frete) || 0) +
      (Number(item.seguroUnitario) || 0) +
      (Number(item.custoEntregaAdicional) || 0);

    const itemReceita = chosenUnit * qtd;
    const itemCustoVar = custoDiretoUnit * qtd;
    const itemImpTaxas = (sim.impostoValorUnitario + sim.portalValorUnitario) * qtd;
    const itemDespOp =
      (sim.despesaOperacionalValorUnitario +
        chosenUnit * (Math.max(0, custoFixoEmpresaPerc) / 100)) *
      qtd;

    const mcValor = itemReceita - itemCustoVar - itemImpTaxas;
    const mcPerc = itemReceita > 0 ? (mcValor / itemReceita) * 100 : 0;
    const lucroLiquido = mcValor - itemDespOp;
    const margemLiqPerc = itemReceita > 0 ? (lucroLiquido / itemReceita) * 100 : 0;

    let motivoAlerta: string | null = null;
    if ((Number(item.custoFornecedor) || 0) <= 0) {
      motivoAlerta = "Custo de fornecedor ainda não informado.";
    } else if (lucroLiquido <= 0 || mcValor <= 0) {
      motivoAlerta = "Item deficitário (margem negativa ou abaixo do ponto de equilíbrio).";
    } else if ((Number(item.valorRef) || 0) > 0 && chosenUnit > Number(item.valorRef)) {
      motivoAlerta = "Preço acima da referência máxima do edital.";
    }

    const deficitario = lucroLiquido <= 0 && (Number(item.custoFornecedor) || 0) > 0;

    receitaTotal += itemReceita;
    custoDiretoVariavelTotal += itemCustoVar;
    impostoETaxasTotal += itemImpTaxas;
    despesaOperacionalFixaTotal += itemDespOp;
    valorReferenciaEditalTotal += (Number(item.valorRef) || 0) * qtd;

    itensDetalhes.push({
      itemId: item.id,
      numero: item.numero,
      descricao: item.descricao,
      qtd,
      valorRefUnitario: Number(item.valorRef) || 0,
      precoOfertadoUnitario: chosenUnit,
      receitaTotal: itemReceita,
      custoDiretoVariavelTotal: itemCustoVar,
      impostoETaxasTotal: itemImpTaxas,
      margemContribuicaoValor: mcValor,
      margemContribuicaoPerc: mcPerc,
      lucroLiquidoTotal: lucroLiquido,
      margemLiquidaPerc: margemLiqPerc,
      deficitario,
      motivoAlerta,
    });
  }

  const custoGarantias = Math.max(0, Number(custoGarantiasTotal) || 0);
  const margemContribuicaoValor = receitaTotal - custoDiretoVariavelTotal - impostoETaxasTotal;
  const margemContribuicaoPerc =
    receitaTotal > 0 ? (margemContribuicaoValor / receitaTotal) * 100 : 0;
  const lucroLiquidoTotal = margemContribuicaoValor - despesaOperacionalFixaTotal - custoGarantias;
  const margemLiquidaPerc = receitaTotal > 0 ? (lucroLiquidoTotal / receitaTotal) * 100 : 0;
  const itensDeficitariosCount = itensDetalhes.filter((d) => d.deficitario).length;
  const economiaVsEditalPerc =
    valorReferenciaEditalTotal > 0 && receitaTotal > 0
      ? ((valorReferenciaEditalTotal - receitaTotal) / valorReferenciaEditalTotal) * 100
      : null;

  return {
    receitaTotal,
    custoDiretoVariavelTotal,
    impostoETaxasTotal,
    despesaOperacionalFixaTotal,
    custoGarantiasTotal: custoGarantias,
    margemContribuicaoValor,
    margemContribuicaoPerc,
    lucroLiquidoTotal,
    margemLiquidaPerc,
    valorReferenciaEditalTotal,
    economiaVsEditalPerc,
    alertaDeficitGlobal: lucroLiquidoTotal < 0 || itensDeficitariosCount > 0,
    itensDeficitariosCount,
    itens: itensDetalhes,
  };
}

