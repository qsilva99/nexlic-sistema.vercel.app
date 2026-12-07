import type {
  CompanyProfile,
  CompanyTaxConfig,
  GlobalParams,
  ItemTaxBreakdown,
  ItemTaxSimulationParams,
  SimplesAnexo,
  SimplesFaixa,
  TaxRateConfigTable,
  TaxRegimeType,
} from "../types";

export const CONTADOR_VALIDATION_NOTICE =
  "As alíquotas abaixo são parâmetros iniciais editáveis para simulação gerencial. Valide todas as alíquotas (Simples/Presumido/Real, ICMS interno/interestadual, DIFAL, MVA-ST, PIS/COFINS e ISS) com o contador da empresa antes de protocolar propostas.";

export const BRAZIL_UF_LIST = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA",
  "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN",
  "RO", "RR", "RS", "SC", "SE", "SP", "TO",
] as const;

const SUL_SUDESTE_EXCETO_ES = new Set(["PR", "RS", "SC", "MG", "RJ", "SP"]);

export function createDefaultTaxRateTable(): TaxRateConfigTable {
  return {
    simplesNacional: {
      "Anexo I": { 1: 4.0, 2: 7.3, 3: 9.5, 4: 10.7, 5: 14.3, 6: 19.0 },
      "Anexo II": { 1: 4.5, 2: 7.8, 3: 10.0, 4: 11.2, 5: 14.7, 6: 30.0 },
      "Anexo III": { 1: 6.0, 2: 11.2, 3: 13.5, 4: 16.0, 5: 21.0, 6: 33.0 },
      "Anexo IV": { 1: 4.5, 2: 9.0, 3: 10.2, 4: 14.0, 5: 22.0, 6: 33.0 },
      "Anexo V": { 1: 15.5, 2: 18.0, 3: 19.5, 4: 20.5, 5: 23.0, 6: 30.5 },
    },
    lucroPresumido: {
      pisPerc: 0.65,
      cofinsPerc: 3.0,
      irpjEfetivoPerc: 1.2,
      csllEfetivoPerc: 1.08,
    },
    lucroReal: {
      pisPerc: 1.65,
      cofinsPerc: 7.6,
      creditoPisCofinsComprasPerc: 9.25,
      irpjCsllEfetivoPerc: 3.4,
    },
    icmsInternoPorUf: {
      AC: 19, AL: 19, AM: 20, AP: 18, BA: 20.5, CE: 20, DF: 20, ES: 17,
      GO: 19, MA: 22, MG: 18, MS: 17, MT: 17, PA: 19, PB: 20, PE: 20.5,
      PI: 21, PR: 19.5, RJ: 20, RN: 18, RO: 19.5, RR: 20, RS: 17, SC: 17,
      SE: 19, SP: 18, TO: 20,
    },
    icmsInterestadualPadraoSulSudesteNorteNordeste: 7,
    icmsInterestadualPadraoGeral: 12,
    mvaPadraoIcmsStPerc: 40,
    issPadraoPerc: 5,
    comissaoPadraoPerc: 0,
    notaValidacaoContador: CONTADOR_VALIDATION_NOTICE,
  };
}

export function normalizeTaxRegimeLabel(raw?: string): TaxRegimeType {
  const txt = (raw || "").toLowerCase();
  if (txt.includes("presumido")) return "Lucro Presumido";
  if (txt.includes("real")) return "Lucro Real";
  return "Simples Nacional";
}

export function inferUfFromText(text?: string, fallbackUf = "BA"): string {
  const upper = (text || "").toUpperCase();
  // Match " - UF", "/UF", "(UF)", or trailing UF token
  const patterns = [
    /(?:[-/,(\s])(AC|AL|AM|AP|BA|CE|DF|ES|GO|MA|MG|MS|MT|PA|PB|PE|PI|PR|RJ|RN|RO|RR|RS|SC|SE|SP|TO)(?:[)\s.,;]|$)/g,
  ];
  for (const rx of patterns) {
    let lastMatch: string | null = null;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(upper)) !== null) {
      lastMatch = m[1];
    }
    if (lastMatch) return lastMatch;
  }
  const cleanFallback = (fallbackUf || "BA").trim().toUpperCase();
  return (BRAZIL_UF_LIST as readonly string[]).includes(cleanFallback) ? cleanFallback : "BA";
}

export function createDefaultCompanyTaxConfig(
  ufOrigem = "BA",
  regime: TaxRegimeType = "Simples Nacional"
): CompanyTaxConfig {
  const cleanUf = (ufOrigem || "BA").trim().toUpperCase();
  return {
    regime,
    simplesAnexo: "Anexo I",
    simplesFaixa: 1,
    ufOrigem: (BRAZIL_UF_LIST as readonly string[]).includes(cleanUf) ? cleanUf : "BA",
    tabelaAliquotas: createDefaultTaxRateTable(),
  };
}

