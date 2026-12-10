import crypto from "crypto";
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
        allowedHeaders: ["Content-Type", "Authorization", "x-webhook-secret", "x-empresa-id"],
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
