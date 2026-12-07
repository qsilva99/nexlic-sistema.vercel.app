import { cleanSecretInput } from "../../src/lib/supabaseDiagnostics.ts";
import { createAdminSupabaseClient } from "../middleware/auth.ts";

export type ExternalAlertSeverity = "CRITICO" | "IMPORTANTE" | "INFORMATIVO";

export interface ExternalAlertPayload {
  empresaId: string;
  dedupKey: string;
  severity: ExternalAlertSeverity;
  modulo: string;
  title: string;
  message: string;
  numeroPregao?: string;
  metadata?: Record<string, unknown>;
}

export interface ExternalAlertChannelStatus {
  webhookConfigured: boolean;
  emailConfigured: boolean;
  anyConfigured: boolean;
  providerSummary: string;
}

export interface ExternalAlertDispatchResult {
  ok: boolean;
  configured: boolean;
  sent: boolean;
  deduplicated: boolean;
  skipped: boolean;
  status: "enviado" | "duplicado" | "não configurado" | "falha";
  channels: {
    webhook: "sent" | "not_configured" | "failed";
    email: "sent" | "not_configured" | "failed";
  };
  message: string;
}

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";
const inMemorySentDedupKeys = new Set<string>();

function sanitizeAlertText(raw: string): string {
  return String(raw || "")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF_OCULTO]")
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [OCULTO]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, "[JWT_OCULTO]")
    .trim();
}

