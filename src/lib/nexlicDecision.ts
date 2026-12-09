import { getPortalFeeConfig } from "../data/seed";
import type {
  ActiveRole,
  AiLearnedPreferences,
  ArpContract,
  BankAccountPJ,
  CompanyProfile,
  ComplianceDoc,
  DecisionAssessment,
  DecisionChecklistRow,
  DecisionDimensionScore,
  DecisionItemFinancialRow,
  DecisionRiskRow,
  DecisionVerdict,
  DecisionWeights,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  OfferAnalysisRecord,
  PortalFee,
  PriceBankRecord,
  Supplier,
  Tender,
} from "../types";
import { buildBidScenarios, calculateItemPricing } from "./pricingEngine";
import { computeLearnedScoreAdjustment } from "./aiTriageLearning";
import { normalizePriceText } from "./priceBank";
import { diffLocalDays, parseDateSafe, todayLocalISO, toLocalISO } from "./dates";

export const DEFAULT_DECISION_WEIGHTS: DecisionWeights = {
  tecnica: 25,
  financeira: 25,
  documentacao: 20,
  fornecimento: 15,
  prazoLogistica: 10,
  riscos: 5,
};

export function normalizeDecisionWeights(raw?: Partial<DecisionWeights>): DecisionWeights {
  const merged: DecisionWeights = {
    tecnica: Math.max(0, Number(raw?.tecnica ?? DEFAULT_DECISION_WEIGHTS.tecnica)),
    financeira: Math.max(0, Number(raw?.financeira ?? DEFAULT_DECISION_WEIGHTS.financeira)),
    documentacao: Math.max(0, Number(raw?.documentacao ?? DEFAULT_DECISION_WEIGHTS.documentacao)),
    fornecimento: Math.max(0, Number(raw?.fornecimento ?? DEFAULT_DECISION_WEIGHTS.fornecimento)),
    prazoLogistica: Math.max(
      0,
      Number(raw?.prazoLogistica ?? DEFAULT_DECISION_WEIGHTS.prazoLogistica)
    ),
    riscos: Math.max(0, Number(raw?.riscos ?? DEFAULT_DECISION_WEIGHTS.riscos)),
  };
  const sum =
    merged.tecnica +
    merged.financeira +
    merged.documentacao +
    merged.fornecimento +
    merged.prazoLogistica +
    merged.riscos;
  if (sum <= 0) return { ...DEFAULT_DECISION_WEIGHTS };
  if (Math.abs(sum - 100) < 0.01) return merged;
  const factor = 100 / sum;
  return {
    tecnica: Number((merged.tecnica * factor).toFixed(1)),
    financeira: Number((merged.financeira * factor).toFixed(1)),
    documentacao: Number((merged.documentacao * factor).toFixed(1)),
    fornecimento: Number((merged.fornecimento * factor).toFixed(1)),
    prazoLogistica: Number((merged.prazoLogistica * factor).toFixed(1)),
    riscos: Number((merged.riscos * factor).toFixed(1)),
  };
}

