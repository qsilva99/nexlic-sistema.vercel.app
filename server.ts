import crypto from "crypto";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import forge from "node-forge";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, ".data");
const CERT_META_FILE = path.resolve(DATA_DIR, "certificate.json");
const BANK_PIX_EVENTS_FILE = path.resolve(DATA_DIR, "bank-pix-webhooks.json");

const MISSING_SUPABASE_SECRETS_MSG =
  "Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets";

type UserRole = "admin" | "tecnico" | "financeiro";

interface TokenPayload {
  sub: string;
  email: string;
  nome: string;
  cargo: string;
  whatsapp: string;
  role: UserRole;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: TokenPayload;
  supabaseClient?: SupabaseClient;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

interface StoredCertificateMeta {
  id: string;
  fileName: string;
  titular: string;
  cnpjTitular: string;
  emissor: string;
  serialNumber: string;
  validadeInicio: string;
  validadeFim: string;
  valido: boolean;
  diasRestantes: number;
  icpBrasil: boolean;
  uploadedAt: string;
}

function readStoredCertMeta(): StoredCertificateMeta | null {
  ensureDataDir();
  if (!CERT_META_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho inválido para metadados do certificado.");
  }
  if (!fs.existsSync(CERT_META_FILE)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(CERT_META_FILE, "utf8")) as StoredCertificateMeta;
    if (!parsed || !parsed.validadeFim) return null;
    const now = Date.now();
    const endMs = new Date(parsed.validadeFim).getTime();
    const startMs = new Date(parsed.validadeInicio).getTime();
    return {
      ...parsed,
      valido: now >= startMs && now <= endMs,
      diasRestantes: Math.ceil((endMs - now) / 86400000),
    };
  } catch {
    return null;
  }
}

function writeStoredCertMeta(meta: StoredCertificateMeta | null): void {
  ensureDataDir();
  if (!CERT_META_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho inválido para metadados do certificado.");
  }
  if (!meta) {
    if (fs.existsSync(CERT_META_FILE)) fs.unlinkSync(CERT_META_FILE);
    return;
  }
  const tmpFile = path.resolve(DATA_DIR, `certificate.${process.pid}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho temporário inválido.");
  }
  fs.writeFileSync(tmpFile, JSON.stringify(meta, null, 2), "utf8");
  fs.renameSync(tmpFile, CERT_META_FILE);
}

interface StoredPixWebhookEvent {
  id: string;
  receivedAt: string;
  txid: string;
  endToEndId: string;
  valor: number;
  pagador: string;
  documentoRef: string;
  lancamentoId: string;
  evento: string;
  supabaseUpdated: boolean;
  supabaseMessage?: string;
}

function readPixWebhookEvents(): StoredPixWebhookEvent[] {
  ensureDataDir();
  if (!BANK_PIX_EVENTS_FILE.startsWith(DATA_DIR + path.sep)) {
    return [];
  }
  if (!fs.existsSync(BANK_PIX_EVENTS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(BANK_PIX_EVENTS_FILE, "utf8"));
    return Array.isArray(parsed) ? (parsed as StoredPixWebhookEvent[]) : [];
  } catch {
    return [];
  }
}

function appendPixWebhookEvent(event: StoredPixWebhookEvent): void {
  ensureDataDir();
  if (!BANK_PIX_EVENTS_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho inválido para eventos do webhook bancário.");
  }
  const existing = readPixWebhookEvents();
  const next = [event, ...existing].slice(0, 100);
  const tmpFile = path.resolve(DATA_DIR, `bank-pix-webhooks.${process.pid}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho temporário inválido.");
  }
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmpFile, BANK_PIX_EVENTS_FILE);
}

function verifyWebhookSecretConstantTime(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const hashProvided = crypto.createHash("sha256").update(provided, "utf8").digest();
  const hashExpected = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(hashProvided, hashExpected);
}

const aiRateBuckets = new Map<string, number[]>();
const AI_RATE_LIMIT_MAX = 60;
const AI_RATE_LIMIT_WINDOW_MS = 60 * 1000;

function aiRateLimit(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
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

const pncpHomologatedCache = new Map<string, { expiresAt: number; payload: unknown }>();
const PNCP_HOMOLOGATED_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const supabaseTokenCache = new Map<string, { user: TokenPayload; cachedAt: number }>();
const SUPABASE_TOKEN_CACHE_TTL_MS = 15 * 1000;

function getSupabaseServerConfig(): { url: string; anonKey: string } {
  const url = String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const anonKey = String(
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ""
  ).trim();
  return { url, anonKey };
}

function createRequestSupabaseClient(url: string, anonKey: string, accessToken: string): SupabaseClient {
  return createClient(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function readJwtExpMs(token: string): number {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return 0;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      exp?: number;
    };
    return typeof payload.exp === "number" ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

async function verifySupabaseAccessToken(
  token: string,
  skipCache = false
): Promise<{
  user?: TokenPayload;
  supabaseClient?: SupabaseClient;
  statusCode?: number;
  error?: string;
}> {
  const { url, anonKey } = getSupabaseServerConfig();
  if (!url || !anonKey) {
    return {
      statusCode: 503,
      error: MISSING_SUPABASE_SECRETS_MSG,
    };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return {
      statusCode: 401,
      error: "Token inválido. Autentique-se com sua conta Supabase Auth.",
    };
  }

  const now = Date.now();
  const tokenExpMs = readJwtExpMs(token);
  if (tokenExpMs > 0 && tokenExpMs <= now) {
    supabaseTokenCache.delete(token);
    return {
      statusCode: 401,
      error: "Sessão Supabase expirada. Faça login novamente.",
    };
  }

  const supabase = createRequestSupabaseClient(url, anonKey, token);

  if (!skipCache) {
    const cached = supabaseTokenCache.get(token);
    if (
      cached &&
      now - cached.cachedAt < SUPABASE_TOKEN_CACHE_TTL_MS &&
      cached.user.exp > now
    ) {
      return { user: cached.user, supabaseClient: supabase };
    }
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    const authUser = userData?.user;
    if (userErr || !authUser?.id) {
      supabaseTokenCache.delete(token);
      return {
        statusCode: 401,
        error: "Sessão Supabase inválida ou expirada. Faça login novamente.",
      };
    }

    const uid = String(authUser.id).trim();
    const email = String(authUser.email || "").trim().toLowerCase();

    // Confirma obrigatoriamente em perfis_usuarios que o usuário existe e está ativo
    const { data: prof, error: profErr } = await supabase
      .from("perfis_usuarios")
      .select("*")
      .eq("id", uid)
      .maybeSingle();

    if (profErr) {
      return {
        statusCode: 403,
        error: `Falha ao validar perfil em perfis_usuarios: ${profErr.message}`,
      };
    }

    if (!prof) {
      return {
        statusCode: 403,
        error: "Acesso negado: usuário não cadastrado em perfis_usuarios.",
      };
    }

    const profRecord = prof as Record<string, unknown>;
    if (profRecord.ativo !== true) {
      supabaseTokenCache.delete(token);
      return {
        statusCode: 403,
        error: "Acesso bloqueado: este cargo encontra-se VAGO ou inativo em perfis_usuarios.",
      };
    }

    const rawRole = String(profRecord.role ?? profRecord.perfil ?? "")
      .trim()
      .toLowerCase();
    if (rawRole !== "admin" && rawRole !== "financeiro" && rawRole !== "tecnico") {
      return {
        statusCode: 403,
        error: "Perfil de acesso inválido em perfis_usuarios.",
      };
    }

    const resolvedRole: UserRole = rawRole;
    const resolvedNome =
      String(profRecord.nome || "").trim() || email.split("@")[0] || "Usuário NEXLIC";

    const cacheUntil = Math.min(
      now + SUPABASE_TOKEN_CACHE_TTL_MS,
      tokenExpMs > now ? tokenExpMs : now + SUPABASE_TOKEN_CACHE_TTL_MS
    );

    const payload: TokenPayload = {
      sub: uid,
      email: String(profRecord.email || email || "").trim().toLowerCase(),
      nome: resolvedNome,
      cargo: String(profRecord.cargo || "").trim(),
      whatsapp: String(profRecord.whatsapp || "").trim(),
      role: resolvedRole,
      exp: cacheUntil,
    };
    supabaseTokenCache.set(token, { user: payload, cachedAt: now });
    return { user: payload, supabaseClient: supabase };
  } catch (error) {
    return {
      statusCode: 503,
      error:
        error instanceof Error
          ? `Falha ao validar token Supabase: ${error.message}`
          : "Falha ao conectar com Supabase Auth.",
    };
  }
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const { url, anonKey } = getSupabaseServerConfig();
  if (!url || !anonKey) {
    res.status(503).json({ error: MISSING_SUPABASE_SECRETS_MSG });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      error: "Autenticação necessária. Envie Authorization: Bearer <access_token do Supabase>.",
    });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Token de autenticação ausente." });
    return;
  }

  const reqPath = `${req.baseUrl || ""}${req.path || ""}`;
  const isSensitiveRbacRoute =
    reqPath.startsWith("/api/certificate") ||
    reqPath.startsWith("/api/auth") ||
    reqPath.startsWith("/api/nfe");

  const verified = await verifySupabaseAccessToken(token, isSensitiveRbacRoute);
  if (verified.user) {
    req.authUser = verified.user;
    req.supabaseClient = verified.supabaseClient;
    next();
    return;
  }

  res.status(verified.statusCode || 401).json({
    error: verified.error || "Sessão inválida ou expirada. Faça login novamente.",
  });
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== "admin") {
    res.status(403).json({ error: "Acesso restrito ao perfil Administrador." });
    return;
  }
  next();
}

function requireFinanceiroOrAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (
    !req.authUser ||
    (req.authUser.role !== "admin" && req.authUser.role !== "financeiro")
  ) {
    res.status(403).json({
      error: "Acesso restrito aos perfis Administrador ou Financeiro.",
    });
    return;
  }
  next();
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function classifyCategory(
  text: string
): "Material de Escritório" | "Material de Limpeza" | "Eletrônicos / Informática" {
  const lower = (text || "").toLowerCase();
  if (
    lower.includes("limpeza") ||
    lower.includes("higiene") ||
    lower.includes("higien") ||
    lower.includes("detergente") ||
    lower.includes("sanitár") ||
    lower.includes("sanitar")
  ) {
    return "Material de Limpeza";
  }
  if (
    lower.includes("informática") ||
    lower.includes("informatica") ||
    lower.includes("eletrôn") ||
    lower.includes("computador") ||
    lower.includes("ssd") ||
    lower.includes("monitor") ||
    lower.includes("webcam") ||
    lower.includes("impressora")
  ) {
    return "Eletrônicos / Informática";
  }
  return "Material de Escritório";
}

function sanitizeHttpUrl(raw?: string): string | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function parsePncpControlParts(
  numeroControle?: string,
  fallbackCnpj?: unknown,
  fallbackAno?: unknown,
  fallbackSeq?: unknown
): { cnpj: string; ano: number; seq: number } {
  const raw = String(numeroControle || "").trim();
  const match = raw.match(/^(\d{14})-\d+-0*(\d+)\/(\d{4})$/);
  if (match) {
    return {
      cnpj: match[1],
      seq: Math.max(1, Number(match[2]) || 1),
      ano: Number(match[3]) || new Date().getFullYear(),
    };
  }
  const cleanCnpj = String(fallbackCnpj || "").replace(/\D/g, "");
  const ano = Number(fallbackAno) || new Date().getFullYear();
  const seq = Math.max(1, Number(fallbackSeq) || 1);
  return { cnpj: cleanCnpj, ano, seq };
}

