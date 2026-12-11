import dotenv from "dotenv";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  getSupabaseServerConfig,
  MISSING_SUPABASE_SECRETS_MSG,
  requireAuth,
} from "./server/middleware/auth.ts";
import { inspectSupabaseKey } from "./src/lib/supabaseDiagnostics.ts";
import {
  apiGeneralRateLimitWithHealthSkip,
  createCorsMiddleware,
  createHelmetMiddleware,
  estimatorRateLimit,
  gazettesRateLimit,
  pncpRateLimit,
  receitaRateLimit,
  robotRateLimit,
  securityHeadersMiddleware,
  webhookRateLimit,
} from "./server/middleware/security.ts";
import { createAiRouter } from "./server/routes/ai.ts";
import { createAuthRouter } from "./server/routes/auth.ts";
import { createCertificateRouter } from "./server/routes/certificate.ts";
import { createHealthRouter } from "./server/routes/health.ts";
import { createPncpRouter } from "./server/routes/pncp.ts";
import { createReceitaRouter } from "./server/routes/receita.ts";
import { createRobotRouter } from "./server/routes/robot.ts";
import { createSearchRouter } from "./server/routes/search.ts";
import { createSystemCheckRouter } from "./server/routes/systemCheck.ts";
import { createConnectorsRouter } from "./server/routes/connectors.ts";
import { createNotificationsRouter } from "./server/routes/notifications.ts";
import { createWebhooksRouter } from "./server/routes/webhooks.ts";
import { createBiddingRouter } from "./server/routes/bidding.ts";
import { createAgendaRouter } from "./server/routes/agenda.ts";
import { createGazettesRouter } from "./server/routes/gazettes.ts";
import type { AuthenticatedRequest } from "./server/types.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

dotenv.config({ path: path.resolve(__dirname, ".env.local") });
dotenv.config({ path: path.resolve(__dirname, ".env") });