function getExternalEnvConfig() {
  const webhookUrl = cleanSecretInput(process.env.ALERT_WEBHOOK_URL);
  const resendApiKey = cleanSecretInput(process.env.RESEND_API_KEY);
  const emailToRaw = cleanSecretInput(process.env.ALERT_EMAIL_TO);
  const emailRecipients = emailToRaw
    .split(/[;,]/)
    .map((e) => e.trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

  const validWebhook = (() => {
    if (!webhookUrl) return "";
    try {
      const u = new URL(webhookUrl);
      return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
    } catch {
      return "";
    }
  })();

  const emailFrom =
    cleanSecretInput(process.env.ALERT_EMAIL_FROM) || "NEXLIC Alertas <alertas@nexlic.com.br>";

  return {
    webhookUrl: validWebhook,
    resendApiKey,
    emailRecipients,
    emailFrom,
  };
}

export function getExternalAlertChannelStatus(): ExternalAlertChannelStatus {
  const cfg = getExternalEnvConfig();
  const webhookConfigured = Boolean(cfg.webhookUrl);
  const emailConfigured = Boolean(cfg.resendApiKey && cfg.emailRecipients.length > 0);
  const anyConfigured = webhookConfigured || emailConfigured;
  const parts: string[] = [];
  if (webhookConfigured) parts.push("Webhook WhatsApp/HTTP");
  if (emailConfigured) parts.push(`E-mail Resend (${cfg.emailRecipients.length} dest.)`);
  return {
    webhookConfigured,
    emailConfigured,
    anyConfigured,
    providerSummary: parts.length > 0 ? parts.join(" + ") : "não configurado",
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function hasJobAlreadyDispatched(idempotencyKey: string): Promise<boolean> {
  if (inMemorySentDedupKeys.has(idempotencyKey)) return true;
  const admin = createAdminSupabaseClient();
  if (!admin) return false;
  try {
    const { data, error } = await admin
      .from("jobs")
      .select("id, status")
      .eq("chave_idempotencia", idempotencyKey)
      .maybeSingle();
    if (!error && data && data.status === "concluido") {
      inMemorySentDedupKeys.add(idempotencyKey);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function recordAlertDispatchJob(params: {
  idempotencyKey: string;
  empresaId: string;
  status: "concluido" | "falhou";
  payloadSummary: Record<string, unknown>;
  resultSummary: Record<string, unknown>;
  errorDetail?: string;
}): Promise<void> {
  if (params.status === "concluido") {
    inMemorySentDedupKeys.add(params.idempotencyKey);
  }
  const admin = createAdminSupabaseClient();
  if (!admin) return;
  const nowIso = new Date().toISOString();
  try {
    await admin.from("jobs").upsert(
      {
        id: `job-alert-${crypto.randomUUID().slice(0, 12)}`,
        empresa_id: params.empresaId || DEFAULT_EMPRESA_ID,
        tipo_job: "notificacao_dispatch",
        chave_idempotencia: params.idempotencyKey,
        status: params.status,
        tentativas: 1,
        max_tentativas: 3,
        agendado_para: nowIso,
        iniciado_em: nowIso,
        finalizado_em: nowIso,
        duracao_ms: 0,
        payload: params.payloadSummary,
        resultado: params.resultSummary,
        erro_detalhe: params.errorDetail || null,
        criado_por: "NEXLIC External Alerts",
      },
      { onConflict: "chave_idempotencia" }
    );
  } catch {
    // non-fatal job audit write failure
  }
}

async function executeChannelSend(payload: ExternalAlertPayload): Promise<{
  webhook: "sent" | "not_configured" | "failed";
  email: "sent" | "not_configured" | "failed";
  errors: string[];
}> {
  const cfg = getExternalEnvConfig();
  const safeTitle = sanitizeAlertText(payload.title).slice(0, 180);
  const safeMessage = sanitizeAlertText(payload.message).slice(0, 1800);
  const safePregao = sanitizeAlertText(payload.numeroPregao || "").slice(0, 80);
  const errors: string[] = [];

  let webhookState: "sent" | "not_configured" | "failed" = "not_configured";
  let emailState: "sent" | "not_configured" | "failed" = "not_configured";

  if (cfg.webhookUrl) {
    try {
      const res = await fetchWithTimeout(cfg.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "NEXLIC",
          severity: payload.severity,
          modulo: payload.modulo,
          numeroPregao: safePregao || undefined,
          title: safeTitle,
          message: safeMessage,
          text: `[NEXLIC • ${payload.severity}] ${safeTitle}\n${safeMessage}`,
          sentAt: new Date().toISOString(),
        }),
      });
      if (!res.ok) {
        webhookState = "failed";
        errors.push(`Webhook HTTP ${res.status}`);
      } else {
        webhookState = "sent";
      }
    } catch (err) {
      webhookState = "failed";
      errors.push(
        `Webhook: ${err instanceof Error ? err.message : "falha de conexão"}`
      );
    }
  }

  if (cfg.resendApiKey && cfg.emailRecipients.length > 0) {
    try {
      const subject = `[NEXLIC • ${payload.severity}] ${safeTitle}`;
      const textBody = `${safeTitle}\n\nMódulo: ${payload.modulo}${
        safePregao ? `\nProcesso: ${safePregao}` : ""
      }\n\n${safeMessage}\n\n--\nNEXLIC Sistema de Licitações`;

      const res = await fetchWithTimeout("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: cfg.emailFrom,
          to: cfg.emailRecipients,
          subject,
          text: textBody,
        }),
      });
      if (!res.ok) {
        emailState = "failed";
        errors.push(`Resend HTTP ${res.status}`);
      } else {
        emailState = "sent";
      }
    } catch (err) {
      emailState = "failed";
      errors.push(
        `Resend: ${err instanceof Error ? err.message : "falha de conexão"}`
      );
    }
  }

  return { webhook: webhookState, email: emailState, errors };
}

