import { diffLocalDays, parseLocalDate, todayLocalISO, toLocalISO } from "./dates";
import type {
  BidEstimatorQualitativeChance,
  BidEstimatorResult,
  BidEstimatorSamplePoint,
  BidEstimatorTrend,
  CaronaLimitRule,
  ExpiringContractAlertWindow,
  ExpiringThirdPartyContract,
  GazetteSearchMatch,
  RadarOpportunity,
} from "../types";

function stripHtmlTags(raw: string): string {
  return String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTextKey(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ============================================================================
// FEATURE 6 — DIÁRIOS OFICIAIS (DEDUP + CONECTOR PLUGÁVEL DOU XML)
// ============================================================================

export function buildGazetteDedupKey(params: {
  fonte: string;
  codigoIbge?: string;
  uf?: string;
  dataPublicacao: string;
  edicao?: string;
  urlOficial?: string;
  trecho?: string;
}): string {
  const fonte = String(params.fonte || "querido_diario").toLowerCase().trim();
  const territorio = String(params.codigoIbge || params.uf || "br")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const data = String(params.dataPublicacao || "").slice(0, 10);
  const ed = String(params.edicao || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 24);
  const urlSlug = String(params.urlOficial || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .slice(0, 120);
  const trechoSlug = normalizeTextKey(String(params.trecho || "")).slice(0, 80);

  if (urlSlug) {
    return `${fonte}:${territorio}:${data}:${ed || "0"}:${urlSlug}`;
  }
  return `${fonte}:${territorio}:${data}:${ed || "0"}:${trechoSlug}`;
}

export function deduplicateGazetteMatches(
  items: GazetteSearchMatch[]
): GazetteSearchMatch[] {
  const seen = new Map<string, GazetteSearchMatch>();
  for (const item of items) {
    const key =
      item.dedupKey ||
      buildGazetteDedupKey({
        fonte: item.fonte,
        codigoIbge: item.codigoIbge,
        uf: item.uf,
        dataPublicacao: item.dataPublicacao,
        edicao: item.edicao,
        urlOficial: item.urlOficial,
        trecho: item.trecho,
      });
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, { ...item, dedupKey: key });
    } else if (existing.lido && !item.lido) {
      seen.set(key, existing);
    } else if (!existing.lido && item.lido) {
      seen.set(key, { ...existing, lido: true, lidoEm: item.lidoEm, lidoPor: item.lidoPor });
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    b.dataPublicacao.localeCompare(a.dataPublicacao)
  );
}

function extractXmlTagText(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
    const match = regex.exec(block);
    if (match && match[1]) {
      const cleaned = match[1]
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .trim();
      const plain = stripHtmlTags(cleaned);
      if (plain) return plain;
    }
  }
  return "";
}

/**
 * Analisa XML oficial de dados abertos da Imprensa Nacional / DOU (<article>, <materia> ou <item>)
 * sem uso de eval ou parser HTML inseguro. Respeita termos de dados abertos (sem scraping).
 */
export function parseDouOpenDataXml(
  xmlText: string,
  keywords: string[],
  ufFilter?: string
): GazetteSearchMatch[] {
  const raw = String(xmlText || "").trim();
  if (!raw || raw.length > 5_000_000) return [];

  const blocks =
    raw.match(/<(?:article|materia|item)\b[^>]*>[\s\S]*?<\/(?:article|materia|item)>/gi) ||
    [];

  const normalizedTerms = keywords
    .map((k) => normalizeTextKey(k))
    .filter((k) => k.length >= 2);

  const normalizedUf = String(ufFilter || "")
    .trim()
    .toUpperCase();

  const matches: GazetteSearchMatch[] = [];
  const today = todayLocalISO();

  for (let i = 0; i < blocks.length && matches.length < 50; i += 1) {
    const block = blocks[i];
    const titulo =
      extractXmlTagText(block, ["Identifica", "identifica", "title", "titulo"]) ||
      "Publicação Oficial DOU";
    const corpo = extractXmlTagText(block, [
      "Texto",
      "texto",
      "description",
      "Ementa",
      "ementa",
    ]);
    const orgao = extractXmlTagText(block, ["Orgao", "orgao", "artCategory"]);
    const rawDate =
      extractXmlTagText(block, ["pubDate", "dataPublicacao", "Data"]) ||
      /pubDate="([^"]+)"/i.exec(block)?.[1] ||
      "";
    const pubIso = toLocalISO(rawDate) || today;
    const edicao =
      extractXmlTagText(block, ["editionNumber", "edicao"]) ||
      /editionNumber="([^"]+)"/i.exec(block)?.[1] ||
      "";
    const url =
      extractXmlTagText(block, ["link", "url", "pdfPage"]) ||
      /pdfPage="([^"]+)"/i.exec(block)?.[1] ||
      "https://www.in.gov.br/leiturajornal";

    const haystack = normalizeTextKey(`${titulo} ${orgao} ${corpo}`);
    const matchedTerm =
      normalizedTerms.length === 0
        ? ""
        : normalizedTerms.find((term) => haystack.includes(term));

    if (normalizedTerms.length > 0 && !matchedTerm) {
      continue;
    }

    if (normalizedUf && normalizedUf !== "TODOS") {
      const ufCheck = ` ${normalizedUf.toLowerCase()} `;
      const rawHay = ` ${titulo} ${orgao} ${corpo} `.toLowerCase();
      if (!rawHay.includes(ufCheck) && !rawHay.includes(`/${normalizedUf.toLowerCase()}`)) {
        continue;
      }
    }

    const snippet = (corpo || titulo).slice(0, 380);
    const dedupKey = buildGazetteDedupKey({
      fonte: "dou_plugavel",
      uf: "BR",
      dataPublicacao: pubIso,
      edicao,
      urlOficial: url,
      trecho: snippet,
    });

    matches.push({
      id: `dou-${dedupKey.slice(0, 48)}-${i}`,
      fonte: "dou_plugavel",
      fonteNome: "Imprensa Nacional / DOU (XML Dados Abertos)",
      dedupKey,
      termoBusca: matchedTerm || keywords.join(", "),
      titulo: `${titulo}${orgao ? ` — ${orgao}` : ""}`.slice(0, 180),
      trecho: snippet,
      municipio: "União (DOU)",
      uf: "BR",
      dataPublicacao: pubIso,
      edicao: edicao || undefined,
      urlOficial: /^https?:\/\//i.test(url) ? url : "https://www.in.gov.br/leiturajornal",
      lido: false,
      criadoEm: new Date().toISOString(),
    });
  }

  return deduplicateGazetteMatches(matches);
}

