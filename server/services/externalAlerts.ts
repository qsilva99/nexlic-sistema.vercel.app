import crypto from "crypto";
import nodemailer from "nodemailer";
import { cleanSecretInput } from "../../src/lib/supabaseDiagnostics.ts";
import { createAdminSupabaseClient } from "../middleware/auth.ts";
import { normalizeBaseUrl, resolveConfiguredAppUrl } from "./appUrl.ts";

export type ExternalAlertSeverity = "CRITICO" | "IMPORTANTE" | "INFORMATIVO";

export interface ExternalAlertPayload {
  empresaId: string;
  dedupKey: string;
  severity: ExternalAlertSeverity;
  modulo: string;
  title: string;
  message: string;
  numeroPregao?: string;
  appUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface ExternalAlertChannelStatus {
  webhookConfigured: boolean;
  emailConfigured: boolean;
  resendConfigured: boolean;
  smtpConfigured: boolean;
  anyConfigured: boolean;
  providerSummary: string;
  channels: {
    webhook: { configured: boolean; label: string };
    resend: { configured: boolean; label: string; recipientsCount: number };
    smtp: {
      configured: boolean;
      label: string;
      host?: string;
      port?: number;
      secure?: boolean;
      recipientsCount: number;
    };
  };
}

export type ChannelDeliveryState = "sent" | "not_configured" | "failed" | "standby";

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
  channelsDetail?: {
    webhook: ChannelDeliveryState;
    resend: ChannelDeliveryState;
    smtp: ChannelDeliveryState;
  };
  message: string;
}

export interface SmtpMailMessage {
  from: string;
  to: string[];
  subject: string;
  text: string;
}

export type SmtpSendFn = (
  config: {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
  },
  mail: SmtpMailMessage
) => Promise<void>;

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";
const inMemorySentDedupKeys = new Set<string>();

const defaultSmtpSender: SmtpSendFn = async (cfg, mail) => {
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    ...(cfg.user ? { auth: { user: cfg.user, pass: cfg.pass || "" } } : {}),
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
  await transporter.sendMail({
    from: mail.from,
    to: mail.to.join(", "),
    subject: mail.subject,
    text: mail.text,
  });
};

let activeSmtpSender: SmtpSendFn = defaultSmtpSender;

export function setSmtpSenderForTest(fn: SmtpSendFn | null): void {
  activeSmtpSender = fn || defaultSmtpSender;
}

function sanitizeAlertText(raw: string): string {
  return String(raw || "")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF_OCULTO]")
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [OCULTO]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, "[JWT_OCULTO]")
    .trim();
}

