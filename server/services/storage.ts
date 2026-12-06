import fs from "fs";
import path from "path";
import type { StoredCertificateMeta, StoredPixWebhookEvent } from "../types.ts";

const DATA_DIR = path.resolve(process.cwd(), ".data");
const CERT_META_FILE = path.resolve(DATA_DIR, "certificate.json");
const BANK_PIX_EVENTS_FILE = path.resolve(DATA_DIR, "bank-pix-webhooks.json");

export function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function readStoredCertMeta(): StoredCertificateMeta | null {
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

export function writeStoredCertMeta(meta: StoredCertificateMeta | null): void {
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

export function readPixWebhookEvents(): StoredPixWebhookEvent[] {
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

export function findPixWebhookEventByEndToEndId(endToEndId: string): StoredPixWebhookEvent | null {
  const normalized = String(endToEndId || "").trim();
  if (!normalized) return null;
  const events = readPixWebhookEvents();
  return events.find((ev) => String(ev.endToEndId || "").trim() === normalized) || null;
}

export function appendPixWebhookEvent(event: StoredPixWebhookEvent): void {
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