export function resolveEffectiveTaxConfig(
  company?: Partial<CompanyProfile> | null,
  globalParams?: Partial<GlobalParams> | null
): CompanyTaxConfig {
  const baseUf =
    globalParams?.taxConfig?.ufOrigem ||
    company?.taxConfig?.ufOrigem ||
    company?.ufOrigem ||
    inferUfFromText(company?.endereco, "BA");

  const stored = globalParams?.taxConfig || company?.taxConfig;
  const defaults = createDefaultCompanyTaxConfig(
    baseUf,
    normalizeTaxRegimeLabel(
      stored?.regime || globalParams?.regimeTributario || company?.regimeTributario
    )
  );

  if (!stored) return defaults;

  const defaultTable = createDefaultTaxRateTable();
  const mergedAnexos: TaxRateConfigTable["simplesNacional"] = {
    "Anexo I": { ...defaultTable.simplesNacional["Anexo I"], ...stored.tabelaAliquotas?.simplesNacional?.["Anexo I"] },
    "Anexo II": { ...defaultTable.simplesNacional["Anexo II"], ...stored.tabelaAliquotas?.simplesNacional?.["Anexo II"] },
    "Anexo III": { ...defaultTable.simplesNacional["Anexo III"], ...stored.tabelaAliquotas?.simplesNacional?.["Anexo III"] },
    "Anexo IV": { ...defaultTable.simplesNacional["Anexo IV"], ...stored.tabelaAliquotas?.simplesNacional?.["Anexo IV"] },
    "Anexo V": { ...defaultTable.simplesNacional["Anexo V"], ...stored.tabelaAliquotas?.simplesNacional?.["Anexo V"] },
  };

  return {
    regime: stored.regime || defaults.regime,
    simplesAnexo: (stored.simplesAnexo || "Anexo I") as SimplesAnexo,
    simplesFaixa: Math.min(6, Math.max(1, Number(stored.simplesFaixa) || 1)) as SimplesFaixa,
    ufOrigem: (stored.ufOrigem || baseUf || "BA").toUpperCase(),
    tabelaAliquotas: {
      ...defaultTable,
      ...stored.tabelaAliquotas,
      simplesNacional: mergedAnexos,
      lucroPresumido: {
        ...defaultTable.lucroPresumido,
        ...stored.tabelaAliquotas?.lucroPresumido,
      },
      lucroReal: {
        ...defaultTable.lucroReal,
        ...stored.tabelaAliquotas?.lucroReal,
      },
      icmsInternoPorUf: {
        ...defaultTable.icmsInternoPorUf,
        ...stored.tabelaAliquotas?.icmsInternoPorUf,
      },
      notaValidacaoContador:
        stored.tabelaAliquotas?.notaValidacaoContador || CONTADOR_VALIDATION_NOTICE,
    },
    atualizadoEm: stored.atualizadoEm,
  };
}

export function resolveInterstateIcmsRate(
  ufOrigem: string,
  ufDestino: string,
  table: TaxRateConfigTable
): number {
  const orig = ufOrigem.trim().toUpperCase();
  const dest = ufDestino.trim().toUpperCase();
  if (orig === dest) {
    return Number(table.icmsInternoPorUf[dest] ?? 18);
  }
  if (SUL_SUDESTE_EXCETO_ES.has(orig) && !SUL_SUDESTE_EXCETO_ES.has(dest)) {
    return Number(table.icmsInterestadualPadraoSulSudesteNorteNordeste ?? 7);
  }
  return Number(table.icmsInterestadualPadraoGeral ?? 12);
}

