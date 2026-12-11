import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import cors from "cors";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import type { NextFunction, Request, Response } from "express";
import { normalizeBaseUrl } from "../services/appUrl.ts";
import type { AuthenticatedRequest } from "../types.ts";

export function verifyWebhookSecretConstantTime(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const hashProvided = crypto.createHash("sha256").update(provided, "utf8").digest();
  const hashExpected = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(hashProvided, hashExpected);
}

const aiRateBuckets = new Map<string, number[]>();
export const AI_RATE_LIMIT_MAX = 60;
export const AI_RATE_LIMIT_WINDOW_MS = 60 * 1000;

export function aiRateLimit(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const key = req.authUser?.sub || req.ip || "anon";
  const now = Date.now();
  const windowStart = now - AI_RATE_LIMIT_WINDOW_MS;
  const timestamps = (aiRateBuckets.get(key) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= AI_RATE_LIMIT_MAX) {
    const oldest = timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + AI_RATE_LIMIT_WINDOW_MS - now) / 1000));
    res.setHeader("Retry-After", String(retryAfterSec));
    res.status(429).json({
      error: `Limite de ${AI_RATE_LIMIT_MAX} consultas de IA por minuto atingido. Aguarde ${retryAfterSec}s para continuar.`,
    });
    return;
  }

  timestamps.push(now);
  aiRateBuckets.set(key, timestamps);
  res.setHeader("X-RateLimit-Limit", String(AI_RATE_LIMIT_MAX));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, AI_RATE_LIMIT_MAX - timestamps.length)));
  next();
}

const apiKeyRateBuckets = new Map<string, number[]>();

export function checkSlidingWindowRateLimit(
  bucketKey: string,
  maxPerMinute: number
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const limit = Math.max(1, Math.min(600, Math.round(maxPerMinute || 60)));
  const now = Date.now();
  const windowMs = 60 * 1000;
  const windowStart = now - windowMs;
  const timestamps = (apiKeyRateBuckets.get(bucketKey) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= limit) {
    const oldest = timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  timestamps.push(now);
  apiKeyRateBuckets.set(bucketKey, timestamps);
  return { allowed: true, remaining: Math.max(0, limit - timestamps.length), retryAfterSec: 0 };
}

function isDisallowedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = String(rawIp || "").trim().toLowerCase();
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    return isDisallowedIpv4(ip);
  }

  if (net.isIPv6(ip)) {
    const bare = ip.split("%")[0];
    if (bare === "::" || bare === "::1") return true;
    if (bare.startsWith("::ffff:")) {
      const mapped = bare.slice(7);
      if (net.isIPv4(mapped)) return isDisallowedIpv4(mapped);
    }
    // fc00::/7 Unique Local Addresses & fe80::/10 Link-Local & ff00::/8 Multicast
    if (/^(fc|fd)[0-9a-f]{0,2}:/i.test(bare)) return true;
    if (/^fe[89ab][0-9a-f]:/i.test(bare)) return true;
    if (/^ff[0-9a-f]{2}:/i.test(bare)) return true;
    return false;
  }

  return true;
}

export async function validateSafeOutboundHttpsUrl(
  rawUrl: string,
  options?: { skipDnsLookup?: boolean }
): Promise<{ ok: boolean; url?: URL; error?: string }> {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "URL de webhook inválida ou muito longa." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Formato de URL inválido." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Webhooks de saída exigem protocolo HTTPS obrigatório." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Não inclua credenciais embutidas na URL do webhook." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return { ok: false, error: "Destinos localhost/internos são bloqueados por proteção anti-SSRF." };
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, error: "Endereços IP privados, loopback ou reservados são bloqueados." };
    }
    return { ok: true, url: parsed };
  }

  if (options?.skipDnsLookup) {
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { ok: false, error: "Domínio do webhook não resolveu em DNS público." };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          ok: false,
          error: `Domínio aponta para IP privado/reservado (${rec.address}) e foi bloqueado por segurança.`,
        };
      }
    }
    return { ok: true, url: parsed };
  } catch {
    return { ok: false, error: "Não foi possível resolver o DNS público do host informado." };
  }
}

function createJsonRateLimiter(options: {
  windowMs: number;
  limit: number;
  errorMessage: string;
}) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    handler: (_req, res) => {
      res.status(429).type("application/json").json({
        error: options.errorMessage,
      });
    },
  });
}

export const apiGeneralRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 120,
  errorMessage: "Muitas requisições em sequência na API. Aguarde 1 minuto para continuar.",
});

export function apiGeneralRateLimitWithHealthSkip(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const cleanPath = (req.path || "").replace(/\/+$/, "");
  if (cleanPath === "/health" || cleanPath === "/health/deep" || cleanPath === "/auth/status") {
    next();
    return;
  }
  apiGeneralRateLimit(req, res, next);
}

export const pncpRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  errorMessage: "Limite de consultas ao PNCP atingido (30/min). Aguarde instantes.",
});

export const receitaRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 20,
  errorMessage: "Limite de consultas de CNPJ na Receita atingido (20/min). Aguarde instantes.",
});

export const robotRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 20,
  errorMessage: "Limite de execuções do robô atingido (20/min). Aguarde instantes.",
});

export const webhookRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  errorMessage: "Limite de chamadas ao webhook atingido (30/min).",
});

export const agendaIcsRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  errorMessage: "Limite de leituras do feed .ics atingido (30/min).",
});

export const gazettesRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 25,
  errorMessage: "Limite de consultas a Diários Oficiais atingido (25/min). Aguarde instantes.",
});

export const estimatorRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  errorMessage: "Limite de cálculos no Estimador de Lance atingido (30/min). Aguarde instantes.",
});

export const publicRfqRateLimit = createJsonRateLimiter({
  windowMs: 60 * 1000,
  limit: 15,
  errorMessage: "Muitas requisições ao portal público de cotação. Aguarde 1 minuto.",
});

export function createHelmetMiddleware() {
  return helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    frameguard: false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  });
}

function collectConfiguredCorsOrigins(): Set<string> {
  const allowed = new Set<string>();
  const rawList = [
    process.env.APP_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.PUBLIC_APP_URL,
    process.env.RENDER_EXTERNAL_HOSTNAME
      ? `https://${String(process.env.RENDER_EXTERNAL_HOSTNAME).trim()}`
      : "",
    process.env.CORS_ORIGIN,
    process.env.CORS_ALLOWED_ORIGINS,
  ]
    .filter(Boolean)
    .join(",");

  for (const part of rawList.split(",")) {
    const normalized = normalizeBaseUrl(part);
    if (normalized) {
      allowed.add(normalized);
    }
  }
  return allowed;
}

export function createCorsMiddleware() {
  return cors((req, callback) => {
    const originHeader = req.headers.origin;
    if (!originHeader) {
      callback(null, { origin: true });
      return;
    }

    let originUrl: URL | null = null;
    try {
      originUrl = new URL(originHeader);
    } catch {
      callback(null, { origin: false });
      return;
    }

    const requestHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
      .split(",")[0]
      .trim()
      .toLowerCase();

    const isSameHost = Boolean(requestHost && originUrl.host.toLowerCase() === requestHost);
    const isLocalhost =
      originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1";
    const configuredOrigins = collectConfiguredCorsOrigins();
    const isConfigured = configuredOrigins.has(originUrl.origin);

    if (isSameHost || isLocalhost || isConfigured) {
      callback(null, {
        origin: originHeader,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "x-webhook-secret", "x-empresa-id", "x-api-key"],
        maxAge: 600,
      });
      return;
    }

    callback(null, { origin: false });
  });
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-XSS-Protection", "0");
  next();
}

