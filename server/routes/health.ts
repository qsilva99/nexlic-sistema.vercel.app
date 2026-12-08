import { Router } from "express";
import { projectRefFromUrl } from "../../src/lib/supabaseDiagnostics.ts";
import {
  getSupabaseKeyDiagnosticsWithCache,
  getSupabaseServerConfig,
  MISSING_SUPABASE_SECRETS_MSG,
  type SupabaseHealthDiag,
} from "../middleware/auth.ts";
import { probeGeminiHealthWithCache, type GeminiHealthProbeResult } from "../services/gemini.ts";

const HEALTH_PROBE_BUDGET_MS = 2500;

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

export function createHealthRouter(): Router {
  const router = Router();

  router.get("/health", async (_req, res) => {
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

    const nowIso = new Date().toISOString();
    const fallbackSupabaseDiag: SupabaseHealthDiag = {
      keyKind: "unknown",
      keyRole: null,
      keyPrefix: "",
      projectRefMatchesUrl: null,
      problems: [],
      connection: {
        status: configured ? "timeout_probe" : "missing_config",
        ok: configured,
        message: configured
          ? "Sondagem do Supabase em andamento (servidor Express ativo)."
          : MISSING_SUPABASE_SECRETS_MSG,
        checkedAt: nowIso,
      },
    };
    const fallbackGeminiDiag: GeminiHealthProbeResult = {
      geminiReachable: hasGeminiKey,
      geminiModel: String(process.env.GEMINI_MODEL || "gemini-4-hydrogen"),
      usedFallback: false,
      checkedAt: nowIso,
      ...(hasGeminiKey
        ? {}
        : { geminiError: "GEMINI_API_KEY não configurada no servidor." }),
    };

    const [supabaseKeyDiagnostics, geminiHealth] = await Promise.all([
      raceWithBudget(
        getSupabaseKeyDiagnosticsWithCache(sb.url, sb.anonKey).catch(() => fallbackSupabaseDiag),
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
    if (missingEnvVars.length > 0) {
      diagnosticParts.push(
        `Variáveis ausentes nos Secrets do servidor: ${missingEnvVars.join(", ")}.`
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

    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.type("application/json").json({
      ok: true,
      runtime: "express",
      nodeEnv: process.env.NODE_ENV || "development",
      hasGeminiKey,
      hasSupabaseUrl,
      hasSupabaseAnonKey,
      supabaseProjectRef,
      aiConfigured: hasGeminiKey,
      geminiModel: geminiHealth.geminiModel,
      geminiReachable: geminiHealth.geminiReachable,
      geminiUsedFallback: geminiHealth.usedFallback,
      ...(geminiHealth.geminiError ? { geminiError: geminiHealth.geminiError } : {}),
      supabaseAuthConfigured: configured,
      supabaseUrlConfigured: hasSupabaseUrl,
      supabaseAnonKeyConfigured: hasSupabaseAnonKey,
      supabaseKeyDiagnostics,
      missingEnvVars,
      detectedEnvVars: {
        supabaseUrl: sb.urlEnvVar,
        supabaseAnonKey: sb.anonKeyEnvVar,
        geminiKey: hasGeminiKey ? "GEMINI_API_KEY" : null,
      },
      bankWebhookSecretConfigured: Boolean(String(process.env.BANK_WEBHOOK_SECRET || "").trim()),
      initialAdminEmailConfigured: Boolean(String(process.env.INITIAL_ADMIN_EMAIL || "").trim()),
      message:
        diagnosticParts.length > 0
          ? diagnosticParts.join(" ")
          : configured
            ? undefined
            : MISSING_SUPABASE_SECRETS_MSG,
    });
  });

  router.get("/auth/status", (_req, res) => {
    const sb = getSupabaseServerConfig();
    const hasSupabaseUrl = Boolean(sb.url);
    const hasSupabaseAnonKey = Boolean(sb.anonKey);
    const configured = hasSupabaseUrl && hasSupabaseAnonKey;
    const supabaseProjectRef = projectRefFromUrl(sb.url);
    const missingEnvVars: string[] = [];
    if (!hasSupabaseUrl) missingEnvVars.push("VITE_SUPABASE_URL");
    if (!hasSupabaseAnonKey) missingEnvVars.push("VITE_SUPABASE_ANON_KEY");

    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.type("application/json").json({
      mode: "supabase-jwt",
      runtime: "express",
      initialized: configured,
      hasSupabaseUrl,
      hasSupabaseAnonKey,
      supabaseProjectRef,
      supabaseAuthConfigured: configured,
      supabaseUrlConfigured: hasSupabaseUrl,
      supabaseAnonKeyConfigured: hasSupabaseAnonKey,
      missingEnvVars,
      message: configured ? undefined : MISSING_SUPABASE_SECRETS_MSG,
    });
  });

  return router;
}
