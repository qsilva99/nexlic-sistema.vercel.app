import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceEmpenhoStage,
  buildCashflowForecasts,
  computeMedianNumber,
  computeOrganDelayStats,
  createEmpenhoFlowRecord,
  detectEmpenhoFlowAlerts,
  normalizeOrgaoKey,
} from "./empenhoPaymentFlow";

test("advanceEmpenhoStage percorre as 5 etapas e calcula diasAtrasoReal entre atesto e pagamento", () => {
  let rec = createEmpenhoFlowRecord({
    contratoId: "arp-1",
    numeroEmpenho: "2026NE00010",
    orgao: "Secretaria de Saúde da Bahia",
    cnpjOrgao: "13.937.131/0001-41",
    valorEmpenhado: 50000,
    prazoPagamentoContratoDias: 30,
    dataNotaEmpenho: "2026-01-02",
    responsavelNome: "Ana",
  });
  assert.equal(rec.etapaAtual, "nota_empenho");

  rec = advanceEmpenhoStage(rec, {
    etapa: "ordem_fornecimento",
    dataEvento: "2026-01-05",
    responsavelNome: "Carlos",
  });
  rec = advanceEmpenhoStage(rec, {
    etapa: "entrega",
    dataEvento: "2026-01-10",
    responsavelNome: "João Técnico",
  });
  rec = advanceEmpenhoStage(rec, {
    etapa: "atesto",
    dataEvento: "2026-01-12",
    responsavelNome: "Fiscal",
  });
  rec = advanceEmpenhoStage(rec, {
    etapa: "pagamento",
    dataEvento: "2026-02-26",
    responsavelNome: "Financeiro",
  });

  assert.equal(rec.etapaAtual, "pagamento");
  assert.equal(rec.diasAtrasoReal, 45);
});

test("computeMedianNumber e computeOrganDelayStats calculam mediana real por órgão (ímpar e par)", () => {
  assert.equal(computeMedianNumber([10, 50, 20]), 20);
  assert.equal(computeMedianNumber([10, 20, 40, 100]), 30);

  const makeSettled = (id: string, orgao: string, atesto: string, pag: string) => {
    let r = createEmpenhoFlowRecord({
      contratoId: `c-${id}`,
      numeroEmpenho: id,
      orgao,
      valorEmpenhado: 10000,
      dataNotaEmpenho: "2026-01-01",
      responsavelNome: "Admin",
    });
    r = advanceEmpenhoStage(r, { etapa: "atesto", dataEvento: atesto, responsavelNome: "Admin" });
    r = advanceEmpenhoStage(r, { etapa: "pagamento", dataEvento: pag, responsavelNome: "Admin" });
    return r;
  };

  // Delays: 20d, 40d, 100d -> mediana = 40d (média seria 53.3d, outlier 100d não distorce)
  const r1 = makeSettled("NE-1", "Prefeitura Teste", "2026-01-01", "2026-01-21");
  const r2 = makeSettled("NE-2", "Prefeitura Teste", "2026-02-01", "2026-03-13");
  const r3 = makeSettled("NE-3", "Prefeitura Teste", "2026-03-01", "2026-06-09");

  const stats = computeOrganDelayStats([r1, r2, r3]);
  const key = normalizeOrgaoKey("Prefeitura Teste");
  assert.equal(stats[key].amostrasCount, 3);
  assert.equal(stats[key].medianaDiasAposAtesto, 40);
});

test("buildCashflowForecasts projeta lado a lado Pelo Contrato vs Pelo Histórico (Mediana)", () => {
  let settled = createEmpenhoFlowRecord({
    contratoId: "arp-1",
    numeroEmpenho: "NE-HIST",
    orgao: "Hospital Estadual",
    valorEmpenhado: 15000,
    prazoPagamentoContratoDias: 30,
    dataNotaEmpenho: "2026-01-01",
    responsavelNome: "Admin",
  });
  settled = advanceEmpenhoStage(settled, {
    etapa: "atesto",
    dataEvento: "2026-01-10",
    responsavelNome: "Admin",
  });
  settled = advanceEmpenhoStage(settled, {
    etapa: "pagamento",
    dataEvento: "2026-03-01", // 50 dias após atesto
    responsavelNome: "Admin",
  });

  let openRec = createEmpenhoFlowRecord({
    contratoId: "arp-1",
    numeroEmpenho: "NE-ABERTO",
    orgao: "Hospital Estadual",
    valorEmpenhado: 32000,
    prazoPagamentoContratoDias: 30,
    dataNotaEmpenho: "2026-04-01",
    responsavelNome: "Admin",
  });
  openRec = advanceEmpenhoStage(openRec, {
    etapa: "atesto",
    dataEvento: "2026-04-10",
    responsavelNome: "Fiscal",
  });

  const stats = computeOrganDelayStats([settled, openRec]);
  const forecasts = buildCashflowForecasts([settled, openRec], stats, "2026-04-20");

  assert.equal(forecasts.length, 1);
  assert.equal(forecasts[0].previsaoContratoData, "2026-05-10");
  assert.equal(forecasts[0].previsaoHistoricoData, "2026-05-30");
  assert.equal(forecasts[0].diferencaDias, 20);
  assert.equal(forecasts[0].medianaOrgaoDias, 50);
});

test("detectEmpenhoFlowAlerts detecta os 3 tipos de alerta: sem OF, sem atesto e pagamento acima do histórico", () => {
  const empSemOf = createEmpenhoFlowRecord({
    contratoId: "c1",
    numeroEmpenho: "NE-SEM-OF",
    orgao: "Órgão A",
    valorEmpenhado: 10000,
    dataNotaEmpenho: "2026-05-01",
    responsavelNome: "Admin",
  });

  let entregaSemAtesto = createEmpenhoFlowRecord({
    contratoId: "c2",
    numeroEmpenho: "NE-SEM-ATESTO",
    orgao: "Órgão B",
    valorEmpenhado: 20000,
    dataNotaEmpenho: "2026-05-01",
    responsavelNome: "Admin",
  });
  entregaSemAtesto = advanceEmpenhoStage(entregaSemAtesto, {
    etapa: "ordem_fornecimento",
    dataEvento: "2026-05-02",
    responsavelNome: "Admin",
  });
  entregaSemAtesto = advanceEmpenhoStage(entregaSemAtesto, {
    etapa: "entrega",
    dataEvento: "2026-05-03",
    responsavelNome: "Técnico",
  });

  let pagAtrasado = createEmpenhoFlowRecord({
    contratoId: "c3",
    numeroEmpenho: "NE-ATRASO",
    orgao: "Órgão C",
    valorEmpenhado: 30000,
    prazoPagamentoContratoDias: 20,
    dataNotaEmpenho: "2026-04-01",
    responsavelNome: "Admin",
  });
  pagAtrasado = advanceEmpenhoStage(pagAtrasado, {
    etapa: "atesto",
    dataEvento: "2026-04-10",
    responsavelNome: "Fiscal",
  });

  const alerts = detectEmpenhoFlowAlerts(
    [empSemOf, entregaSemAtesto, pagAtrasado],
    {},
    "2026-05-15"
  );

  const types = new Set(alerts.map((a) => a.tipo));
  assert.ok(types.has("empenho_sem_of"));
  assert.ok(types.has("entrega_sem_atesto"));
  assert.ok(types.has("pagamento_acima_historico"));
});
