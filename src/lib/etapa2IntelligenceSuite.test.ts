import assert from "node:assert/strict";
import test from "node:test";
import { INITIAL_COMPANY } from "../data/seed";
import { exportAdhesionCaronaAsDocxBlob } from "./docxExport";
import {
  CARONA_LEGAL_WARNING,
  DEFAULT_CARONA_LIMIT_RULES,
  buildGazetteDedupKey,
  classifyExpiringContractWindow,
  computeBidEstimatorStats,
  convertExpiringContractToRadarOpportunity,
  deduplicateGazetteMatches,
  evaluateCaronaQuota,
  parseDouOpenDataXml,
} from "./etapa2Intelligence";
import type { BidEstimatorSamplePoint, GazetteSearchMatch } from "../types";

// ============================================================================
// FEATURE 6: MONITOR DE DIÁRIOS OFICIAIS (DEDUP + CONECTOR PLUGÁVEL DOU XML)
// ============================================================================

test("Diários Oficiais: buildGazetteDedupKey e deduplicateGazetteMatches removem duplicatas preservando estado lido", () => {
  const k1 = buildGazetteDedupKey({
    fonte: "querido_diario",
    codigoIbge: "3550308",
    dataPublicacao: "2026-12-10",
    edicao: "142",
    urlOficial: "https://queridodiario.ok.org.br/gazette/abc",
  });
  const k2 = buildGazetteDedupKey({
    fonte: "querido_diario",
    codigoIbge: "3550308",
    dataPublicacao: "2026-12-10",
    edicao: "142",
    urlOficial: "https://queridodiario.ok.org.br/gazette/abc",
  });
  assert.equal(k1, k2);

  const items: GazetteSearchMatch[] = [
    {
      id: "g-1",
      fonte: "querido_diario",
      fonteNome: "Querido Diário",
      dedupKey: k1,
      termoBusca: "notebook",
      titulo: "Pregão 10/2026",
      trecho: "Aquisição de notebooks corporativos",
      municipio: "São Paulo",
      uf: "SP",
      codigoIbge: "3550308",
      dataPublicacao: "2026-12-10",
      urlOficial: "https://queridodiario.ok.org.br/gazette/abc",
      lido: false,
      criadoEm: "2026-12-10T10:00:00.000Z",
    },
    {
      id: "g-2",
      fonte: "querido_diario",
      fonteNome: "Querido Diário",
      dedupKey: k1,
      termoBusca: "notebook",
      titulo: "Pregão 10/2026",
      trecho: "Aquisição de notebooks corporativos",
      municipio: "São Paulo",
      uf: "SP",
      codigoIbge: "3550308",
      dataPublicacao: "2026-12-10",
      urlOficial: "https://queridodiario.ok.org.br/gazette/abc",
      lido: true,
      lidoEm: "2026-12-11T09:00:00.000Z",
      lidoPor: "Maria",
      criadoEm: "2026-12-10T10:00:00.000Z",
    },
  ];

  const deduped = deduplicateGazetteMatches(items);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].lido, true);
  assert.equal(deduped[0].lidoPor, "Maria");
});

test("Diários Oficiais: parseDouOpenDataXml interpreta XML oficial do DOU filtrando palavra-chave e removendo HTML", () => {
  const sampleXml = `
    <xml>
      <article pubDate="2026-12-09" editionNumber="235" pdfPage="https://www.in.gov.br/web/dou/-/aviso-123">
        <Identifica>AVISO DE LICITAÇÃO - PREGÃO ELETRÔNICO Nº 45/2026</Identifica>
        <Orgao>Ministério da Educação - UF MG</Orgao>
        <Texto><![CDATA[<p>Objeto: Registro de preços para aquisição de <strong>equipamentos de informática</strong> e notebooks.</p>]]></Texto>
      </article>
      <article pubDate="2026-12-09" editionNumber="235" pdfPage="https://www.in.gov.br/web/dou/-/outro">
        <Identifica>EXTRATO DE DISPENSA</Identifica>
        <Orgao>Ministério da Pesca - UF BA</Orgao>
        <Texto>Compra de redes de pesca artesanal.</Texto>
      </article>
    </xml>
  `;

  const matches = parseDouOpenDataXml(sampleXml, ["notebooks"], "MG");
  assert.equal(matches.length, 1);
  assert.equal(matches[0].fonte, "dou_plugavel");
  assert.equal(matches[0].dataPublicacao, "2026-12-09");
  assert.ok(!matches[0].trecho.includes("<p>") && !matches[0].trecho.includes("<strong>"));
  assert.ok(matches[0].urlOficial.startsWith("https://www.in.gov.br"));
});

