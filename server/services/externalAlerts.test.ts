import test from "node:test";
import assert from "node:assert/strict";
import {
  dispatchExternalAlertIdempotent,
  getExternalAlertChannelStatus,
  sendTestExternalAlert,
} from "./externalAlerts";

test("externalAlerts: retorna 'não configurado' sem erro quando nenhuma variável externa existe", async () => {
  const prevWebhook = process.env.ALERT_WEBHOOK_URL;
  const prevResend = process.env.RESEND_API_KEY;
  const prevTo = process.env.ALERT_EMAIL_TO;
  delete process.env.ALERT_WEBHOOK_URL;
  delete process.env.RESEND_API_KEY;
  delete process.env.ALERT_EMAIL_TO;

  try {
    const status = getExternalAlertChannelStatus();
    assert.equal(status.anyConfigured, false);
    assert.equal(status.providerSummary, "não configurado");

    const dispatchRes = await dispatchExternalAlertIdempotent({
      empresaId: "00000000-0000-0000-0000-000000000001",
      dedupKey: "test-unconfigured-1",
      severity: "CRITICO",
      modulo: "Robô",
      title: "Alerta sem canal",
      message: "Mensagem de teste",
    });
    assert.equal(dispatchRes.ok, true);
    assert.equal(dispatchRes.configured, false);
    assert.equal(dispatchRes.status, "não configurado");

    const testRes = await sendTestExternalAlert("00000000-0000-0000-0000-000000000001", "Admin");
    assert.equal(testRes.ok, false);
    assert.equal(testRes.configured, false);
    assert.equal(testRes.status, "não configurado");
  } finally {
    if (prevWebhook !== undefined) process.env.ALERT_WEBHOOK_URL = prevWebhook;
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
    if (prevTo !== undefined) process.env.ALERT_EMAIL_TO = prevTo;
  }
});

test("externalAlerts: envia webhook sanitizando CPF/Bearer e deduplica por chave de idempotência", async () => {
  const prevWebhook = process.env.ALERT_WEBHOOK_URL;
  const prevResend = process.env.RESEND_API_KEY;
  const prevTo = process.env.ALERT_EMAIL_TO;
  const originalFetch = globalThis.fetch;

  const sentBodies: string[] = [];
  process.env.ALERT_WEBHOOK_URL = "https://hooks.example.test/nexlic";
  delete process.env.RESEND_API_KEY;
  delete process.env.ALERT_EMAIL_TO;

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sentBodies.push(String(init?.body || ""));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    const uniqueKey = `unit-dedup-${Date.now()}`;
    const first = await dispatchExternalAlertIdempotent({
      empresaId: "00000000-0000-0000-0000-000000000001",
      dedupKey: uniqueKey,
      severity: "CRITICO",
      modulo: "Certidões",
      title: "Certidão vencendo",
      message: "Responsável CPF 123.456.789-00 token Bearer segredo123 precisa renovar.",
    });

    assert.equal(first.ok, true);
    assert.equal(first.sent, true);
    assert.equal(first.status, "enviado");
    assert.equal(sentBodies.length, 1);
    assert.ok(!sentBodies[0].includes("123.456.789-00"));
    assert.ok(!sentBodies[0].includes("segredo123"));
    assert.ok(sentBodies[0].includes("[CPF_OCULTO]"));

    const second = await dispatchExternalAlertIdempotent({
      empresaId: "00000000-0000-0000-0000-000000000001",
      dedupKey: uniqueKey,
      severity: "CRITICO",
      modulo: "Certidões",
      title: "Certidão vencendo",
      message: "Segunda tentativa com mesma chave",
    });

    assert.equal(second.ok, true);
    assert.equal(second.deduplicated, true);
    assert.equal(second.status, "duplicado");
    assert.equal(sentBodies.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevWebhook !== undefined) process.env.ALERT_WEBHOOK_URL = prevWebhook;
    else delete process.env.ALERT_WEBHOOK_URL;
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
    if (prevTo !== undefined) process.env.ALERT_EMAIL_TO = prevTo;
  }
});