function cleanPlainEnvText(raw: string | undefined): string {
  return String(raw || "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .trim();
}

function getExternalEnvConfig() {
  const webhookUrl = cleanSecretInput(process.env.ALERT_WEBHOOK_URL);
  const resendApiKey = cleanSecretInput(process.env.RESEND_API_KEY);
  const emailToRaw = cleanPlainEnvText(process.env.ALERT_EMAIL_TO);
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

  const resendFrom =
    cleanPlainEnvText(process.env.RESEND_FROM) ||
    cleanPlainEnvText(process.env.ALERT_EMAIL_FROM) ||
    cleanPlainEnvText(process.env.SMTP_FROM) ||
    "NEXLIC Alertas <alertas@nexlic.com.br>";

  const smtpHost = cleanSecretInput(process.env.SMTP_HOST);
  const rawPort = cleanSecretInput(process.env.SMTP_PORT);
  const parsedPort = rawPort ? Number(rawPort) : 587;
  const smtpPortValid = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535;
  const smtpPort = smtpPortValid ? parsedPort : 587;
  const rawSecure = cleanSecretInput(process.env.SMTP_SECURE).toLowerCase();
  const smtpSecure =
    rawSecure === "true" || rawSecure === "1"
      ? true
      : rawSecure === "false" || rawSecure === "0"
        ? false
        : smtpPort === 465;
  const smtpUser = cleanSecretInput(process.env.SMTP_USER);
  const smtpPass = cleanSecretInput(process.env.SMTP_PASS);
  const smtpFrom =
    cleanPlainEnvText(process.env.SMTP_FROM) ||
    cleanPlainEnvText(process.env.ALERT_EMAIL_FROM) ||
    cleanPlainEnvText(process.env.RESEND_FROM) ||
    (smtpUser && smtpUser.includes("@")
      ? `NEXLIC Alertas <${smtpUser}>`
      : "NEXLIC Alertas <alertas@nexlic.com.br>");

  const smtpConfigured = Boolean(
    smtpHost && smtpPortValid && emailRecipients.length > 0 && (!smtpUser || Boolean(smtpPass))
  );

  return {
    webhookUrl: validWebhook,
    resendApiKey,
    emailRecipients,
    resendFrom,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    smtpFrom,
    smtpConfigured,
  };
}

export function getExternalAlertChannelStatus(): ExternalAlertChannelStatus {
  const cfg = getExternalEnvConfig();
  const webhookConfigured = Boolean(cfg.webhookUrl);
  const resendConfigured = Boolean(cfg.resendApiKey && cfg.emailRecipients.length > 0);
  const smtpConfigured = cfg.smtpConfigured;
  const emailConfigured = resendConfigured || smtpConfigured;
  const anyConfigured = webhookConfigured || emailConfigured;

  const parts: string[] = [];
  if (webhookConfigured) parts.push("Webhook WhatsApp/HTTP");
  if (resendConfigured) parts.push(`E-mail Resend (${cfg.emailRecipients.length} dest.)`);
  if (smtpConfigured) {
    parts.push(`E-mail SMTP (${cfg.smtpHost}:${cfg.smtpPort}, ${cfg.emailRecipients.length} dest.)`);
  }

  return {
    webhookConfigured,
    emailConfigured,
    resendConfigured,
    smtpConfigured,
    anyConfigured,
    providerSummary: parts.length > 0 ? parts.join(" + ") : "não configurado",
    channels: {
      webhook: {
        configured: webhookConfigured,
        label: webhookConfigured ? "Webhook WhatsApp/HTTP ativo" : "Webhook não configurado",
      },
      resend: {
        configured: resendConfigured,
        label: resendConfigured
          ? `Resend ativo (${cfg.emailRecipients.length} dest.)`
          : "Resend não configurado",
        recipientsCount: cfg.emailRecipients.length,
      },
      smtp: {
        configured: smtpConfigured,
        label: smtpConfigured
          ? `SMTP ativo (${cfg.smtpHost}:${cfg.smtpPort})`
          : "SMTP não configurado",
        ...(smtpConfigured
          ? {
              host: cfg.smtpHost,
              port: cfg.smtpPort,
              secure: cfg.smtpSecure,
            }
          : {}),
        recipientsCount: cfg.emailRecipients.length,
      },
    },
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

async function executeChannelSend(
  payload: ExternalAlertPayload,
  options?: { testAllEmailProviders?: boolean }
): Promise<{
  webhook: "sent" | "not_configured" | "failed";
  email: "sent" | "not_configured" | "failed";
  resend: ChannelDeliveryState;
  smtp: ChannelDeliveryState;
  errors: string[];
}> {
  const cfg = getExternalEnvConfig();
  const safeTitle = sanitizeAlertText(payload.title).slice(0, 180);
  const safeMessage = sanitizeAlertText(payload.message).slice(0, 4500);
  const safePregao = sanitizeAlertText(payload.numeroPregao || "").slice(0, 80);
  const errors: string[] = [];

  let webhookState: "sent" | "not_configured" | "failed" = "not_configured";
  let resendState: ChannelDeliveryState = "not_configured";
  let smtpState: ChannelDeliveryState = "not_configured";

  const resolvedAppUrl = normalizeBaseUrl(payload.appUrl) || resolveConfiguredAppUrl();
  const appLinkLine = resolvedAppUrl ? `\nAcesso ao sistema: ${resolvedAppUrl}` : "";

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
          appUrl: resolvedAppUrl || undefined,
          title: safeTitle,
          message: safeMessage,
          text: `[NEXLIC • ${payload.severity}] ${safeTitle}\n${safeMessage}${appLinkLine}`,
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
      errors.push(`Webhook: ${err instanceof Error ? err.message : "falha de conexão"}`);
    }
  }

  const subject = `[NEXLIC • ${payload.severity}] ${safeTitle}`;
  const textBody = `${safeTitle}\n\nMódulo: ${payload.modulo}${
    safePregao ? `\nProcesso: ${safePregao}` : ""
  }\n\n${safeMessage}${appLinkLine}\n\n--\nNEXLIC Sistema de Licitações`;

  const hasResend = Boolean(cfg.resendApiKey && cfg.emailRecipients.length > 0);
  if (hasResend) {
    try {
      const res = await fetchWithTimeout("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: cfg.resendFrom,
          to: cfg.emailRecipients,
          subject,
          text: textBody,
        }),
      });
      if (!res.ok) {
        resendState = "failed";
        errors.push(`Resend HTTP ${res.status}`);
      } else {
        resendState = "sent";
      }
    } catch (err) {
      resendState = "failed";
      errors.push(`Resend: ${err instanceof Error ? err.message : "falha de conexão"}`);
    }
  }

  if (cfg.smtpConfigured) {
    const shouldSendSmtp =
      options?.testAllEmailProviders === true || resendState !== "sent";
    if (!shouldSendSmtp) {
      smtpState = "standby";
    } else {
      try {
        await activeSmtpSender(
          {
            host: cfg.smtpHost,
            port: cfg.smtpPort,
            secure: cfg.smtpSecure,
            ...(cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : {}),
          },
          {
            from: cfg.smtpFrom,
            to: cfg.emailRecipients,
            subject,
            text: textBody,
          }
        );
        smtpState = "sent";
      } catch (err) {
        smtpState = "failed";
        errors.push(`SMTP: ${err instanceof Error ? err.message : "falha na conexão SMTP"}`);
      }
    }
  }

  const emailState: "sent" | "not_configured" | "failed" =
    resendState === "sent" || smtpState === "sent"
      ? "sent"
      : resendState === "failed" || smtpState === "failed"
        ? "failed"
        : "not_configured";

  return {
    webhook: webhookState,
    email: emailState,
    resend: resendState,
    smtp: smtpState,
    errors,
  };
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
      channelsDetail: { webhook: "not_configured", resend: "not_configured", smtp: "not_configured" },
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
      channelsDetail: { webhook: "not_configured", resend: "not_configured", smtp: "not_configured" },
      message:
        "Nenhum canal externo configurado (ALERT_WEBHOOK_URL, RESEND_API_KEY + ALERT_EMAIL_TO ou SMTP_HOST + ALERT_EMAIL_TO).",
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
      channelsDetail: {
        webhook: channelStatus.webhookConfigured ? "sent" : "not_configured",
        resend: channelStatus.resendConfigured ? "sent" : "not_configured",
        smtp: channelStatus.smtpConfigured
          ? channelStatus.resendConfigured
            ? "standby"
            : "sent"
          : "not_configured",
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
      resend: delivery.resend,
      smtp: delivery.smtp,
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
    channelsDetail: {
      webhook: delivery.webhook,
      resend: delivery.resend,
      smtp: delivery.smtp,
    },
    message: anySent
      ? `Alerta externo enviado (${[
          delivery.webhook === "sent" ? "Webhook" : null,
          delivery.resend === "sent" ? "Resend" : null,
          delivery.smtp === "sent" ? "SMTP" : null,
        ]
          .filter(Boolean)
          .join(" + ")}).`
      : `Falha no envio externo: ${delivery.errors.join("; ") || "erro desconhecido"}`,
  };
}

