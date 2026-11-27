import crypto from "crypto";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, ".data");
const USERS_FILE = path.resolve(DATA_DIR, "users.json");
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const revokedTokens = new Set<string>();

type UserRole = "admin" | "tecnico" | "financeiro";

interface StoredUser {
  id: string;
  nome: string;
  email: string;
  whatsapp: string;
  cargo: string;
  role: UserRole;
  passwordHash: string;
  createdAt: string;
}

interface PublicUser {
  id: string;
  nome: string;
  email: string;
  whatsapp: string;
  cargo: string;
  role: UserRole;
  isDefaultApprover: boolean;
}

interface TokenPayload {
  sub: string;
  email: string;
  nome: string;
  role: UserRole;
  jti: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: TokenPayload;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readStoredUsers(): StoredUser[] {
  ensureDataDir();
  if (!USERS_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho inválido para armazenamento de usuários.");
  }
  if (!fs.existsSync(USERS_FILE)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(USERS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredUser[]) : [];
  } catch {
    return [];
  }
}

function writeStoredUsers(users: StoredUser[]): void {
  ensureDataDir();
  if (!USERS_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho inválido para armazenamento de usuários.");
  }
  const tmpFile = path.resolve(DATA_DIR, `users.${process.pid}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho temporário inválido.");
  }
  fs.writeFileSync(tmpFile, JSON.stringify(users, null, 2), "utf8");
  fs.renameSync(tmpFile, USERS_FILE);
}

function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    nome: user.nome,
    email: user.email,
    whatsapp: user.whatsapp,
    cargo: user.cargo,
    role: user.role,
    isDefaultApprover: user.role === "financeiro",
  };
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyConstantTimeString(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function signAuthToken(user: PublicUser): string {
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    nome: user.nome,
    role: user.role,
    jti: crypto.randomUUID(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SIGNING_KEY)
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${sig}`;
}

function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SIGNING_KEY)
    .update(encodedPayload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as TokenPayload;
    if (!payload.sub || !payload.role || !payload.exp || payload.exp <= Date.now()) {
      return null;
    }
    if (revokedTokens.has(payload.jti)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Autenticação necessária. Faça login para continuar." });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: "Sessão inválida ou expirada. Faça login novamente." });
    return;
  }
  req.authUser = payload;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== "admin") {
    res.status(403).json({ error: "Acesso restrito a administradores." });
    return;
  }
  next();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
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

function detectPortalFromPNCP(item: Record<string, unknown>): string {
  const src = `${item.sistemaOrigemNome || ""} ${item.usuarioNome || ""} ${
    item.linkSistemaOrigem || ""
  }`.toLowerCase();
  if (src.includes("bll")) return "BLL Compras";
  if (src.includes("portaldecompraspublicas") || src.includes("portal de compras")) {
    return "Portal de Compras Públicas";
  }
  if (src.includes("licitanet")) return "Licitanet";
  if (src.includes("licitacoes-e") || src.includes("banco do brasil")) {
    return "Licitações-e (BB)";
  }
  if (src.includes("bnc")) return "BNC";
  if (src.includes("comprasnet.ba")) return "ComprasNet BA";
  return "Compras.gov.br";
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "25mb" }));

  // Healthcheck
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  // =========================================================================
  // AUTHENTICATION & USER MANAGEMENT ROUTES
  // =========================================================================

  app.get("/api/auth/status", (_req, res) => {
    const users = readStoredUsers();
    const hasEnvAdmin = Boolean((process.env.ADMIN_ACCESS_PASSWORD || "").trim());
    res.json({
      initialized: users.length > 0 || hasEnvAdmin,
      hasEnvAdmin,
    });
  });

  // First-run atomic admin setup (only when no users exist and ADMIN_ACCESS_PASSWORD is unset)
  app.post("/api/auth/setup-admin", (req, res) => {
    const envAdminPassword = (process.env.ADMIN_ACCESS_PASSWORD || "").trim();
    const users = readStoredUsers();

    if (envAdminPassword || users.length > 0) {
      res.status(409).json({
        error: "O administrador inicial já foi configurado. Use a tela de login.",
      });
      return;
    }

    const nome = String(req.body?.nome || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const whatsapp = String(req.body?.whatsapp || "").trim();
    const cargo = String(req.body?.cargo || "Diretor / Administrador").trim();

    if (!nome || !isValidEmail(email) || password.length < 6) {
      res.status(400).json({
        error: "Informe nome, e-mail válido e senha com pelo menos 6 caracteres.",
      });
      return;
    }

    const adminUser: StoredUser = {
      id: `u-${crypto.randomUUID().slice(0, 8)}`,
      nome,
      email,
      whatsapp,
      cargo,
      role: "admin",
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    writeStoredUsers([adminUser]);
    const publicUser = toPublicUser(adminUser);
    const token = signAuthToken(publicUser);
    res.status(201).json({ token, user: publicUser });
  });

  // Login with email and password
  app.post("/api/auth/login", (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: "Informe e-mail e senha." });
      return;
    }

    const envAdminPassword = (process.env.ADMIN_ACCESS_PASSWORD || "").trim();
    const users = readStoredUsers();
    const matched = users.find((u) => u.email.toLowerCase() === email);

    // Configured process.env.ADMIN_ACCESS_PASSWORD overrides fallback hash for admin login
    if (envAdminPassword) {
      const isPrimaryEnvAdmin =
        matched?.role === "admin" ||
        (users.filter((u) => u.role === "admin").length === 0 &&
          verifyConstantTimeString(password, envAdminPassword));

      if (isPrimaryEnvAdmin && verifyConstantTimeString(password, envAdminPassword)) {
        const publicUser: PublicUser = matched
          ? toPublicUser(matched)
          : {
              id: "u-env-admin",
              nome: "Administrador",
              email,
              whatsapp: "",
              cargo: "Administrador Principal",
              role: "admin",
              isDefaultApprover: false,
            };
        const token = signAuthToken(publicUser);
        res.json({ token, user: publicUser });
        return;
      }
    }

    if (!matched || !verifyPassword(password, matched.passwordHash)) {
      res.status(401).json({ error: "E-mail ou senha inválidos." });
      return;
    }

    const publicUser = toPublicUser(matched);
    const token = signAuthToken(publicUser);
    res.json({ token, user: publicUser });
  });

  // Self-registration for a new operational user (role: 'tecnico')
  app.post("/api/auth/register", (req, res) => {
    const envAdminPassword = (process.env.ADMIN_ACCESS_PASSWORD || "").trim();
    const users = readStoredUsers();

    if (users.length === 0 && !envAdminPassword) {
      res.status(400).json({
        error: "Configure primeiro o usuário Administrador antes de criar novos usuários.",
      });
      return;
    }

    const nome = String(req.body?.nome || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const whatsapp = String(req.body?.whatsapp || "").trim();
    const cargo = String(req.body?.cargo || "Analista de Licitações").trim();

    if (!nome || !isValidEmail(email) || password.length < 6) {
      res.status(400).json({
        error: "Informe nome completo, e-mail válido e senha com pelo menos 6 caracteres.",
      });
      return;
    }

    if (users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: "Já existe um usuário cadastrado com este e-mail." });
      return;
    }

    const newUser: StoredUser = {
      id: `u-${crypto.randomUUID().slice(0, 8)}`,
      nome,
      email,
      whatsapp,
      cargo,
      role: "tecnico",
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    writeStoredUsers([...users, newUser]);
    const publicUser = toPublicUser(newUser);
    const token = signAuthToken(publicUser);
    res.status(201).json({ token, user: publicUser });
  });

  app.get("/api/auth/me", requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.authUser!;
    const users = readStoredUsers();
    const found = users.find((u) => u.id === auth.sub);
    if (found) {
      res.json({ user: toPublicUser(found) });
      return;
    }
    res.json({
      user: {
        id: auth.sub,
        nome: auth.nome,
        email: auth.email,
        whatsapp: "",
        cargo: "Administrador Principal",
        role: auth.role,
        isDefaultApprover: auth.role === "financeiro",
      },
    });
  });

  app.post("/api/auth/logout", requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser?.jti) {
      revokedTokens.add(req.authUser.jti);
    }
    res.json({ ok: true });
  });

  // List team users (Admin or Financeiro)
  app.get("/api/auth/users", requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser?.role === "tecnico") {
      res.status(403).json({ error: "Acesso restrito ao Gestor Financeiro e Administrador." });
      return;
    }
    const users = readStoredUsers().map(toPublicUser);
    res.json({ users });
  });

  // Admin creates a new user with explicit role & password
  app.post("/api/auth/users", requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const nome = String(req.body?.nome || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const whatsapp = String(req.body?.whatsapp || "").trim();
    const cargo = String(req.body?.cargo || "").trim();
    const roleRaw = String(req.body?.role || "tecnico");
    const role: UserRole =
      roleRaw === "admin" || roleRaw === "financeiro" || roleRaw === "tecnico"
        ? roleRaw
        : "tecnico";

    if (!nome || !isValidEmail(email) || password.length < 6) {
      res.status(400).json({
        error: "Informe nome, e-mail válido e senha com no mínimo 6 caracteres.",
      });
      return;
    }

    const users = readStoredUsers();
    if (users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: "Já existe um usuário com este e-mail." });
      return;
    }

    const newUser: StoredUser = {
      id: `u-${crypto.randomUUID().slice(0, 8)}`,
      nome,
      email,
      whatsapp,
      cargo:
        cargo ||
        (role === "admin"
          ? "Administrador"
          : role === "financeiro"
            ? "Gestor Financeiro"
            : "Analista de Licitações"),
      role,
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    writeStoredUsers([...users, newUser]);
    res.status(201).json({ user: toPublicUser(newUser) });
  });

  // Admin removes a user
  app.delete("/api/auth/users/:id", requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.id || "");
    if (req.authUser?.sub === targetId) {
      res.status(400).json({ error: "Não é possível remover o próprio usuário ativo." });
      return;
    }
    const users = readStoredUsers();
    const filtered = users.filter((u) => u.id !== targetId);
    if (filtered.length === users.length) {
      res.status(404).json({ error: "Usuário não encontrado." });
      return;
    }
    writeStoredUsers(filtered);
    res.json({ ok: true });
  });

  // =========================================================================
  // PROTECTED BUSINESS ROUTES (AI + PNCP)
  // =========================================================================

  // Analyze bid / edital (supports raw pasted text, PDF upload base64, or metadata)
  app.post("/api/analyze-bid", requireAuth, async (req: AuthenticatedRequest, res) => {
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
  app.post("/api/audit-ad", requireAuth, async (req: AuthenticatedRequest, res) => {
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
  app.get("/api/pncp/opportunities", requireAuth, async (req: AuthenticatedRequest, res) => {
    const maxVal = Number(req.query.maxValue) || 6000;
    const ufFilter = String(req.query.uf || "TODOS");
    const modalidade = String(req.query.modalidade || "8");
    const portalFilter = String(req.query.portal || "TODOS");
    const nicheFilter = String(req.query.niche || "TODOS");
    const keyword = String(req.query.keyword || "").trim().toLowerCase();

    try {
      const today = new Date();
      const sevenDaysAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
      const fmtDate = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
      const ufParam = ufFilter && ufFilter !== "TODOS" ? `&uf=${encodeURIComponent(ufFilter)}` : "";
      const modParam =
        modalidade !== "TODOS"
          ? `&codigoModalidadeContratacao=${encodeURIComponent(modalidade)}`
          : "&codigoModalidadeContratacao=8";

      const apiUrl = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmtDate(
        sevenDaysAgo
      )}&dataFinal=${fmtDate(today)}${modParam}${ufParam}&pagina=1&tamanhoPagina=50`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8500);

      const upstream = await fetch(apiUrl, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        throw new Error(`PNCP retornou status ${upstream.status}`);
      }

      const payload = (await upstream.json()) as { data?: Array<Record<string, unknown>> };
      const rows = Array.isArray(payload.data) ? payload.data : [];

      const mapped = rows
        .filter((c) => {
          const val = Number(c.valorTotalEstimado) || 0;
          return val > 0 && val <= maxVal;
        })
        .map((c, idx) => {
          const orgaoEntidade = (c.orgaoEntidade as Record<string, unknown>) || {};
          const unidadeOrgao = (c.unidadeOrgao as Record<string, unknown>) || {};
          const obj = String(c.objetoCompra || "Aquisição de materiais.");
          const cat = classifyCategory(obj);
          const portalDetected = detectPortalFromPNCP(c);
          const cnpj = String(orgaoEntidade.cnpj || "");
          const ano = Number(c.anoCompra) || 2026;
          const seq = Number(c.sequencialCompra) || idx + 1;

          return {
            id: String(c.numeroControlePNCP || `pncp-${idx}`),
            numeroControlePNCP: String(c.numeroControlePNCP || `${cnpj}-1-${seq}/${ano}`),
            cnpjOrgao: cnpj,
            anoCompra: ano,
            sequencialCompra: seq,
            orgao: String(orgaoEntidade.razaoSocial || "Órgão Público"),
            uf: String(unidadeOrgao.ufSigla || (ufFilter !== "TODOS" ? ufFilter : "BR")),
            municipio: String(unidadeOrgao.municipioNome || "Município"),
            portal: portalDetected,
            modalidade: String(c.modalidadeNome || "Dispensa Eletrônica"),
            objeto: obj,
            categoria: cat,
            valorEstimado: Number(c.valorTotalEstimado) || 0,
            dataEncerramento: c.dataEncerramentoProposta
              ? String(c.dataEncerramentoProposta)
              : new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
            linkPncp: c.linkSistemaOrigem
              ? String(c.linkSistemaOrigem)
              : `https://pncp.gov.br/app/editais/${cnpj}/${ano}/${seq}`,
            itensSugeridos: [],
          };
        })
        .filter((item) => {
          const matchPortal = portalFilter === "TODOS" || item.portal === portalFilter;
          const matchNiche = nicheFilter === "TODOS" || item.categoria === nicheFilter;
          const matchKw = !keyword || item.objeto.toLowerCase().includes(keyword);
          return matchPortal && matchNiche && matchKw;
        });

      res.json({
        source: "live",
        opportunities: mapped,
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

  // Server-side proxy for PNCP document attachments
  app.get("/api/pncp/files", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.query.cnpj || "").replace(/\D/g, "");
    const ano = String(req.query.ano || "").replace(/\D/g, "");
    const sequencial = String(req.query.sequencial || "").replace(/\D/g, "");

    if (!cnpj || !ano || !sequencial) {
      res.status(400).json({ error: "Parâmetros cnpj, ano e sequencial são obrigatórios." });
      return;
    }

    try {
      const endpoint = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const upstream = await fetch(endpoint, { signal: controller.signal });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: "Sem anexos disponíveis via API PNCP." });
        return;
      }
      const files = await upstream.json();
      res.json({ files: Array.isArray(files) ? files : [] });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao consultar anexos do PNCP";
      res.status(502).json({ error: msg, files: [] });
    }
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
    console.log(`LicitPro server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
