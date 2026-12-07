import { getComplianceDocSemaphore } from "../data/seed";
import { diffLocalDays, todayLocalISO, toLocalISO } from "./dates";
import { calculateItemPricing } from "./pricingEngine";
import type {
  ActiveRole,
  CompanyProfile,
  ComplianceDoc,
  GlobalParams,
  InventoryItem,
  OfferAnalysisRecord,
  PortalFeeConfig,
  RiskPillarAssessment,
  RiskSeverityLevel,
  Tender,
  TenderRiskAssessment,
} from "../types";

function scoreToLevel(score: number): RiskSeverityLevel {
  if (score >= 70) return "Crítico";
  if (score >= 45) return "Alto";
  if (score >= 22) return "Médio";
  return "Baixo";
}

export function evaluateTenderFourPillarRisk(params: {
  tender: Tender;
  company: CompanyProfile;
  complianceDocs: ComplianceDoc[];
  inventory: InventoryItem[];
  globalParams: GlobalParams;
  portalFeeConfig: PortalFeeConfig;
  activeRole: ActiveRole;
  actorName: string;
  offerAnalysis?: OfferAnalysisRecord;
}): TenderRiskAssessment {
  const {
    tender,
    company,
    complianceDocs,
    inventory,
    globalParams,
    portalFeeConfig,
    activeRole,
    actorName,
    offerAnalysis,
  } = params;

  const todayIso = todayLocalISO();

  // --------------------------------------------------------------------------
  // 1. PILAR DOCUMENTAL
  // --------------------------------------------------------------------------
  let docScore = 8;
  const docFactors: string[] = [];
  const docRecs: string[] = [];

  const mandatoryFixed = complianceDocs.filter((d) => d.obrigatorioFixo);
  const expiredDocs = mandatoryFixed.filter(
    (d) => getComplianceDocSemaphore(d).status === "Vencido"
  );
  const missingFileDocs = mandatoryFixed.filter(
    (d) => !d.arquivoNome && !d.arquivoPath && !d.arquivoDataUrl
  );
  const expiringDocs = mandatoryFixed.filter((d) =>
    getComplianceDocSemaphore(d).status.startsWith("Vence em")
  );

  if (expiredDocs.length > 0) {
    docScore += Math.min(55, expiredDocs.length * 25);
    docFactors.push(
      `${expiredDocs.length} certidão(ões) obrigatória(s) vencida(s): ${expiredDocs
        .map((d) => d.nome)
        .join(", ")}.`
    );
    docRecs.push("Renovar e anexar certidões vencidas no Cofre antes da sessão.");
  }
  if (missingFileDocs.length > 0) {
    docScore += Math.min(35, missingFileDocs.length * 10);
    docFactors.push(
      `${missingFileDocs.length} documento(s) obrigatório(s) sem arquivo anexado no cofre.`
    );
    docRecs.push("Subir os PDFs de habilitação pendentes no Cofre de Documentos.");
  }
  if (expiringDocs.length > 0) {
    docScore += Math.min(20, expiringDocs.length * 8);
    docFactors.push(
      `${expiringDocs.length} certidão(ões) com vencimento próximo (${expiringDocs
        .map((d) => d.nome)
        .join(", ")}).`
    );
    docRecs.push("Monitorar renovação antes da convocação de habilitação.");
  }

  const techReqs = (tender.exigenciasEdital || []).filter(
    (ex) => ex.categoria === "Qualificação Técnica"
  );
  const hasAtestado = complianceDocs.some(
    (d) =>
      d.categoria === "Atestados de Capacidade Técnica" &&
      Boolean(d.arquivoNome || d.arquivoPath || d.arquivoDataUrl)
  );
  if (techReqs.length > 0 && !hasAtestado) {
    docScore += 28;
    docFactors.push(
      `Edital prevê ${techReqs.length} exigência(s) de qualificação técnica e não há atestado técnico anexado.`
    );
    docRecs.push("Anexar atestado de capacidade técnica compatível ou avaliar impugnação/esclarecimento.");
  }
  if (docFactors.length === 0) {
    docFactors.push("Certidões obrigatórias e documentação base consistentes para o certame.");
  }

  // --------------------------------------------------------------------------
  // 2. PILAR JURÍDICO
  // --------------------------------------------------------------------------
  let jurScore = 10;
  const jurFactors: string[] = [];
  const jurRecs: string[] = [];

  const restrictiveClauses = offerAnalysis?.clausulasRestritivas || [];
  const penaltiesList = offerAnalysis?.multasPenalidades || [];
  const uncertainFields = offerAnalysis?.camposIncertos || [];

  if (restrictiveClauses.length > 0) {
    jurScore += Math.min(45, restrictiveClauses.length * 18);
    jurFactors.push(
      `${restrictiveClauses.length} cláusula(s) potencialmente restritiva(s) apontada(s) na análise do edital.`
    );
    jurRecs.push("Avaliar Pedido de Esclarecimento ou Impugnação no módulo Recursos Jurídicos.");
  }
  if (penaltiesList.length > 0 || (offerAnalysis?.penalidades || "").trim().length > 0) {
    jurScore += 18;
    jurFactors.push(
      penaltiesList.length > 0
        ? `Multas/penalidades mapeadas (${penaltiesList.slice(0, 2).join("; ")}).`
        : `Penalidades descritas no edital: ${offerAnalysis?.penalidades}`
    );
    jurRecs.push("Validar SLA e cronograma de entrega para evitar incidência de multas contratuais.");
  }
  if (uncertainFields.length > 0) {
    jurScore += Math.min(24, uncertainFields.length * 10);
    jurFactors.push(
      `${uncertainFields.length} ponto(s) ambíguo(s) marcado(s) para conferência humana no edital.`
    );
    jurRecs.push("Conferir trechos incertos diretamente no PDF original do edital.");
  }
  if ((tender.riscos?.alertasCriticos || "").trim().length > 0) {
    jurScore += 14;
    jurFactors.push(`Alerta do edital: ${tender.riscos.alertasCriticos}`);
  }
  if (!tender.prazoImpugnacao) {
    jurScore += 10;
    jurFactors.push("Prazo limite de impugnação/esclarecimento não preenchido no processo.");
    jurRecs.push("Preencher a data limite de impugnação (até 3 dias úteis antes da sessão — Lei 14.133/2021).");
  } else {
    const impIso = toLocalISO(tender.prazoImpugnacao);
    const diff = impIso ? diffLocalDays(impIso, todayIso) : null;
    if (diff !== null && diff < 0) {
      jurFactors.push("Janela de impugnação/esclarecimento encerrada.");
    } else if (diff !== null && diff <= 2) {
      jurScore += 15;
      jurFactors.push(`Prazo de impugnação vence em ${diff} dia(s).`);
    }
  }
  if (jurFactors.length === 0) {
    jurFactors.push("Sem apontamentos jurídicos críticos registrados até o momento.");
  }

  // --------------------------------------------------------------------------
  // 3. PILAR FINANCEIRO (respeitando RBAC se técnico)
  // --------------------------------------------------------------------------
  let finScore = 10;
  const finFactors: string[] = [];
  const finRecs: string[] = [];

  if (activeRole === "tecnico") {
    finFactors.push(
      "Detalhamento de margens, impostos e fluxo de caixa protegido para perfil Financeiro/Admin (RBAC)."
    );
    finRecs.push("Solicitar validação financeira prévia na fila de aprovações antes da disputa.");
  } else {
    let itemsWithoutCost = 0;
    let itemsAboveRef = 0;
    let negativeMarginItems = 0;
    let totalEstimatedRevenue = 0;

    for (const it of tender.itens || []) {
      const calc = calculateItemPricing(
        it,
        globalParams.defaultImposto,
        globalParams.defaultMargem,
        activeRole,
        portalFeeConfig,
        tender.itens.length,
        { alertaMargemMinimaPerc: globalParams.alertaMargemMinimaPerc }
      );
      if ((Number(it.custoFornecedor) || 0) <= 0) itemsWithoutCost += 1;
      if (calc.acimaDoEdital) itemsAboveRef += 1;
      if (calc.lucroUnitario <= 0 && (Number(it.custoFornecedor) || 0) > 0) {
        negativeMarginItems += 1;
      }
      totalEstimatedRevenue += calc.precoMinimoTotal;
    }

    if ((tender.itens || []).length === 0) {
      finScore += 25;
      finFactors.push("Nenhum item cadastrado para apuração de custo e margem.");
      finRecs.push("Importar itens do edital ou cadastrar planilha orçamentária.");
    } else if (itemsWithoutCost > 0) {
      finScore += Math.min(35, Math.round((itemsWithoutCost / tender.itens.length) * 35));
      finFactors.push(
        `${itemsWithoutCost} de ${tender.itens.length} item(ns) ainda sem custo de fornecedor/estoque.`
      );
      finRecs.push("Concluir cotações de fornecedores ou consultar o Banco de Preços.");
    }
    if (negativeMarginItems > 0) {
      finScore += 40;
      finFactors.push(
        `${negativeMarginItems} item(ns) com prejuízo operacional ou margem negativa na simulação atual.`
      );
      finRecs.push("Revisar custos, frete e alíquotas no Simulador de Margem antes de propor.");
    }
    if (itemsAboveRef > 0) {
      finScore += Math.min(30, itemsAboveRef * 12);
      finFactors.push(
        `${itemsAboveRef} item(ns) com preço mínimo acima do valor de referência do edital.`
      );
      finRecs.push("Negociar melhor custo com fornecedores ou avaliar declínio dos itens inviáveis.");
    }
    if (totalEstimatedRevenue > 0 && !company.banco) {
      finScore += 8;
      finFactors.push("Dados bancários da empresa incompletos para faturamento e proposta.");
    }
    if (finFactors.length === 0) {
      finFactors.push("Precificação dentro da margem configurada e abaixo da referência do edital.");
    }
  }

  // --------------------------------------------------------------------------
  // 4. PILAR OPERACIONAL / LOGÍSTICO
  // --------------------------------------------------------------------------
  let opScore = 10;
  const opFactors: string[] = [];
  const opRecs: string[] = [];

  if (tender.riscos?.amostras && /exige|obrigat|amostra|laudo/i.test(tender.riscos.amostras)) {
    if (!/dispensa|não exige|nao exige|não há/i.test(tender.riscos.amostras)) {
      opScore += 20;
      opFactors.push(`Exigência operacional de amostras/laudos: ${tender.riscos.amostras}`);
      opRecs.push("Confirmar disponibilidade física de amostra junto ao fabricante/fornecedor.");
    }
  }

  const sessIso = toLocalISO(tender.dataSessao);
  const daysToSession = sessIso ? diffLocalDays(sessIso, todayIso) : null;
  if (daysToSession !== null && daysToSession >= 0 && daysToSession <= 2) {
    opScore += 22;
    opFactors.push(`Sessão pública iminente (em ${daysToSession} dia(s)): janela reduzida para cotações.`);
    opRecs.push("Priorizar checklist documental e validação final de lances ainda hoje.");
  }

  const itemsMissingBrand = (tender.itens || []).filter((it) => !it.marcaModelo?.trim()).length;
  if (itemsMissingBrand > 0) {
    opScore += Math.min(20, itemsMissingBrand * 6);
    opFactors.push(`${itemsMissingBrand} item(ns) sem Marca/Modelo definido na ficha técnica.`);
    opRecs.push("Definir marca e modelo compatíveis antes de gerar a proposta comercial.");
  }

  // Check if any item matches inventory
  const hasStockCover = (tender.itens || []).some((it) =>
    inventory.some((inv) =>
      inv.nome.toLowerCase().includes(it.descricao.toLowerCase().slice(0, 12)) &&
      inv.quantidadeAtual >= it.qtd
    )
  );
  if (!hasStockCover && (tender.itens || []).length > 0 && !tender.empenho?.prazoEntregaDias) {
    opScore += 10;
    opFactors.push("Entrega depende de aquisição com fornecedor; confirmar prazo de entrega do edital.");
    opRecs.push("Validar lead-time dos fornecedores frente ao prazo de entrega exigido.");
  }

  if (opFactors.length === 0) {
    opFactors.push("Capacidade operacional, marcas e prazos alinhados ao fluxo do certame.");
  }

  const normalizeScore = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

  const pilares: RiskPillarAssessment[] = [
    {
      pilar: "Jurídico",
      score: normalizeScore(jurScore),
      nivel: scoreToLevel(jurScore),
      fatoresDetectados: jurFactors,
      recomendacoesPreventivas: jurRecs.length > 0 ? jurRecs : ["Manter acompanhamento de eventuais retificações no portal."],
      exigeConferenciaHumana: jurScore >= 45 || uncertainFields.length > 0,
    },
    {
      pilar: "Financeiro",
      score: normalizeScore(finScore),
      nivel: scoreToLevel(finScore),
      fatoresDetectados: finFactors,
      recomendacoesPreventivas: finRecs.length > 0 ? finRecs : ["Preservar piso mínimo aprovado durante a fase de lances."],
      exigeConferenciaHumana: finScore >= 45,
    },
    {
      pilar: "Operacional",
      score: normalizeScore(opScore),
      nivel: scoreToLevel(opScore),
      fatoresDetectados: opFactors,
      recomendacoesPreventivas: opRecs.length > 0 ? opRecs : ["Confirmar estoque e SLA logístico após homologação."],
      exigeConferenciaHumana: opScore >= 45,
    },
    {
      pilar: "Documental",
      score: normalizeScore(docScore),
      nivel: scoreToLevel(docScore),
      fatoresDetectados: docFactors,
      recomendacoesPreventivas: docRecs.length > 0 ? docRecs : ["Validar dossier completo no portal oficial."],
      exigeConferenciaHumana: docScore >= 45,
    },
  ];

  const scoreGlobal = Math.round(
    pilares.reduce((acc, p) => acc + p.score, 0) / pilares.length
  );
  const maxPillarScore = Math.max(...pilares.map((p) => p.score));
  const nivelGeral = scoreToLevel(Math.max(scoreGlobal, Math.round(maxPillarScore * 0.85)));

  const criticalPilars = pilares
    .filter((p) => p.nivel === "Crítico" || p.nivel === "Alto")
    .map((p) => `${p.pilar} (${p.nivel})`);

  const resumoExecutivo =
    criticalPilars.length > 0
      ? `Risco geral ${nivelGeral} (${scoreGlobal}/100) para ${tender.numeroPregao}. Atenção prioritária em: ${criticalPilars.join(", ")}.`
      : `Risco geral ${nivelGeral} (${scoreGlobal}/100) para ${tender.numeroPregao}. Requisitos dentro da tolerância operacional configurada.`;

  return {
    id: `risk-${tender.id}`,
    licitacaoId: tender.id,
    numeroPregao: tender.numeroPregao,
    orgao: tender.orgao,
    scoreGlobal,
    nivelGeral,
    pilares,
    resumoExecutivo,
    calculadoEm: new Date().toISOString(),
    atualizadoPor: actorName,
  };
}