export async function sendTestExternalAlert(
  empresaId: string,
  actorName: string,
  appUrl?: string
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
      channelsDetail: { webhook: "not_configured", resend: "not_configured", smtp: "not_configured" },
      message:
        "Canais externos não configurados. Defina ALERT_WEBHOOK_URL, RESEND_API_KEY + ALERT_EMAIL_TO ou SMTP_HOST + SMTP_PORT + SMTP_USER + SMTP_PASS + SMTP_FROM + ALERT_EMAIL_TO nos Secrets do servidor.",
    };
  }

  const safeActor = sanitizeAlertText(actorName || "Administrador").slice(0, 60);
  const nowIso = new Date().toISOString();
  const delivery = await executeChannelSend(
    {
      empresaId: empresaId || DEFAULT_EMPRESA_ID,
      dedupKey: `manual-test-${Date.now()}`,
      severity: "INFORMATIVO",
      modulo: "Diagnóstico",
      appUrl,
      title: "Teste de Alerta Externo NEXLIC",
      message: `Disparo manual de verificação executado por ${safeActor} em ${nowIso}. Canais ativos: ${channelStatus.providerSummary}.`,
    },
    { testAllEmailProviders: true }
  );

  const anySent = delivery.webhook === "sent" || delivery.email === "sent";
  const allConfiguredSucceeded =
    (!channelStatus.webhookConfigured || delivery.webhook === "sent") &&
    (!channelStatus.resendConfigured || delivery.resend === "sent") &&
    (!channelStatus.smtpConfigured || delivery.smtp === "sent");

  const sentLabels = [
    delivery.webhook === "sent" ? "Webhook" : null,
    delivery.resend === "sent" ? "Resend" : null,
    delivery.smtp === "sent" ? "SMTP" : null,
  ].filter(Boolean);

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
    channelsDetail: {
      webhook: delivery.webhook,
      resend: delivery.resend,
      smtp: delivery.smtp,
    },
    message: allConfiguredSucceeded
      ? `Teste enviado com sucesso (${sentLabels.join(" + ")}).`
      : anySent
        ? `Teste enviado parcialmente (${sentLabels.join(" + ")}), com falhas: ${delivery.errors.join("; ")}`
        : `Falha ao enviar teste: ${delivery.errors.join("; ") || "erro desconhecido"}`,
  };
}

