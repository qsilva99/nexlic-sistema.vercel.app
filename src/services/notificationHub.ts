import { newId } from "../lib/ids";
import { getSupabaseClient } from "../lib/supabaseClient";
import type {
  NotificationChannel,
  NotificationHubItem,
  NotificationSeverity,
} from "../types";

export interface PublishNotificationInput {
  dedupKey: string;
  modulo: string;
  severidade: NotificationSeverity;
  canal?: NotificationChannel;
  titulo: string;
  mensagem: string;
  dados?: Record<string, unknown>;
}

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";
const listeners = new Set<(empresaId: string, items: NotificationHubItem[]) => void>();

function storageKeyFor(empresaId: string): string {
  return `nexlic_notification_hub_${empresaId || DEFAULT_EMPRESA_ID}`;
}

export function readLocalNotifications(empresaId = DEFAULT_EMPRESA_ID): NotificationHubItem[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(storageKeyFor(empresaId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NotificationHubItem[]) : [];
  } catch {
    return [];
  }
}

function writeLocalNotifications(empresaId: string, items: NotificationHubItem[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(storageKeyFor(empresaId), JSON.stringify(items.slice(0, 250)));
  } catch {
    // ignore storage quota errors
  }
}

function notifySubscribers(empresaId: string, items: NotificationHubItem[]): void {
  for (const fn of listeners) {
    try {
      fn(empresaId, items);
    } catch {
      // keep listeners isolated
    }
  }
}