const UPLOAD_JSON_PATHS = new Set([
  "/api/analyze-bid",
  "/api/read-compliance-doc",
  "/api/tender/extract-requirements",
  "/api/offer-analyzer/analyze",
  "/api/edital/ask",
  "/api/ai/ask-edital",
  "/api/certificate/inspect",
]);

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(createHelmetMiddleware());
  app.use(securityHeadersMiddleware);
  app.use("/api", createCorsMiddleware());

  // Garante Content-Type JSON padrão para qualquer resposta em /api ou /api/*
  app.use("/api", (_req, res, next) => {
    res.type("application/json");
    next();
  });

  // Limite de JSON padrão de 1 MB; limite maior (25 MB) apenas nas rotas de upload base64 (PDF/Certificado)
  const defaultJsonParser = express.json({ limit: "1mb" });
  const uploadJsonParser = express.json({ limit: "25mb" });
  app.use((req, res, next) => {
    const cleanPath = (req.path || "").replace(/\/+$/, "");
    if (UPLOAD_JSON_PATHS.has(cleanPath)) {
      uploadJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  // Rate limits em /api/* (mais restritos para PNCP, Receita, Robô, Webhook, Diários e Estimador)
  app.use("/api/pncp", pncpRateLimit);
  app.use("/api/receita", receitaRateLimit);
  app.use("/api/robot", robotRateLimit);
  app.use("/api/webhooks", webhookRateLimit);
  app.use("/api/gazettes", gazettesRateLimit);
  app.use("/api/bidding/estimate-winning-bid", estimatorRateLimit);
  app.use("/api", apiGeneralRateLimitWithHealthSkip);

  const startupSb = getSupabaseServerConfig();
  if (!startupSb.url || !startupSb.anonKey) {
    console.warn(`[NEXLIC] ${MISSING_SUPABASE_SECRETS_MSG}`);
  }

  // Barreira global: rotas /api/* públicas somente para health, status, bootstrap inicial e webhook assinado
  const PUBLIC_API_PATHS = new Set([
    "/health",
    "/auth/status",
    "/auth/bootstrap-status",
    "/auth/bootstrap-admin",
    "/webhooks/bank-pix",
  ]);
  app.use("/api", (req, res, next) => {
    const cleanPath = (req.path || "").replace(/\/+$/, "") || "/";
    if (PUBLIC_API_PATHS.has(cleanPath)) {
      next();
      return;
    }
    if (cleanPath === "/system-check/run") {
      // createSystemCheckRouter retorna diagnóstico JSON das variáveis caso Supabase Secrets estejam incompletos,
      // e aplica requireAuth + requireAdmin estritos assim que estiverem configurados.
      next();
      return;
    }
    if (
      req.method === "GET" &&
      /^\/agenda\/ics\/[A-Za-z0-9_-]{24,128}$/.test(cleanPath)
    ) {
      // Feed público assinado por token revogável de alta entropia (validado por SHA-256 na rota)
      next();
      return;
    }
    void requireAuth(req as AuthenticatedRequest, res, next).catch(next);
  });

  app.use("/api", createHealthRouter());
  app.use("/api", createWebhooksRouter());
  app.use("/api", createAuthRouter());
  app.use("/api", createAiRouter());
  app.use("/api", createPncpRouter());
  app.use("/api", createRobotRouter());
  app.use("/api", createCertificateRouter());
  app.use("/api", createReceitaRouter());
  app.use("/api", createConnectorsRouter());
  app.use("/api", createNotificationsRouter());
  app.use("/api", createBiddingRouter());
  app.use("/api", createSearchRouter());
  app.use("/api", createSystemCheckRouter());
  app.use("/api", createAgendaRouter());
  app.use("/api", createGazettesRouter());

  // Qualquer /api ou /api/* não atendido acima sempre retorna 404 JSON (nunca cai no fallback HTML/SPA)
  app.all(["/api", "/api/*"], (_req, res) => {
    res.status(404).type("application/json").json({ error: "Endpoint da API não encontrado." });
  });

  // Erros síncronos/assíncronos em /api/* (ex.: JSON malformado ou payload > limite) sempre retornam JSON
  app.use(
    "/api",
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (res.headersSent) return;
      const status =
        typeof (err as { status?: number })?.status === "number"
          ? (err as { status: number }).status
          : typeof (err as { statusCode?: number })?.statusCode === "number"
            ? (err as { statusCode: number }).statusCode
            : 500;
      const msg =
        status === 413
          ? "O payload JSON enviado excede o limite permitido por esta rota (máx. 1 MB padrão ou 25 MB para uploads)."
          : err instanceof Error
            ? err.message
            : "Erro interno no servidor da API.";
      res.status(status).type("application/json").json({ error: msg });
    }
  );

  // Blindagem extra antes do Vite/SPA: impede qualquer rota /api* de receber index.html
  app.use((req, res, next) => {
    const rawPath = (req.originalUrl || req.path || "").split("?")[0];
    if (
      req.path === "/api" ||
      req.path.startsWith("/api/") ||
      rawPath === "/api" ||
      rawPath.startsWith("/api/")
    ) {
      res.status(404).type("application/json").json({ error: "Endpoint da API não encontrado." });
      return;
    }
    next();
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    const indexHtmlPath = path.join(distPath, "index.html");
    if (!fs.existsSync(indexHtmlPath)) {
      console.warn(
        `[NEXLIC] Atenção: ${indexHtmlPath} não encontrado em produção. Execute "npm run build" antes de iniciar.`
      );
    }

    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
          }
        },
      })
    );

    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");

      if (!fs.existsSync(indexHtmlPath)) {
        res
          .status(503)
          .type("text/plain; charset=utf-8")
          .send("NEXLIC em manutenção: execute 'npm run build' para gerar os arquivos de produção em dist/.");
        return;
      }

      try {
        let html = fs.readFileSync(indexHtmlPath, "utf8");
        const sb = getSupabaseServerConfig();
        const keyInfo = sb.anonKey ? inspectSupabaseKey(sb.anonKey) : null;
        if (sb.url && sb.anonKey && keyInfo && !keyInfo.isSecret) {
          const publicEnvJson = JSON.stringify({
            VITE_SUPABASE_URL: sb.url,
            VITE_SUPABASE_ANON_KEY: sb.anonKey,
          }).replace(/</g, "\\u003c");
          const envScript = `    <script>window.__NEXLIC_PUBLIC_ENV__=${publicEnvJson};</script>\n`;
          if (html.includes("</head>")) {
            html = html.replace("</head>", `${envScript}  </head>`);
          }
        }
        res.type("text/html; charset=utf-8").send(html);
      } catch {
        res.sendFile(indexHtmlPath);
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`NEXLIC server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