// ============================================================================
// FEATURE 7 — ESTIMADOR DE LANCE VENCEDOR (MEDIANA, P25–P75, TENDÊNCIA)
// ============================================================================

export function computePercentile(sortedAsc: number[], percentile: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const clamped = Math.max(0, Math.min(100, percentile));
  const pos = (clamped / 100) * (sortedAsc.length - 1);
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sortedAsc[lower];
  const weight = pos - lower;
  return sortedAsc[lower] * (1 - weight) + sortedAsc[upper] * weight;
}

export function computeBidEstimatorStats(params: {
  cacheKey?: string;
  itemDescricao: string;
  orgao?: string;
  uf?: string;
  samples: BidEstimatorSamplePoint[];
  floorUnitPrice?: number;
  referenceUnitPrice?: number;
  targetBid?: number;
  cached?: boolean;
}): BidEstimatorResult {
  const validSamples = (params.samples || []).filter(
    (s) => Number.isFinite(s.precoUnitario) && s.precoUnitario > 0
  );
  const sampleSize = validSamples.length;
  const smallSampleWarning = sampleSize < 5;

  const sortedPrices = validSamples
    .map((s) => Number(s.precoUnitario))
    .sort((a, b) => a - b);

  const min = sampleSize > 0 ? sortedPrices[0] : 0;
  const max = sampleSize > 0 ? sortedPrices[sampleSize - 1] : 0;
  const p25 = Number(computePercentile(sortedPrices, 25).toFixed(2));
  const median = Number(computePercentile(sortedPrices, 50).toFixed(2));
  const p75 = Number(computePercentile(sortedPrices, 75).toFixed(2));

  // Tendência comparando metade mais antiga vs metade mais recente das amostras ordenadas por data
  let trend: BidEstimatorTrend = "insuficiente";
  let trendLabel = "Amostra insuficiente para tendência";
  if (sampleSize >= 4) {
    const dated = [...validSamples].sort((a, b) =>
      String(a.dataReferencia || "").localeCompare(String(b.dataReferencia || ""))
    );
    const mid = Math.floor(dated.length / 2);
    const olderAvg =
      dated.slice(0, mid).reduce((acc, s) => acc + s.precoUnitario, 0) / Math.max(1, mid);
    const newerSlice = dated.slice(mid);
    const newerAvg =
      newerSlice.reduce((acc, s) => acc + s.precoUnitario, 0) / Math.max(1, newerSlice.length);

    if (olderAvg > 0) {
      const deltaPerc = ((newerAvg - olderAvg) / olderAvg) * 100;
      if (deltaPerc <= -3) {
        trend = "queda";
        trendLabel = `Tendência de queda (${deltaPerc.toFixed(1)}% nas amostras recentes)`;
      } else if (deltaPerc >= 3) {
        trend = "alta";
        trendLabel = `Tendência de alta (+${deltaPerc.toFixed(1)}% nas amostras recentes)`;
      } else {
        trend = "estavel";
        trendLabel = `Preços estáveis (${deltaPerc >= 0 ? "+" : ""}${deltaPerc.toFixed(1)}%)`;
      }
    }
  }

  const refCap =
    params.referenceUnitPrice && params.referenceUnitPrice > 0
      ? Number(params.referenceUnitPrice)
      : null;
  const floorCap =
    params.floorUnitPrice && params.floorUnitPrice > 0 ? Number(params.floorUnitPrice) : null;

  let rawSuggested = 0;
  if (sampleSize > 0) {
    rawSuggested = trend === "queda" ? p25 * 0.65 + median * 0.35 : (p25 + median) / 2;
  } else if (refCap) {
    rawSuggested = refCap * 0.9;
  } else if (floorCap) {
    rawSuggested = floorCap * 1.12;
  }

  if (floorCap && rawSuggested > 0 && rawSuggested < floorCap) {
    rawSuggested = floorCap;
  }
  if (refCap && rawSuggested > refCap) {
    rawSuggested = refCap;
  }
  const suggestedBid = Number(Math.max(0, rawSuggested).toFixed(2));
  const suggestedRangeMin = Number(
    Math.max(floorCap || 0, sampleSize > 0 ? p25 : suggestedBid * 0.92).toFixed(2)
  );
  const suggestedRangeMax = Number(
    Math.min(refCap || Number.POSITIVE_INFINITY, sampleSize > 0 ? p75 : suggestedBid * 1.05).toFixed(2)
  );

  const evaluatedBid =
    params.targetBid && params.targetBid > 0 ? Number(params.targetBid) : suggestedBid;

  let qualitativeChance: BidEstimatorQualitativeChance = "Média";
  let qualitativeExplanation = "";

  if (sampleSize === 0) {
    qualitativeChance = "Baixa";
    qualitativeExplanation =
      "Sem histórico suficiente em preços observados ou PNCP; referência calculada apenas pelos parâmetros do edital/custo.";
  } else if (floorCap && evaluatedBid < floorCap - 0.01) {
    qualitativeChance = "Baixa";
    qualitativeExplanation =
      "O valor avaliado está abaixo do piso mínimo de viabilidade financeira da empresa (risco de prejuízo/inexequibilidade).";
  } else if (evaluatedBid <= p25) {
    qualitativeChance = smallSampleWarning ? "Média" : "Alta";
    qualitativeExplanation = smallSampleWarning
      ? "Valor dentro do quartil mais competitivo (<= P25), porém limitado pela amostra reduzida (< 5 registros)."
      : "Valor posicionado até o 1º quartil (P25) das contratações semelhantes consultadas.";
  } else if (evaluatedBid <= median) {
    qualitativeChance = "Média";
    qualitativeExplanation =
      "Valor competitivo próximo à mediana histórica observada; margem para negociação na sala de disputa.";
  } else if (evaluatedBid <= p75) {
    qualitativeChance = "Baixa";
    qualitativeExplanation =
      "Valor acima da mediana histórica (entre mediana e P75), exigindo possível redução na fase de lances.";
  } else {
    qualitativeChance = "Baixa";
    qualitativeExplanation =
      "Valor superior ao P75 histórico observado para o item/região.";
  }

  const bancoPrecosCount = validSamples.filter((s) => s.fonte === "precos_observados").length;
  const pncpHomologadoCount = validSamples.length - bancoPrecosCount;

  return {
    cacheKey: params.cacheKey || `${normalizeTextKey(params.itemDescricao)}:${params.uf || "BR"}`,
    itemDescricao: params.itemDescricao,
    orgao: params.orgao,
    uf: params.uf,
    sampleSize,
    smallSampleWarning,
    smallSampleMessage: smallSampleWarning
      ? `Atenção: amostra pequena (${sampleSize} registro(s), abaixo de 5). Use o intervalo apenas como referência auxiliar.`
      : undefined,
    median,
    p25,
    p75,
    min,
    max,
    trend,
    trendLabel,
    suggestedBid,
    suggestedRangeMin,
    suggestedRangeMax: Number.isFinite(suggestedRangeMax) ? suggestedRangeMax : suggestedBid,
    qualitativeChance,
    qualitativeExplanation,
    disclaimer:
      "Estimativa qualitativa baseada exclusivamente no histórico de Preços Observados e contratações PNCP; não constitui garantia ou probabilidade matemática exata de vitória.",
    consultedAt: new Date().toISOString(),
    cached: Boolean(params.cached),
    sourceBreakdown: {
      bancoPrecos: bancoPrecosCount,
      pncpHomologado: pncpHomologadoCount,
    },
    samples: validSamples.slice(0, 40),
  };
}

