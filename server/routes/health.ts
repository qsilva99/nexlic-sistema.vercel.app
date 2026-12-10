import { Router } from "express";
import { projectRefFromUrl } from "../../src/lib/supabaseDiagnostics.ts";
import {
  getSupabaseConfigDiagnosticMessage,
  getSupabaseKeyDiagnosticsWithCache,
  getSupabaseServerConfig,
  MISSING_SUPABASE_SECRETS_MSG,
  type SupabaseHealthDiag,
} from "../middleware/auth.ts";
import {
  getConfiguredGeminiModels,
  probeGeminiHealthWithCache,
  type GeminiHealthProbeResult,
} from "../services/gemini.ts";
import { resolveRequestBaseUrl } from "../services/appUrl.ts";
import { getExternalAlertChannelStatus } from "../services/externalAlerts.ts";

const DEEP_HEALTH_CACHE_TTL_MS = 60 * 1000;
const HEALTH_PROBE_BUDGET_MS = 3500;

interface DeepHealthPayload {
  ok: true;
  runtime: "express";
  hasGeminiKey: boolean;
  hasSupabaseUrl: boolean;
  hasSupabaseAnonKey: boolean;
  supabaseProjectRef: string | null;
  aiConfigured: boolean;
  aiAvailable: boolean;
  geminiModel: string;
  geminiFallbackModel: string;
  geminiReachable: boolean;
  geminiUsedFallback: boolean;
  geminiError?: string;
  supabaseAuthConfigured: boolean;
  supabaseUrlConfigured: boolean;
  supabaseAnonKeyConfigured: boolean;
  supabaseKeyDiagnostics: SupabaseHealthDiag;
  externalAlerts?: ReturnType<typeof getExternalAlertChannelStatus>;
  missingEnvVars: string[];
  checkedAt: string;
  message?: string;
}

let deepHealthCache: {
  expiresAt: number;
  payload: DeepHealthPayload;
} | null = null;
let deepHealthInFlight: Promise<DeepHealthPayload> | null = null;

function raceWithBudget<T>(promise: Promise<T>, budgetMs: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), budgetMs);
    }),
  ]);
}

function buildStaticEnvSnapshot() {
  const sb = getSupabaseServerConfig();
  const hasSupabaseUrl = Boolean(sb.url);
  const hasSupabaseAnonKey = Boolean(sb.anonKey);
  const configured = hasSupabaseUrl && hasSupabaseAnonKey;
  const supabaseProjectRef = projectRefFromUrl(sb.url);
  const rawGeminiKey = String(process.env.GEMINI_API_KEY || "").trim();
  const hasGeminiKey = Boolean(rawGeminiKey && !/^MY_GEMINI_API_KEY$/i.test(rawGeminiKey));

  const missingEnvVars: string[] = [];
  if (!hasSupabaseUrl) missingEnvVars.push("VITE_SUPABASE_URL");
  if (!hasSupabaseAnonKey) missingEnvVars.push("VITE_SUPABASE_ANON_KEY");
  if (!hasGeminiKey) missingEnvVars.push("GEMINI_API_KEY");

  return {
    sb,
    hasSupabaseUrl,
    hasSupabaseAnonKey,
    configured,
    supabaseProjectRef,
    hasGeminiKey,
    missingEnvVars,
  };
}