function detectPortalFromPNCP(item: Record<string, unknown>): string {
  const unidadeOrgao = (item.unidadeOrgao as Record<string, unknown>) || {};
  const ufUpper = String(unidadeOrgao.ufSigla || item.uf || "")
    .toUpperCase()
    .trim();
  const combined = `${item.sistemaOrigemNome || ""} ${item.usuarioNome || ""} ${
    item.objetoCompra || ""
  } ${item.informacaoComplementar || ""} ${item.linkSistemaOrigem || ""}`
    .toUpperCase()
    .trim();

  if (combined.includes("LICITANET")) return "Licitanet";
  if (combined.includes("BLL") || combined.includes("BOLSA DE LICITA")) return "BLL Compras";
  if (combined.includes("BNC") || combined.includes("BOLSA NACIONAL")) return "BNC";
  if (
    combined.includes("PORTAL DE COMPRAS PUBLICAS") ||
    combined.includes("PORTAL DE COMPRAS PÚBLICAS") ||
    combined.includes("PORTALDECOMPRASPUBLICAS")
  ) {
    return "Portal de Compras Públicas";
  }
  if (
    combined.includes("LICITACOES-E") ||
    combined.includes("LICITAÇÕES-E") ||
    combined.includes("BANCO DO BRASIL")
  ) {
    return "Licitações-e (BB)";
  }
  if (
    combined.includes("COMPRASNET BA") ||
    combined.includes("COMPRASNET.BA") ||
    (ufUpper === "BA" && combined.includes("COMPRASNET"))
  ) {
    return "ComprasNet BA";
  }
  if (combined.includes("COMPRAS.GOV") || combined.includes("COMPRASNET")) {
    return "Compras.gov.br";
  }
  return "PNCP";
}

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    res.setHeader("X-XSS-Protection", "0");
    next();
  });
  app.use(express.json({ limit: "25mb" }));

  const startupSb = getSupabaseServerConfig();
  if (!startupSb.url || !startupSb.anonKey) {
    console.warn(`[NEXLIC] ${MISSING_SUPABASE_SECRETS_MSG}`);
  }

  // Healthcheck (público)
  app.get("/api/health", (_req, res) => {
    const sb = getSupabaseServerConfig();
    const configured = Boolean(sb.url && sb.anonKey);
    res.json({
      ok: true,
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      supabaseAuthConfigured: configured,
      bankWebhookSecretConfigured: Boolean(String(process.env.BANK_WEBHOOK_SECRET || "").trim()),
      message: configured ? undefined : MISSING_SUPABASE_SECRETS_MSG,
    });
  });

  // Status de autenticação (público)
  app.get("/api/auth/status", (_req, res) => {
    const sb = getSupabaseServerConfig();
    const configured = Boolean(sb.url && sb.anonKey);
    res.json({
      mode: "supabase-jwt",
      initialized: configured,
      supabaseAuthConfigured: configured,
      message: configured ? undefined : MISSING_SUPABASE_SECRETS_MSG,
    });
  });

  // Webhook Pix / Cobrança Bancária (público de login, protegido por x-webhook-secret em tempo constante)
  app.post("/api/webhooks/bank-pix", async (req: Request, res: Response) => {
    const expectedSecret = String(process.env.BANK_WEBHOOK_SECRET || "").trim();
    const providedHeader = String(req.headers["x-webhook-secret"] || "").trim();
    if (!expectedSecret || !verifyWebhookSecretConstantTime(providedHeader, expectedSecret)) {
      res.status(401).json({
        error: !expectedSecret
          ? "Webhook não autorizado: segredo BANK_WEBHOOK_SECRET não configurado."
          : "Cabeçalho x-webhook-secret inválido ou ausente.",
      });
      return;
    }

    try {
      const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<
        string,
        unknown
      >;
      const pixList = Array.isArray(body.pix)
        ? (body.pix as Array<Record<string, unknown>>)
        : [body];
      const firstPix = pixList[0] || body;

      const txid = String(firstPix.txid || body.txid || body.identificador || "").trim();
      const endToEndId = String(
        firstPix.endToEndId || firstPix.e2eid || body.endToEndId || ""
      ).trim();
      const lancamentoId = String(
        body.lancamentoId || firstPix.lancamentoId || body.idLancamento || ""
      ).trim();
      const documentoRef = String(
        body.documentoRef || firstPix.documentoRef || txid || endToEndId || ""
      ).trim();
      const valor = Number(firstPix.valor ?? body.valor ?? 0) || 0;
      const pagadorObj = (firstPix.pagador || body.pagador || {}) as Record<string, unknown>;
      const pagador =
        typeof firstPix.pagador === "string"
          ? firstPix.pagador
          : String(pagadorObj.nome || body.pagadorNome || "Pagador Pix");
      const evento = String(body.evento || firstPix.evento || "pix_recebido").trim();

      let supabaseUpdated = false;
      let supabaseMessage: string | undefined;

      const sbUrl = getSupabaseServerConfig().url;
      const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
      if (sbUrl && serviceRoleKey && (lancamentoId || documentoRef || txid)) {
        try {
          const adminClient = createClient(sbUrl, serviceRoleKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const todayIso = new Date().toISOString().slice(0, 10);
          const updatePatch = {
            status: "Liquidado",
            data_liquidacao: todayIso,
            conciliado_bancario: true,
            data_conciliacao: todayIso,
            extrato_ref: endToEndId || txid || `PIX-${Date.now()}`,
            atualizado_em: new Date().toISOString(),
          };

          let updatedCount = 0;
          if (lancamentoId) {
            const { data } = await adminClient
              .from("financeiro_lancamentos")
              .update(updatePatch)
              .eq("id", lancamentoId)
              .select("id");
            updatedCount = Array.isArray(data) ? data.length : 0;
          }
          if (updatedCount === 0 && documentoRef) {
            const { data } = await adminClient
              .from("financeiro_lancamentos")
              .update(updatePatch)
              .eq("documento_ref", documentoRef)
              .eq("status", "Pendente")
              .select("id");
            updatedCount = Array.isArray(data) ? data.length : 0;
          }
          if (updatedCount === 0 && txid) {
            const { data } = await adminClient
              .from("financeiro_lancamentos")
              .update(updatePatch)
              .eq("extrato_ref", txid)
              .eq("status", "Pendente")
              .select("id");
            updatedCount = Array.isArray(data) ? data.length : 0;
          }

          supabaseUpdated = updatedCount > 0;
          supabaseMessage =
            updatedCount > 0
              ? `${updatedCount} lançamento(s) marcado(s) como Liquidado no Supabase.`
              : "Evento registrado; nenhum lançamento pendente correspondente encontrado.";
        } catch (sbErr) {
          supabaseMessage =
            sbErr instanceof Error ? sbErr.message : "Falha ao atualizar lançamento no Supabase.";
        }
      } else {
        supabaseMessage = "Recebimento registrado no servidor para conciliação no Painel Financeiro.";
      }

      const stored: StoredPixWebhookEvent = {
        id: `pix-${crypto.randomUUID().slice(0, 8)}`,
        receivedAt: new Date().toISOString(),
        txid,
        endToEndId,
        valor,
        pagador,
        documentoRef,
        lancamentoId,
        evento,
        supabaseUpdated,
        supabaseMessage,
      };
      appendPixWebhookEvent(stored);

      res.status(200).json({
        ok: true,
        event: stored,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha ao processar webhook bancário.";
      res.status(500).json({ error: msg });
    }
  });

  // Barreira global: todas as demais rotas /api/* exigem Authorization: Bearer <access_token do Supabase>
  app.use("/api", (req, res, next) => {
    if (
      req.path === "/health" ||
      req.path === "/auth/status" ||
      req.path === "/webhooks/bank-pix"
    ) {
      next();
      return;
    }
    void requireAuth(req as AuthenticatedRequest, res, next);
  });

  app.get(
    "/api/webhooks/bank-pix/status",
    requireAuth,
    requireFinanceiroOrAdmin,
    (_req: AuthenticatedRequest, res) => {
      const events = readPixWebhookEvents();
      res.json({
        secretConfigured: Boolean(String(process.env.BANK_WEBHOOK_SECRET || "").trim()),
        serviceRoleConfigured: Boolean(String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim()),
        recentEvents: events.slice(0, 20),
      });
    }
  );

  app.get("/api/auth/me", requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.authUser!;
    res.json({
      user: {
        id: auth.sub,
        nome: auth.nome,
        email: auth.email,
        whatsapp: auth.whatsapp,
        cargo: auth.cargo,
        role: auth.role,
        isDefaultApprover: auth.role === "admin" || auth.role === "financeiro",
      },
    });
  });

  // List team directory strictly from perfis_usuarios (Admin only)
  app.get(
    "/api/auth/users",
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res) => {
      try {
        if (!req.supabaseClient) {
          res.status(503).json({ error: MISSING_SUPABASE_SECRETS_MSG });
          return;
        }
        const { data, error } = await req.supabaseClient
          .from("perfis_usuarios")
          .select("*")
          .order("nome", { ascending: true });

        if (error || !Array.isArray(data)) {
          res.status(503).json({
            error: error?.message || "Falha ao consultar tabela perfis_usuarios no Supabase.",
          });
          return;
        }

        const users = data.map((row) => {
          const r = row as Record<string, unknown>;
          const roleRaw = String(r.role ?? r.perfil ?? "tecnico").toLowerCase();
          const resolvedRole: UserRole =
            roleRaw === "admin" || roleRaw === "financeiro" || roleRaw === "tecnico"
              ? roleRaw
              : "tecnico";
          return {
            id: String(r.id || ""),
            nome: String(r.nome || ""),
            email: String(r.email || ""),
            whatsapp: String(r.whatsapp || ""),
            cargo: String(r.cargo || ""),
            role: resolvedRole,
            ativo: r.ativo === true,
            ultimoAcesso: r.ultimo_acesso ? String(r.ultimo_acesso) : undefined,
            createdAt: r.created_at ? String(r.created_at) : undefined,
            isDefaultApprover: resolvedRole === "admin" || resolvedRole === "financeiro",
          };
        });
        res.json({ users });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao listar usuários.";
        res.status(500).json({ error: msg });
      }
    }
  );

  // Legacy local user provisioning disabled — managed strictly via Supabase Auth + perfis_usuarios
  app.post("/api/auth/users", requireAuth, requireAdmin, (_req: AuthenticatedRequest, res) => {
    res.status(410).json({
      error:
        "Cadastro local desativado por segurança. Crie o usuário no Supabase Authentication e vincule o perfil em perfis_usuarios.",
    });
  });

  app.delete("/api/auth/users/:id", requireAuth, requireAdmin, (_req: AuthenticatedRequest, res) => {
    res.status(410).json({
      error:
        "Exclusão local desativada por segurança. Utilize o controle Ativo / Vago (Inativo) na tabela perfis_usuarios.",
    });
  });

  // =========================================================================
  // PROTECTED BUSINESS ROUTES (AI + PNCP)
  // =========================================================================

  // Analyze bid / edital (supports raw pasted text, PDF upload base64, or metadata)
  app.post("/api/analyze-bid", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const {
      editalText,
      organ,
      number,
      portal,
      sessionDate,
      pdfBase64,
      defaultImposto,
      defaultMargem,
    } = req.body ?? {};

    const hasText = typeof editalText === "string" && editalText.trim().length > 0;
    const hasPdf = typeof pdfBase64 === "string" && pdfBase64.length > 0;
    const hasMeta = Boolean(organ && number);

    if (!hasText && !hasPdf && !hasMeta) {
      res.status(400).json({
        error: "Cole o texto do edital ou anexe um arquivo PDF para análise.",
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no painel Settings > Secrets.",
      });
      return;
    }

    try {
      const promptText = `Você é um especialista sênior em licitações públicas brasileiras (Lei 14.133/2021).
Extraia os dados estruturados deste edital/aviso de licitação ou arquivo PDF anexado e gere um termoBusca limpo e curto (para pesquisa no Mercado Livre e Google Shopping) para cada item.

Contexto adicional informado:
- Portal selecionado: ${String(portal || "Compras.gov.br")}
${organ ? `- Órgão: ${String(organ)}` : ""}
${number ? `- Número: ${String(number)}` : ""}
${sessionDate ? `- Data da Sessão: ${String(sessionDate)}` : ""}

${hasText ? `TEXTO DO EDITAL / TERMO DE REFERÊNCIA:\n${String(editalText)}` : ""}`;

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [{ text: promptText }];

      if (hasPdf) {
        const cleanBase64 = pdfBase64.includes(",") ? pdfBase64.split(",")[1] : pdfBase64;
        parts.unshift({
          inlineData: {
            mimeType: "application/pdf",
            data: cleanBase64,
          },
        });
      }

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: { parts },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              orgao: { type: Type.STRING },
              numeroPregao: { type: Type.STRING },
              objeto: { type: Type.STRING },
              valorEstimado: { type: Type.NUMBER },
              criterioJulgamento: { type: Type.STRING },
              riscos: {
                type: Type.OBJECT,
                properties: {
                  qualificacaoTecnica: { type: Type.STRING },
                  amostras: { type: Type.STRING },
                  entregaGarantia: { type: Type.STRING },
                  alertasCriticos: { type: Type.STRING },
                },
                required: [
                  "qualificacaoTecnica",
                  "amostras",
                  "entregaGarantia",
                  "alertasCriticos",
                ],
              },
              itens: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    numero: { type: Type.NUMBER },
                    descricao: { type: Type.STRING },
                    unidade: { type: Type.STRING },
                    qtd: { type: Type.NUMBER },
                    valorRef: { type: Type.NUMBER },
                    termoBusca: { type: Type.STRING },
                  },
                  required: ["numero", "descricao", "unidade", "qtd", "valorRef", "termoBusca"],
                },
              },
            },
            required: [
              "orgao",
              "numeroPregao",
              "objeto",
              "valorEstimado",
              "criterioJulgamento",
              "riscos",
              "itens",
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      const imp = Number(defaultImposto) || 6;
      const marg = Number(defaultMargem) || 18;

      const itens = (Array.isArray(parsed.itens) ? parsed.itens : []).map(
        (it: Record<string, unknown>, idx: number) => ({
          id: `it-${Date.now()}-${idx}`,
          numero: Number(it.numero) || idx + 1,
          descricao: String(it.descricao || "Item do edital"),
          unidade: String(it.unidade || "UN"),
          qtd: Number(it.qtd) || 1,
          valorRef: Number(it.valorRef) || 0,
          termoBusca: String(it.termoBusca || String(it.descricao || "").slice(0, 40)),
          custoFornecedor: 0,
          frete: 0,
          impostoPerc: imp,
          margemPerc: marg,
          marcaModelo: "",
          concorrenteAtual: 0,
          meuLanceAtual: 0,
        })
      );

      res.json({
        orgao: String(parsed.orgao || organ || "Órgão Licitante"),
        numeroPregao: String(parsed.numeroPregao || number || "Dispensa / Pregão"),
        objeto: String(parsed.objeto || "Objeto extraído do edital"),
        valorEstimado: Number(parsed.valorEstimado) || 0,
        criterioJulgamento: String(parsed.criterioJulgamento || "Menor Preço por Item"),
        riscos: parsed.riscos || {
          qualificacaoTecnica:
            "Regularidade fiscal completa (Federal, Estadual, Municipal, FGTS e CNDT).",
          amostras: "Confirmar marca e modelo compatíveis na proposta.",
          entregaGarantia: "Conforme Termo de Referência do edital.",
          alertasCriticos: "Conferir prazo de envio de proposta readequada no portal.",
        },
        itens,
      });
    } catch (error) {
      console.error("Erro ao analisar edital com Gemini:", error);
      const message = error instanceof Error ? error.message : "Erro ao processar edital com IA.";
      res.status(500).json({ error: message });
    }
  });

  // Audit marketplace ad compatibility against edital specification
  app.post("/api/audit-ad", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const { itemDescription, adText } = req.body ?? {};
    if (!itemDescription || !adText) {
      res.status(400).json({ error: "Informe a especificação do edital e o texto do anúncio." });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no painel Settings > Secrets.",
      });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Você é um pregoeiro técnico e analista de licitações especialista na Lei 14.133/2021.