// ============================================================================
// FEATURE 7: ESTIMADOR DE LANCE VENCEDOR (MEDIANA, P25-P75, <5 AMOSTRAS)
// ============================================================================

test("Estimador de Lance: alerta amostra < 5, respeita piso e classifica chance qualitativa sem prometer probabilidade exata", () => {
  const smallSamples: BidEstimatorSamplePoint[] = [
    { id: "1", fonte: "pncp_contrato", descricao: "Notebook i5", orgao: "Prefeitura A", uf: "SP", precoUnitario: 3200, dataReferencia: "2026-08-01" },
    { id: "2", fonte: "precos_observados", descricao: "Notebook i5", orgao: "Prefeitura B", uf: "SP", precoUnitario: 3400, dataReferencia: "2026-09-01" },
    { id: "3", fonte: "pncp_ata", descricao: "Notebook i5", orgao: "Prefeitura C", uf: "SP", precoUnitario: 3600, dataReferencia: "2026-10-01" },
  ];

  const smallRes = computeBidEstimatorStats({
    itemDescricao: "Notebook i5",
    samples: smallSamples,
    floorUnitPrice: 3350,
    referenceUnitPrice: 3800,
    targetBid: 3360,
  });

  assert.equal(smallRes.sampleSize, 3);
  assert.equal(smallRes.smallSampleWarning, true);
  assert.ok(smallRes.smallSampleMessage?.includes("abaixo de 5"));
  assert.equal(smallRes.median, 3400);
  assert.ok(smallRes.suggestedBid >= 3350, "Lance sugerido nunca deve violar o piso");
  assert.ok(["Baixa", "Média", "Alta"].includes(smallRes.qualitativeChance));
  assert.ok(smallRes.disclaimer.includes("não constitui garantia ou probabilidade matemática"));

  // Amostra >= 5 com tendência de queda
  const largeSamples: BidEstimatorSamplePoint[] = [
    { id: "a1", fonte: "pncp_contrato", descricao: "Notebook i5", orgao: "Órgão 1", uf: "SP", precoUnitario: 4000, dataReferencia: "2026-05-01" },
    { id: "a2", fonte: "pncp_contrato", descricao: "Notebook i5", orgao: "Órgão 2", uf: "SP", precoUnitario: 3900, dataReferencia: "2026-06-01" },
    { id: "a3", fonte: "precos_observados", descricao: "Notebook i5", orgao: "Órgão 3", uf: "SP", precoUnitario: 3700, dataReferencia: "2026-07-01" },
    { id: "a4", fonte: "pncp_ata", descricao: "Notebook i5", orgao: "Órgão 4", uf: "SP", precoUnitario: 3400, dataReferencia: "2026-09-01" },
    { id: "a5", fonte: "pncp_contrato", descricao: "Notebook i5", orgao: "Órgão 5", uf: "SP", precoUnitario: 3200, dataReferencia: "2026-10-01" },
    { id: "a6", fonte: "precos_observados", descricao: "Notebook i5", orgao: "Órgão 6", uf: "SP", precoUnitario: 3100, dataReferencia: "2026-11-01" },
  ];

  const largeRes = computeBidEstimatorStats({
    itemDescricao: "Notebook i5",
    samples: largeSamples,
    floorUnitPrice: 2900,
    targetBid: 3150,
  });

  assert.equal(largeRes.sampleSize, 6);
  assert.equal(largeRes.smallSampleWarning, false);
  assert.equal(largeRes.trend, "queda");
  assert.equal(largeRes.qualitativeChance, "Alta");
  assert.ok(largeRes.p25 < largeRes.median && largeRes.median < largeRes.p75);
});

// ============================================================================
// FEATURE 8: RADAR DE CONTRATOS DE TERCEIROS VENCENDO (D-180 / D-120 / D-90)
// ============================================================================

