import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth.ts";
import { getSupabaseServerConfig } from "../middleware/auth.ts";
import {
  generateModelWithTimeoutAndFallback,
  getAiClient,
  getConfiguredGeminiModels,
} from "../services/gemini.ts";
import { addLocalDays, toCompactYmd, todayLocalISO } from "../../src/lib/dates.ts";
import { cleanSecretInput } from "../../src/lib/supabaseDiagnostics.ts";
import { getExternalAlertChannelStatus } from "../services/externalAlerts.ts";
import type { AuthenticatedRequest } from "../types.ts";

export type DiagnosticStatus = "ok" | "warn" | "fail";

export interface DiagnosticCheckResult {
  status: DiagnosticStatus;
  ok: boolean;
  latencyMs?: number;
  httpStatus?: number;
  detail: string;
  howToFix?: string;
}

async function probeGeminiMinimal(): Promise<DiagnosticCheckResult & { modelUsed?: string }> {
  const ai = getAiClient();
  if (!ai) {
    return {
      status: "fail",
      ok: false,
      detail: "GEMINI_API_KEY não está configurada no servidor.",
      howToFix:
        "No AI Studio, abra Settings > Secrets (ou configure a variável de ambiente GEMINI_API_KEY no servidor) e reinicie a aplicação.",
    };
  }

  const startedAt = Date.now();
  let outerTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const outerTimeout = new Promise<never>((_, reject) => {
      outerTimer = setTimeout(() => {
        reject(new Error("Tempo esgotado (9s) ao testar resposta mínima da IA Gemini."));
      }, 9_000);
    });

    const { text, modelUsed } = await Promise.race([
      generateModelWithTimeoutAndFallback(ai, {
        contents: "Responda apenas com a palavra: OK",
        timeoutMs: 6_500,
      }),
      outerTimeout,
    ]);
    const latencyMs = Date.now() - startedAt;
    const cleanText = String(text || "").trim();
    if (!cleanText) {
      return {
        status: "warn",
        ok: true,
        modelUsed,
        latencyMs,
        detail: `O modelo ${modelUsed} respondeu vazio em ${latencyMs}ms.`,
        howToFix: "Verifique se a cota da sua GEMINI_API_KEY está ativa no Google AI Studio.",
      };
    }
    return {
      status: "ok",
      ok: true,
      modelUsed,
      latencyMs,
      detail: `IA Gemini online (${modelUsed}) respondeu em ${latencyMs}ms.`,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : "Erro ao consultar o modelo Gemini.";
    return {
      status: "fail",
      ok: false,
      latencyMs,
      detail: msg,
      howToFix:
        "Confirme se GEMINI_API_KEY é válida, possui cota disponível e se o modelo configurado em GEMINI_MODEL está acessível.",
    };
  } finally {
    if (outerTimer) clearTimeout(outerTimer);
  }
}