async function computeDeepHealth(): Promise<DeepHealthPayload> {
  const snap = buildStaticEnvSnapshot();
  const nowIso = new Date().toISOString();

  const fallbackSupabaseDiag: SupabaseHealthDiag = {
    keyKind: "unknown",
    keyRole: null,
    keyPrefix: "",
    projectRefMatchesUrl: null,
    problems: [],
    connection: {
      status: snap.configured ? "timeout_probe" : "missing_config",
      ok: snap.configured,
      message: snap.configured
        ? "Sondagem do Supabase em andamento (servidor Express ativo)."
        : MISSING_SUPABASE_SECRETS_MSG,
      checkedAt: nowIso,
    },
  };
  const configuredModels = getConfiguredGeminiModels();
  const fallbackGeminiDiag: GeminiHealthProbeResult = {
    geminiReachable: snap.hasGeminiKey,
    geminiModel: configuredModels.primary,
    usedFallback: false,
    checkedAt: nowIso,
    ...(snap.hasGeminiKey
      ? {}
      : { geminiError: "GEMINI_API_KEY não configurada no servidor." }),
  };

  const [supabaseKeyDiagnostics, geminiHealth] = await Promise.all([
    raceWithBudget(
      getSupabaseKeyDiagnosticsWithCache(snap.sb.url, snap.sb.anonKey).catch(
        () => fallbackSupabaseDiag
      ),
      HEALTH_PROBE_BUDGET_MS,
      fallbackSupabaseDiag
    ),
    raceWithBudget(
      probeGeminiHealthWithCache().catch(() => fallbackGeminiDiag),
      HEALTH_PROBE_BUDGET_MS,
      fallbackGeminiDiag
    ),
  ]);

  const diagnosticParts: string[] = [];
  if (snap.sb.invalidUrlEnvVar && !snap.sb.urlValid) {
    diagnosticParts.push(getSupabaseConfigDiagnosticMessage(snap.sb));
  }
  if (snap.missingEnvVars.length > 0) {
    diagnosticParts.push(
      `Variáveis ausentes nos Secrets do servidor: ${snap.missingEnvVars.join(", ")}.`
    );
  }
  if (supabaseKeyDiagnostics.connection?.status === "invalid_key") {
    diagnosticParts.push(
      `Chave Supabase inválida (${supabaseKeyDiagnostics.connection.message || "revise VITE_SUPABASE_ANON_KEY"}).`
    );
  } else if (supabaseKeyDiagnostics.connection?.status === "project_mismatch") {
    diagnosticParts.push(
      `Projeto Supabase divergente entre URL e chave (${supabaseKeyDiagnostics.connection.message || "revise os Secrets"}).`
    );
  }
  if (snap.hasGeminiKey && !geminiHealth.geminiReachable && geminiHealth.geminiError) {
    diagnosticParts.push(`IA Gemini indisponível: ${geminiHealth.geminiError}`);
  }

  const aiAvailable = snap.hasGeminiKey && Boolean(geminiHealth.geminiReachable);

  const payload: DeepHealthPayload = {
    ok: true,
    runtime: "express",
    hasGeminiKey: snap.hasGeminiKey,
    hasSupabaseUrl: snap.hasSupabaseUrl,
    hasSupabaseAnonKey: snap.hasSupabaseAnonKey,
    supabaseProjectRef: snap.supabaseProjectRef,
    aiConfigured: snap.hasGeminiKey,
    aiAvailable,
    geminiModel: geminiHealth.geminiModel,
    geminiFallbackModel: configuredModels.fallback,
    geminiReachable: geminiHealth.geminiReachable,
    geminiUsedFallback: geminiHealth.usedFallback,
    ...(geminiHealth.geminiError ? { geminiError: geminiHealth.geminiError } : {}),
    supabaseAuthConfigured: snap.configured,
    supabaseUrlConfigured: snap.hasSupabaseUrl,
    supabaseAnonKeyConfigured: snap.hasSupabaseAnonKey,
    supabaseKeyDiagnostics,
    externalAlerts: getExternalAlertChannelStatus(),
    missingEnvVars: snap.missingEnvVars,
    checkedAt: new Date().toISOString(),
    message:
      diagnosticParts.length > 0
        ? diagnosticParts.join(" ")
        : snap.configured
          ? undefined
          : MISSING_SUPABASE_SECRETS_MSG,
  };

  deepHealthCache = {
    expiresAt: Date.now() + DEEP_HEALTH_CACHE_TTL_MS,
    payload,
  };
  return payload;
}