test("Contratos de Terceiros Vencendo: classifica D-90, D-120, D-180 e converte em oportunidade do Radar", () => {
  const ref = "2026-12-11";
  assert.equal(classifyExpiringContractWindow("2026-12-01", ref).alertWindow, "VENCIDO");
  assert.equal(classifyExpiringContractWindow("2027-02-01", ref).alertWindow, "D-90");
  assert.equal(classifyExpiringContractWindow("2027-03-25", ref).alertWindow, "D-120");
  assert.equal(classifyExpiringContractWindow("2027-05-20", ref).alertWindow, "D-180");
  assert.equal(classifyExpiringContractWindow("2027-08-15", ref).alertWindow, "VIGENTE");

  const op = convertExpiringContractToRadarOpportunity({
    id: "ctr-99",
    numeroControlePNCP: "00394460000141-2-000123/2025",
    numeroContrato: "CT 44/2025",
    orgao: "Tribunal Regional Eleitoral",
    cnpjOrgao: "00394460000141",
    uf: "SP",
    fornecedorNome: "Tech Distribuidora Ltda",
    fornecedorCnpj: "11222333000181",
    objeto: "Manutenção preventiva de servidores",
    valorGlobal: 280000,
    dataAssinatura: "2025-02-01",
    dataVigenciaInicio: "2025-02-01",
    dataVigenciaFim: "2027-02-01",
    diasRestantes: 52,
    alertWindow: "D-90",
    linkPncp: "https://pncp.gov.br/app/contratos/00394460000141/2025/123",
  });

  assert.equal(op.valorEstimado, 280000);
  assert.ok(op.objeto.includes("Tech Distribuidora Ltda"));
  assert.equal(op.modalidade, "Contrato Vencendo (D-90)");
});

// ============================================================================
// FEATURE 10: ADESÃO À ATA (CARONA) + AVISO JURÍDICO + MINUTA DOCX
// ============================================================================

test("Adesão à Ata (Carona): valida limites configuráveis, vigência, aviso jurídico e gera DOCX válido", async () => {
  const federalRule = DEFAULT_CARONA_LIMIT_RULES[0]; // 50% individual / 200% global / 30d vigência
  const okEval = evaluateCaronaQuota({
    quantidadeRegistrada: 100,
    saldoDisponivel: 45,
    quantidadeSolicitada: 40,
    rule: federalRule,
    vigenciaFim: "2027-03-01",
    refTodayIso: "2026-12-11",
  });

  assert.equal(okEval.limiteIndividualPermitido, 50);
  assert.equal(okEval.limiteGlobalReferencia, 200);
  assert.equal(okEval.saldoEfetivoDisponivel, 45);
  assert.equal(okEval.dentroDoLimiteIndividual, true);
  assert.equal(okEval.dentroDoSaldoDisponivel, true);
  assert.equal(okEval.vigenciaOk, true);
  assert.equal(okEval.avisoJuridico, CARONA_LEGAL_WARNING);
  assert.ok(okEval.avisoJuridico.toLowerCase().includes("validar com o jurídico"));

  const overEval = evaluateCaronaQuota({
    quantidadeRegistrada: 100,
    saldoDisponivel: 45,
    quantidadeSolicitada: 60,
    rule: federalRule,
    vigenciaFim: "2026-12-20",
    refTodayIso: "2026-12-11",
  });
  assert.equal(overEval.dentroDoLimiteIndividual, false);
  assert.equal(overEval.dentroDoSaldoDisponivel, false);
  assert.equal(overEval.vigenciaOk, false);

  const blob = await exportAdhesionCaronaAsDocxBlob({
    company: INITIAL_COMPANY,
    numeroAta: "ARP 15/2026",
    numeroControlePNCP: "00000000000191-1-000015/2026",
    orgaoGerenciador: "Prefeitura Municipal de Campinas",
    contatoGerenciador: "licitacoes@campinas.sp.gov.br",
    orgaoAderente: "Prefeitura Municipal de Valinhos",
    objeto: "Aquisição de mobiliário escolar",
    vigenciaFim: "2027-03-01",
    fornecedorBeneficiario: INITIAL_COMPANY.razaoSocial,
    regraLimiteAplicada: federalRule.nomeRegra,
    limiteIndividualPerc: federalRule.limiteIndividualPerc,
    limiteGlobalPerc: federalRule.limiteGlobalPerc,
    itens: [
      {
        numero: 1,
        descricao: "Conjunto Escolar Adulto",
        unidade: "UN",
        quantidadeRegistrada: 100,
        saldoDisponivel: 45,
        quantidadeSolicitada: 40,
        valorUnitario: 420,
      },
    ],
  });

  assert.ok(blob instanceof Blob);
  assert.ok(blob.size > 2000, "DOCX de adesão à ata deve conter payload válido");
  const headerBytes = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  assert.equal(String.fromCharCode(headerBytes[0], headerBytes[1]), "PK");
});
