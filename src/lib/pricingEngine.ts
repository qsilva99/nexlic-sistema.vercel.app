import type {
  ActiveRole,
  FinancialRecord,
  IssuedNfe,
  PortalFee,
  PortalFeeConfig,
  PricingCalculation,
  Supplier,
  Tender,
  TenderItem,
  ViabilitySemaphore,
} from "../types";

export interface PricingAlertOptions {
  alertaMargemMinimaPerc?: number;
  alertaDesvioMaximoRefPerc?: number;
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

  const impostoPerc =
    role === "tecnico" ? Number(defaultImposto) : Number(item.impostoPerc ?? defaultImposto);
  const margemPerc =
    role === "tecnico" ? Number(defaultMargem) : Number(item.margemPerc ?? defaultMargem);
  const despesaOperacionalPerc =
    role === "tecnico" ? 0 : Math.max(0, Number(item.despesaOperacionalPerc) || 0);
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
    viabilityReason = "Prejuízo operacional: o lance não cobre custo + impostos + taxas.";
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
  issuedNfes: IssuedNfe[]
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

    const receitaEstimada =
      Number(t.valorFinalVencedor) > 0 ? Number(t.valorFinalVencedor) : est.receita;
    const custoEstimado = est.custo;
    const lucroEstimado =
      Number(t.valorFinalVencedor) > 0 ? Number(t.valorFinalVencedor) - est.custo : est.lucro;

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