function triggerDeepHealthBackgroundRefresh(): Promise<DeepHealthPayload> {
  if (!deepHealthInFlight) {
    deepHealthInFlight = computeDeepHealth().finally(() => {
      deepHealthInFlight = null;
    });
  }
  return deepHealthInFlight;
}

export function createHealthRouter(): Router {
  const router = Router();

  // Liveness imediato: responde instantaneamente apenas com estado do servidor (nunca aguarda probes externos)
  router.get("/health", (req, res) => {
    const snap = buildStaticEnvSnapshot();
    const appUrl = resolveRequestBaseUrl(req);
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.type("application/json").json({
      ok: true,
      liveness: true,
      runtime: "express",
      nodeEnv: process.env.NODE_ENV || "development",
      appUrl: appUrl || undefined,
      hasGeminiKey: snap.hasGeminiKey,
      hasSupabaseUrl: snap.hasSupabaseUrl,
      supabaseUrlValid: snap.sb.urlValid,
      invalidUrlEnvVar: snap.sb.invalidUrlEnvVar,
      supabaseUrlProblem: snap.sb.urlProblem,
      hasSupabaseAnonKey: snap.hasSupabaseAnonKey,
      supabaseProjectRef: snap.supabaseProjectRef,
      aiConfigured: snap.hasGeminiKey,
      supabaseAuthConfigured: snap.configured,
      supabaseUrlConfigured: snap.hasSupabaseUrl,
      supabaseAnonKeyConfigured: snap.hasSupabaseAnonKey,
      missingEnvVars: snap.missingEnvVars,
      detectedEnvVars: {
        supabaseUrl: snap.sb.urlEnvVar,
        supabaseAnonKey: snap.sb.anonKeyEnvVar,
        geminiKey: snap.hasGeminiKey ? "GEMINI_API_KEY" : null,
      },
      bankWebhookSecretConfigured: Boolean(String(process.env.BANK_WEBHOOK_SECRET || "").trim()),
      initialAdminEmailConfigured: Boolean(String(process.env.INITIAL_ADMIN_EMAIL || "").trim()),
      externalAlerts: getExternalAlertChannelStatus(),
      checkedAt: new Date().toISOString(),
    });
  });

  // Diagnóstico profundo (Supabase + Gemini) com cache de 60s e atualização em segundo plano
  router.get("/health/deep", async (req, res) => {
    const force = req.query.force === "1" || req.query.force === "true";
    const now = Date.now();

    if (!force && deepHealthCache) {
      const isFresh = deepHealthCache.expiresAt > now;
      if (!isFresh) {
        // Retorna cache imediatamente e atualiza em segundo plano (stale-while-revalidate)
        void triggerDeepHealthBackgroundRefresh();
      }
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.type("application/json").json({
        ...deepHealthCache.payload,
        cached: true,
        refreshingInBackground: !isFresh,
      });
      return;
    }

    const payload = await triggerDeepHealthBackgroundRefresh();
    const appUrl = resolveRequestBaseUrl(req);
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.type("application/json").json({
      ...payload,
      ...(appUrl ? { appUrl } : {}),
      cached: false,
      refreshingInBackground: false,
    });
  });

  router.get("/auth/status", (_req, res) => {
    const snap = buildStaticEnvSnapshot();
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.type("application/json").json({
      mode: "supabase-jwt",
      runtime: "express",
      initialized: snap.configured,
      hasSupabaseUrl: snap.hasSupabaseUrl,
      hasSupabaseAnonKey: snap.hasSupabaseAnonKey,
      supabaseProjectRef: snap.supabaseProjectRef,
      supabaseAuthConfigured: snap.configured,
      supabaseUrlConfigured: snap.hasSupabaseUrl,
      supabaseAnonKeyConfigured: snap.hasSupabaseAnonKey,
      missingEnvVars: snap.missingEnvVars,
      message: snap.configured ? undefined : MISSING_SUPABASE_SECRETS_MSG,
    });
  });

  return router;
}
