import crypto from "crypto";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";
import forge from "node-forge";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, ".data");
const USERS_FILE = path.resolve(DATA_DIR, "users.json");
const PINS_FILE = path.resolve(DATA_DIR, "pins.json");
const CERT_META_FILE = path.resolve(DATA_DIR, "certificate.json");
const FIREBASE_CONFIG_FILE = path.resolve(__dirname, "firebase-applet-config.json");
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const revokedTokens = new Set<string>();

function readFirebaseProjectId(): string {
  try {
    if (fs.existsSync(FIREBASE_CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_FILE, "utf8")) as {
        projectId?: string;
      };
      if (cfg?.projectId) return String(cfg.projectId);
    }
  } catch {
    // fallback to env
  }
  return process.env.FIREBASE_PROJECT_ID || "";
}

let cachedGoogleCerts: Record<string, string> = {};
let cachedGoogleCertsExpiresAt = 0;

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (Date.now() < cachedGoogleCertsExpiresAt && Object.keys(cachedGoogleCerts).length > 0) {
    return cachedGoogleCerts;
  }
  const resp = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
  );
  if (!resp.ok) {
    throw new Error("Não foi possível obter certificados públicos do Firebase Auth.");
  }
  const cacheControl = resp.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedGoogleCerts = (await resp.json()) as Record<string, string>;
  cachedGoogleCertsExpiresAt = Date.now() + Math.max(60, maxAgeSec) * 1000;
  return cachedGoogleCerts;
}

interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const projectId = readFirebaseProjectId();
  if (!projectId) {
    throw new Error("Firebase projectId não configurado no servidor.");
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Token Firebase malformado.");
  }
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8")) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Cabeçalho JWT Firebase inválido.");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error("Sessão Google/Firebase expirada. Faça login novamente.");
  }
  if (payload.iat && payload.iat > nowSec + 300) {
    throw new Error("Token Firebase com iat inválido.");
  }
  if (payload.aud !== projectId) {
    throw new Error("Token Firebase não pertence a este projeto.");
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Emissor do token Firebase inválido.");
  }
  if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) {
    throw new Error("UID do usuário Firebase ausente.");
  }
  if (!payload.email || payload.email_verified !== true) {
    throw new Error("É necessário usar uma conta Google com e-mail verificado.");
  }

  const certs = await getGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error("Chave de assinatura do token Firebase não reconhecida.");
  }

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();
  const sigBuf = Buffer.from(encodedSig, "base64url");
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error("Assinatura do token Firebase inválida.");
  }

  return {
    uid: payload.sub,
    email: payload.email,
    emailVerified: true,
    name: payload.name,
  };
}

type UserRole = "admin" | "tecnico" | "financeiro";