async function probePncp(): Promise<DiagnosticCheckResult> {
  const endYmd = toCompactYmd(todayLocalISO());
  const startYmd = toCompactYmd(addLocalDays(todayLocalISO(), -7));
  const url = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${startYmd}&dataFinal=${endYmd}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=1`;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const resp = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "NEXLIC-SystemCheck/1.0" },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    if (resp.ok) {
      return {
        status: "ok",
        ok: true,
        httpStatus: resp.status,
        latencyMs,
        detail: `PNCP respondeu HTTP ${resp.status} em ${latencyMs}ms.`,
      };
    }
    return {
      status: resp.status >= 500 ? "warn" : "fail",
      ok: false,
      httpStatus: resp.status,
      latencyMs,
      detail: `PNCP retornou HTTP ${resp.status} em ${latencyMs}ms.`,
      howToFix:
        "A API pública do PNCP pode estar momentaneamente instável ou limitando requisições. Aguarde alguns minutos e teste novamente.",
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    return {
      status: "warn",
      ok: false,
      latencyMs,
      detail:
        err instanceof Error && err.name === "AbortError"
          ? "Tempo esgotado (4,5s) ao consultar o PNCP."
          : `Falha de rede ao consultar o PNCP: ${err instanceof Error ? err.message : "erro"}`,
      howToFix:
        "Verifique conectividade de saída do servidor ou eventual instabilidade temporária do portal pncp.gov.br.",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeBrasilApi(): Promise<DiagnosticCheckResult> {
  const url = "https://brasilapi.com.br/api/banks/v1/1";
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const resp = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "NEXLIC-SystemCheck/1.0" },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    if (resp.ok) {
      return {
        status: "ok",
        ok: true,
        httpStatus: resp.status,
        latencyMs,
        detail: `BrasilAPI respondeu HTTP ${resp.status} em ${latencyMs}ms.`,
      };
    }
    return {
      status: "warn",
      ok: false,
      httpStatus: resp.status,
      latencyMs,
      detail: `BrasilAPI retornou HTTP ${resp.status} em ${latencyMs}ms.`,
      howToFix: "BrasilAPI pode estar com lentidão momentânea. Tente novamente em instantes.",
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    return {
      status: "warn",
      ok: false,
      latencyMs,
      detail:
        err instanceof Error && err.name === "AbortError"
          ? "Tempo esgotado (4,5s) ao consultar a BrasilAPI."
          : `Falha ao consultar a BrasilAPI: ${err instanceof Error ? err.message : "erro"}`,
      howToFix:
        "Verifique conectividade externa do servidor para https://brasilapi.com.br.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function createSystemCheckRouter(): Router {
  const router = Router();

  router.post("/system-check/run", async (req: AuthenticatedRequest, res) => {
    try {
      const sb = getSupabaseServerConfig();
      const { primary, fallback } = getConfiguredGeminiModels();
      const rawGeminiKey = String(process.env.GEMINI_API_KEY || "").trim();
      const hasGeminiKey = Boolean(rawGeminiKey && !/^MY_GEMINI_API_KEY$/i.test(rawGeminiKey));
      const hasSupabaseUrl = Boolean(sb.url);
      const hasSupabaseAnonKey = Boolean(sb.anonKey);
      const supabaseAuthConfigured = hasSupabaseUrl && hasSupabaseAnonKey;
      const bankWebhookSecretConfigured = Boolean(
        String(process.env.BANK_WEBHOOK_SECRET || "").trim()
      );
      const initialAdminEmailConfigured = Boolean(
        String(process.env.INITIAL_ADMIN_EMAIL || "").trim()
      );
      const portalTransparenciaConfigured = Boolean(
        cleanSecretInput(process.env.PORTAL_TRANSPARENCIA_API_KEY)
      );
      const externalAlerts = getExternalAlertChannelStatus();

      const missingEnvVars: string[] = [];
      if (!hasSupabaseUrl) missingEnvVars.push("VITE_SUPABASE_URL");
      if (!hasSupabaseAnonKey) missingEnvVars.push("VITE_SUPABASE_ANON_KEY");
      if (!hasGeminiKey) missingEnvVars.push("GEMINI_API_KEY");
      const missingSupaList = [
        ...(!hasSupabaseUrl ? ["VITE_SUPABASE_URL"] : []),
        ...(!hasSupabaseAnonKey ? ["VITE_SUPABASE_ANON_KEY"] : []),
      ];

      // Se as variáveis do Supabase ainda não estão configuradas no servidor,
      // retorna JSON explícito com o status real de cada variável (sem executar IA sem auth e sem HTML).
      if (!supabaseAuthConfigured) {
        res.status(200).type("application/json").json({
          checkedAt: new Date().toISOString(),
          runtime: "express",
          hasSupabaseUrl,
          hasSupabaseAnonKey,
          hasGeminiKey,
          missingEnvVars,
          serverConfig: {
            ok: false,
            aiConfigured: hasGeminiKey,
            hasGeminiKey,
            hasSupabaseUrl,
            hasSupabaseAnonKey,
            supabaseAuthConfigured: false,
            supabaseUrlConfigured: hasSupabaseUrl,
            supabaseAnonKeyConfigured: hasSupabaseAnonKey,
            bankWebhookSecretConfigured,
            initialAdminEmailConfigured,
            portalTransparenciaConfigured,
            externalAlerts,
            geminiPrimaryModel: primary,
            geminiFallbackModel: fallback,
            missingEnvVars,
            detectedEnvVars: {
              supabaseUrl: sb.urlEnvVar,
              supabaseAnonKey: sb.anonKeyEnvVar,
              geminiKey: hasGeminiKey ? "GEMINI_API_KEY" : null,
            },
          },
          checks: {
            gemini: {
              status: "warn",
              ok: false,
              detail: hasGeminiKey
                ? `GEMINI_API_KEY detectada no servidor; faltam ${missingSupaList.join(" e ")} no process.env para liberar o teste autenticado.`
                : `GEMINI_API_KEY e ${missingSupaList.join(" / ")} não configuradas no servidor.`,
              howToFix:
                `Salve exatamente ${[...missingSupaList, ...(!hasGeminiKey ? ["GEMINI_API_KEY"] : [])].join(", ")} (ou fallback SUPABASE_URL / SUPABASE_ANON_KEY) em Settings > Secrets e reinicie o servidor Express.`,
            },
            pncp: {
              status: "warn",
              ok: false,
              detail: `Teste ao vivo do PNCP aguardando ${missingSupaList.join(" e ")} nos Secrets do servidor.`,
              howToFix:
                `Salve exatamente ${missingSupaList.join(" e ")} em Settings > Secrets e reinicie o servidor Express para liberar o teste autenticado.`,
            },
            brasilApi: {
              status: "warn",
              ok: false,
              detail: `Teste ao vivo da BrasilAPI aguardando ${missingSupaList.join(" e ")} nos Secrets do servidor.`,
              howToFix:
                `Salve exatamente ${missingSupaList.join(" e ")} em Settings > Secrets e reinicie o servidor Express para liberar o teste autenticado.`,
            },
          },
        });
        return;
      }

      // Com Supabase configurado no servidor, exige JWT válido e perfil Admin (RBAC estrito)
      let passedAuth = false;
      await new Promise<void>((resolve, reject) => {
        const onFinish = () => resolve();
        res.once("finish", onFinish);
        res.once("close", onFinish);
        void requireAuth(req, res, (authErr?: unknown) => {
          if (authErr) {
            res.off("finish", onFinish);
            res.off("close", onFinish);
            reject(authErr);
            return;
          }
          requireAdmin(req, res, (adminErr?: unknown) => {
            res.off("finish", onFinish);
            res.off("close", onFinish);
            if (adminErr) {
              reject(adminErr);
              return;
            }
            passedAuth = true;
            resolve();
          });
        });
      });

      if (!passedAuth || res.headersSent) return;

      const [gemini, pncp, brasilApi] = await Promise.all([
        probeGeminiMinimal(),
        probePncp(),
        probeBrasilApi(),
      ]);

      res.type("application/json").json({
        checkedAt: new Date().toISOString(),
        runtime: "express",
        hasSupabaseUrl,
        hasSupabaseAnonKey,
        hasGeminiKey,
        missingEnvVars,
        serverConfig: {
          ok: hasGeminiKey && supabaseAuthConfigured,
          aiConfigured: hasGeminiKey,
          hasGeminiKey,
          hasSupabaseUrl,
          hasSupabaseAnonKey,
          supabaseAuthConfigured,
          supabaseUrlConfigured: hasSupabaseUrl,
          supabaseAnonKeyConfigured: hasSupabaseAnonKey,
          bankWebhookSecretConfigured,
          initialAdminEmailConfigured,
          portalTransparenciaConfigured,
          externalAlerts,
          geminiPrimaryModel: primary,
          geminiFallbackModel: fallback,
          missingEnvVars,
          detectedEnvVars: {
            supabaseUrl: sb.urlEnvVar,
            supabaseAnonKey: sb.anonKeyEnvVar,
            geminiKey: hasGeminiKey ? "GEMINI_API_KEY" : null,
          },
        },
        checks: {
          gemini,
          pncp,
          brasilApi,
        },
      });
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).type("application/json").json({
          error:
            err instanceof Error
              ? `Erro ao executar diagnóstico do servidor: ${err.message}`
              : "Erro interno ao executar verificação do sistema.",
        });
      }
    }
  });

  return router;
}