export function subscribeNotificationHub(
  listener: (empresaId: string, items: NotificationHubItem[]) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function listNotifications(
  empresaId = DEFAULT_EMPRESA_ID
): Promise<NotificationHubItem[]> {
  const local = readLocalNotifications(empresaId);
  const client = getSupabaseClient();
  if (!client) return local;

  try {
    const { data, error } = await client
      .from("notificacoes")
      .select("id, dedup_key, modulo, severidade, canal, titulo, mensagem, lida, lida_em, criado_em, dados")
      .eq("empresa_id", empresaId || DEFAULT_EMPRESA_ID)
      .order("criado_em", { ascending: false })
      .limit(200);

    if (error || !Array.isArray(data)) {
      return local;
    }

    const remoteItems: NotificationHubItem[] = data.map((row) => ({
      id: String(row.id),
      dedupKey: String(row.dedup_key),
      modulo: String(row.modulo || "sistema"),
      severidade: (row.severidade as NotificationSeverity) || "info",
      canal: (row.canal as NotificationChannel) || "in_app",
      titulo: String(row.titulo || ""),
      mensagem: String(row.mensagem || ""),
      lida: Boolean(row.lida),
      lidaEm: row.lida_em ? String(row.lida_em) : undefined,
      criadoEm: String(row.criado_em || new Date().toISOString()),
      dados:
        row.dados && typeof row.dados === "object"
          ? (row.dados as Record<string, unknown>)
          : undefined,
    }));

    const byDedup = new Map<string, NotificationHubItem>();
    for (const item of remoteItems) byDedup.set(item.dedupKey, item);
    for (const item of local) {
      if (!byDedup.has(item.dedupKey)) byDedup.set(item.dedupKey, item);
    }
    const merged = Array.from(byDedup.values()).sort((a, b) =>
      b.criadoEm.localeCompare(a.criadoEm)
    );
    writeLocalNotifications(empresaId, merged);
    return merged;
  } catch {
    return local;
  }
}

export async function publishNotificationsBatch(
  empresaId: string = DEFAULT_EMPRESA_ID,
  inputs: PublishNotificationInput[]
): Promise<{ created: NotificationHubItem[]; all: NotificationHubItem[] }> {
  const resolvedEmpresaId = empresaId || DEFAULT_EMPRESA_ID;
  const current = readLocalNotifications(resolvedEmpresaId);
  const existingKeys = new Set(current.map((item) => item.dedupKey));

  const created: NotificationHubItem[] = [];
  const nowIso = new Date().toISOString();

  for (const input of inputs) {
    const dedupKey = String(input.dedupKey || "").trim();
    if (!dedupKey || existingKeys.has(dedupKey)) continue;
    existingKeys.add(dedupKey);
    created.push({
      id: newId("notif"),
      dedupKey,
      modulo: input.modulo,
      severidade: input.severidade,
      canal: input.canal || "in_app",
      titulo: input.titulo,
      mensagem: input.mensagem,
      lida: false,
      criadoEm: nowIso,
      dados: input.dados,
    });
  }

  if (created.length === 0) {
    return { created: [], all: current };
  }

  const next = [...created, ...current].slice(0, 250);
  writeLocalNotifications(resolvedEmpresaId, next);
  notifySubscribers(resolvedEmpresaId, next);

  const client = getSupabaseClient();
  if (client) {
    try {
      const payload = created.map((item) => ({
        id: item.id,
        empresa_id: resolvedEmpresaId,
        dedup_key: item.dedupKey,
        modulo: item.modulo,
        severidade: item.severidade,
        canal: item.canal,
        titulo: item.titulo,
        mensagem: item.mensagem,
        lida: false,
        dados: item.dados || {},
        criado_em: item.criadoEm,
      }));
      await client
        .from("notificacoes")
        .upsert(payload, { onConflict: "empresa_id,dedup_key", ignoreDuplicates: true });
    } catch {
      // Mantém persistência local se Supabase estiver offline ou sem RLS
    }
  }

  return { created, all: next };
}

export async function publishNotification(
  empresaId: string = DEFAULT_EMPRESA_ID,
  input: PublishNotificationInput
): Promise<NotificationHubItem | null> {
  const { created } = await publishNotificationsBatch(empresaId, [input]);
  return created[0] || null;
}

export async function markHubNotificationRead(
  empresaId: string = DEFAULT_EMPRESA_ID,
  notificationId: string,
  read = true
): Promise<NotificationHubItem[]> {
  const resolvedEmpresaId = empresaId || DEFAULT_EMPRESA_ID;
  const nowIso = new Date().toISOString();
  const current = readLocalNotifications(resolvedEmpresaId);
  const next = current.map((item) =>
    item.id === notificationId
      ? { ...item, lida: read, lidaEm: read ? nowIso : undefined }
      : item
  );
  writeLocalNotifications(resolvedEmpresaId, next);
  notifySubscribers(resolvedEmpresaId, next);

  const client = getSupabaseClient();
  if (client) {
    try {
      await client
        .from("notificacoes")
        .update({ lida: read, lida_em: read ? nowIso : null })
        .eq("id", notificationId)
        .eq("empresa_id", resolvedEmpresaId);
    } catch {
      // non-fatal
    }
  }

  return next;
}

export async function markAllHubNotificationsRead(
  empresaId: string = DEFAULT_EMPRESA_ID
): Promise<NotificationHubItem[]> {
  const resolvedEmpresaId = empresaId || DEFAULT_EMPRESA_ID;
  const nowIso = new Date().toISOString();
  const current = readLocalNotifications(resolvedEmpresaId);
  const next = current.map((item) =>
    item.lida ? item : { ...item, lida: true, lidaEm: nowIso }
  );
  writeLocalNotifications(resolvedEmpresaId, next);
  notifySubscribers(resolvedEmpresaId, next);

  const client = getSupabaseClient();
  if (client) {
    try {
      await client
        .from("notificacoes")
        .update({ lida: true, lida_em: nowIso })
        .eq("empresa_id", resolvedEmpresaId)
        .eq("lida", false);
    } catch {
      // non-fatal
    }
  }

  return next;
}

export interface ExternalAlertDispatchClientResponse {
  ok: boolean;
  configured?: boolean;
  sent?: boolean;
  deduplicated?: boolean;
  skipped?: boolean;
  status?: "enviado" | "duplicado" | "não configurado" | "falha";
  message?: string;
  error?: string;
}

export async function fetchExternalAlertChannelStatus(
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{
  webhookConfigured: boolean;
  emailConfigured: boolean;
  anyConfigured: boolean;
  providerSummary: string;
} | null> {
  try {
    const res = await apiFetch("/api/notifications/external-status");
    if (!res.ok) return null;
    const data = (await res.json()) as {
      webhookConfigured?: boolean;
      emailConfigured?: boolean;
      anyConfigured?: boolean;
      providerSummary?: string;
    };
    return {
      webhookConfigured: Boolean(data.webhookConfigured),
      emailConfigured: Boolean(data.emailConfigured),
      anyConfigured: Boolean(data.anyConfigured),
      providerSummary: data.providerSummary || "não configurado",
    };
  } catch {
    return null;
  }
}

export async function testExternalAlertChannel(
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>
): Promise<ExternalAlertDispatchClientResponse> {
  try {
    const res = await apiFetch("/api/notifications/test-external", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = (await res.json()) as ExternalAlertDispatchClientResponse;
    return data;
  } catch (err) {
    return {
      ok: false,
      status: "falha",
      message: err instanceof Error ? err.message : "Erro ao testar canal externo.",
    };
  }
}

export async function dispatchCriticalExternalAlert(
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>,
  input: {
    dedupKey: string;
    modulo: string;
    title: string;
    message: string;
    numeroPregao?: string;
  }
): Promise<ExternalAlertDispatchClientResponse | null> {
  try {
    const res = await apiFetch("/api/notifications/dispatch-critical", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) return null;
    return (await res.json()) as ExternalAlertDispatchClientResponse;
  } catch {
    return null;
  }
}

export async function dispatchDailyDigestExternalAlert(
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>,
  input: {
    dateIso: string;
    title: string;
    message: string;
    manual?: boolean;
  }
): Promise<ExternalAlertDispatchClientResponse> {
  try {
    const res = await apiFetch("/api/notifications/dispatch-daily-digest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return (await res.json()) as ExternalAlertDispatchClientResponse;
  } catch (err) {
    return {
      ok: false,
      status: "falha",
      message: err instanceof Error ? err.message : "Erro ao enviar resumo diário.",
    };
  }
}