export const MAX_EMAIL_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

export async function sendReportEmailWithAttachment(params: {
  recipients?: string[];
  subject: string;
  text: string;
  attachment: {
    filename: string;
    content: Uint8Array | Buffer;
    contentType: string;
  };
}): Promise<{
  ok: boolean;
  provider?: "resend" | "smtp";
  recipientsCount: number;
  message: string;
}> {
  const cfg = getExternalEnvConfig();
  const rawBuffer = Buffer.isBuffer(params.attachment.content)
    ? params.attachment.content
    : Buffer.from(params.attachment.content);

  if (rawBuffer.byteLength > MAX_EMAIL_ATTACHMENT_BYTES) {
    return {
      ok: false,
      recipientsCount: 0,
      message: `Anexo de ${(rawBuffer.byteLength / (1024 * 1024)).toFixed(2)} MB excede o limite de 5 MB para envio por e-mail.`,
    };
  }

  const customRecipients = (params.recipients || [])
    .map((e) => String(e || "").trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  const targetRecipients = customRecipients.length > 0 ? customRecipients : cfg.emailRecipients;

  if (targetRecipients.length === 0) {
    return {
      ok: false,
      recipientsCount: 0,
      message: "Nenhum e-mail destinatário válido informado (e ALERT_EMAIL_TO vazio).",
    };
  }

  const safeSubject = sanitizeAlertText(params.subject).slice(0, 180);
  const safeText = sanitizeAlertText(params.text).slice(0, 4500);

  if (cfg.resendApiKey) {
    try {
      const res = await fetchWithTimeout("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: cfg.resendFrom,
          to: targetRecipients,
          subject: safeSubject,
          text: safeText,
          attachments: [
            {
              filename: params.attachment.filename,
              content: rawBuffer.toString("base64"),
            },
          ],
        }),
      });
      if (res.ok) {
        return {
          ok: true,
          provider: "resend",
          recipientsCount: targetRecipients.length,
          message: `Relatório enviado via Resend para ${targetRecipients.length} destinatário(s).`,
        };
      }
    } catch {
      // Fallback para SMTP se configurado
    }
  }

  if (cfg.smtpHost && (!cfg.smtpUser || Boolean(cfg.smtpPass))) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpSecure,
        ...(cfg.smtpUser ? { auth: { user: cfg.smtpUser, pass: cfg.smtpPass || "" } } : {}),
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      });
      await transporter.sendMail({
        from: cfg.smtpFrom,
        to: targetRecipients.join(", "),
        subject: safeSubject,
        text: safeText,
        attachments: [
          {
            filename: params.attachment.filename,
            content: rawBuffer,
            contentType: params.attachment.contentType,
          },
        ],
      });
      return {
        ok: true,
        provider: "smtp",
        recipientsCount: targetRecipients.length,
        message: `Relatório enviado via SMTP para ${targetRecipients.length} destinatário(s).`,
      };
    } catch (err) {
      return {
        ok: false,
        recipientsCount: targetRecipients.length,
        message: `Falha ao enviar anexo via SMTP: ${err instanceof Error ? err.message : "erro"}`,
      };
    }
  }

  return {
    ok: false,
    recipientsCount: targetRecipients.length,
    message: "Provedor de e-mail não configurado no servidor (RESEND_API_KEY ou SMTP_HOST).",
  };
}