export async function dispatchExternalAlertIdempotent(
  payload: ExternalAlertPayload
): Promise<ExternalAlertDispatchResult> {
  const empresaId = payload.empresaId || DEFAULT_EMPRESA_ID;
  const dedupKey = String(payload.dedupKey || "").trim();
  if (!dedupKey) {
    return {
      ok: false,
      configured: getExternalAlertChannelStatus().anyConfigured,
      sent: false,
      deduplicated: false,
      skipped: true,
      status: "falha",
      channels: { webhook: "not_configured", email: "not_configured" },
      message: "Chave de idempotência obrigatória para envio de alerta externo.",
    };
  }

  const channelStatus = getExternalAlertChannelStatus();
  if (!channelStatus.anyConfigured) {
    return {
      ok: true,
      configured: false,
      sent: false,
      deduplicated: false,
      skipped: true,
      status: "não configurado",
      channels: { webhook: "not_configured", email: "not_configured" },
      message: "Nenhum canal externo configurado (ALERT_WEBHOOK_URL ou RESEND_API_KEY + ALERT_EMAIL_TO).",
    };
  }

  const idempotencyKey = `ext:${empresaId}:${dedupKey}`.slice(0, 180);
  if (await hasJobAlreadyDispatched(idempotencyKey)) {
    return {
      ok: true,
      configured: true,
      sent: false,
      deduplicated: true,
      skipped: true,
      status: "duplicado",
      channels: {
        webhook: channelStatus.webhookConfigured ? "sent" : "not_configured",
        email: channelStatus.emailConfigured ? "sent" : "not_configured",
      },
      message: "Alerta externo já enviado anteriormente para esta chave de idempotência.",
    };
  }

  const delivery = await executeChannelSend(payload);
  const anySent = delivery.webhook === "sent" || delivery.email === "sent";

  await recordAlertDispatchJob({
    idempotencyKey,
    empresaId,
    status: anySent ? "concluido" : "falhou",
    payloadSummary: {
      severity: payload.severity,
      modulo: payload.modulo,
      dedupKey,
      numeroPregao: payload.numeroPregao || null,
    },
    resultSummary: {
      webhook: delivery.webhook,
      email: delivery.email,
    },
    errorDetail: delivery.errors.length > 0 ? delivery.errors.join("; ") : undefined,
  });

  return {
    ok: anySent,
    configured: true,
    sent: anySent,
    deduplicated: false,
    skipped: false,
    status: anySent ? "enviado" : "falha",
    channels: {
      webhook: delivery.webhook,
      email: delivery.email,
    },
    message: anySent
      ? `Alerta externo enviado (${[
          delivery.webhook === "sent" ? "Webhook" : null,
          delivery.email === "sent" ? "E-mail" : null,
        ]
          .filter(Boolean)
          .join(" + ")}).`
      : `Falha no envio externo: ${delivery.errors.join("; ") || "erro desconhecido"}`,
  };
}

export async function sendTestExternalAlert(
  empresaId: string,
  actorName: string
): Promise<ExternalAlertDispatchResult> {
  const channelStatus = getExternalAlertChannelStatus();
  if (!channelStatus.anyConfigured) {
    return {
      ok: false,
      configured: false,
      sent: false,
      deduplicated: false,
      skipped: false,
      status: "não configurado",
      channels: { webhook: "not_configured", email: "not_configured" },
      message:
        "Canais externos não configurados. Defina ALERT_WEBHOOK_URL e/ou RESEND_API_KEY + ALERT_EMAIL_TO nos Secrets do servidor (e nas Secrets da Edge Function para o robô automático).",
    };
  }

  const safeActor = sanitizeAlertText(actorName || "Administrador").slice(0, 60);
  const nowIso = new Date().toISOString();
  const delivery = await executeChannelSend({
    empresaId: empresaId || DEFAULT_EMPRESA_ID,
    dedupKey: `manual-test-${Date.now()}`,
    severity: "INFORMATIVO",
    modulo: "Diagnóstico",
    title: "Teste de Alerta Externo NEXLIC",
    message: `Disparo manual de verificação executado por ${safeActor} em ${nowIso}. Canais ativos: ${channelStatus.providerSummary}.`,
  });

  const anySent = delivery.webhook === "sent" || delivery.email === "sent";
  return {
    ok: anySent,
    configured: true,
    sent: anySent,
    deduplicated: false,
    skipped: false,
    status: anySent ? "enviado" : "falha",
    channels: {
      webhook: delivery.webhook,
      email: delivery.email,
    },
    message: anySent
      ? `Teste enviado com sucesso (${channelStatus.providerSummary}).`
      : `Falha ao enviar teste: ${delivery.errors.join("; ") || "erro desconhecido"}`,
  };
}