export function calculateTaxBreakdownAndNetMargin(
  params: ItemTaxSimulationParams
): ItemTaxBreakdown {
  const cfg = params.taxConfig;
  const table = cfg.tabelaAliquotas;
  const ufOrigem = (cfg.ufOrigem || "BA").trim().toUpperCase();
  const ufDestino = (params.ufDestino || ufOrigem).trim().toUpperCase();
  const tipoOperacao = params.tipoOperacao || "mercadoria";
  const operacaoInterestadual = ufOrigem !== ufDestino;

  const qtd = Math.max(1, Number(params.qtd) || 1);
  const custoUnitario = Math.max(0, Number(params.custoUnitario) || 0);
  const freteUnitario = Math.max(0, Number(params.freteUnitario) || 0);
  const seguroUnitario = Math.max(0, Number(params.seguroUnitario) || 0);
  const custoEntregaAdicional = Math.max(0, Number(params.custoEntregaAdicional) || 0);
  const freteESeguroUnitario = freteUnitario + seguroUnitario + custoEntregaAdicional;

  const portalFeeConfig = params.portalFeeConfig;
  const portalPerc =
    portalFeeConfig?.tipo === "percentual" ? Math.max(0, Number(portalFeeConfig.valor) || 0) : 0;
  const portalFixoUnit =
    portalFeeConfig?.tipo === "fixo"
      ? Math.max(0, Number(portalFeeConfig.valor) || 0) /
        Math.max(1, Number(params.totalItemsCount) || 1) /
        qtd
      : 0;

  const comissaoPerc = Math.max(
    0,
    Number(params.comissaoPerc ?? table.comissaoPadraoPerc ?? 0) || 0
  );
  const despesaOperacionalPerc = Math.max(0, Number(params.despesaOperacionalPerc) || 0);
  const margemAlvoPerc = Math.max(0, Number(params.margemLiquidaAlvoPerc) || 0);

  const icmsInternoDestino =
    params.icmsInternoDestinoOverride !== undefined
      ? Math.max(0, Number(params.icmsInternoDestinoOverride) || 0)
      : Number(table.icmsInternoPorUf[ufDestino] ?? 18);

  const icmsInternoOrigem = Number(table.icmsInternoPorUf[ufOrigem] ?? 18);
  const icmsInterestadual = resolveInterstateIcmsRate(ufOrigem, ufDestino, table);

  let aliquotaSimplesOuFederalPerc = 0;
  let icmsProprioPerc = 0;
  let difalPerc = 0;
  let icmsStPerc = 0;
  let pisCofinsPerc = 0;
  let issPerc = 0;
  let irpjCsllPerc = 0;
  let creditoPisCofinsUnit = 0;

  if (params.impostoFixoOverridePerc !== undefined && params.impostoFixoOverridePerc >= 0) {
    aliquotaSimplesOuFederalPerc = Number(params.impostoFixoOverridePerc);
    if (tipoOperacao === "mercadoria" && operacaoInterestadual) {
      difalPerc = Math.max(0, icmsInternoDestino - icmsInterestadual);
    }
  } else if (cfg.regime === "Simples Nacional") {
    const faixaMap = table.simplesNacional[cfg.simplesAnexo] || table.simplesNacional["Anexo I"];
    aliquotaSimplesOuFederalPerc = Number(faixaMap[cfg.simplesFaixa] ?? 4.0);

    // Operação interestadual com mercadoria para órgão público (não contribuinte) gera DIFAL
    if (tipoOperacao === "mercadoria" && operacaoInterestadual) {
      difalPerc = Math.max(0, icmsInternoDestino - icmsInterestadual);
    }
    if (tipoOperacao === "mercadoria" && params.possuiIcmsSt) {
      const mva = Math.max(0, Number(params.mvaStPerc ?? table.mvaPadraoIcmsStPerc) || 0);
      const stBaseFactor = 1 + mva / 100;
      const aliquotaBase = operacaoInterestadual ? icmsInterestadual : icmsInternoOrigem;
      icmsStPerc = Math.max(0, icmsInternoDestino * stBaseFactor - aliquotaBase);
    }
  } else if (cfg.regime === "Lucro Presumido") {
    pisCofinsPerc =
      Number(table.lucroPresumido.pisPerc || 0) + Number(table.lucroPresumido.cofinsPerc || 0);
    irpjCsllPerc =
      Number(table.lucroPresumido.irpjEfetivoPerc || 0) +
      Number(table.lucroPresumido.csllEfetivoPerc || 0);

    if (tipoOperacao === "servico") {
      issPerc = Math.max(0, Number(params.issPercOverride ?? table.issPadraoPerc) || 0);
    } else {
      if (operacaoInterestadual) {
        icmsProprioPerc = icmsInterestadual;
        difalPerc = Math.max(0, icmsInternoDestino - icmsInterestadual);
      } else {
        icmsProprioPerc = icmsInternoOrigem;
      }
      if (params.possuiIcmsSt) {
        const mva = Math.max(0, Number(params.mvaStPerc ?? table.mvaPadraoIcmsStPerc) || 0);
        const stBaseFactor = 1 + mva / 100;
        icmsStPerc = Math.max(0, icmsInternoDestino * stBaseFactor - icmsProprioPerc);
      }
    }
  } else {
    // Lucro Real
    pisCofinsPerc =
      Number(table.lucroReal.pisPerc || 0) + Number(table.lucroReal.cofinsPerc || 0);
    irpjCsllPerc = Number(table.lucroReal.irpjCsllEfetivoPerc || 0);
    creditoPisCofinsUnit =
      custoUnitario * (Math.max(0, Number(table.lucroReal.creditoPisCofinsComprasPerc) || 0) / 100);

    if (tipoOperacao === "servico") {
      issPerc = Math.max(0, Number(params.issPercOverride ?? table.issPadraoPerc) || 0);
    } else {
      if (operacaoInterestadual) {
        icmsProprioPerc = icmsInterestadual;
        difalPerc = Math.max(0, icmsInternoDestino - icmsInterestadual);
      } else {
        icmsProprioPerc = icmsInternoOrigem;
      }
      if (params.possuiIcmsSt) {
        const mva = Math.max(0, Number(params.mvaStPerc ?? table.mvaPadraoIcmsStPerc) || 0);
        const stBaseFactor = 1 + mva / 100;
        icmsStPerc = Math.max(0, icmsInternoDestino * stBaseFactor - icmsProprioPerc);
      }
    }
  }

  const cargaTributariaEfetivaPerc =
    aliquotaSimplesOuFederalPerc +
    icmsProprioPerc +
    difalPerc +
    icmsStPerc +
    pisCofinsPerc +
    issPerc +
    irpjCsllPerc;

  const custoDiretoTotalUnitario = custoUnitario + freteESeguroUnitario + portalFixoUnit;
  const custoLiquidoParaMarkup = Math.max(0, custoDiretoTotalUnitario - creditoPisCofinsUnit);

  const totalDeductionPerc =
    cargaTributariaEfetivaPerc + portalPerc + comissaoPerc + despesaOperacionalPerc;

  const breakEvenDenom = 1 - totalDeductionPerc / 100;
  const precoZeroAZeroUnitario =
    breakEvenDenom > 0.05
      ? custoLiquidoParaMarkup / breakEvenDenom
      : custoLiquidoParaMarkup * 1.4;

  const targetDenom = 1 - (totalDeductionPerc + margemAlvoPerc) / 100;
  const precoMinimoMargemAlvoUnitario =
    targetDenom > 0.05
      ? custoLiquidoParaMarkup / targetDenom
      : custoLiquidoParaMarkup * 1.65;

  const lanceAvaliadoUnitario =
    params.lanceUnitario !== undefined && params.lanceUnitario > 0
      ? Number(params.lanceUnitario)
      : precoMinimoMargemAlvoUnitario;

  const cargaBrutaUnitario = lanceAvaliadoUnitario * (cargaTributariaEfetivaPerc / 100);
  const cargaTributariaUnitario = Math.max(0, cargaBrutaUnitario - creditoPisCofinsUnit);
  const taxaPortalUnitario = lanceAvaliadoUnitario * (portalPerc / 100) + portalFixoUnit;
  const comissaoUnitario = lanceAvaliadoUnitario * (comissaoPerc / 100);
  const despesaOperacionalUnitario = lanceAvaliadoUnitario * (despesaOperacionalPerc / 100);

  const lucroLiquidoUnitario =
    lanceAvaliadoUnitario > 0
      ? lanceAvaliadoUnitario -
        (custoUnitario + freteESeguroUnitario) -
        cargaTributariaUnitario -
        taxaPortalUnitario -
        comissaoUnitario -
        despesaOperacionalUnitario
      : 0;
  const lucroLiquidoTotal = lucroLiquidoUnitario * qtd;
  const margemLiquidaRealPerc =
    lanceAvaliadoUnitario > 0 ? (lucroLiquidoUnitario / lanceAvaliadoUnitario) * 100 : 0;

  const isPrejuizo =
    lanceAvaliadoUnitario > 0 &&
    (lucroLiquidoUnitario < -0.0001 || (custoDiretoTotalUnitario > 0 && lucroLiquidoUnitario <= 0));

  const alertaTexto = isPrejuizo
    ? "Este lance gera prejuízo"
    : lanceAvaliadoUnitario > 0 && margemLiquidaRealPerc < margemAlvoPerc
      ? `Margem líquida (${margemLiquidaRealPerc.toFixed(1)}%) abaixo da meta (${margemAlvoPerc.toFixed(1)}%).`
      : null;

  return {
    regime: cfg.regime,
    ufOrigem,
    ufDestino,
    operacaoInterestadual,
    tipoOperacao,
    aliquotaSimplesOuFederalPerc,
    icmsProprioPerc,
    difalPerc,
    icmsStPerc,
    pisCofinsPerc,
    issPerc,
    irpjCsllPerc,
    cargaTributariaEfetivaPerc,
    cargaTributariaUnitario,
    taxaPortalUnitario,
    comissaoUnitario,
    despesaOperacionalUnitario,
    freteESeguroUnitario,
    custoDiretoTotalUnitario,
    precoZeroAZeroUnitario,
    precoMinimoMargemAlvoUnitario,
    lanceAvaliadoUnitario,
    lucroLiquidoUnitario,
    lucroLiquidoTotal,
    margemLiquidaRealPerc,
    isPrejuizo,
    alertaTexto,
    notaValidacaoContador: table.notaValidacaoContador || CONTADOR_VALIDATION_NOTICE,
  };
}
