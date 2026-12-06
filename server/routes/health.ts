import { Router } from "express";
import { projectRefFromUrl } from "../../src/lib/supabaseDiagnostics.ts";
import {
  getSupabaseKeyDiagnosticsWithCache,
  getSupabaseServerConfig,
  MISSING_SUPABASE_SECRETS_MSG,
} from "../middleware/auth.ts";
import { probeGeminiHealthWithCache } from "../services/gemini.ts";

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

    const [supabaseKeyDiagnostics, geminiHealth] = await Promise.all([
      getSupabaseKeyDiagnosticsWithCache(sb.url, sb.anonKey),
      probeGeminiHealthWithCache(),
    ]);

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
      message: configured ? undefined : MISSING_SUPABASE_SECRETS_MSG,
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