// ============================================================================
// FEATURE 8 — RADAR DE CONTRATOS DE TERCEIROS VENCENDO (D-180 / D-120 / D-90)
// ============================================================================

export function classifyExpiringContractWindow(
  dataVigenciaFim: string,
  refTodayIso = todayLocalISO()
): { diasRestantes: number | null; alertWindow: ExpiringContractAlertWindow } {
  const parsed = parseLocalDate(dataVigenciaFim);
  if (!parsed) {
    return { diasRestantes: null, alertWindow: "VIGENTE" };
  }
  const dias = diffLocalDays(parsed, refTodayIso);
  if (dias === null) return { diasRestantes: null, alertWindow: "VIGENTE" };
  if (dias < 0) return { diasRestantes: dias, alertWindow: "VENCIDO" };
  if (dias <= 90) return { diasRestantes: dias, alertWindow: "D-90" };
  if (dias <= 120) return { diasRestantes: dias, alertWindow: "D-120" };
  if (dias <= 180) return { diasRestantes: dias, alertWindow: "D-180" };
  return { diasRestantes: dias, alertWindow: "VIGENTE" };
}

export function convertExpiringContractToRadarOpportunity(
  contract: ExpiringThirdPartyContract
): RadarOpportunity {
  const anoMatch = /(\d{4})/.exec(contract.dataAssinatura || contract.numeroContrato || "");
  const anoCompra = anoMatch ? Number(anoMatch[1]) : Number(todayLocalISO().slice(0, 4));
  return {
    id: `exp-ctr-${contract.id}`,
    numeroControlePNCP: contract.numeroControlePNCP || contract.numeroContrato,
    cnpjOrgao: contract.cnpjOrgao || "",
    anoCompra,
    sequencialCompra: 1,
    orgao: contract.orgao,
    uf: contract.uf || "BR",
    municipio: contract.municipio || "",
    unidadeCodigo: contract.uasg || undefined,
    objeto: `[Renovação / Contrato Atual: ${contract.fornecedorNome}] ${contract.objeto}`,
    valorEstimado: Number(contract.valorGlobal) || 0,
    dataPublicacaoPncp: contract.dataAssinatura || todayLocalISO(),
    dataEncerramento: contract.dataVigenciaFim || todayLocalISO(),
    modalidade: `Contrato Vencendo (${contract.alertWindow})`,
    portal: "PNCP (Contrato de Terceiro)",
    linkPncp: contract.linkPncp || "https://pncp.gov.br/app/contratos",
    categoria: "Renovação Contratual / Prospecção",
    itensSugeridos: [],
  };
}

