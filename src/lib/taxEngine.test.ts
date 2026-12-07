import assert from "node:assert/strict";
import test from "node:test";
import {
  CONTADOR_VALIDATION_NOTICE,
  calculateTaxBreakdownAndNetMargin,
  createDefaultCompanyTaxConfig,
  inferUfFromText,
  resolveInterstateIcmsRate,
} from "./taxEngine";

test("Simples Nacional Anexo I Faixa 1 operação interna calcula preço mínimo e margem líquida exata", () => {
  const taxConfig = createDefaultCompanyTaxConfig("BA", "Simples Nacional");
  const res = calculateTaxBreakdownAndNetMargin({
    custoUnitario: 100,
    freteUnitario: 10,
    qtd: 2,
    ufDestino: "BA",
    margemLiquidaAlvoPerc: 15,
    taxConfig,
  });

  assert.equal(res.operacaoInterestadual, false);
  assert.equal(res.aliquotaSimplesOuFederalPerc, 4.0);
  assert.equal(res.difalPerc, 0);
  // 110 / (1 - (0.04 + 0.15)) = 110 / 0.81 = 135.8024...
  assert.ok(Math.abs(res.precoMinimoMargemAlvoUnitario - 110 / 0.81) < 0.01);
  assert.equal(res.isPrejuizo, false);
  assert.ok(Math.abs(res.margemLiquidaRealPerc - 15) < 0.05);
  assert.equal(res.notaValidacaoContador, CONTADOR_VALIDATION_NOTICE);
});

test("Operação interestadual SP -> BA aplica ICMS interestadual 7% + DIFAL no Lucro Presumido", () => {
  const taxConfig = createDefaultCompanyTaxConfig("SP", "Lucro Presumido");
  const interstate = resolveInterstateIcmsRate("SP", "BA", taxConfig.tabelaAliquotas);
  assert.equal(interstate, 7);

  const res = calculateTaxBreakdownAndNetMargin({
    custoUnitario: 200,
    freteUnitario: 20,
    ufDestino: "BA",
    margemLiquidaAlvoPerc: 10,
    taxConfig,
  });

  assert.equal(res.operacaoInterestadual, true);
  assert.equal(res.icmsProprioPerc, 7);
  // ICMS interno BA padrão = 20.5%, interestadual = 7% -> DIFAL = 13.5%
  assert.equal(res.difalPerc, 13.5);
  // PIS 0.65 + COFINS 3.00 = 3.65; IRPJ 1.2 + CSLL 1.08 = 2.28
  assert.ok(Math.abs(res.pisCofinsPerc - 3.65) < 0.001);
  assert.ok(Math.abs(res.irpjCsllPerc - 2.28) < 0.001);
  assert.ok(res.precoMinimoMargemAlvoUnitario > res.precoZeroAZeroUnitario);
});

test("ICMS-ST e frete aumentam piso mínimo e lance abaixo do break-even dispara alerta de prejuízo", () => {
  const taxConfig = createDefaultCompanyTaxConfig("MG", "Simples Nacional");
  const res = calculateTaxBreakdownAndNetMargin({
    custoUnitario: 100,
    freteUnitario: 25,
    ufDestino: "PE",
    possuiIcmsSt: true,
    mvaStPerc: 40,
    comissaoPerc: 2,
    margemLiquidaAlvoPerc: 12,
    lanceUnitario: 130,
    taxConfig,
  });

  assert.ok(res.icmsStPerc > 0);
  assert.equal(res.isPrejuizo, true);
  assert.equal(res.alertaTexto, "Este lance gera prejuízo");
  assert.ok(res.lucroLiquidoUnitario <= 0);
});

test("Lucro Real considera crédito de PIS/COFINS sobre custo de compra e ISS para serviços", () => {
  const taxConfig = createDefaultCompanyTaxConfig("RJ", "Lucro Real");
  // Editar alíquota na tabela configurável (nunca hardcoded sem edição)
  taxConfig.tabelaAliquotas.issPadraoPerc = 3.5;

  const res = calculateTaxBreakdownAndNetMargin({
    custoUnitario: 100,
    tipoOperacao: "servico",
    ufDestino: "RJ",
    margemLiquidaAlvoPerc: 15,
    taxConfig,
  });

  assert.equal(res.tipoOperacao, "servico");
  assert.equal(res.issPerc, 3.5);
  assert.equal(res.icmsProprioPerc, 0);
  assert.equal(res.difalPerc, 0);
  assert.ok(res.cargaTributariaUnitario < res.lanceAvaliadoUnitario * (res.cargaTributariaEfetivaPerc / 100));
});

test("inferUfFromText extrai UF do nome do órgão corretamente", () => {
  assert.equal(inferUfFromText("Prefeitura Municipal de Salvador - BA"), "BA");
  assert.equal(inferUfFromText("Secretaria de Saúde de Campinas/SP"), "SP");
  assert.equal(inferUfFromText("Hospital Universitário (MG)"), "MG");
  assert.equal(inferUfFromText("Órgão sem sigla", "PR"), "PR");
});