Compare rigorosamente a especificação exigida pelo edital com o anúncio comercial fornecido pelo licitante.
Identifique compatibilidades, divergências de dimensões, voltagem, capacidade, certificação ou risco de desclassificação.

ESPECIFICAÇÃO DO EDITAL:
${String(itemDescription)}

ANÚNCIO DO MERCADO / FORNECEDOR:
${String(adText)}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verdict: {
                type: Type.STRING,
                enum: ["ATENDE 100%", "ATENDE COM RESSALVAS", "NÃO ATENDE"],
              },
              explanation: { type: Type.STRING },
            },
            required: ["verdict", "explanation"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (error) {
      console.error("Erro ao auditar anúncio com Gemini:", error);
      const message = error instanceof Error ? error.message : "Erro ao auditar compatibilidade.";
      res.status(500).json({ error: message });
    }
  });

  // Server-side proxy for PNCP Public API
  app.get("/api/pncp/opportunities", requireAuth, async (_req: AuthenticatedRequest, res) => {
    const req = _req;
    const rawMin = String(req.query.minValue ?? "").trim();
    const rawMax = String(req.query.maxValue ?? "").trim();
    const minVal = rawMin !== "" && Number.isFinite(Number(rawMin)) && Number(rawMin) > 0 ? Number(rawMin) : null;
    const maxVal = rawMax !== "" && Number.isFinite(Number(rawMax)) && Number(rawMax) > 0 ? Number(rawMax) : null;
    const ufRaw = String(req.query.uf || "TODOS").trim().toUpperCase();
    const ufFilter = ufRaw === "TODOS" || /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "TODOS";
    const ibgeRaw = String(req.query.codigoMunicipioIbge || "").replace(/\D/g, "");
    const ibgeFilter = /^\d{7}$/.test(ibgeRaw) ? ibgeRaw : "";
    const modRaw = String(req.query.modalidade || "8").trim().toUpperCase();
    const portalFilter = String(req.query.portal || "TODOS");
    const nicheFilter = String(req.query.niche || "TODOS");
    const keyword = String(req.query.keyword || "").trim().toLowerCase();
    const orgaoFilter = String(req.query.orgao || "").trim().toLowerCase();
    const page = Math.max(1, Math.floor(Number(req.query.pagina) || 1));
    const requestedSize = Math.floor(Number(req.query.tamanhoPagina) || 50);
    const pageSize = requestedSize === 25 ? 25 : Math.min(50, Math.max(10, requestedSize));

    const parseYyyyMmDd = (raw: unknown): Date | null => {
      const clean = String(raw || "").replace(/[^0-9]/g, "");
      if (clean.length !== 8) return null;
      const y = Number(clean.slice(0, 4));
      const m = Number(clean.slice(4, 6)) - 1;
      const d = Number(clean.slice(6, 8));
      const dt = new Date(y, m, d);
      return Number.isNaN(dt.getTime()) ? null : dt;
    };

    try {
      const today = new Date();
      const sevenDaysAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
      const startDt = parseYyyyMmDd(req.query.dataInicial) || sevenDaysAgo;
      const endDt = parseYyyyMmDd(req.query.dataFinal) || today;
      const minDate = startDt <= endDt ? startDt : endDt;
      const maxDate = startDt <= endDt ? endDt : startDt;
      const fmtDate = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
      const ufParam = ufFilter && ufFilter !== "TODOS" ? `&uf=${encodeURIComponent(ufFilter)}` : "";
      const ibgeParam = ibgeFilter ? `&codigoMunicipioIbge=${encodeURIComponent(ibgeFilter)}` : "";
      const modCodes = modRaw === "TODOS" ? ["8", "6"] : [/^\d+$/.test(modRaw) ? modRaw : "8"];

      const fetchModalidade = async (code: string, sizeToUse: number) => {
        const apiUrl = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmtDate(
          minDate
        )}&dataFinal=${fmtDate(maxDate)}&codigoModalidadeContratacao=${encodeURIComponent(
          code
        )}${ufParam}${ibgeParam}&pagina=${page}&tamanhoPagina=${sizeToUse}`;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
          const upstream = await fetch(apiUrl, {
            headers: { Accept: "application/json" },
            signal: controller.signal,
          });
          if (!upstream.ok) {
            throw new Error(`PNCP retornou status ${upstream.status}`);
          }
          const payload = (await upstream.json()) as {
            data?: Array<Record<string, unknown>>;
            totalPaginas?: number;
            totalRegistros?: number;
          };
          return {
            rows: Array.isArray(payload.data) ? payload.data : [],
            totalPaginas: Number(payload.totalPaginas) || 1,
            totalRegistros: Number(payload.totalRegistros) || (Array.isArray(payload.data) ? payload.data.length : 0),
          };
        } finally {
          clearTimeout(timeout);
        }
      };

      let effectivePageSize = pageSize;
      let settled = await Promise.allSettled(modCodes.map((code) => fetchModalidade(code, effectivePageSize)));
      if (settled.every((r) => r.status === "rejected") && effectivePageSize > 25) {
        effectivePageSize = 25;
        settled = await Promise.allSettled(modCodes.map((code) => fetchModalidade(code, 25)));
      }

      const combinedRows: Array<Record<string, unknown>> = [];
      const seenKeys = new Set<string>();
      let maxTotalPages = 1;
      let sumTotalRecords = 0;

      for (const result of settled) {
        if (result.status === "fulfilled") {
          maxTotalPages = Math.max(maxTotalPages, result.value.totalPaginas || 1);
          sumTotalRecords += result.value.totalRegistros || 0;
          for (const row of result.value.rows) {
            const key = String(
              row.numeroControlePNCP || `${row.anoCompra}-${row.sequencialCompra}-${row.objetoCompra}`
            );
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              combinedRows.push(row);
            }
          }
        }
      }

      if (settled.every((r) => r.status === "rejected")) {
        throw new Error("PNCP indisponível no momento");
      }

      const mapped = combinedRows
        .filter((c) => {
          const val = Number(c.valorTotalEstimado) || 0;
          if (minVal !== null && val < minVal) return false;
          if (maxVal !== null && val > maxVal) return false;
          return true;
        })
        .map((c, idx) => {
          const orgaoEntidade = (c.orgaoEntidade as Record<string, unknown>) || {};
          const unidadeOrgao = (c.unidadeOrgao as Record<string, unknown>) || {};
          const obj = String(c.objetoCompra || "Aquisição de materiais.");
          const cat = classifyCategory(obj);
          const portalDetected = detectPortalFromPNCP(c);
          const numeroControle = String(c.numeroControlePNCP || "");
          const parsedParts = parsePncpControlParts(
            numeroControle,
            orgaoEntidade.cnpj,
            c.anoCompra,
            Number(c.sequencialCompra) || idx + 1
          );
          const exactPncpUrl =
            parsedParts.cnpj.length === 14
              ? `https://pncp.gov.br/app/editais/${parsedParts.cnpj}/${parsedParts.ano}/${parsedParts.seq}`
              : "https://pncp.gov.br/app/editais";
          const linkSistemaOrigem = sanitizeHttpUrl(String(c.linkSistemaOrigem || "")) || undefined;
          const amparoObj =
            typeof c.amparoLegal === "object" && c.amparoLegal !== null
              ? (c.amparoLegal as Record<string, unknown>)
              : null;
          const fontesList = Array.isArray(c.fontesOrcamentarias)
            ? (c.fontesOrcamentarias as Array<Record<string, unknown>>)
            : [];

          return {
            id: numeroControle || `pncp-${idx}`,
            numeroControlePNCP:
              numeroControle || `${parsedParts.cnpj}-1-${parsedParts.seq}/${parsedParts.ano}`,
            cnpjOrgao: parsedParts.cnpj,
            anoCompra: parsedParts.ano,
            sequencialCompra: parsedParts.seq,
            orgao: String(orgaoEntidade.razaoSocial || "Órgão Público"),
            uf: String(unidadeOrgao.ufSigla || (ufFilter !== "TODOS" ? ufFilter : "BR")),
            municipio: String(unidadeOrgao.municipioNome || "Município"),
            unidadeCodigo: String(unidadeOrgao.codigoUnidade || ""),
            unidadeNome: String(unidadeOrgao.nomeUnidade || ""),
            portal: portalDetected,
            modalidade: String(c.modalidadeNome || "Dispensa Eletrônica"),
            amparoLegal: amparoObj
              ? String(amparoObj.nome || amparoObj.descricao || "")
              : String(c.amparoLegalNome || ""),
            tipoInstrumento: String(c.tipoInstrumentoConvocatorioNome || ""),
            modoDisputa: String(c.modoDisputaNome || ""),
            srp: c.srp === true,
            fonteOrcamentaria: String(
              fontesList[0]?.nome || c.fonteOrcamentariaNome || ""
            ),
            situacaoCompra: String(c.situacaoCompraNome || ""),
            sistemaOrigemNome: String(c.sistemaOrigemNome || c.usuarioNome || ""),
            objeto: obj,
            informacaoComplementar: String(c.informacaoComplementar || ""),
            categoria: cat,
            valorEstimado: Number(c.valorTotalEstimado) || 0,
            valorHomologado:
              c.valorTotalHomologado != null && Number.isFinite(Number(c.valorTotalHomologado))
                ? Number(c.valorTotalHomologado)
                : undefined,
            dataPublicacaoPncp: c.dataPublicacaoPncp ? String(c.dataPublicacaoPncp) : undefined,
            dataAberturaProposta: c.dataAberturaProposta ? String(c.dataAberturaProposta) : undefined,
            dataEncerramento: c.dataEncerramentoProposta
              ? String(c.dataEncerramentoProposta)
              : new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
            linkPncp: exactPncpUrl,
            linkSistemaOrigem,
            itensSugeridos: [],
          };
        })
        .filter((item) => {
          const matchPortal = portalFilter === "TODOS" || item.portal === portalFilter;
          const matchNiche = nicheFilter === "TODOS" || item.categoria === nicheFilter;
          const matchKw =
            !keyword ||
            item.objeto.toLowerCase().includes(keyword) ||
            item.orgao.toLowerCase().includes(keyword);
          const matchOrgao =
            !orgaoFilter ||
            item.orgao.toLowerCase().includes(orgaoFilter) ||
            item.cnpjOrgao.toLowerCase().includes(orgaoFilter) ||
            (item.unidadeNome || "").toLowerCase().includes(orgaoFilter);
          return matchPortal && matchNiche && matchKw && matchOrgao;
        });

      res.json({
        source: "live",
        apiSource: "API Oficial PNCP (pncp.gov.br)",
        consultedAt: new Date().toISOString(),
        opportunities: mapped,
        page,
        pageSize: effectivePageSize,
        totalPages: maxTotalPages,
        totalRecords: sumTotalRecords || mapped.length,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Falha ao consultar PNCP";
      res.status(502).json({
        source: "unavailable",
        error: msg,
        opportunities: [],
      });
    }
  });

  // Server-side proxy for PNCP contract items
  app.get("/api/pncp/items", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.query.cnpj || "").replace(/\D/g, "");
    const ano = String(req.query.ano || "").replace(/\D/g, "");
    const rawSeq = String(req.query.sequencial || "").replace(/\D/g, "");

    if (!/^\d{14}$/.test(cnpj) || !/^\d{4}$/.test(ano) || !/^\d+$/.test(rawSeq)) {
      res.status(400).json({ error: "Parâmetros cnpj (14 dígitos), ano e sequencial numéricos são obrigatórios." });
      return;
    }

    const sequencial = String(Math.max(1, Number(rawSeq)));
    try {
      const endpoint = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/itens?pagina=1&tamanhoPagina=200`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const upstream = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: "Itens não disponíveis via API PNCP.", items: [] });
        return;
      }
      const rawItems = await upstream.json();
      const list = Array.isArray(rawItems) ? rawItems : Array.isArray((rawItems as { data?: unknown[] })?.data) ? (rawItems as { data: unknown[] }).data : [];
      const items = list.map((it, idx) => {
        const rec = (it as Record<string, unknown>) || {};
        const qtd = Number(rec.quantidade) || 1;
        const unit = Number(rec.valorUnitarioEstimado) || 0;
        const total = Number(rec.valorTotal) || unit * qtd;
        return {
          numeroItem: Number(rec.numeroItem) || idx + 1,
          descricao: String(rec.descricao || `Item ${idx + 1}`),
          materialOuServicoNome: String(rec.materialOuServicoNome || ""),
          quantidade: qtd,
          unidadeMedida: String(rec.unidadeMedida || "UN"),
          valorUnitarioEstimado: unit,
          valorTotal: total,
          situacaoCompraItemNome: String(rec.situacaoCompraItemNome || ""),
          criterioJulgamentoNome: String(rec.criterioJulgamentoNome || ""),
          ncm: String(rec.ncmNbsCodigo || rec.ncm || ""),
        };
      });
      res.json({ items });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao consultar itens do PNCP";
      res.status(502).json({ error: msg, items: [] });
    }
  });

  // Server-side proxy for PNCP document attachments
  app.get("/api/pncp/files", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.query.cnpj || "").replace(/\D/g, "");
    const ano = String(req.query.ano || "").replace(/\D/g, "");
    const rawSeq = String(req.query.sequencial || "").replace(/\D/g, "");

    if (!/^\d{14}$/.test(cnpj) || !/^\d{4}$/.test(ano) || !/^\d+$/.test(rawSeq)) {
      res.status(400).json({ error: "Parâmetros cnpj (14 dígitos), ano e sequencial numéricos são obrigatórios." });
      return;
    }

    const sequencial = String(Math.max(1, Number(rawSeq)));
    try {
      const endpoint = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const upstream = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: "Sem anexos disponíveis via API PNCP.", files: [] });
        return;
      }
      const rawFiles = await upstream.json();
      const list = Array.isArray(rawFiles) ? rawFiles : [];
      const files = list.map((f, idx) => {
        const rec = (f as Record<string, unknown>) || {};
        const seqDoc = Number(rec.sequencialDocumento) || idx + 1;
        const fallbackDownload = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos/${seqDoc}`;
        const safeUrl =
          sanitizeHttpUrl(String(rec.url || rec.uri || "")) || fallbackDownload;
        return {
          sequencialDocumento: seqDoc,
          titulo: String(rec.titulo || rec.nomeArquivo || `Documento ${seqDoc}`),
          tipoDocumentoNome: String(rec.tipoDocumentoNome || "Anexo PNCP"),
          dataPublicacaoPncp: rec.dataPublicacaoPncp ? String(rec.dataPublicacaoPncp) : undefined,
          downloadUrl: safeUrl,
        };
      });
      res.json({ files });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao consultar anexos do PNCP";
      res.status(502).json({ error: msg, files: [] });
    }
  });

  // Read compliance certificate/document with Gemini AI and extract expiration date
  app.post("/api/read-compliance-doc", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const { fileBase64, mimeType, fileName, docName } = req.body ?? {};
    const allowedMime = [
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp",
      "text/plain",
    ];
    const normalizedMime = String(mimeType || "").toLowerCase();

    if (typeof fileBase64 !== "string" || !fileBase64.length || !allowedMime.includes(normalizedMime)) {
      res.status(400).json({
        error: "Envie um documento válido em PDF, PNG, JPG, WEBP ou TXT.",
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no painel Settings > Secrets.",
      });
      return;
    }

    try {
      const cleanBase64 = fileBase64.includes(",") ? fileBase64.split(",")[1] : fileBase64;
      const promptText = `Você é um analista jurídico e fiscal especialista em habilitação documental de licitações públicas (Lei 14.133/2021).
Leia o documento/certidão anexado e extraia com precisão:
- nome: nome oficial da certidão ou documento (ex: Certidão Negativa de Débitos Federais, CRF FGTS, CNDT, Contrato Social).
- orgaoEmissor: órgão ou instituição emissora.
- emissao: data de emissão no formato exato YYYY-MM-DD (se não constar, use a data atual).
- validade: data de validade/vencimento no formato exato YYYY-MM-DD. Se o documento for indeterminado (ex: Contrato Social ou Cartão CNPJ sem validade), retorne "2030-12-31" e explique em observacao.
- codigoAutenticacao: código de controle/autenticidade/chave se houver, senão "".
- observacao: resumo curto da situação encontrada (ex: "Certidão Negativa válida", "Positiva com efeitos de negativa", "Prazo indeterminado").

Contexto do arquivo:
- Arquivo: ${String(fileName || "documento")}
${docName ? `- Slot esperado: ${String(docName)}` : ""}`;

      const parts =
        normalizedMime === "text/plain"
          ? [{ text: `${promptText}\n\nCONTEÚDO:\n${Buffer.from(cleanBase64, "base64").toString("utf8")}` }]
          : [
              { inlineData: { mimeType: normalizedMime, data: cleanBase64 } },
              { text: promptText },
            ];

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: { parts },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              nome: { type: Type.STRING },
              orgaoEmissor: { type: Type.STRING },
              emissao: { type: Type.STRING },
              validade: { type: Type.STRING },
              codigoAutenticacao: { type: Type.STRING },
              observacao: { type: Type.STRING },
            },
            required: ["nome", "orgaoEmissor", "emissao", "validade", "codigoAutenticacao", "observacao"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim()) as Record<string, unknown>;
      const validIso = (val: unknown, fallback: string) => {
        const s = String(val || "").trim();
        return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : fallback;
      };
      const todayIso = new Date().toISOString().slice(0, 10);

      res.json({
        nome: String(parsed.nome || docName || fileName || "Documento Anexado"),
        orgaoEmissor: String(parsed.orgaoEmissor || "Órgão Emissor"),
        emissao: validIso(parsed.emissao, todayIso),
        validade: validIso(parsed.validade, todayIso),
        codigoAutenticacao: String(parsed.codigoAutenticacao || ""),
        observacao: String(parsed.observacao || "Leitura concluída via IA."),
      });
    } catch (error) {
      console.error("Erro ao ler validade de documento com Gemini:", error);
      const message = error instanceof Error ? error.message : "Erro ao processar documento.";
      res.status(500).json({ error: message });
    }
  });

  // Digital Certificate A1 (.pfx / .p12) inspection & metadata status (Financeiro / Admin)
  app.get(
    "/api/certificate/status",
    requireAuth,
    requireFinanceiroOrAdmin,
    (_req: AuthenticatedRequest, res) => {
      res.json({ certificate: readStoredCertMeta() });
    }
  );

  app.post(
    "/api/certificate/inspect",
    requireAuth,
    requireFinanceiroOrAdmin,
    (req: AuthenticatedRequest, res) => {
      const pfxBase64 = String(req.body?.pfxBase64 || "");
      const password = String(req.body?.password || "");
      const fileName = String(req.body?.fileName || "certificado.pfx").trim();

      if (!pfxBase64 || !password) {
        res.status(400).json({ error: "Selecione o arquivo .pfx/.p12 e informe a senha do certificado." });
        return;
      }

      try {
        const cleanB64 = pfxBase64.includes(",") ? pfxBase64.split(",")[1] : pfxBase64;
        const derBytes = forge.util.decode64(cleanB64);
        if (derBytes.length > 5 * 1024 * 1024) {
          res.status(400).json({ error: "Arquivo de certificado excede o limite de 5 MB." });
          return;
        }

        const p12Asn1 = forge.asn1.fromDer(derBytes);
        const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, password);
        const certBags = p12.getBags({ bagType: forge.pki.oids.certBag });
        const bags = certBags[forge.pki.oids.certBag] || [];
        const primaryBag = bags.find((b) => Boolean(b.cert));

        if (!primaryBag?.cert) {
          res.status(400).json({ error: "Nenhum certificado X.509 válido encontrado no arquivo." });
          return;
        }

        const cert = primaryBag.cert;
        const getAttr = (attrs: forge.pki.CertificateField[], name: string) =>
          String(attrs.find((a) => a.shortName === name || a.name === name)?.value || "");

        const cn = getAttr(cert.subject.attributes, "CN") || "Titular não identificado";
        const issuerCn =
          getAttr(cert.issuer.attributes, "CN") ||
          getAttr(cert.issuer.attributes, "O") ||
          "Autoridade Certificadora";
        const issuerText = cert.issuer.attributes.map((a) => String(a.value || "")).join(" ");
        const subjectText = cert.subject.attributes.map((a) => String(a.value || "")).join(" ");

        const cnpjMatch = `${cn} ${subjectText}`.match(/\d{14}/);
        const formattedCnpj = cnpjMatch
          ? cnpjMatch[0].replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")
          : "";

        const notBefore = cert.validity.notBefore.toISOString();
        const notAfter = cert.validity.notAfter.toISOString();
        const now = Date.now();
        const endMs = cert.validity.notAfter.getTime();
        const startMs = cert.validity.notBefore.getTime();

        const meta: StoredCertificateMeta = {
          id: `cert-${crypto.randomUUID().slice(0, 8)}`,
          fileName,
          titular: cn.split(":")[0].trim(),
          cnpjTitular: formattedCnpj,
          emissor: issuerCn,
          serialNumber: cert.serialNumber || "-",
          validadeInicio: notBefore,
          validadeFim: notAfter,
          valido: now >= startMs && now <= endMs,
          diasRestantes: Math.ceil((endMs - now) / 86400000),
          icpBrasil: /icp-brasil|receita federal|rfb|ac /i.test(`${issuerText} ${issuerCn}`),
          uploadedAt: new Date().toISOString(),
        };

        writeStoredCertMeta(meta);
        res.json({ certificate: meta });
      } catch {
        res.status(400).json({
          error: "Não foi possível abrir o certificado .pfx/.p12. Verifique se o arquivo e a senha estão corretos.",
        });
      }
    }
  );

  app.delete(
    "/api/certificate",
    requireAuth,
    requireFinanceiroOrAdmin,
    (_req: AuthenticatedRequest, res) => {
      writeStoredCertMeta(null);
      res.json({ ok: true });
    }
  );

  // SSRF-safe summary of a specific PNCP purchase (metadata + items + files)
  app.get("/api/pncp/purchase-summary", requireAuth, async (req: AuthenticatedRequest, res) => {
    const rawQuery = String(req.query.numeroControle || req.query.q || "").trim();
    const urlMatch = rawQuery.match(/\/editais\/(\d{14})\/(\d{4})\/(\d+)/i);
    const rawControl = urlMatch ? "" : rawQuery;
    const rawCnpj = String(urlMatch?.[1] || req.query.cnpj || "").replace(/\D/g, "");
    const rawAno = String(urlMatch?.[2] || req.query.ano || "").replace(/\D/g, "");
    const rawSeq = String(urlMatch?.[3] || req.query.sequencial || "").replace(/\D/g, "");

    const parsed = parsePncpControlParts(rawControl, rawCnpj, rawAno, rawSeq);
    if (!/^\d{14}$/.test(parsed.cnpj) || parsed.ano < 2020 || parsed.ano > 2100 || parsed.seq < 1) {
      res.status(400).json({
        error:
          "Informe um Número de Controle PNCP válido (ex: 00000000000191-1-000123/2025) ou cnpj/ano/sequencial válidos.",
      });
      return;
    }

    const baseCompraUrl = `https://pncp.gov.br/api/consulta/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}`;
    const itensUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens?pagina=1&tamanhoPagina=200`;
    const filesUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/arquivos`;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const [compraRes, itensRes, filesRes] = await Promise.all([
        fetch(baseCompraUrl, { headers: { Accept: "application/json" }, signal: controller.signal }),
        fetch(itensUrl, { headers: { Accept: "application/json" }, signal: controller.signal }).catch(
          () => null
        ),
        fetch(filesUrl, { headers: { Accept: "application/json" }, signal: controller.signal }).catch(
          () => null
        ),
      ]);
      clearTimeout(timeout);

      if (!compraRes.ok) {
        res.status(compraRes.status === 404 ? 404 : 502).json({
          error: `Contratação não encontrada no PNCP (status ${compraRes.status}).`,
        });
        return;
      }

      const compra = (await compraRes.json()) as Record<string, unknown>;
      const orgaoEntidade = (compra.orgaoEntidade as Record<string, unknown>) || {};
      const unidadeOrgao = (compra.unidadeOrgao as Record<string, unknown>) || {};
      const rawItems = itensRes && itensRes.ok ? await itensRes.json() : [];
      const itemsList = Array.isArray(rawItems)
        ? rawItems
        : Array.isArray((rawItems as { data?: unknown[] })?.data)
          ? (rawItems as { data: unknown[] }).data
          : [];
      const rawFiles = filesRes && filesRes.ok ? await filesRes.json() : [];
      const filesList = Array.isArray(rawFiles) ? rawFiles : [];

      res.json({
        numeroControlePNCP: String(
          compra.numeroControlePNCP || `${parsed.cnpj}-1-${parsed.seq}/${parsed.ano}`
        ),
        cnpjOrgao: parsed.cnpj,
        anoCompra: parsed.ano,
        sequencialCompra: parsed.seq,
        orgao: String(orgaoEntidade.razaoSocial || "Órgão Público"),
        uf: String(unidadeOrgao.ufSigla || ""),
        municipio: String(unidadeOrgao.municipioNome || ""),
        unidadeNome: String(unidadeOrgao.nomeUnidade || ""),
        portal: detectPortalFromPNCP(compra),
        modalidade: String(compra.modalidadeNome || "Dispensa / Pregão"),
        criterioJulgamento: String(compra.criterioJulgamentoNome || "Menor Preço"),
        objeto: String(compra.objetoCompra || ""),
        informacaoComplementar: String(compra.informacaoComplementar || ""),
        valorEstimado: Number(compra.valorTotalEstimado) || 0,
        dataPublicacaoPncp: compra.dataPublicacaoPncp ? String(compra.dataPublicacaoPncp) : undefined,
        dataAberturaProposta: compra.dataAberturaProposta ? String(compra.dataAberturaProposta) : undefined,
        dataEncerramentoProposta: compra.dataEncerramentoProposta
          ? String(compra.dataEncerramentoProposta)
          : undefined,
        linkPncp: `https://pncp.gov.br/app/editais/${parsed.cnpj}/${parsed.ano}/${parsed.seq}`,
        linkSistemaOrigem: sanitizeHttpUrl(String(compra.linkSistemaOrigem || "")) || undefined,
        itens: itemsList.map((it, idx) => {
          const rec = (it as Record<string, unknown>) || {};
          const qtd = Number(rec.quantidade) || 1;
          const unit = Number(rec.valorUnitarioEstimado) || 0;
          return {
            numero: Number(rec.numeroItem) || idx + 1,
            descricao: String(rec.descricao || `Item ${idx + 1}`),
            unidade: String(rec.unidadeMedida || "UN"),
            qtd,
            valorUnitarioEstimado: unit,
            valorTotalEstimado: Number(rec.valorTotal) || unit * qtd,
          };
        }),
        arquivos: filesList.map((f, idx) => {
          const rec = (f as Record<string, unknown>) || {};
          const seqDoc = Number(rec.sequencialDocumento) || idx + 1;
          return {
            titulo: String(rec.titulo || rec.nomeArquivo || `Anexo ${seqDoc}`),
            tipoDocumentoNome: String(rec.tipoDocumentoNome || "Edital / Anexo"),
            downloadUrl:
              sanitizeHttpUrl(String(rec.url || rec.uri || "")) ||
              `https://pncp.gov.br/api/pncp/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/arquivos/${seqDoc}`,
          };
        }),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Falha ao consultar contratação no PNCP.";
      res.status(502).json({ error: msg });
    }
  });

  // Extract habilitation & document requirements from edital text/PDF (Lei 14.133/2021)
  app.post("/api/tender/extract-requirements", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const { editalText, pdfBase64, objeto, orgao, numeroPregao } = req.body ?? {};
    const hasText = typeof editalText === "string" && editalText.trim().length > 0;
    const hasPdf = typeof pdfBase64 === "string" && pdfBase64.length > 0;

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
      });
      return;
    }

    if (!hasText && !hasPdf && !objeto) {
      res.status(400).json({ error: "Informe o texto do edital, PDF ou objeto da licitação." });
      return;
    }

    try {
      const promptText = `Você é um especialista jurídico em licitações públicas brasileiras (Lei 14.133/2021).
Extraia todas as exigências de habilitação e documentos obrigatórios/complementares solicitados pelo edital abaixo, classificando cada item exatamente em uma das 4 categorias:
- "Habilitação Jurídica"
- "Fiscal, Social e Trabalhista"
- "Qualificação Técnica"
- "Qualificação Econômico-Financeira"

Quando reconhecer algum dos 6 documentos padrão da empresa, informe em documentoSugeridoId o ID correspondente:
- "fixed-doc-contrato-cnpj" (Contrato Social / Cartão CNPJ / Ato constitutivo)
- "fixed-doc-federal" (Certidão Negativa Federal / PGFN / INSS)
- "fixed-doc-fgts" (CRF / FGTS)
- "fixed-doc-cndt" (CNDT / Trabalhista)
- "fixed-doc-estadual-ba" (Certidão Estadual / ICMS / SEFAZ)
- "fixed-doc-municipal" (Certidão Municipal / ISS / Mobiliária)
Para documentos adicionais (atestados, balanço, falência, declarações, registros), deixe documentoSugeridoId como "".

Contexto:
- Órgão: ${String(orgao || "")}
- Pregão/Edital: ${String(numeroPregao || "")}
- Objeto: ${String(objeto || "")}
${hasText ? `\nTEXTO DO EDITAL:\n${String(editalText)}` : ""}`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: promptText },
      ];
      if (hasPdf) {
        const cleanBase64 = pdfBase64.includes(",") ? pdfBase64.split(",")[1] : pdfBase64;
        parts.unshift({
          inlineData: { mimeType: "application/pdf", data: cleanBase64 },
        });
      }

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: { parts },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              exigencias: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    categoria: {
                      type: Type.STRING,
                      enum: [
                        "Habilitação Jurídica",
                        "Fiscal, Social e Trabalhista",
                        "Qualificação Técnica",
                        "Qualificação Econômico-Financeira",
                      ],
                    },
                    titulo: { type: Type.STRING },
                    descricao: { type: Type.STRING },
                    obrigatorio: { type: Type.BOOLEAN },
                    documentoSugeridoId: { type: Type.STRING },
                  },
                  required: ["categoria", "titulo", "descricao", "obrigatorio"],
                },
              },
            },
            required: ["exigencias"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim()) as {
        exigencias?: Array<Record<string, unknown>>;
      };
      const exigencias = (Array.isArray(parsed.exigencias) ? parsed.exigencias : []).map(
        (ex, idx) => ({
          id: `req-${Date.now()}-${idx}`,
          categoria: String(ex.categoria || "Fiscal, Social e Trabalhista"),
          titulo: String(ex.titulo || "Exigência de Habilitação"),
          descricao: String(ex.descricao || ""),
          obrigatorio: ex.obrigatorio !== false,
          documentoSugeridoId: ex.documentoSugeridoId ? String(ex.documentoSugeridoId) : undefined,
        })
      );
      res.json({ exigencias });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao extrair exigências do edital.";
      res.status(500).json({ error: msg });
    }
  });

  // Analyze an offer/edital thoroughly and provide go/no-go verdict (Analisador de Oferta Avançado)
  app.post("/api/offer-analyzer/analyze", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const {
      textContent,
      texto,
      pdfBase64,
      pncpSummary,
      actionMode = "completa",
      companyContextSummary,
    } = req.body ?? {};
    const effectiveText =
      typeof textContent === "string" && textContent.trim().length > 0
        ? textContent
        : typeof texto === "string"
          ? texto
          : "";
    const hasText = effectiveText.trim().length > 0;
    const hasPdf = typeof pdfBase64 === "string" && pdfBase64.length > 0;
    const hasPncp = Boolean(pncpSummary && typeof pncpSummary === "object");

    if (!hasText && !hasPdf && !hasPncp) {
      res.status(400).json({ error: "Envie texto, PDF ou dados do PNCP para analisar a oferta." });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
      });
      return;
    }

    const safeMode =
      actionMode === "resumo" || actionMode === "viabilidade" || actionMode === "checklist"
        ? actionMode
        : "completa";

    const modeDirective =
      safeMode === "resumo"
        ? "FOCO PRINCIPAL (RESUMIR EDITAL): produza um resumoExecutivo claro em tópicos práticos cobrindo objeto, prazos críticos, portal, condições de entrega/pagamento, vigência, penalidades e todos os 18 campos estruturados."
        : safeMode === "viabilidade"
          ? "FOCO PRINCIPAL (ANALISAR VIABILIDADE DE PARTICIPAÇÃO): avalie detalhadamente se vale participar cruzando o objeto, itens, local de entrega, prazos e habilitação técnica/econômica com o perfil operacional da empresa informado abaixo, justificando o veredito com precisão."
          : safeMode === "checklist"
            ? "FOCO PRINCIPAL (GERAR CHECKLIST DE HABILITAÇÃO): extraia exaustivamente TODOS os documentos de habilitação jurídica, regularidade fiscal/social/trabalhista, qualificação técnica (atestados, registros, alvarás) e econômico-financeira, indicando cláusula/página de origem e sugerindo o ID padrão do cofre quando aplicável."
            : "FOCO PRINCIPAL (ANÁLISE COMPLETA): extraia todos os 18 campos estruturados, itens, exigências de habilitação, riscos, resumo executivo, citações e veredito.";

    try {
      const promptText = `Você é um consultor jurídico e analista sênior em licitações públicas brasileiras (Lei 14.133/2021).
REGRAS RÍGIDAS DE FIDELIDADE AO DOCUMENTO:
1. NUNCA invente números, datas, CNPJs, valores, exigências ou cláusulas que não estejam explícitos no documento/texto/PNCP enviado.
2. Quando uma informação não constar no material fornecido, preencha o campo string como "" (ou 0 para número) e inclua o nome legível desse campo no array "dadosAusentes" (ex.: "Prazo de impugnação não localizado no trecho enviado").
3. Em "citacoesFonte", inclua de 3 a 8 citações literais curtas (trecho + página ou cláusula/seção) comprovando prazos, objeto, entrega, habilitação ou riscos extraídos.
4. Classifique cada exigência exatamente entre: "Habilitação Jurídica", "Fiscal, Social e Trabalhista", "Qualificação Técnica", "Qualificação Econômico-Financeira".
5. Quando reconhecer documento padrão do cofre em uma exigência, preencha "documentoSugeridoId" com:
   - "fixed-doc-contrato-cnpj" (Contrato Social / Cartão CNPJ)
   - "fixed-doc-federal" (CND Federal / PGFN / INSS)
   - "fixed-doc-fgts" (CRF / FGTS)
   - "fixed-doc-cndt" (CNDT Trabalhista)
   - "fixed-doc-estadual-ba" (CND Estadual / SEFAZ)
   - "fixed-doc-municipal" (CND Municipal / ISS)
   Caso contrário, deixe "".

${modeDirective}

${
  companyContextSummary
    ? `CAPACIDADE OPERACIONAL REAL DA EMPRESA (para análise de viabilidade):\n${JSON.stringify(
        companyContextSummary
      ).slice(0, 8000)}\n`
    : ""
}
${hasPncp ? `DADOS OFICIAIS PNCP:\n${JSON.stringify(pncpSummary).slice(0, 12000)}\n` : ""}
${hasText ? `TEXTO DO EDITAL / AVISO:\n${effectiveText.slice(0, 28000)}` : ""}`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: promptText },
      ];
      if (hasPdf) {
        const cleanBase64 = pdfBase64.includes(",") ? pdfBase64.split(",")[1] : pdfBase64;
        parts.unshift({
          inlineData: { mimeType: "application/pdf", data: cleanBase64 },
        });
      }

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: { parts },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              numeroPregao: { type: Type.STRING },
              numeroProcesso: { type: Type.STRING },
              portalDisputa: { type: Type.STRING },
              orgao: { type: Type.STRING },
              uf: { type: Type.STRING },
              municipio: { type: Type.STRING },
              objeto: { type: Type.STRING },
              modalidade: { type: Type.STRING },
              criterioJulgamento: { type: Type.STRING },
              valorEstimado: { type: Type.NUMBER },
              dataAberturaProposta: { type: Type.STRING },
              dataSessao: { type: Type.STRING },
              prazoImpugnacao: { type: Type.STRING },
              localEntrega: { type: Type.STRING },
              prazoEntrega: { type: Type.STRING },
              condicoesPagamento: { type: Type.STRING },
              vigenciaContrato: { type: Type.STRING },
              penalidades: { type: Type.STRING },
              garantiasAmostrasMarcas: { type: Type.STRING },
              exclusividadeMeEpp: { type: Type.STRING },
              resumoExecutivo: { type: Type.STRING },
              veredito: {
                type: Type.STRING,
                enum: ["SIM", "AVALIAR COM CAUTELA", "NÃO RECOMENDADO"],
              },
              justificativaVeredito: { type: Type.STRING },
              riscos: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              dadosAusentes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              citacoesFonte: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    campo: { type: Type.STRING },
                    trecho: { type: Type.STRING },
                    paginaOuClausula: { type: Type.STRING },
                  },
                  required: ["campo", "trecho"],
                },
              },
              itens: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    numero: { type: Type.NUMBER },
                    descricao: { type: Type.STRING },
                    unidade: { type: Type.STRING },
                    qtd: { type: Type.NUMBER },
                    valorUnitarioEstimado: { type: Type.NUMBER },
                    valorTotalEstimado: { type: Type.NUMBER },
                    marcaReferencia: { type: Type.STRING },
                  },
                  required: ["numero", "descricao", "unidade", "qtd", "valorUnitarioEstimado"],
                },
              },
              exigencias: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    categoria: {
                      type: Type.STRING,
                      enum: [
                        "Habilitação Jurídica",
                        "Fiscal, Social e Trabalhista",
                        "Qualificação Técnica",
                        "Qualificação Econômico-Financeira",
                      ],
                    },
                    titulo: { type: Type.STRING },
                    descricao: { type: Type.STRING },
                    obrigatorio: { type: Type.BOOLEAN },
                    clausulaOuPagina: { type: Type.STRING },
                    documentoSugeridoId: { type: Type.STRING },
                  },
                  required: ["categoria", "titulo", "descricao", "obrigatorio"],
                },
              },
            },
            required: [
              "orgao",
              "objeto",
              "modalidade",
              "criterioJulgamento",
              "valorEstimado",
              "resumoExecutivo",
              "veredito",
              "justificativaVeredito",
              "riscos",
              "dadosAusentes",
              "citacoesFonte",
              "itens",
              "exigencias",
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim()) as Record<string, unknown>;
      res.json({ ...parsed, actionMode: safeMode, analysis: parsed });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao processar análise da oferta.";
      res.status(500).json({ error: msg });
    }
  });

  // Explain NF-e SEFAZ rejection code/message in plain Portuguese (Financeiro / Admin)
  app.post(
    "/api/nfe/explain-rejection",
    requireAuth,
    requireFinanceiroOrAdmin,
    async (req: AuthenticatedRequest, res) => {
    const { codigoRejeicao, mensagemRejeicao, cfop, ncm, regimeTributario, ufDestinatario } =
      req.body ?? {};
    const msgText = String(mensagemRejeicao || "").trim();
    const codeText = String(codigoRejeicao || "").trim();
    if (!msgText && !codeText) {
      res.status(400).json({ error: "Informe o código ou a mensagem de rejeição da SEFAZ." });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
      });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Você é um contador e especialista fiscal brasileiro em NF-e (modelo 55).
Explique em português claro e direto a rejeição da SEFAZ abaixo e liste os passos objetivos para corrigir os campos antes de retransmitir.

- Código Rejeição: ${codeText || "Não informado"}
- Mensagem SEFAZ: ${msgText || "Não informada"}
- CFOP informado: ${String(cfop || "Não informado")}
- NCM informado: ${String(ncm || "Não informado")}
- Regime Tributário do Emitente: ${String(regimeTributario || "Simples Nacional")}
- UF Destinatário: ${String(ufDestinatario || "Não informada")}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              causaProvavel: { type: Type.STRING },
              camposVerificar: { type: Type.ARRAY, items: { type: Type.STRING } },
              passosCorrecao: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ["causaProvavel", "camposVerificar", "passosCorrecao"],
          },
        },
      });
      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao explicar rejeição NF-e.";
      res.status(500).json({ error: msg });
    }
  });

  // NEXLIC Inteligência — Interactive RBAC-enforced operational & executive assistant
  app.post("/api/ai/assistant", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const role = req.authUser!.role; // Always resolved from Supabase perfis_usuarios, never req.body
    const { prompt, reportMode, messages, context } = req.body ?? {};
    const promptText = String(prompt || "").trim().slice(0, 3000);

    if (!promptText) {
      res.status(400).json({ error: "Informe uma pergunta ou solicitação para o assistente." });
      return;
    }

    const RESTRICTED_FINANCE_RE =
      /(lucro|margem|fluxo de caixa|dre|nf-?e|nota fiscal|conta banc[aá]ria|saldo banc|contas a pagar|contas a receber|faturamento|receb[ií]ve|despesa|tributo|imposto)/i;
    const isTecnico = role === "tecnico";
    if (isTecnico && RESTRICTED_FINANCE_RE.test(promptText)) {
      res.json({
        answer:
          "Seu perfil atual (Técnico) não tem autorização para acessar dados financeiros, bancários, fiscais (NF-e), margens ou lucros. Solicite essa consulta a um usuário Financeiro ou Administrador.\n\nPosso ajudar com análise de licitações, prazos de disputa, estoque, fornecedores ou certidões de habilitação.",
        reportTitle: reportMode ? "Acesso Restrito ao Perfil Financeiro/Admin" : undefined,
        highlights: [
          { label: "Perfil Autenticado", value: "TÉCNICO", severity: "atencao" },
          {
            label: "Módulos Autorizados",
            value: "Licitações, Editais, Estoque e Certidões",
            severity: "ok",
          },
        ],
        missingData: [
          "Dados financeiros, bancários e de NF-e omitidos pelo controle de acesso RBAC no servidor.",
        ],
        recommendedNavigations: [
          { label: "Abrir Licitações", tab: "analisador" },
          { label: "Abrir Cofre de Documentos", tab: "documentos" },
        ],
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
      });
      return;
    }

    const SECRET_KEY_RE =
      /(password|senha|token|secret|apikey|api_key|pfx|chaveprivada|privatekey|authorization|cookie|certificadobase64)/i;
    const TECNICO_STRIP_KEY_RE =
      /^(financeiro|financial|financialrecords|financeirolancamentos|issuednfes|nfes|nfesresumo|bankaccounts|contasbancarias|auditoriaresumo|auditlogs|customedio|custounitario|custos|lucro|lucroestimado|margem|margemalvo|imposto|impostoperc|defaultimpostoperc|defaultmargemperc|alertamargemminimaperc)$/i;

    const sanitizeAssistantContext = (val: unknown, depth = 0): unknown => {
      if (depth > 6 || val === null || val === undefined) return undefined;
      if (Array.isArray(val)) {
        return val
          .slice(0, 60)
          .map((item) => sanitizeAssistantContext(item, depth + 1))
          .filter((item) => item !== undefined);
      }
      if (typeof val === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          if (SECRET_KEY_RE.test(k)) continue;
          if (isTecnico && TECNICO_STRIP_KEY_RE.test(k)) continue;
          if (role !== "admin" && /^(auditoriaresumo|auditlogs)$/i.test(k)) continue;
          const cleaned = sanitizeAssistantContext(v, depth + 1);
          if (cleaned !== undefined) out[k] = cleaned;
        }
        return out;
      }
      if (typeof val === "string") return val.slice(0, 800);
      if (typeof val === "number" || typeof val === "boolean") return val;
      return undefined;
    };

    const sanitizedContext = sanitizeAssistantContext(context) || {};
    const recentHistory = Array.isArray(messages)
      ? messages
          .slice(-6)
          .map((m) => {
            const rec = (m as Record<string, unknown>) || {};
            const speaker = rec.role === "user" ? "Usuário" : "Assistente";
            const txt = String(rec.text || "").slice(0, 600);
            return txt ? `${speaker}: ${txt}` : "";
          })
          .filter(Boolean)
          .join("\n")
      : "";

    const ALLOWED_TABS = new Set([
      "dashboard",
      "radar",
      "analisador",
      "analisador-oferta",
      "sala-lances",
      "fornecedores",
      "estoque",
      "documentos",
      "atas",
      "compras-nfs",
      "faturamento-nfe",
      "painel-financeiro",
      "perfil-usuarios",
      "auditoria",
      "inteligencia",
    ]);
    const FINANCE_ONLY_TABS = new Set(["painel-financeiro", "faturamento-nfe"]);
    const ADMIN_ONLY_TABS = new Set(["perfil-usuarios", "auditoria"]);

    try {
      const roleRules =
        role === "tecnico"
          ? "PERFIL DO USUÁRIO: TÉCNICO. Você ESTÁ PROIBIDO de informar valores de lucro, margem, contas a pagar, contas a receber, saldos bancários, NF-es ou logs de auditoria. Foque apenas em licitações, prazos, itens, estoque, fornecedores, ARPs e certidões."
          : role === "financeiro"
            ? "PERFIL DO USUÁRIO: FINANCEIRO. Pode analisar dados financeiros, margens, fluxo de caixa, contas a pagar/receber, NF-es, além de licitações, estoque e certidões. Não tem acesso a logs administrativos de usuário."
            : "PERFIL DO USUÁRIO: ADMIN (Acesso Integral). Pode analisar todos os módulos autorizados (licitações, finanças, NF-e, estoque, certidões e auditoria).";

      const systemPrompt = `Você é o NEXLIC Inteligência, consultor executivo e operacional especializado em licitações públicas brasileiras (Lei 14.133/2021) integrado ao sistema interno da empresa.
${roleRules}

REGRAS OBRIGATÓRIAS:
1. USE EXCLUSIVAMENTE os dados reais fornecidos no JSON de contexto abaixo. NUNCA invente números de pregões, valores em reais, CNPJs, datas, quantidades de estoque ou saldos.
2. Quando um dado solicitado não existir ou estiver vazio no contexto, informe explicitamente no texto e liste em "missingData".
3. Cite números reais de pregões, órgãos, SKUs ou certidões sempre que responder.
4. Responda em português brasileiro objetivo, executivo e bem estruturado${reportMode ? " no formato de RELATÓRIO EXECUTIVO completo com seções claras" : ""}.
5. Só preencha "proposedAction" se o usuário pedir explicitamente para preparar/executar uma ação no sistema (ex: aprovar cotação, enviar para aprovação financeira, atualizar resultado de pregão, reservar estoque ou abrir módulo). Quando preencher, defina requiresConfirmation=true e descreva o impacto para que o usuário confirme antes de qualquer alteração. Nunca proponha "approve_tender" para perfil técnico.

${recentHistory ? `HISTÓRICO RECENTE DA CONVERSA:\n${recentHistory}\n\n` : ""}CONTEXTO REAL AUTORIZADO DO SISTEMA (${role.toUpperCase()}):
${JSON.stringify(sanitizedContext).slice(0, 28000)}

SOLICITAÇÃO DO USUÁRIO:
${promptText}`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: systemPrompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING },
              reportTitle: { type: Type.STRING },
              highlights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    value: { type: Type.STRING },
                    severity: { type: Type.STRING, enum: ["ok", "atencao", "critico"] },
                  },
                  required: ["label", "value", "severity"],
                },
              },
              missingData: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              recommendedNavigations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    tab: { type: Type.STRING },
                    tenderId: { type: Type.STRING },
                  },
                  required: ["label", "tab"],
                },
              },
              proposedAction: {
                type: Type.OBJECT,
                properties: {
                  type: {
                    type: Type.STRING,
                    enum: [
                      "navigate",
                      "approve_tender",
                      "request_approval",
                      "update_tender_result",
                      "reserve_stock",
                    ],
                  },
                  label: { type: Type.STRING },
                  description: { type: Type.STRING },
                  tenderId: { type: Type.STRING },
                  numeroPregao: { type: Type.STRING },
                  resultado: { type: Type.STRING },
                  inventoryItemId: { type: Type.STRING },
                  reserveQty: { type: Type.NUMBER },
                  targetTab: { type: Type.STRING },
                  requiresConfirmation: { type: Type.BOOLEAN },
                },
                required: ["type", "label", "description", "requiresConfirmation"],
              },
            },
            required: ["answer", "highlights", "missingData", "recommendedNavigations"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim()) as Record<string, unknown>;
      const safeNavigations = (
        Array.isArray(parsed.recommendedNavigations) ? parsed.recommendedNavigations : []
      )
        .filter((nav): nav is Record<string, unknown> => Boolean(nav && typeof nav === "object"))
        .map((nav) => ({
          label: String(nav.label || "Abrir módulo"),
          tab: String(nav.tab || "dashboard"),
          tenderId: nav.tenderId ? String(nav.tenderId) : undefined,
        }))
        .filter((nav) => {
          if (!ALLOWED_TABS.has(nav.tab)) return false;
          if (isTecnico && FINANCE_ONLY_TABS.has(nav.tab)) return false;
          if (role !== "admin" && ADMIN_ONLY_TABS.has(nav.tab)) return false;
          return true;
        })
        .slice(0, 5);

      let safeAction: Record<string, unknown> | undefined;
      if (parsed.proposedAction && typeof parsed.proposedAction === "object") {
        const rawAct = parsed.proposedAction as Record<string, unknown>;
        const actType = String(rawAct.type || "");
        const allowedActionTypes = new Set([
          "navigate",
          "approve_tender",
          "request_approval",
          "update_tender_result",
          "reserve_stock",
        ]);
        const blockedForTecnico = isTecnico && actType === "approve_tender";
        if (allowedActionTypes.has(actType) && !blockedForTecnico) {
          const tTab = rawAct.targetTab ? String(rawAct.targetTab) : undefined;
          const validTargetTab =
            tTab &&
            ALLOWED_TABS.has(tTab) &&
            !(isTecnico && FINANCE_ONLY_TABS.has(tTab)) &&
            !(role !== "admin" && ADMIN_ONLY_TABS.has(tTab))
              ? tTab
              : undefined;
          safeAction = {
            type: actType,
            label: String(rawAct.label || "Confirmar operação sugerida"),
            description: String(rawAct.description || ""),
            tenderId: rawAct.tenderId ? String(rawAct.tenderId) : undefined,
            numeroPregao: rawAct.numeroPregao ? String(rawAct.numeroPregao) : undefined,
            resultado: rawAct.resultado ? String(rawAct.resultado) : undefined,
            inventoryItemId: rawAct.inventoryItemId ? String(rawAct.inventoryItemId) : undefined,
            reserveQty:
              rawAct.reserveQty !== undefined && Number.isFinite(Number(rawAct.reserveQty))
                ? Number(rawAct.reserveQty)
                : undefined,
            targetTab: validTargetTab,
            requiresConfirmation: true,
          };
        }
      }

      res.json({
        answer: String(parsed.answer || "Não foi possível gerar resposta analítica."),
        reportTitle: parsed.reportTitle ? String(parsed.reportTitle) : undefined,
        highlights: (Array.isArray(parsed.highlights) ? parsed.highlights : []).slice(0, 6),
        missingData: (Array.isArray(parsed.missingData) ? parsed.missingData : []).slice(0, 8),
        recommendedNavigations: safeNavigations,
        proposedAction: safeAction,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao processar consulta no assistente.";
      res.status(500).json({ error: msg });
    }
  });

  // PNCP Consulta v1: Concorrentes e Preços Homologados (Contratos + Atas, cache 24h, 50/página)
  app.get("/api/pncp/homologated-prices", requireAuth, async (req: AuthenticatedRequest, res) => {
    const keyword = String(req.query.keyword || "").trim();
    const ufRaw = String(req.query.uf || "TODOS").trim().toUpperCase();
    const uf = ufRaw === "TODOS" || /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : "TODOS";
    const cidade = String(req.query.cidade || "").trim();
    const orgao = String(req.query.orgao || "").trim();
    const tipoRaw = String(req.query.tipo || "todos").trim().toLowerCase();
    const tipo = tipoRaw === "contratos" || tipoRaw === "atas" ? tipoRaw : "todos";
    const page = Math.max(1, Math.floor(Number(req.query.pagina) || 1));
    const pageSize = 50;

    const today = new Date();
    const defaultStart = new Date(today.getTime() - 365 * 86400000);
    const parseCompactDate = (raw: unknown, fallback: Date): Date => {
      const digits = String(raw || "").replace(/\D/g, "");
      if (digits.length === 8) {
        const dt = new Date(
          Number(digits.slice(0, 4)),
          Number(digits.slice(4, 6)) - 1,
          Number(digits.slice(6, 8))
        );
        if (!Number.isNaN(dt.getTime())) return dt;
      }
      return fallback;
    };
    const startDt = parseCompactDate(req.query.dataInicial, defaultStart);
    const endDt = parseCompactDate(req.query.dataFinal, today);
    const minDt = startDt <= endDt ? startDt : endDt;
    const maxDt = startDt <= endDt ? endDt : startDt;
    const fmtYmd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
    const dataInicial = fmtYmd(minDt);
    const dataFinal = fmtYmd(maxDt);

    const cacheKey = JSON.stringify({ keyword, uf, cidade, orgao, tipo, dataInicial, dataFinal, page });
    const cached = pncpHomologatedCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      return;
    }

    const norm = (s: string) =>
      String(s || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

    const fetchPncpConsultEndpoint = async (kind: "contratos" | "atas") => {
      // PNCP Consulta v1: /contratos e /atas aceitam dataInicial, dataFinal, pagina e tamanhoPagina
      const basePath =
        kind === "contratos"
          ? "https://pncp.gov.br/api/consulta/v1/contratos"
          : "https://pncp.gov.br/api/consulta/v1/atas";
      const ufQuery = uf !== "TODOS" ? `&uf=${encodeURIComponent(uf)}` : "";
      const url = `${basePath}?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=${page}&tamanhoPagina=${pageSize}${ufQuery}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const upstream = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (upstream.status === 204) {
          return { rows: [] as Array<Record<string, unknown>>, totalPaginas: 1, totalRegistros: 0 };
        }
        if (!upstream.ok) {
          throw new Error(`PNCP ${kind} retornou status ${upstream.status}`);
        }
        const json = (await upstream.json()) as {
          data?: Array<Record<string, unknown>>;
          totalPaginas?: number;
          totalRegistros?: number;
        };
        const rows = Array.isArray(json.data) ? json.data : [];
        return {
          rows,
          totalPaginas: Number(json.totalPaginas) || 1,
          totalRegistros: Number(json.totalRegistros) || rows.length,
        };
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const targets: Array<"contratos" | "atas"> =
        tipo === "contratos"
          ? ["contratos"]
          : tipo === "atas"
            ? ["atas"]
            : ["contratos", "atas"];

      const settled = await Promise.allSettled(targets.map((t) => fetchPncpConsultEndpoint(t)));
      const allRejected = settled.every((r) => r.status === "rejected");
      if (allRejected) {
        const firstErr = settled[0]?.status === "rejected" ? settled[0].reason : null;
        const msg =
          firstErr instanceof Error
            ? firstErr.message
            : "PNCP temporariamente indisponível para consulta.";
        res.status(502).json({
          error: `Não foi possível consultar contratos e atas no PNCP (${msg}). Tente reduzir o período ou tentar novamente em instantes.`,
          records: [],
        });
        return;
      }

      const kwTokens = norm(keyword)
        .split(/\s+/)
        .filter((t) => t.length >= 2);
      const cidadeNorm = norm(cidade);
      const orgaoNorm = norm(orgao);

      const mappedRecords: Array<{
        id: string;
        tipo: "contrato" | "ata";
        numeroControlePNCP: string;
        cnpjVencedor: string;
        razaoSocialVencedor: string;
        orgao: string;
        uf: string;
        municipio: string;
        objeto: string;
        dataPublicacao: string;
        valorEstimado: number;
        valorHomologado: number;
        descontoPerc: number;
        linkPncp: string;
      }> = [];

      let maxTotalPages = 1;
      let totalUpstreamRecords = 0;

      settled.forEach((resItem, idx) => {
        if (resItem.status !== "fulfilled") return;
        const kind: "contrato" | "ata" = targets[idx] === "atas" ? "ata" : "contrato";
        maxTotalPages = Math.max(maxTotalPages, resItem.value.totalPaginas);
        totalUpstreamRecords += resItem.value.totalRegistros;

        for (const r of resItem.value.rows) {
          const orgaoObj = (r.orgaoEntidade as Record<string, unknown>) || {};
          const unidObj = (r.unidadeOrgao as Record<string, unknown>) || {};
          const orgaoNome = String(
            orgaoObj.razaoSocial || r.nomeOrgao || unidObj.nomeUnidade || "Órgão Público"
          );
          const ufSigla = String(unidObj.ufSigla || r.uf || "").toUpperCase();
          const municipioNome = String(unidObj.municipioNome || r.municipio || "");
          const objeto = String(
            r.objetoContrato || r.objetoContratacao || r.objetoCompra || r.objeto || ""
          );
          const cnpjVencedor = String(
            r.niFornecedor || r.cnpjFornecedor || r.cpfCnpjFornecedor || ""
          ).trim();
          const razaoVencedor = String(
            r.nomeRazaoSocialFornecedor || r.nomeFornecedor || "Fornecedor não informado"
          ).trim();
          const valorHomologado =
            Number(r.valorGlobal ?? r.valorInicial ?? r.valorTotalHomologado ?? 0) || 0;
          const valorEstimado =
            Number(r.valorEstimado ?? r.valorTotalEstimado ?? r.valorInicial ?? valorHomologado) ||
            0;
          const descontoPerc =
            valorEstimado > 0 && valorHomologado > 0 && valorEstimado >= valorHomologado
              ? Number((((valorEstimado - valorHomologado) / valorEstimado) * 100).toFixed(2))
              : 0;
          const numeroControlePNCP = String(
            r.numeroControlePNCP ||
              r.numeroControlePncp ||
              r.numeroControlePNCPCompra ||
              `${kind}-${r.anoContrato || r.anoAta || "0"}-${r.sequencialContrato || r.sequencialAta || Math.random().toString(36).slice(2, 6)}`
          );

          if (uf !== "TODOS" && ufSigla && ufSigla !== uf) continue;
          if (cidadeNorm && !norm(municipioNome).includes(cidadeNorm)) continue;
          if (orgaoNorm && !norm(orgaoNome).includes(orgaoNorm)) continue;
          if (kwTokens.length > 0) {
            const hay = norm(`${objeto} ${orgaoNome} ${razaoVencedor} ${cnpjVencedor}`);
            if (!kwTokens.every((tk) => hay.includes(tk))) continue;
          }

          const cnpjOrg = String(orgaoObj.cnpj || "").replace(/\D/g, "");
          const anoRef = String(r.anoCompra || r.anoContrato || r.anoAta || "");
          const seqRef = String(r.sequencialCompra || r.sequencialContrato || r.sequencialAta || "");
          const linkPncp =
            cnpjOrg && anoRef && seqRef
              ? `https://pncp.gov.br/app/editais/${cnpjOrg}/${anoRef}/${seqRef}`
              : "https://pncp.gov.br/app/contratos";

          mappedRecords.push({
            id: `${kind}-${numeroControlePNCP}`,
            tipo: kind,
            numeroControlePNCP,
            cnpjVencedor,
            razaoSocialVencedor: razaoVencedor,
            orgao: orgaoNome,
            uf: ufSigla,
            municipio: municipioNome,
            objeto,
            dataPublicacao: String(
              r.dataPublicacaoPncp || r.dataAssinatura || r.vigenciaInicio || ""
            ).slice(0, 10),
            valorEstimado,
            valorHomologado,
            descontoPerc,
            linkPncp,
          });
        }
      });

      const validPrices = mappedRecords
        .map((rec) => rec.valorHomologado)
        .filter((v) => v > 0)
        .sort((a, b) => a - b);
      const minPrice = validPrices[0] || 0;
      const maxPrice = validPrices[validPrices.length - 1] || 0;
      const medianPrice =
        validPrices.length === 0
          ? 0
          : validPrices.length % 2 === 1
            ? validPrices[(validPrices.length - 1) / 2]
            : (validPrices[validPrices.length / 2 - 1] + validPrices[validPrices.length / 2]) / 2;
      const discountRows = mappedRecords.filter((r) => r.descontoPerc > 0);
      const avgDiscountPerc =
        discountRows.length > 0
          ? Number(
              (
                discountRows.reduce((acc, r) => acc + r.descontoPerc, 0) / discountRows.length
              ).toFixed(2)
            )
          : 0;

      const supMap = new Map<
        string,
        {
          cnpj: string;
          razaoSocial: string;
          winsCount: number;
          totalValorHomologado: number;
          discounts: number[];
        }
      >();
      for (const rec of mappedRecords) {
        const key = (rec.cnpjVencedor || rec.razaoSocialVencedor).toUpperCase();
        if (!key) continue;
        const cur = supMap.get(key) || {
          cnpj: rec.cnpjVencedor,
          razaoSocial: rec.razaoSocialVencedor,
          winsCount: 0,
          totalValorHomologado: 0,
          discounts: [],
        };
        cur.winsCount += 1;
        cur.totalValorHomologado += rec.valorHomologado;
        if (rec.descontoPerc > 0) cur.discounts.push(rec.descontoPerc);
        supMap.set(key, cur);
      }

      const topSuppliers = Array.from(supMap.values())
        .sort((a, b) => b.winsCount - a.winsCount || b.totalValorHomologado - a.totalValorHomologado)
        .slice(0, 10)
        .map((s) => ({
          cnpj: s.cnpj,
          razaoSocial: s.razaoSocial,
          winsCount: s.winsCount,
          totalValorHomologado: Number(s.totalValorHomologado.toFixed(2)),
          avgDiscountPerc:
            s.discounts.length > 0
              ? Number(
                  (s.discounts.reduce((acc, d) => acc + d, 0) / s.discounts.length).toFixed(2)
                )
              : 0,
        }));

      const payload = {
        source: "API Oficial PNCP — Consulta de Contratos e Atas (v1)",
        consultedAt: new Date().toISOString(),
        cached: false,
        page,
        pageSize,
        totalPages: maxTotalPages,
        totalRecords: totalUpstreamRecords || mappedRecords.length,
        records: mappedRecords.slice(0, pageSize),
        summary: {
          totalRecords: mappedRecords.length,
          minPrice,
          medianPrice,
          maxPrice,
          avgDiscountPerc,
          topSuppliers,
        },
      };

      pncpHomologatedCache.set(cacheKey, {
        expiresAt: Date.now() + PNCP_HOMOLOGATED_CACHE_TTL_MS,
        payload,
      });

      res.json(payload);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Falha ao consultar preços homologados no PNCP.";
      res.status(502).json({
        error: `Falha ao consultar o PNCP: ${msg}`,
        records: [],
      });
    }
  });

  // Live Receita Federal CNPJ lookup via allowlisted public endpoints (SSRF-safe, numeric or alphanumeric 14 chars)
  app.get("/api/receita/cnpj/:cnpj", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.params.cnpj || "")
      .replace(/[^0-9A-Za-z]/g, "")
      .toUpperCase();
    if (!/^[0-9A-Z]{14}$/.test(cnpj)) {
      res.status(400).json({ error: "Informe um CNPJ válido com 14 caracteres." });
      return;
    }

    const formatCnpj = (v: string) =>
      v.replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9A-Z]{2})$/, "$1.$2.$3/$4-$5");

    const nowDate = new Date();
    const consultadoEm = nowDate.toISOString();
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const timestampLabel = `${pad2(nowDate.getDate())}/${pad2(nowDate.getMonth() + 1)} ${pad2(
      nowDate.getHours()
    )}:${pad2(nowDate.getMinutes())}`;

    const mapSocios = (rawQsa: unknown): Array<{ nome: string; qualificacao?: string }> => {
      if (!Array.isArray(rawQsa)) return [];
      return rawQsa
        .map((item): { nome: string; qualificacao?: string } | null => {
          const rec = (item as Record<string, unknown>) || {};
          const nome = String(rec.nome_socio || rec.nome || "").trim();
          const qual = String(rec.qualificacao_socio || rec.qual || "").trim();
          return nome ? { nome, qualificacao: qual || undefined } : null;
        })
        .filter((x): x is { nome: string; qualificacao?: string } => x !== null);
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);

    try {
      const brasilApiRes = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
        headers: { Accept: "application/json", "User-Agent": "NEXLIC-SaaS/1.0" },
        signal: controller.signal,
      }).catch(() => null);

      if (brasilApiRes && brasilApiRes.ok) {
        const d = (await brasilApiRes.json()) as Record<string, unknown>;
        clearTimeout(timeout);
        res.json({
          cnpj: formatCnpj(cnpj),
          razaoSocial: String(d.razao_social || ""),
          nomeFantasia: String(d.nome_fantasia || d.razao_social || ""),
          situacaoCadastral: String(d.descricao_situacao_cadastral || "DESCONHECIDA"),
          dataAbertura: String(d.data_inicio_atividade || ""),
          cnaePrincipal: `${String(d.cnae_fiscal || "")} - ${String(d.cnae_fiscal_descricao || "")}`.trim(),
          naturezaJuridica: String(d.natureza_juridica || ""),
          porte: String(d.porte || ""),
          simplesNacional: typeof d.opcao_pelo_simples === "boolean" ? d.opcao_pelo_simples : null,
          mei: typeof d.opcao_pelo_mei === "boolean" ? d.opcao_pelo_mei : null,
          logradouro: String(d.logradouro || ""),
          numero: String(d.numero || ""),
          bairro: String(d.bairro || ""),
          municipio: String(d.municipio || ""),
          uf: String(d.uf || ""),
          cep: String(d.cep || ""),
          telefone: String(d.ddd_telefone_1 || ""),
          email: String(d.email || ""),
          socios: mapSocios(d.qsa),
          consultadoEm,
          fonte: `Receita Federal (via BrasilAPI) — consultado em ${timestampLabel}`,
        });
        return;
      }

      const minhaReceitaRes = await fetch(`https://minhareceita.org/${cnpj}`, {
        headers: { Accept: "application/json", "User-Agent": "NEXLIC-SaaS/1.0" },
        signal: controller.signal,
      }).catch(() => null);

      if (minhaReceitaRes && minhaReceitaRes.ok) {
        const d = (await minhaReceitaRes.json()) as Record<string, unknown>;
        clearTimeout(timeout);
        res.json({
          cnpj: formatCnpj(cnpj),
          razaoSocial: String(d.razao_social || ""),
          nomeFantasia: String(d.nome_fantasia || d.razao_social || ""),
          situacaoCadastral: String(d.descricao_situacao_cadastral || "DESCONHECIDA"),
          dataAbertura: String(d.data_inicio_atividade || ""),
          cnaePrincipal: `${String(d.cnae_fiscal || "")} - ${String(d.cnae_fiscal_descricao || "")}`.trim(),
          naturezaJuridica: String(d.natureza_juridica || ""),
          porte: String(d.porte || ""),
          simplesNacional: typeof d.opcao_pelo_simples === "boolean" ? d.opcao_pelo_simples : null,
          mei: typeof d.opcao_pelo_mei === "boolean" ? d.opcao_pelo_mei : null,
          logradouro: String(d.logradouro || ""),
          numero: String(d.numero || ""),
          bairro: String(d.bairro || ""),
          municipio: String(d.municipio || ""),
          uf: String(d.uf || ""),
          cep: String(d.cep || ""),
          telefone: String(d.ddd_telefone_1 || ""),
          email: String(d.email || ""),
          socios: mapSocios(d.qsa),
          consultadoEm,
          fonte: `Receita Federal (via MinhaReceita) — consultado em ${timestampLabel}`,
        });
        return;
      }

      const receitaWsRes = await fetch(`https://receitaws.com.br/v1/cnpj/${cnpj}`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      }).catch(() => null);
      clearTimeout(timeout);

      if (!receitaWsRes || !receitaWsRes.ok) {
        res.status(404).json({ error: "CNPJ não encontrado na base pública da Receita Federal." });
        return;
      }

      const rw = (await receitaWsRes.json()) as Record<string, unknown>;
      if (rw.status === "ERROR") {
        res.status(404).json({ error: String(rw.message || "CNPJ não localizado na Receita Federal.") });
        return;
      }

      const atividades = Array.isArray(rw.atividade_principal)
        ? (rw.atividade_principal[0] as Record<string, unknown>)
        : undefined;
      const simples = rw.simples as Record<string, unknown> | undefined;
      const simei = rw.simei as Record<string, unknown> | undefined;

      res.json({
        cnpj: String(rw.cnpj || formatCnpj(cnpj)),
        razaoSocial: String(rw.nome || ""),
        nomeFantasia: String(rw.fantasia || rw.nome || ""),
        situacaoCadastral: String(rw.situacao || "ATIVA"),
        dataAbertura: String(rw.abertura || ""),
        cnaePrincipal: atividades ? `${String(atividades.code || "")} - ${String(atividades.text || "")}` : "",
        naturezaJuridica: String(rw.natureza_juridica || ""),
        porte: String(rw.porte || ""),
        simplesNacional: typeof simples?.optante === "boolean" ? simples.optante : null,
        mei: typeof simei?.optante === "boolean" ? simei.optante : null,
        logradouro: String(rw.logradouro || ""),
        numero: String(rw.numero || ""),
        bairro: String(rw.bairro || ""),
        municipio: String(rw.municipio || ""),
        uf: String(rw.uf || ""),
        cep: String(rw.cep || ""),
        telefone: String(rw.telefone || ""),
        email: String(rw.email || ""),
        socios: mapSocios(rw.qsa),
        consultadoEm,
        fonte: `Receita Federal (via ReceitaWS) — consultado em ${timestampLabel}`,
      });
    } catch (error) {
      clearTimeout(timeout);
      const msg = error instanceof Error ? error.message : "Falha na consulta à Receita Federal.";
      res.status(502).json({ error: msg });
    }
  });

  app.all("/api/*", (_req, res) => {
    res.status(404).json({ error: "Endpoint da API não encontrado." });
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
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`NEXLIC server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