interface StoredUser {
  id: string;
  nome: string;
  email: string;
  whatsapp: string;
  cargo: string;
  role: UserRole;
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

interface StoredPinRecord {
  role: UserRole;
  pinHash: string;
  updatedAt: string;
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

const DEFAULT_TEAM_DIRECTORY: StoredUser[] = [
  {
    id: "u-admin",
    nome: "Administrador Geral",
    email: "admin@nexlic.com.br",
    whatsapp: "5575999998888",
    cargo: "Diretor / Administrador",
    role: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

const INITIAL_PROFILE_PINS: Record<UserRole, string> = {
  admin: "102030",
  financeiro: "102031",
  tecnico: "102032",
};

const ENV_PIN_VARS: Record<UserRole, string> = {
  admin: "ADMIN_ACCESS_PIN",
  financeiro: "FINANCEIRO_ACCESS_PIN",
  tecnico: "TECNICO_ACCESS_PIN",
};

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
    writeStoredUsers(DEFAULT_TEAM_DIRECTORY);
    return DEFAULT_TEAM_DIRECTORY;
  }
  try {
    const raw = fs.readFileSync(USERS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = (parsed as StoredUser[]).filter(
        (u) => u.role === "admin" && u.id !== "u-financeiro" && u.id !== "u-tecnico"
      );
      if (cleaned.length !== parsed.length) {
        const next = cleaned.length > 0 ? cleaned : DEFAULT_TEAM_DIRECTORY;
        writeStoredUsers(next);
        return next;
      }
      return cleaned;
    }
    writeStoredUsers(DEFAULT_TEAM_DIRECTORY);
    return DEFAULT_TEAM_DIRECTORY;
  } catch {
    return DEFAULT_TEAM_DIRECTORY;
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

function readStoredPins(): StoredPinRecord[] {
  ensureDataDir();
  if (!PINS_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho inválido para armazenamento de PINs.");
  }
  let records: StoredPinRecord[] = [];
  if (fs.existsSync(PINS_FILE)) {
    try {
      const raw = fs.readFileSync(PINS_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        records = parsed as StoredPinRecord[];
      }
    } catch {
      records = [];
    }
  }

  let changed = false;
  const roles: UserRole[] = ["admin", "financeiro", "tecnico"];
  for (const role of roles) {
    if (!records.some((r) => r.role === role && typeof r.pinHash === "string" && r.pinHash.includes(":"))) {
      records = records.filter((r) => r.role !== role);
      records.push({
        role,
        pinHash: hashPassword(INITIAL_PROFILE_PINS[role]),
        updatedAt: new Date().toISOString(),
      });
      changed = true;
    }
  }

  if (changed || !fs.existsSync(PINS_FILE)) {
    writeStoredPins(records);
  }
  return records;
}

function writeStoredPins(records: StoredPinRecord[]): void {
  ensureDataDir();
  if (!PINS_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho inválido para armazenamento de PINs.");
  }
  const tmpFile = path.resolve(DATA_DIR, `pins.${process.pid}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho temporário inválido.");
  }
  fs.writeFileSync(tmpFile, JSON.stringify(records, null, 2), "utf8");
  fs.renameSync(tmpFile, PINS_FILE);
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

function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    nome: user.nome,
    email: user.email,
    whatsapp: user.whatsapp,
    cargo: user.cargo,
    role: user.role,
    isDefaultApprover: user.role === "admin",
  };
}

function hashPassword(secret: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(secret, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(secret: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(secret, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyConstantTimeString(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function verifyRolePin(role: UserRole, pin: string, records: StoredPinRecord[]): boolean {
  const envPin = (process.env[ENV_PIN_VARS[role]] || "").trim();
  if (envPin) {
    return verifyConstantTimeString(pin, envPin);
  }
  const record = records.find((r) => r.role === role);
  if (!record) return false;
  return verifyPassword(pin, record.pinHash);
}

function getProfileUser(role: UserRole): PublicUser {
  const users = readStoredUsers();
  const matched = users.find((u) => u.role === role);
  if (matched) return toPublicUser(matched);
  const fallback = DEFAULT_TEAM_DIRECTORY.find((u) => u.role === role)!;
  return toPublicUser(fallback);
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
    res.status(401).json({ error: "Autenticação necessária. Informe seu PIN de acesso." });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: "Sessão inválida ou expirada. Informe o PIN novamente." });
    return;
  }
  req.authUser = payload;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== "admin") {
    res.status(403).json({ error: "Acesso restrito ao perfil Administrador." });
    return;
  }
  next();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPin(pin: string): boolean {
  return /^\d{4,12}$/.test(pin);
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
  app.use(express.json({ limit: "25mb" }));

  // Initialize default scrypt-hashed PINs and team directory on boot
  readStoredPins();
  readStoredUsers();

  // Healthcheck
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  // =========================================================================
  // PIN AUTHENTICATION & PROFILE MANAGEMENT ROUTES
  // =========================================================================

  app.get("/api/auth/status", (_req, res) => {
    readStoredPins();
    res.json({
      mode: "open-admin",
      initialized: true,
    });
  });

  // Temporary passwordless startup: issues an Admin session token automatically
  app.post("/api/auth/auto-admin", (_req, res) => {
    const publicUser = getProfileUser("admin");
    const token = signAuthToken(publicUser);
    res.json({ token, user: publicUser });
  });

  // Authenticate with profile PIN (auto-detects role or validates selected role)
  app.post("/api/auth/login-pin", (req, res) => {
    const pin = String(req.body?.pin || "").trim();
    const requestedRoleRaw = req.body?.role ? String(req.body.role) : "";
    const requestedRole: UserRole | null =
      requestedRoleRaw === "admin" ||
      requestedRoleRaw === "financeiro" ||
      requestedRoleRaw === "tecnico"
        ? requestedRoleRaw
        : null;

    if (!isValidPin(pin)) {
      res.status(400).json({ error: "Informe um PIN numérico válido (4 a 12 dígitos)." });
      return;
    }

    const records = readStoredPins();
    const candidateRoles: UserRole[] = requestedRole
      ? [requestedRole]
      : ["admin", "financeiro", "tecnico"];

    const matchedRole = candidateRoles.find((role) => verifyRolePin(role, pin, records));
    if (!matchedRole) {
      res.status(401).json({ error: "PIN inválido. Verifique o código do seu perfil." });
      return;
    }

    const publicUser = getProfileUser(matchedRole);
    const token = signAuthToken(publicUser);
    res.json({ token, user: publicUser });
  });

  // Exchange a verified Firebase Auth Google ID token + Firestore-validated role for a server API session token
  app.post("/api/auth/firebase-session", async (req, res) => {
    const idToken = String(req.body?.idToken || "").trim();
    const roleRaw = String(req.body?.role || "");
    const role: UserRole | null =
      roleRaw === "admin" || roleRaw === "financeiro" || roleRaw === "tecnico"
        ? roleRaw
        : null;

    if (!idToken || !role) {
      res.status(400).json({ error: "Token Firebase e perfil de acesso são obrigatórios." });
      return;
    }

    try {
      const verified = await verifyFirebaseIdToken(idToken);
      const baseUser = getProfileUser(role);
      const sessionUser: PublicUser = {
        ...baseUser,
        id: verified.uid,
        email: verified.email,
        nome: verified.name || baseUser.nome,
      };
      const token = signAuthToken(sessionUser);
      res.json({ token, user: sessionUser });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Falha ao validar sessão Firebase.";
      res.status(401).json({ error: msg });
    }
  });

  // Update PIN inside logged-in profile (Admin can also update Financeiro / Técnico PINs)
  app.put("/api/auth/pin", requireAuth, (req: AuthenticatedRequest, res) => {
    const caller = req.authUser!;
    const targetRoleRaw = req.body?.targetRole ? String(req.body.targetRole) : caller.role;
    const targetRole: UserRole | null =
      targetRoleRaw === "admin" || targetRoleRaw === "financeiro" || targetRoleRaw === "tecnico"
        ? targetRoleRaw
        : null;

    if (!targetRole) {
      res.status(400).json({ error: "Perfil inválido." });
      return;
    }

    if (caller.role !== "admin" && targetRole !== caller.role) {
      res.status(403).json({ error: "Você só pode alterar o PIN do seu próprio perfil." });
      return;
    }

    const currentPin = String(req.body?.currentPin || "").trim();
    const newPin = String(req.body?.newPin || "").trim();

    if (!isValidPin(newPin)) {
      res.status(400).json({ error: "O novo PIN deve conter entre 4 e 12 dígitos numéricos." });
      return;
    }

    if (process.env[ENV_PIN_VARS[targetRole]]?.trim()) {
      res.status(409).json({
        error: "Este perfil usa um PIN fixo definido nas variáveis de ambiente do servidor.",
      });
      return;
    }

    const records = readStoredPins();

    // Always verify currentPin when editing own PIN (Admin editing another role can override directly)
    if (targetRole === caller.role || caller.role !== "admin") {
      if (!currentPin || !verifyRolePin(targetRole, currentPin, records)) {
        res.status(401).json({ error: "PIN atual incorreto." });
        return;
      }
    }

    // Ensure new PIN does not collide with another profile's PIN
    const otherRoles = (["admin", "financeiro", "tecnico"] as UserRole[]).filter(
      (r) => r !== targetRole
    );
    if (otherRoles.some((r) => verifyRolePin(r, newPin, records))) {
      res.status(409).json({
        error: "Este PIN já está em uso por outro perfil. Escolha um PIN exclusivo.",
      });
      return;
    }

    const updatedAt = new Date().toISOString();
    const updatedRecords = records.map((r) =>
      r.role === targetRole
        ? { ...r, pinHash: hashPassword(newPin), updatedAt }
        : r
    );
    writeStoredPins(updatedRecords);

    res.json({ ok: true, role: targetRole, updatedAt });
  });

  app.get("/api/auth/me", requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.authUser!;
    res.json({ user: getProfileUser(auth.role) });
  });

  app.post("/api/auth/logout", requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser?.jti) {
      revokedTokens.add(req.authUser.jti);
    }
    res.json({ ok: true });
  });

  // List team directory (Admin or Financeiro)
  app.get("/api/auth/users", requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser?.role === "tecnico") {
      res.status(403).json({ error: "Acesso restrito ao Gestor Financeiro e Administrador." });
      return;
    }
    const users = readStoredUsers().map(toPublicUser);
    res.json({ users });
  });

  // Admin creates a team member entry in directory
  app.post("/api/auth/users", requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const nome = String(req.body?.nome || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const whatsapp = String(req.body?.whatsapp || "").trim();
    const cargo = String(req.body?.cargo || "").trim();
    const role: UserRole = "admin";

    if (!nome || !isValidEmail(email)) {
      res.status(400).json({
        error: "Informe nome completo e e-mail válido.",
      });
      return;
    }

    const users = readStoredUsers();
    if (users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: "Já existe um membro cadastrado com este e-mail." });
      return;
    }

    const newUser: StoredUser = {
      id: `u-${crypto.randomUUID().slice(0, 8)}`,
      nome,
      email,
      whatsapp,
      cargo: cargo || "Administrador",
      role,
      createdAt: new Date().toISOString(),
    };

    writeStoredUsers([...users, newUser]);
    res.status(201).json({ user: toPublicUser(newUser) });
  });

  // Admin removes a team member
  app.delete("/api/auth/users/:id", requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.id || "");
    if (req.authUser?.sub === targetId) {
      res.status(400).json({ error: "Não é possível remover o perfil principal ativo." });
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
    const page = Math.max(1, Math.floor(Number(req.query.pagina) || 1));
    const requestedSize = Math.floor(Number(req.query.tamanhoPagina) || 50);
    const pageSize = requestedSize === 25 ? 25 : Math.min(50, Math.max(10, requestedSize));

    try {
      const today = new Date();
      const sevenDaysAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
      const fmtDate = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
      const ufParam = ufFilter && ufFilter !== "TODOS" ? `&uf=${encodeURIComponent(ufFilter)}` : "";
      const ibgeParam = ibgeFilter ? `&codigoMunicipioIbge=${encodeURIComponent(ibgeFilter)}` : "";
      const modCodes = modRaw === "TODOS" ? ["8", "6"] : [/^\d+$/.test(modRaw) ? modRaw : "8"];

      const fetchModalidade = async (code: string, sizeToUse: number) => {
        const apiUrl = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmtDate(
          sevenDaysAgo
        )}&dataFinal=${fmtDate(today)}&codigoModalidadeContratacao=${encodeURIComponent(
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
          return matchPortal && matchNiche && matchKw;
        });

      res.json({
        source: "live",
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
  app.post("/api/read-compliance-doc", requireAuth, async (req: AuthenticatedRequest, res) => {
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
  app.get("/api/certificate/status", requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser?.role === "tecnico") {
      res.status(403).json({ error: "Acesso restrito ao Financeiro e Administrador." });
      return;
    }
    res.json({ certificate: readStoredCertMeta() });
  });

  app.post("/api/certificate/inspect", requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser?.role === "tecnico") {
      res.status(403).json({ error: "Acesso restrito ao Financeiro e Administrador." });
      return;
    }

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
  });

  app.delete("/api/certificate", requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser?.role === "tecnico") {
      res.status(403).json({ error: "Acesso restrito ao Financeiro e Administrador." });
      return;
    }
    writeStoredCertMeta(null);
    res.json({ ok: true });
  });

  // Live Receita Federal CNPJ lookup via allowlisted public endpoints (SSRF-safe)
  app.get("/api/receita/cnpj/:cnpj", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.params.cnpj || "").replace(/\D/g, "");
    if (!/^\d{14}$/.test(cnpj)) {
      res.status(400).json({ error: "Informe um CNPJ válido com 14 dígitos numéricos." });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const brasilApiRes = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
        headers: { Accept: "application/json", "User-Agent": "NEXLIC-SaaS/1.0" },
        signal: controller.signal,
      });

      if (brasilApiRes.ok) {
        const d = (await brasilApiRes.json()) as Record<string, unknown>;
        clearTimeout(timeout);
        res.json({
          cnpj: cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"),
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
          fonte: "Receita Federal (via BrasilAPI)",
        });
        return;
      }

      const receitaWsRes = await fetch(`https://receitaws.com.br/v1/cnpj/${cnpj}`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!receitaWsRes.ok) {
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
        cnpj: String(rw.cnpj || cnpj),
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
        fonte: "Receita Federal (via ReceitaWS)",
      });
    } catch (error) {
      clearTimeout(timeout);
      const msg = error instanceof Error ? error.message : "Falha na consulta à Receita Federal.";
      res.status(502).json({ error: msg });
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
    console.log(`NEXLIC server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
