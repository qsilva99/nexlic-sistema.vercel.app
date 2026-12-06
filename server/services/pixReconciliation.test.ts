import test from "node:test";
import assert from "node:assert/strict";
import {
  buildUpdatedLancamentoDados,
  evaluatePixAmountMatch,
  parsePixWebhookPayload,
  resolvePixToleranceBrl,
} from "./pixReconciliation.ts";

test("parsePixWebhookPayload valida formato Bacen e rejeita payloads inválidos", () => {
  const validBacen = parsePixWebhookPayload({
    pix: [
      {
        endToEndId: "E1234567820260501120000000000001",
        txid: "TXID123456",
        valor: "1500.50",
        pagador: { nome: "Prefeitura Municipal" },
      },
    ],
  });
  assert.equal(validBacen.ok, true);
  if (validBacen.ok) {
    assert.equal(validBacen.data.endToEndId, "E1234567820260501120000000000001");
    assert.equal(validBacen.data.txid, "TXID123456");
    assert.equal(validBacen.data.valor, 1500.5);
    assert.equal(validBacen.data.pagador, "Prefeitura Municipal");
  }

  const invalidArray = parsePixWebhookPayload([]);
  assert.equal(invalidArray.ok, false);

  const negativeAmount = parsePixWebhookPayload({
    endToEndId: "E1234567820260501120000000000002",
    valor: -10,
  });
  assert.equal(negativeAmount.ok, false);

  const missingIdentifiers = parsePixWebhookPayload({ valor: 100 });
  assert.equal(missingIdentifiers.ok, false);

  const invalidEndToEnd = parsePixWebhookPayload({
    endToEndId: "ab",
    valor: 100,
  });
  assert.equal(invalidEndToEnd.ok, false);
});

test("evaluatePixAmountMatch liquida dentro da tolerância e marca Pendente de conciliação quando diverge", () => {
  const exact = evaluatePixAmountMatch({
    expectedAmount: 1000,
    receivedAmount: 1000,
    toleranceBrl: 0.05,
  });
  assert.equal(exact.matched, true);
  assert.equal(exact.nextStatus, "Liquidado");

  const withinTolerance = evaluatePixAmountMatch({
    expectedAmount: 1000,
    receivedAmount: 999.96,
    toleranceBrl: 0.05,
  });
  assert.equal(withinTolerance.matched, true);
  assert.equal(withinTolerance.nextStatus, "Liquidado");

  const divergent = evaluatePixAmountMatch({
    expectedAmount: 1000,
    receivedAmount: 950,
    toleranceBrl: 0.05,
  });
  assert.equal(divergent.matched, false);
  assert.equal(divergent.nextStatus, "Pendente de conciliação");
  assert.equal(divergent.difference, 50);
  assert.ok(divergent.reason?.includes("Divergência de valor"));
});

test("buildUpdatedLancamentoDados atualiza SOMENTE lançamentos com status Pendente", () => {
  const now = new Date("2026-03-01T01:30:00.000Z"); // 2026-02-28 na Bahia

  // Já Liquidado não pode ser sobrescrito mesmo com match por id
  const alreadyPaid = buildUpdatedLancamentoDados(
    { id: "fin-1", status: "Liquidado", valor: 500 },
    {
      receivedAmount: 500,
      endToEndId: "E9999999999",
      txid: "TX9",
      toleranceBrl: 0.05,
      now,
    },
  );
  assert.equal(alreadyPaid, null);

  // Cancelado ou já em Pendente de conciliação também não são sobrescritos automaticamente
  const canceled = buildUpdatedLancamentoDados(
    { id: "fin-2", status: "Cancelado", valor: 500 },
    {
      receivedAmount: 500,
      endToEndId: "E9999999998",
      txid: "TX8",
      toleranceBrl: 0.05,
      now,
    },
  );
  assert.equal(canceled, null);

  // Pendente com valor dentro da tolerância -> Liquidado com data em America/Bahia
  const validMatch = buildUpdatedLancamentoDados(
    { id: "fin-3", status: "Pendente", valor: 500 },
    {
      receivedAmount: 500.03,
      endToEndId: "E1234567890",
      txid: "TX10",
      toleranceBrl: 0.05,
      now,
    },
  );
  assert.ok(validMatch);
  assert.equal(validMatch.updatedDados.status, "Liquidado");
  assert.equal(validMatch.updatedDados.conciliadoBancario, true);
  assert.equal(validMatch.updatedDados.dataLiquidacao, "2026-02-28");
  assert.equal(validMatch.updatedDados.dataConciliacao, "2026-02-28");

  // Pendente com divergência -> Pendente de conciliação (não Liquidado!)
  const divergentMatch = buildUpdatedLancamentoDados(
    { id: "fin-4", status: "Pendente", valor: 500 },
    {
      receivedAmount: 420,
      endToEndId: "E1234567891",
      txid: "TX11",
      toleranceBrl: 0.05,
      now,
    },
  );
  assert.ok(divergentMatch);
  assert.equal(divergentMatch.updatedDados.status, "Pendente de conciliação");
  assert.equal(divergentMatch.updatedDados.conciliadoBancario, false);
  assert.equal(divergentMatch.updatedDados.dataLiquidacao, undefined);
});

test("resolvePixToleranceBrl prioriza configuração do tenant e env", () => {
  assert.equal(resolvePixToleranceBrl(0.25, "0.10"), 0.25);
  assert.equal(resolvePixToleranceBrl(undefined, "0.10"), 0.1);
  assert.equal(resolvePixToleranceBrl(undefined, undefined), 0.05);
});