// ============================================================================
// FEATURE 10 — LIMITES CONFIGURÁVEIS DE ADESÃO À ATA (CARONA)
// ============================================================================

export const CARONA_LEGAL_WARNING =
  "Atenção: os percentuais e prazos exibidos são parâmetros internos configuráveis. Sempre validar com o jurídico do órgão aderente e da empresa antes de formalizar qualquer pedido de adesão (carona).";

export const DEFAULT_CARONA_LIMIT_RULES: CaronaLimitRule[] = [
  {
    id: "carona-federal-14133",
    esfera: "Federal",
    nomeRegra: "Regra Geral Federal (referência Art. 86 Lei 14.133/2021 — validar com o jurídico)",
    limiteIndividualPerc: 50,
    limiteGlobalPerc: 200,
    prazoMinimoVigenciaDias: 30,
    exigeJustificativaVantajosidade: true,
    observacao:
      "Adesão individual limitada a 50% por órgão não participante e teto global de 200% dos quantitativos registrados, condicionado à anuência e justificativa.",
  },
  {
    id: "carona-estadual-padrao",
    esfera: "Estadual",
    nomeRegra: "Parâmetro Estadual Editável (validar decreto estadual com o jurídico)",
    limiteIndividualPerc: 50,
    limiteGlobalPerc: 200,
    prazoMinimoVigenciaDias: 45,
    exigeJustificativaVantajosidade: true,
    observacao:
      "Alguns Estados possuem decretos próprios que vedam ou reduzem limites de adesão; conferir norma estadual.",
  },
  {
    id: "carona-municipal-padrao",
    esfera: "Municipal",
    nomeRegra: "Parâmetro Municipal Editável (validar regulamento municipal com o jurídico)",
    limiteIndividualPerc: 50,
    limiteGlobalPerc: 200,
    prazoMinimoVigenciaDias: 30,
    exigeJustificativaVantajosidade: true,
    observacao:
      "Municípios menores ou consórcios podem exigir autorização específica em regulamento local.",
  },
];