export interface EvaluateTenderDecisionInput {
  tender: Tender;
  activeRole: ActiveRole;
  company: CompanyProfile;
  complianceDocs: ComplianceDoc[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  arpContracts: ArpContract[];
  financialRecords: FinancialRecord[];
  bankAccounts: BankAccountPJ[];
  globalParams: GlobalParams;
  portalFees: PortalFee[];
  allTenders: Tender[];
  priceBankRecords?: PriceBankRecord[];
  offerAnalyses?: OfferAnalysisRecord[];
  weights?: DecisionWeights;
  learnedPreferences?: AiLearnedPreferences | null;
}

function docIsExpired(doc: ComplianceDoc, todayIso: string): boolean {
  if (!doc.validade) return true;
  return doc.validade.slice(0, 10) < todayIso;
}

function docIsExpiringSoon(doc: ComplianceDoc, days = 15): boolean {
  if (!doc.validade) return true;
  const ymd = toLocalISO(doc.validade);
  const diff = ymd ? diffLocalDays(ymd, todayLocalISO()) : null;
  if (diff === null) return true;
  return diff >= 0 && diff <= days;
}

function findMatchingPriceBankStats(
  itemDesc: string,
  records: PriceBankRecord[]
): { marketAvg: number; homologatedAvg: number; quoteMin: number; matchesCount: number } {
  const itemTokens = normalizePriceText(itemDesc)
    .split(" ")
    .filter((w) => w.length >= 4);
  if (itemTokens.length === 0 || records.length === 0) {
    return { marketAvg: 0, homologatedAvg: 0, quoteMin: 0, matchesCount: 0 };
  }
  const matched = records.filter((r) => {
    const hay = normalizePriceText(`${r.productName} ${r.origemReferencia}`);
    const hits = itemTokens.filter((tk) => hay.includes(tk)).length;
    return hits >= Math.min(2, itemTokens.length);
  });
  const homologated = matched.filter((m) => m.sourceType === "homologado" && m.precoUnitario > 0);
  const quoted = matched.filter((m) => m.sourceType === "cotado" && m.precoUnitario > 0);
  const allP = matched.filter((m) => m.precoUnitario > 0);

  return {
    marketAvg: allP.length > 0 ? allP.reduce((s, r) => s + r.precoUnitario, 0) / allP.length : 0,
    homologatedAvg:
      homologated.length > 0
        ? homologated.reduce((s, r) => s + r.precoUnitario, 0) / homologated.length
        : 0,
    quoteMin: quoted.length > 0 ? Math.min(...quoted.map((q) => q.precoUnitario)) : 0,
    matchesCount: matched.length,
  };
}

/**
 * Avalia viabilidade real cruzando Edital + Empresa + Mercado + Execução.
 * Regra absoluta: ZERO pontos gratuitos quando faltam dados; nunca sobrepõe impedimentos legais.
 */
export function evaluateTenderDecision(input: EvaluateTenderDecisionInput): DecisionAssessment {
  const {
    tender,
    activeRole,
    company,
    complianceDocs,
    suppliers,
    inventory,
    arpContracts,
    financialRecords,
    bankAccounts,
    globalParams,
    portalFees,
    allTenders,
    priceBankRecords = [],
    offerAnalyses = [],
  } = input;

  const isTecnico = activeRole === "tecnico";
  const weights = normalizeDecisionWeights(input.weights || globalParams.decisionWeights);
  const todayIso = todayLocalISO();

  const linkedOffer = offerAnalyses.find(
    (oa) =>
      oa.importedTenderId === tender.id ||
      (tender.numeroPregao &&
        oa.numeroPregao &&
        normalizePriceText(oa.numeroPregao) === normalizePriceText(tender.numeroPregao) &&
        normalizePriceText(oa.orgao) === normalizePriceText(tender.orgao))
  );

  const impedimentosLegais: string[] = [];
  const lacunasGerais: string[] = [];
  const resumoEvidencias: string[] = [];
  const matrizRiscos: DecisionRiskRow[] = [];

  // =========================================================================
  // 1. DOCUMENTAÇÃO & HABILITAÇÃO (zero pontos se faltar documento/validade)
  // =========================================================================
  const docEvidencias: string[] = [];
  const docLacunas: string[] = [];
  let docImpedimento = false;

  const mandatoryDocs = complianceDocs.filter((d) => d.obrigatorioFixo);
  const validMandatory = mandatoryDocs.filter(
    (d) => !docIsExpired(d, todayIso) && Boolean(d.arquivoNome || d.arquivoPath || d.codigoAutenticacao)
  );
  const expiredMandatory = mandatoryDocs.filter((d) => docIsExpired(d, todayIso));
  const missingFileMandatory = mandatoryDocs.filter(
    (d) => !docIsExpired(d, todayIso) && !d.arquivoNome && !d.arquivoPath && !d.codigoAutenticacao
  );

  if (mandatoryDocs.length === 0) {
    docLacunas.push("Nenhuma certidão obrigatória cadastrada no Cofre de Documentos.");
    impedimentosLegais.push(
      "Sem certidões obrigatórias (Federal, FGTS, CNDT, Estadual, Municipal, Contrato/CNPJ) cadastradas."
    );
    docImpedimento = true;
  } else {
    if (expiredMandatory.length > 0) {
      docImpedimento = true;
      const names = expiredMandatory.map((d) => `${d.nome} (vencida em ${d.validade || "sem data"})`).join(", ");
      impedimentosLegais.push(`Documentação obrigatória vencida: ${names}`);
      docLacunas.push(`Certidões vencidas bloqueiam habilitação: ${names}`);
      matrizRiscos.push({
        id: `risk-doc-exp-${tender.id}`,
        risco: "Certidão obrigatória vencida",
        categoria: "Documentação / Legal",
        descricao: `${expiredMandatory.length} documento(s) fixo(s) está(ão) vencido(s): ${names}.`,
        severidade: "critica",
        probabilidade: "alta",
        impacto: "alto",
        evidencia: `Cofre Documental: ${names}`,
        planoAcao: "Emitir certidão atualizada e anexar PDF no Cofre antes da sessão.",
        responsavel: "Documentação / Admin",
        prazo: tender.dataSessao ? tender.dataSessao.slice(0, 10) : todayIso,
      });
    }
    if (missingFileMandatory.length > 0) {
      docLacunas.push(
        `Falta arquivo PDF anexado em: ${missingFileMandatory.map((d) => d.nome).join(", ")}.`
      );
    }
    if (validMandatory.length > 0) {
      docEvidencias.push(
        `${validMandatory.length}/${mandatoryDocs.length} certidões obrigatórias válidas e com arquivo/código.`
      );
    }
  }

  const reqs = tender.exigenciasEdital || [];
  let reqCoverageRatio = 0;
  if (reqs.length === 0) {
    docLacunas.push("Exigências do edital ainda não foram extraídas (aba Exigências / Analisador).");
  } else {
    const obrigReqs = reqs.filter((r) => r.obrigatorio);
    const coveredCount = obrigReqs.filter((r) => {
      if (r.documentoSugeridoId) {
        const hit = complianceDocs.find((d) => d.id === r.documentoSugeridoId);
        return hit ? !docIsExpired(hit, todayIso) : false;
      }
      const rkTokens = normalizePriceText(r.titulo).split(" ").filter((w) => w.length >= 4);
      return complianceDocs.some(
        (d) =>
          !docIsExpired(d, todayIso) &&
          rkTokens.some((tk) => normalizePriceText(d.nome).includes(tk))
      );
    }).length;
    reqCoverageRatio = obrigReqs.length > 0 ? coveredCount / obrigReqs.length : 1;
    docEvidencias.push(
      `Checklist de exigências extraídas: ${coveredCount}/${obrigReqs.length} obrigatórias atendidas pelo Cofre.`
    );
    if (coveredCount < obrigReqs.length) {
      const missingCount = obrigReqs.length - coveredCount;
      docLacunas.push(`${missingCount} exigência(s) obrigatória(s) do edital sem documento vinculado válido.`);
      if (obrigReqs.some((r) => r.categoria === "Qualificação Técnica" && !r.documentoSugeridoId)) {
        matrizRiscos.push({
          id: `risk-req-tec-${tender.id}`,
          risco: "Exigência técnica específica pendente",
          categoria: "Qualificação Técnica",
          descricao: "Há exigências obrigatórias de habilitação sem documento compatível confirmado no Cofre.",
          severidade: "alta",
          probabilidade: "media",
          impacto: "alto",
          evidencia: `${missingCount} exigência(s) obrigatória(s) não vinculada(s) no edital ${tender.numeroPregao}.`,
          planoAcao: "Conferir atestados/declarações na aba Exigências e anexar comprovantes.",
          responsavel: tender.responsavel_nome || "Equipe Técnica",
          prazo: tender.dataSessao ? tender.dataSessao.slice(0, 10) : todayIso,
        });
      }
    }
  }

  const companyCompleteFactor =
    company.cnpj && company.razaoSocial && company.regimeTributario ? 1 : 0.4;
  const mandatoryScorePart =
    mandatoryDocs.length > 0 ? (validMandatory.length / mandatoryDocs.length) * 0.65 : 0;
  const reqScorePart = reqs.length > 0 ? reqCoverageRatio * 0.25 : 0;
  const docRatio = Math.min(1, mandatoryScorePart + reqScorePart + companyCompleteFactor * 0.1);
  const docScore = Number((docRatio * weights.documentacao).toFixed(1));

  // =========================================================================
  // 2. CAPACIDADE TÉCNICA & HISTÓRICO (zero pontos sem atestado / aderência)
  // =========================================================================
  const tecEvidencias: string[] = [];
  const tecLacunas: string[] = [];
  const atestados = complianceDocs.filter(
    (d) =>
      d.categoria === "Atestados de Capacidade Técnica" ||
      normalizePriceText(d.nome).includes("atestado")
  );
  const itens = tender.itens || [];
  const wonSameCatCount = allTenders.filter(
    (ot) =>
      ot.id !== tender.id &&
      (ot.resultado === "Vencida" || ot.resultado === "Ganho / Homologado")
  ).length;

  let matchedItemsCount = 0;
  for (const it of itens) {
    const itTokens = normalizePriceText(it.descricao).split(" ").filter((w) => w.length >= 4);
    const inStock = inventory.some((inv) =>
      itTokens.some((tk) => normalizePriceText(inv.nome).includes(tk))
    );
    const inSup = suppliers.some((s) =>
      (s.produtos || []).some((p) =>
        itTokens.some((tk) => normalizePriceText(p.nome).includes(tk))
      )
    );
    const inPb = findMatchingPriceBankStats(it.descricao, priceBankRecords).matchesCount > 0;
    if (inStock || inSup || inPb || Boolean(it.marcaModelo)) {
      matchedItemsCount++;
    }
  }

  if (atestados.length > 0) {
    tecEvidencias.push(`${atestados.length} atestado(s) de capacidade técnica registrado(s) no Cofre.`);
  } else {
    tecLacunas.push("Nenhum Atestado de Capacidade Técnica cadastrado no Cofre.");
  }

  if (itens.length === 0) {
    tecLacunas.push("Licitação sem itens detalhados — impossível validar aderência técnica.");
  } else {
    tecEvidencias.push(
      `Aderência técnica ao catálogo/mercado: ${matchedItemsCount}/${itens.length} item(ns) com referência identificada.`
    );
    if (matchedItemsCount < itens.length) {
      tecLacunas.push(
        `${itens.length - matchedItemsCount} item(ns) ainda sem marca/modelo, estoque ou histórico equivalente.`
      );
    }
  }

  if (wonSameCatCount > 0) {
    tecEvidencias.push(`Histórico operacional: ${wonSameCatCount} disputa(s) vencida(s) na base.`);
  }

  const tecPartAtestados = atestados.length > 0 ? 0.35 : 0;
  const tecPartItens = itens.length > 0 ? (matchedItemsCount / itens.length) * 0.45 : 0;
  const tecPartHist = wonSameCatCount > 0 ? 0.2 : 0;
  const tecScore = Number(((tecPartAtestados + tecPartItens + tecPartHist) * weights.tecnica).toFixed(1));

  // =========================================================================
  // 3. MERCADO, FORNECEDORES & COTAÇÃO (fornecimento)
  // =========================================================================
  const fornEvidencias: string[] = [];
  const fornLacunas: string[] = [];

  const itemsWithSupplierQuote = itens.filter(
    (it) =>
      (Number(it.custoFornecedor) || 0) > 0 ||
      (it.cotacoes && it.cotacoes.length > 0) ||
      findMatchingPriceBankStats(it.descricao, priceBankRecords).quoteMin > 0
  );
  const overdueRfqs = (tender.quoteRequests || []).filter(
    (q) => q.status === "Aguardando" && q.prazoResposta && q.prazoResposta < todayIso
  );

  if (itens.length === 0) {
    fornLacunas.push("Sem itens para avaliar cobertura de fornecedores.");
  } else if (itemsWithSupplierQuote.length === 0) {
    fornLacunas.push("Nenhum item possui custo de fornecedor ou cotação vinculada.");
  } else {
    fornEvidencias.push(
      `${itemsWithSupplierQuote.length}/${itens.length} item(ns) com cotação/custo de fornecimento.`
    );
  }

  if (overdueRfqs.length > 0) {
    fornLacunas.push(`${overdueRfqs.length} pedido(s) de cotação vencido(s) sem retorno.`);
    matrizRiscos.push({
      id: `risk-rfq-venc-${tender.id}`,
      risco: "Cotações de fornecedores em atraso",
      categoria: "Fornecimento",
      descricao: `${overdueRfqs.length} fornecedor(es) não respondeu(ram) no prazo definido.`,
      severidade: "media",
      probabilidade: "alta",
      impacto: "medio",
      evidencia: overdueRfqs.map((q) => `${q.supplierName} (venceu ${q.prazoResposta})`).join("; "),
      planoAcao: "Cobrar retorno ou acionar fornecedores alternativos na aba Cotação.",
      responsavel: tender.responsavel_nome || "Compras / Cotação",
      prazo: todayIso,
    });
  }

  const pbTotalMatches = itens.reduce(
    (acc, it) => acc + (findMatchingPriceBankStats(it.descricao, priceBankRecords).matchesCount > 0 ? 1 : 0),
    0
  );
  if (pbTotalMatches > 0) {
    fornEvidencias.push(
      `Banco de Preços cruzado: referências reais encontradas para ${pbTotalMatches}/${itens.length} item(ns).`
    );
  }

  const fornRatio =
    itens.length > 0
      ? Math.min(
          1,
          (itemsWithSupplierQuote.length / itens.length) * 0.75 +
            (pbTotalMatches / itens.length) * 0.25 -
            (overdueRfqs.length > 0 ? 0.15 : 0)
        )
      : 0;
  const fornScore = Number((Math.max(0, fornRatio) * weights.fornecimento).toFixed(1));

  // =========================================================================
  // 4. VIABILIDADE FINANCEIRA POR ITEM + CENÁRIOS (respeita RBAC Técnico!)
  // =========================================================================
  const finEvidencias: string[] = [];
  const finLacunas: string[] = [];
  const feeConfig = getPortalFeeConfig(tender.portal, portalFees);
  const companyOpPerc = Number(company.custoFixoPerc ?? globalParams.custoFixoPerc ?? 0);
  const itensFinanceiros: DecisionItemFinancialRow[] = [];

  let itemsWithCostCount = 0;
  let inviavelItemsCount = 0;
  let totalReceitaCompetitiva = 0;
  let totalLucroCompetitivo = 0;

  for (const it of itens) {
    const cost = Number(it.custoFornecedor) || 0;
    const frete = Number(it.frete) || 0;
    const extras =
      (Number(it.seguroUnitario) || 0) + (Number(it.custoEntregaAdicional) || 0);
    const hasExplicitTax = it.impostoPerc !== undefined && it.impostoPerc !== null && Number(it.impostoPerc) > 0;
    const impostoPerc = hasExplicitTax
      ? Number(it.impostoPerc)
      : Number(globalParams.defaultImposto) || 0;
    const opPerc =
      it.despesaOperacionalPerc !== undefined && it.despesaOperacionalPerc !== null
        ? Number(it.despesaOperacionalPerc)
        : companyOpPerc;

    const itemWithOp = {
      ...it,
      impostoPerc,
      despesaOperacionalPerc: opPerc,
    };

    const hasRealData = cost > 0;
    if (hasRealData) itemsWithCostCount++;

    if (isTecnico) {
      // RBAC: perfil técnico NÃO recebe custos de aquisição, lucro, impostos ou margem financeira
      itensFinanceiros.push({
        itemId: it.id,
        numero: it.numero,
        descricao: it.descricao,
        unidade: it.unidade,
        qtd: it.qtd,
        valorRef: Number(it.valorRef) || 0,
        custoAquisicaoUnitario: 0,
        freteUnitario: 0,
        impostoPerc: 0,
        impostoEstimado: false,
        despesasExtrasUnitario: 0,
        custoOperacionalPerc: 0,
        precoVendaEstimado: Number(it.valorRef) || 0,
        lanceMinimoAceitavel: 0,
        cenarios: [],
        possuiDadosFinanceiros: hasRealData,
        inviavel: false,
      });
      continue;
    }

    const calc = calculateItemPricing(
      itemWithOp,
      globalParams.defaultImposto,
      globalParams.defaultMargem,
      activeRole,
      feeConfig,
      itens.length,
      {
        alertaMargemMinimaPerc: globalParams.alertaMargemMinimaPerc,
        alertaDesvioMaximoRefPerc: globalParams.alertaDesvioMaximoRefPerc,
      }
    );
    const scenarios = buildBidScenarios(
      itemWithOp,
      globalParams.defaultImposto,
      globalParams.defaultMargem,
      activeRole,
      feeConfig,
      itens.length,
      {
        alertaMargemMinimaPerc: globalParams.alertaMargemMinimaPerc,
        alertaDesvioMaximoRefPerc: globalParams.alertaDesvioMaximoRefPerc,
      }
    );

    const pbStats = findMatchingPriceBankStats(it.descricao, priceBankRecords);
    const saleEstimate =
      Number(it.valorRef) > 0
        ? Number(it.valorRef)
        : pbStats.homologatedAvg > 0
          ? pbStats.homologatedAvg
          : calc.precoMinimoUnitario;

    const competitive = scenarios.find((s) => s.id === "competitivo") || scenarios[0];
    const itemInviavel =
      hasRealData &&
      (calc.lucroUnitario <= 0 ||
        (Number(it.valorRef) > 0 && (calc.breakEvenUnitario ?? calc.precoMinimoUnitario) > Number(it.valorRef)));

    if (itemInviavel) inviavelItemsCount++;
    if (hasRealData && competitive) {
      totalReceitaCompetitiva += competitive.simulacao.lanceTotal;
      totalLucroCompetitivo += competitive.simulacao.lucroTotal;
    }

    itensFinanceiros.push({
      itemId: it.id,
      numero: it.numero,
      descricao: it.descricao,
      unidade: it.unidade,
      qtd: it.qtd,
      valorRef: Number(it.valorRef) || 0,
      custoAquisicaoUnitario: cost,
      freteUnitario: frete,
      impostoPerc,
      impostoEstimado: !hasExplicitTax,
      despesasExtrasUnitario: extras,
      custoOperacionalPerc: opPerc,
      precoVendaEstimado: saleEstimate,
      lanceMinimoAceitavel: Number((calc.breakEvenUnitario || calc.precoMinimoUnitario).toFixed(2)),
      cenarios: scenarios.map((s) => ({
        id: s.id,
        label: s.label,
        precoUnitario: s.precoUnitario,
        margemPerc: Number(s.simulacao.margemEfetivaPerc.toFixed(2)),
        lucroTotal: Number(s.simulacao.lucroTotal.toFixed(2)),
        acimaDoEdital: s.simulacao.acimaDoEdital,
      })),
      possuiDadosFinanceiros: hasRealData,
      inviavel: itemInviavel,
    });
  }

  let finImpedimento = false;
  let finRatio = 0;

  if (isTecnico) {
    finEvidencias.push(
      `Dados financeiros e margens ocultados pelo perfil Técnico (${itemsWithCostCount}/${itens.length} itens possuem custo preenchido na cotação).`
    );
    // Para técnico, pontua apenas presença de preços de referência no edital sem expor margem/caixa
    const itemsWithRef = itens.filter((i) => Number(i.valorRef) > 0).length;
    finRatio = itens.length > 0 ? (itemsWithRef / itens.length) * 0.6 : 0;
  } else {
    if (itens.length === 0 || itemsWithCostCount === 0) {
      finLacunas.push("Custos de aquisição não preenchidos nos itens — retorno financeiro não comprovado.");
      finRatio = 0;
    } else {
      const avgMarginPerc =
        totalReceitaCompetitiva > 0 ? (totalLucroCompetitivo / totalReceitaCompetitiva) * 100 : 0;
      const activeBalance = bankAccounts
        .filter((b) => b.ativo)
        .reduce((s, b) => s + (Number(b.saldoInicial) || 0), 0);
      const pendingPayables = financialRecords
        .filter((f) => f.statusRecebimento !== "Pago")
        .reduce((s, f) => s + (Number(f.valorCompra) || 0), 0);

      finEvidencias.push(
        `Itens precificados: ${itemsWithCostCount}/${itens.length} • Margem projetada (meta): ${avgMarginPerc.toFixed(1)}% • Lucro projetado: R$ ${totalLucroCompetitivo.toFixed(2)}.`
      );
      if (activeBalance > 0 || bankAccounts.length > 0) {
        finEvidencias.push(
          `Disponibilidade bancária cadastrada: R$ ${activeBalance.toFixed(2)} (${bankAccounts.length} conta(s); compras em aberto R$ ${pendingPayables.toFixed(2)}).`
        );
      } else {
        finLacunas.push("Nenhuma conta bancária ativa cadastrada para comprovar capital de giro.");
      }

      if (inviavelItemsCount > 0 || totalLucroCompetitivo <= 0) {
        finImpedimento = totalLucroCompetitivo <= 0 && itemsWithCostCount === itens.length;
        const msg = `${inviavelItemsCount} item(ns) com custo acima do teto do edital ou margem negativa/prejuízo.`;
        finLacunas.push(msg);
        if (finImpedimento) {
          impedimentosLegais.push(`Inviabilidade econômico-financeira: ${msg}`);
        }
        matrizRiscos.push({
          id: `risk-fin-margin-${tender.id}`,
          risco: "Rentabilidade negativa ou preço acima do teto",
          categoria: "Financeiro / Precificação",
          descricao: msg,
          severidade: finImpedimento ? "critica" : "alta",
          probabilidade: "alta",
          impacto: "alto",
          evidencia: `Simulação por item (${itemsWithCostCount} itens): lucro projetado R$ ${totalLucroCompetitivo.toFixed(2)}.`,
          planoAcao: "Renegociar custo com fornecedores ou desistir dos itens deficitários.",
          responsavel: "Financeiro / Diretoria",
          prazo: tender.dataSessao ? tender.dataSessao.slice(0, 10) : todayIso,
        });
      }

      const costCov = itemsWithCostCount / itens.length;
      const marginHealth =
        totalLucroCompetitivo <= 0
          ? 0
          : avgMarginPerc >= (globalParams.alertaMargemMinimaPerc ?? 8)
            ? 1
            : 0.5;
      finRatio = Math.max(0, costCov * 0.45 + marginHealth * 0.45 + (activeBalance > 0 ? 0.1 : 0));
    }
  }
  const finScore = Number((finRatio * weights.financeira).toFixed(1));

  // =========================================================================
  // 5. PRAZOS & LOGÍSTICA (execução)
  // =========================================================================
  const prazoEvidencias: string[] = [];
  const prazoLacunas: string[] = [];

  const deliveryDays = Number(tender.empenho?.prazoEntregaDias) || 0;
  const offerDeadline = linkedOffer?.prazoEntrega || "";
  const sessionDateObj = tender.dataSessao ? parseDateSafe(tender.dataSessao) : null;
  const sessionDateMs = sessionDateObj ? sessionDateObj.getTime() : NaN;
  const daysToSession = Number.isFinite(sessionDateMs)
    ? (sessionDateMs - Date.now()) / 86400000
    : null;

  if (daysToSession !== null) {
    prazoEvidencias.push(
      daysToSession >= 0
        ? `Sessão em ${Math.ceil(daysToSession)} dia(s) (${tender.dataSessao.slice(0, 10)}).`
        : `Data da sessão registrada (${tender.dataSessao.slice(0, 10)}).`
    );
    if (daysToSession >= 0 && daysToSession < 1 && itemsWithCostCount < itens.length) {
      matrizRiscos.push({
        id: `risk-prazo-sessao-${tender.id}`,
        risco: "Sessão iminente sem cotação completa",
        categoria: "Prazo / Operação",
        descricao: "Menos de 24h para a sessão e nem todos os itens têm custo definido.",
        severidade: "alta",
        probabilidade: "alta",
        impacto: "alto",
        evidencia: `Sessão em ${tender.dataSessao}; ${itens.length - itemsWithCostCount} item(ns) sem custo.`,
        planoAcao: "Priorizar fechamento de custos ou restringir lance aos itens cotados.",
        responsavel: tender.responsavel_nome || "Pregoeiro Interno",
        prazo: todayIso,
      });
    }
  } else {
    prazoLacunas.push("Data da sessão não informada.");
  }

  if (deliveryDays > 0 || offerDeadline) {
    prazoEvidencias.push(
      `Prazo de entrega previsto: ${deliveryDays > 0 ? `${deliveryDays} dias` : offerDeadline}.`
    );
  } else {
    prazoLacunas.push("Prazo de entrega do Termo de Referência não informado.");
  }

  const activeArpsCount = arpContracts.filter((a) => a.status === "Vigente").length;
  if (activeArpsCount > 0) {
    prazoEvidencias.push(`Capacidade em curso: ${activeArpsCount} ARP(s) vigente(s) em execução.`);
  }

  const prazoRatio =
    (daysToSession !== null ? 0.5 : 0) + (deliveryDays > 0 || offerDeadline ? 0.5 : 0);
  const prazoScore = Number((prazoRatio * weights.prazoLogistica).toFixed(1));

  // =========================================================================
  // 6. RISCOS CONTRATUAIS & JURÍDICOS
  // =========================================================================
  const riskEvidencias: string[] = [];
  const riskLacunas: string[] = [];

  const hasRiskAnalysis = Boolean(
    tender.riscos?.alertasCriticos ||
      tender.riscos?.qualificacaoTecnica ||
      linkedOffer?.riscos?.length
  );
  if (hasRiskAnalysis) {
    riskEvidencias.push("Análise preliminar de riscos do edital preenchida.");
    if (tender.riscos?.amostras && /amostra|prot[oó]tipo|cat[aá]logo/i.test(tender.riscos.amostras)) {
      matrizRiscos.push({
        id: `risk-amostra-${tender.id}`,
        risco: "Exigência de amostra ou catálogo técnico",
        categoria: "Execução / Edital",
        descricao: tender.riscos.amostras,
        severidade: "media",
        probabilidade: "media",
        impacto: "medio",
        evidencia: `Cláusula registrada em Riscos do Edital: "${tender.riscos.amostras}"`,
        planoAcao: "Separar ficha técnica do fabricante e confirmar prazo de envio da amostra.",
        responsavel: tender.responsavel_nome || "Técnico",
        prazo: tender.dataSessao ? tender.dataSessao.slice(0, 10) : todayIso,
      });
    }
    if (tender.riscos?.alertasCriticos) {
      matrizRiscos.push({
        id: `risk-edital-crit-${tender.id}`,
        risco: "Pontos de atenção do Edital",
        categoria: "Jurídico / Edital",
        descricao: tender.riscos.alertasCriticos,
        severidade: /impugn|restritiv|multa|imped/i.test(tender.riscos.alertasCriticos)
          ? "alta"
          : "media",
        probabilidade: "media",
        impacto: "medio",
        evidencia: tender.riscos.alertasCriticos,
        planoAcao: "Validar cláusula com responsável antes do envio da proposta.",
        responsavel: tender.responsavel_nome || "Administração",
        prazo: tender.prazoImpugnacao ? tender.prazoImpugnacao.slice(0, 10) : todayIso,
      });
    }
  } else {
    riskLacunas.push("Riscos específicos (amostras, multas, garantia) não mapeados.");
  }

  // Ensure expiring soon docs appear on risk matrix too
  for (const expDoc of complianceDocs.filter(
    (d) => !docIsExpired(d, todayIso) && docIsExpiringSoon(d, 15)
  )) {
    matrizRiscos.push({
      id: `risk-doc-soon-${expDoc.id}`,
      risco: `Certidão próxima do vencimento (${expDoc.nome})`,
      categoria: "Documentação",
      descricao: `Vence em ${expDoc.validade}. Pode expirar antes da homologação/contratação.`,
      severidade: "media",
      probabilidade: "alta",
      impacto: "medio",
      evidencia: `Cofre Documental: validade ${expDoc.validade}`,
      planoAcao: "Agendar renovação antecipada no portal emissor.",
      responsavel: "Documentação",
      prazo: expDoc.validade.slice(0, 10),
    });
  }

  const criticalRisksCount = matrizRiscos.filter((r) => r.severidade === "critica").length;
  const highRisksCount = matrizRiscos.filter((r) => r.severidade === "alta").length;
  const riskRatio = !hasRiskAnalysis
    ? 0
    : Math.max(0, 1 - criticalRisksCount * 0.5 - highRisksCount * 0.2);
  const riskScore = Number((riskRatio * weights.riscos).toFixed(1));

  const dimensoes: DecisionDimensionScore[] = [
    {
      key: "documentacao",
      label: "Documentação & Habilitação",
      peso: weights.documentacao,
      scoreObtido: docScore,
      maxPontos: weights.documentacao,
      dadosDisponiveis: mandatoryDocs.length > 0,
      evidencias: docEvidencias,
      lacunas: docLacunas,
      impedimentoLegal: docImpedimento,
    },
    {
      key: "tecnica",
      label: "Capacidade Técnica & Aderência",
      peso: weights.tecnica,
      scoreObtido: tecScore,
      maxPontos: weights.tecnica,
      dadosDisponiveis: itens.length > 0,
      evidencias: tecEvidencias,
      lacunas: tecLacunas,
    },
    {
      key: "financeira",
      label: "Viabilidade Econômico-Financeira",
      peso: weights.financeira,
      scoreObtido: finScore,
      maxPontos: weights.financeira,
      dadosDisponiveis: itemsWithCostCount > 0,
      evidencias: finEvidencias,
      lacunas: finLacunas,
      impedimentoLegal: finImpedimento,
    },
    {
      key: "fornecimento",
      label: "Mercado & Fornecimento",
      peso: weights.fornecimento,
      scoreObtido: fornScore,
      maxPontos: weights.fornecimento,
      dadosDisponiveis: itemsWithSupplierQuote.length > 0 || pbTotalMatches > 0,
      evidencias: fornEvidencias,
      lacunas: fornLacunas,
    },
    {
      key: "prazoLogistica",
      label: "Prazos & Logística",
      peso: weights.prazoLogistica,
      scoreObtido: prazoScore,
      maxPontos: weights.prazoLogistica,
      dadosDisponiveis: daysToSession !== null || deliveryDays > 0 || Boolean(offerDeadline),
      evidencias: prazoEvidencias,
      lacunas: prazoLacunas,
    },
    {
      key: "riscos",
      label: "Riscos Contratuais",
      peso: weights.riscos,
      scoreObtido: riskScore,
      maxPontos: weights.riscos,
      dadosDisponiveis: hasRiskAnalysis,
      evidencias: riskEvidencias,
      lacunas: riskLacunas,
    },
  ];

  const learnedAdj = computeLearnedScoreAdjustment({
    text: `${tender.objeto} ${tender.itens?.map((i) => i.descricao).join(" ") || ""}`,
    uf: "",
    learned: input.learnedPreferences,
  });
  const boundedDecisionDelta = Math.max(-8, Math.min(6, Math.round(learnedAdj.delta / 2)));

  const scoreTotal = Math.min(
    100,
    Math.max(
      0,
      Number(
        (
          dimensoes.reduce((acc, d) => acc + d.scoreObtido, 0) +
          (impedimentosLegais.length === 0 ? boundedDecisionDelta : 0)
        ).toFixed(1)
      )
    )
  );

  // Confiança baseada exclusivamente em dados reais disponíveis (zero inflação artificial)
  const confidenceSignals = [
    Boolean(tender.objeto && tender.orgao),
    itens.length > 0,
    itens.some((i) => Number(i.valorRef) > 0),
    itemsWithCostCount > 0 && itemsWithCostCount === itens.length,
    mandatoryDocs.length > 0,
    reqs.length > 0,
    daysToSession !== null,
    deliveryDays > 0 || Boolean(offerDeadline),
    hasRiskAnalysis,
    pbTotalMatches > 0 || suppliers.length > 0,
  ];
  const confiancaPerc = Math.round(
    (confidenceSignals.filter(Boolean).length / confidenceSignals.length) * 100
  );

  for (const d of dimensoes) {
    resumoEvidencias.push(...d.evidencias);
    lacunasGerais.push(...d.lacunas);
  }
  if (learnedAdj.reasonSummary && boundedDecisionDelta > 0) {
    resumoEvidencias.push(learnedAdj.reasonSummary);
  } else if (learnedAdj.reasonSummary && boundedDecisionDelta < 0) {
    lacunasGerais.push(learnedAdj.reasonSummary);
  }

  // Classificação rigorosa em 4 níveis — NUNCA sobrepõe impedimentos legais ou prejuízo
  let veredito: DecisionVerdict;
  if (impedimentosLegais.length > 0 || scoreTotal < 35) {
    veredito = "PARTICIPAÇÃO NÃO RECOMENDADA";
  } else if (
    criticalRisksCount > 0 ||
    highRisksCount >= 2 ||
    inviavelItemsCount > 0 ||
    scoreTotal < 55
  ) {
    veredito = "PARTICIPAÇÃO DE ALTO RISCO";
  } else if (
    scoreTotal >= 75 &&
    confiancaPerc >= 65 &&
    lacunasGerais.length <= 1 &&
    expiredMandatory.length === 0
  ) {
    veredito = "PARTICIPAÇÃO FAVORÁVEL";
  } else {
    veredito = "PARTICIPAÇÃO FAVORÁVEL COM PENDÊNCIAS";
  }

  // Checklist por licitação (preserva edições anteriores se já existir no Assessment salvo)
  const existingChecklist = tender.decisionAssessment?.checklist || [];
  const defaultChecklist: DecisionChecklistRow[] = [];

  if (expiredMandatory.length > 0 || missingFileMandatory.length > 0) {
    defaultChecklist.push({
      id: `chk-doc-fix-${tender.id}`,
      titulo: "Regularizar certidões obrigatórias do Cofre",
      categoria: "Documentação",
      obrigatorio: true,
      concluido: false,
      pendencia:
        expiredMandatory.length > 0
          ? `Renovar: ${expiredMandatory.map((d) => d.nome).join(", ")}`
          : `Anexar PDF em: ${missingFileMandatory.map((d) => d.nome).join(", ")}`,
      responsavel: "Documentação",
      prazo: tender.dataSessao ? tender.dataSessao.slice(0, 10) : todayIso,
      anexos: [],
      observacoes: "",
    });
  }

  for (const r of reqs) {
    const chkId = `chk-req-${r.id}`;
    const existing = existingChecklist.find((c) => c.id === chkId);
    const hitDoc = r.documentoSugeridoId
      ? complianceDocs.find((d) => d.id === r.documentoSugeridoId)
      : undefined;
    const isAutoOk = hitDoc ? !docIsExpired(hitDoc, todayIso) && Boolean(hitDoc.arquivoNome || hitDoc.arquivoPath) : false;
    defaultChecklist.push(
      existing || {
        id: chkId,
        titulo: r.titulo,
        categoria: r.categoria,
        obrigatorio: r.obrigatorio,
        concluido: isAutoOk,
        pendencia: isAutoOk ? "Atendido no Cofre" : r.descricao || "Verificar atendimento no edital",
        responsavel: tender.responsavel_nome || "Licitação",
        prazo: tender.dataSessao ? tender.dataSessao.slice(0, 10) : todayIso,
        anexos: hitDoc?.arquivoNome ? [hitDoc.arquivoNome] : [],
        observacoes: "",
      }
    );
  }

  if (itens.length > 0 && itemsWithCostCount < itens.length) {
    const chkCostId = `chk-cotacao-${tender.id}`;
    const existing = existingChecklist.find((c) => c.id === chkCostId);
    defaultChecklist.push(
      existing || {
        id: chkCostId,
        titulo: "Completar custos de fornecedores na Cotação",
        categoria: "Mercado / Cotação",
        obrigatorio: true,
        concluido: false,
        pendencia: `${itens.length - itemsWithCostCount} item(ns) sem custo informado`,
        responsavel: tender.responsavel_nome || "Compras",
        prazo: tender.dataSessao ? tender.dataSessao.slice(0, 10) : todayIso,
        anexos: [],
        observacoes: "",
      }
    );
  }

  const customExtraChecklist = existingChecklist.filter(
    (c) => !defaultChecklist.some((d) => d.id === c.id)
  );

  return {
    tenderId: tender.id,
    calculadoEm: new Date().toISOString(),
    veredito,
    scoreTotal,
    confiancaPerc,
    impedimentosLegais,
    dimensoes,
    itensFinanceiros,
    matrizRiscos,
    checklist: [...defaultChecklist, ...customExtraChecklist],
    resumoEvidencias,
    lacunasGerais,
    decisaoHumanaAtual: tender.decisionAssessment?.decisaoHumanaAtual,
    historicoDecisoesHumanas: tender.decisionAssessment?.historicoDecisoesHumanas || [],
  };
}
