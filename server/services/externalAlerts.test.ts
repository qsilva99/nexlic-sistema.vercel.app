import test from "node:test";
import assert from "node:assert/strict";
import {
  dispatchExternalAlertIdempotent,
  getExternalAlertChannelStatus,
  sendTestExternalAlert,
  setSmtpSenderForTest,
  type SmtpMailMessage,
} from "./externalAlerts";

const ALL_ALERT_ENV_KEYS = [
  "ALERT_WEBHOOK_URL",
  "RESEND_API_KEY",
  "RESEND_FROM",
  "ALERT_EMAIL_FROM",
  "ALERT_EMAIL_TO",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM",
] as const;

function snapshotAlertEnv(): Record<string, string | undefined> {
  const snap: Record<string, string | undefined> = {};
  for (const k of ALL_ALERT_ENV_KEYS) {
    snap[k] = process.env[k];
    delete process.env[k];
  }
  return snap;
}

function restoreAlertEnv(snap: Record<string, string | undefined>) {
  for (const k of ALL_ALERT_ENV_KEYS) {
    if (snap[k] !== undefined) process.env[k] = snap[k];
    else delete process.env[k];
  }
}

test("externalAlerts: retorna 'não configurado' sem erro quando nenhuma variável externa existe", async () => {
  const envSnap = snapshotAlertEnv();

  try {
    const status = getExternalAlertChannelStatus();
    assert.equal(status.anyConfigured, false);
    assert.equal(status.webhookConfigured, false);
    assert.equal(status.resendConfigured, false);
    assert.equal(status.smtpConfigured, false);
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
    restoreAlertEnv(envSnap);
  }
});

test("externalAlerts: envia webhook sanitizando CPF/Bearer e deduplica por chave de idempotência", async () => {
  const envSnap = snapshotAlertEnv();
  const originalFetch = globalThis.fetch;

  const sentBodies: string[] = [];
  process.env.ALERT_WEBHOOK_URL = "https://hooks.example.test/nexlic";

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
    restoreAlertEnv(envSnap);
  }
});

test("externalAlerts: detecta SMTP configurado, dispara e-mail de teste e faz fallback Resend -> SMTP", async () => {
  const envSnap = snapshotAlertEnv();
  const originalFetch = globalThis.fetch;
  const sentEmails: Array<{ host: string; port: number; secure: boolean; mail: SmtpMailMessage }> = [];

  process.env.SMTP_HOST = "smtp.exemplo.test";
  process.env.SMTP_PORT = "465";
  process.env.SMTP_USER = "alertas@empresa.com.br";
  process.env.SMTP_PASS = "senha-app-teste";
  process.env.ALERT_EMAIL_FROM = "NEXLIC Alertas <alertas@empresa.com.br>";
  process.env.ALERT_EMAIL_TO = "diretoria@empresa.com.br, juridico@empresa.com.br";

  setSmtpSenderForTest(async (cfg, mail) => {
    sentEmails.push({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      mail,
    });
  });

  try {
    const smtpOnlyStatus = getExternalAlertChannelStatus();
    assert.equal(smtpOnlyStatus.anyConfigured, true);
    assert.equal(smtpOnlyStatus.emailConfigured, true);
    assert.equal(smtpOnlyStatus.smtpConfigured, true);
    assert.equal(smtpOnlyStatus.resendConfigured, false);
    assert.equal(smtpOnlyStatus.channels.smtp.host, "smtp.exemplo.test");
    assert.equal(smtpOnlyStatus.channels.smtp.port, 465);
    assert.equal(smtpOnlyStatus.channels.smtp.secure, true);
    assert.equal(smtpOnlyStatus.channels.smtp.recipientsCount, 2);

    const testRes = await sendTestExternalAlert("00000000-0000-0000-0000-000000000001", "Admin");
    assert.equal(testRes.ok, true);
    assert.equal(testRes.channels.email, "sent");
    assert.equal(testRes.channelsDetail?.smtp, "sent");
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].mail.from, "NEXLIC Alertas <alertas@empresa.com.br>");
    assert.deepEqual(sentEmails[0].mail.to, ["diretoria@empresa.com.br", "juridico@empresa.com.br"]);

    // Agora ativa Resend falhando (HTTP 502) para validar fallback automático para SMTP
    process.env.RESEND_API_KEY = "re_test_fallback";
    globalThis.fetch = (async () => new Response("upstream error", { status: 502 })) as typeof fetch;

    const dispatchRes = await dispatchExternalAlertIdempotent({
      empresaId: "00000000-0000-0000-0000-000000000001",
      dedupKey: `smtp-fallback-${Date.now()}`,
      severity: "IMPORTANTE",
      modulo: "Boletim Diário",
      title: "Boletim com fallback SMTP",
      message: "Disparo deve cair para SMTP quando Resend retornar erro.",
    });

    assert.equal(dispatchRes.ok, true);
    assert.equal(dispatchRes.sent, true);
    assert.equal(dispatchRes.channels.email, "sent");
    assert.equal(dispatchRes.channelsDetail?.resend, "failed");
    assert.equal(dispatchRes.channelsDetail?.smtp, "sent");
    assert.equal(sentEmails.length, 2);
  } finally {
    setSmtpSenderForTest(null);
    globalThis.fetch = originalFetch;
    restoreAlertEnv(envSnap);
  }
});