export interface CaronaQuotaEvaluation {
  limiteIndividualPermitido: number;
  limiteGlobalReferencia: number;
  saldoEfetivoDisponivel: number;
  dentroDoLimiteIndividual: boolean;
  dentroDoSaldoDisponivel: boolean;
  vigenciaOk: boolean;
  diasVigenciaRestantes: number | null;
  avisoJuridico: string;
}

export function evaluateCaronaQuota(params: {
  quantidadeRegistrada: number;
  saldoDisponivel?: number | null;
  quantidadeSolicitada: number;
  rule: CaronaLimitRule;
  vigenciaFim?: string;
  refTodayIso?: string;
}): CaronaQuotaEvaluation {
  const qtdReg = Math.max(0, Number(params.quantidadeRegistrada) || 0);
  const qtdSol = Math.max(0, Number(params.quantidadeSolicitada) || 0);
  const indPerc = Math.max(0, Number(params.rule.limiteIndividualPerc) || 0);
  const globPerc = Math.max(0, Number(params.rule.limiteGlobalPerc) || 0);

  const limiteIndividualPermitido = Number(((qtdReg * indPerc) / 100).toFixed(2));
  const limiteGlobalReferencia = Number(((qtdReg * globPerc) / 100).toFixed(2));
  const hasSaldo =
    params.saldoDisponivel !== null &&
    params.saldoDisponivel !== undefined &&
    Number.isFinite(Number(params.saldoDisponivel));
  const saldoDisponivel = hasSaldo ? Math.max(0, Number(params.saldoDisponivel)) : limiteIndividualPermitido;
  const saldoEfetivoDisponivel = Number(
    Math.min(limiteIndividualPermitido, saldoDisponivel).toFixed(2)
  );

  const dentroDoLimiteIndividual =
    limiteIndividualPermitido <= 0 ? false : qtdSol <= limiteIndividualPermitido + 0.0001;
  const dentroDoSaldoDisponivel =
    saldoEfetivoDisponivel <= 0 ? false : qtdSol <= saldoEfetivoDisponivel + 0.0001;

  const parsedEnd = params.vigenciaFim ? parseLocalDate(params.vigenciaFim) : null;
  const diasVigenciaRestantes = parsedEnd
    ? diffLocalDays(parsedEnd, params.refTodayIso || todayLocalISO())
    : null;
  const vigenciaOk =
    diasVigenciaRestantes === null
      ? true
      : diasVigenciaRestantes >= Math.max(0, Number(params.rule.prazoMinimoVigenciaDias) || 0);

  return {
    limiteIndividualPermitido,
    limiteGlobalReferencia,
    saldoEfetivoDisponivel,
    dentroDoLimiteIndividual,
    dentroDoSaldoDisponivel,
    vigenciaOk,
    diasVigenciaRestantes,
    avisoJuridico: CARONA_LEGAL_WARNING,
  };
}
