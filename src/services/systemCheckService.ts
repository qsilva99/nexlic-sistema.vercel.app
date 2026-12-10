import { formatLocalDateTimeBR } from "../lib/dates";
import {
  AI_INCOMPLETE_RESPONSE_MSG,
  AI_SERVER_UNREACHABLE_MSG,
  checkAiHealth,
  isHtmlPayload,
} from "../lib/safeApiFetch";
import { getSupabaseClient } from "../lib/supabaseClient";
import { SUPABASE_STORAGE_BUCKET } from "./supabaseSync";

export type ProbeStatus = "ok" | "warn" | "fail";

export interface ProbeCardResult {
  id: string;
  title: string;
  status: ProbeStatus;
  detail: string;
  howToFix?: string;
  latencyMs?: number;
}

export interface SystemTableStatus {
  name: string;
  exists: boolean;
  rls_enabled: boolean;
  policy_count: number;
}

export interface SupabaseSystemStatusRpc {
  checked_at: string;
  empresa_id: string | null;
  tables: SystemTableStatus[];
  cron_job: {
    extension_pg_cron: boolean;
    extension_pg_net: boolean;
    exists: boolean;
    jobname: string;
    schedule: string | null;
    active: boolean;
    last_run_at: string | null;
    last_run_status: string | null;
    last_run_message: string | null;
    error?: string | null;
  };
  vault: {
    accessible: boolean;
    expected_names: string[];
    present_names: string[];
    error?: string | null;
  };
  robot: {
    last_job: {
      id: string;
      status: string;
      criado_por?: string;
      iniciado_em?: string;
      finalizado_em?: string;
      duracao_ms?: number;
      erro_detalhe?: string;
      resultado?: {
        checked?: number;
        changed?: number;
        failed?: number;
        externalAlertsSent?: number;
      };
    } | null;
    active_monitors_count: number;
    last_monitor_check_at: string | null;
  };
  storage: {
    bucket: string;
    exists: boolean;
    public: boolean;
  };
}

export interface SystemCheckReport {
  checkedAt: string;
  overallStatus: ProbeStatus;
  summary: {
    okCount: number;
    warnCount: number;
    failCount: number;
    tablesExpected: number;
    tablesPresent: number;
    tablesWithRls: number;
    tablesMissingPolicy: number;
  };
  probes: ProbeCardResult[];
  rpcStatus: SupabaseSystemStatusRpc | null;
  rpcError?: string;
}

/**
 * Remove qualquer possível segredo/token/JWT antes de exibir ou copiar relatório.
 */
export function scrubSecrets(rawText: string): string {
  return String(rawText || "")
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [OCULTO]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, "[JWT_OCULTO]")
    .replace(/\bsb_secret_[A-Za-z0-9_-]+/g, "[SB_SECRET_OCULTO]")
    .replace(/\bAIza[A-Za-z0-9_-]{12,}/g, "[GEMINI_KEY_OCULTO]")
    .replace(
      /(x-nexlic-cron-secret|x-webhook-secret|service_role|GEMINI_API_KEY|BANK_WEBHOOK_SECRET|NEXLIC_CRON_SECRET)\s*[:=]\s*(?!(?:configurada|pendente|ausente|ok|true|false|n\/d)\b)[^\s,;]+/gi,
      "$1=[OCULTO]"
    );
}

interface ServerCheckPayload {
  checkedAt: string;
  runtime?: string;
  hasSupabaseUrl?: boolean;
  supabaseUrlValid?: boolean;
  supabaseUrlProblem?: string | null;
  invalidUrlEnvVar?: string | null;
  diagnosticMessage?: string;
  hasSupabaseAnonKey?: boolean;
  hasGeminiKey?: boolean;
  serverConfig: {
    ok: boolean;
    aiConfigured: boolean;
    hasGeminiKey?: boolean;
    hasSupabaseUrl?: boolean;
    supabaseUrlValid?: boolean;
    supabaseUrlProblem?: string | null;
    invalidUrlEnvVar?: string | null;
    diagnosticMessage?: string;
    hasSupabaseAnonKey?: boolean;
    supabaseAuthConfigured: boolean;
    supabaseUrlConfigured?: boolean;
    supabaseAnonKeyConfigured?: boolean;
    bankWebhookSecretConfigured: boolean;
    initialAdminEmailConfigured: boolean;
    geminiPrimaryModel: string;
    geminiFallbackModel: string;
  };
  checks: {
    gemini: {
      status: ProbeStatus;
      ok: boolean;
      modelUsed?: string;
      latencyMs?: number;
      detail: string;
      howToFix?: string;
    };
    pncp: {
      status: ProbeStatus;
      ok: boolean;
      latencyMs?: number;
      detail: string;
      howToFix?: string;
    };
    brasilApi: {
      status: ProbeStatus;
      ok: boolean;
      latencyMs?: number;
      detail: string;
      howToFix?: string;
    };
  };
}

async function runStorageLiveProbe(empresaId?: string): Promise<ProbeCardResult> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      id: "storage-probe",
      title: `Storage (${SUPABASE_STORAGE_BUCKET})`,
      status: "fail",
      detail: "Cliente Supabase não inicializado no navegador.",
      howToFix: "Configure URL e chave publicável do Supabase (sb_publishable_...) e faça login.",
    };
  }

  const probePath = `${empresaId || "default"}/system-check/probe-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 6)}.txt`;
  const startedAt = Date.now();
  let uploaded = false;

  try {
    const content = new Blob(["nexlic-storage-probe"], { type: "text/plain" });
    const { error: uploadError } = await client.storage
      .from(SUPABASE_STORAGE_BUCKET)
      .upload(probePath, content, {
        contentType: "text/plain",
        upsert: true,
      });

    if (uploadError) {
      return {
        id: "storage-probe",
        title: `Storage (${SUPABASE_STORAGE_BUCKET})`,
        status: "fail",
        latencyMs: Date.now() - startedAt,
        detail: `Falha ao enviar arquivo de teste: ${uploadError.message}`,
        howToFix:
          `Crie o bucket '${SUPABASE_STORAGE_BUCKET}' no painel Storage do Supabase (privado) e aplique as políticas de Storage da migração 002_complete_erp_multitenant.sql.`,
      };
    }

    uploaded = true;
    const { error: deleteError } = await client.storage
      .from(SUPABASE_STORAGE_BUCKET)
      .remove([probePath]);

    const latencyMs = Date.now() - startedAt;
    if (deleteError) {
      return {
        id: "storage-probe",
        title: `Storage (${SUPABASE_STORAGE_BUCKET})`,
        status: "warn",
        latencyMs,
        detail: `Upload OK, porém falha ao remover arquivo de teste (${deleteError.message}).`,
        howToFix:
          `Garanta permissão DELETE para usuários autenticados no bucket '${SUPABASE_STORAGE_BUCKET}'.`,
      };
    }

    uploaded = false;
    return {
      id: "storage-probe",
      title: `Storage (${SUPABASE_STORAGE_BUCKET})`,
      status: "ok",
      latencyMs,
      detail: `Envio e remoção de arquivo de teste concluídos em ${latencyMs}ms.`,
    };
  } catch (err) {
    return {
      id: "storage-probe",
      title: `Storage (${SUPABASE_STORAGE_BUCKET})`,
      status: "fail",
      latencyMs: Date.now() - startedAt,
      detail: err instanceof Error ? err.message : "Erro ao testar Storage no Supabase.",
      howToFix:
        `Verifique se o bucket '${SUPABASE_STORAGE_BUCKET}' existe e se sua sessão tem acesso autenticado.`,
    };
  } finally {
    if (uploaded) {
      try {
        await client.storage.from(SUPABASE_STORAGE_BUCKET).remove([probePath]);
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

export type DiagnosticApiFetchInit = RequestInit & {
  skipForceLogoutOn401?: boolean;
};

export async function runFullSystemCheck(params: {
  apiFetch: (input: string, init?: DiagnosticApiFetchInit) => Promise<Response>;
  activeEmpresaId?: string;
}): Promise<SystemCheckReport> {
  const checkedAt = new Date().toISOString();
  const probes: ProbeCardResult[] = [];
  const client = getSupabaseClient();

  // 1. Sessão & Login Supabase
  let hasSession = false;
  if (!client) {
    probes.push({
      id: "supabase-auth",
      title: "Sessão e Login Supabase",
      status: "fail",
      detail: "Cliente Supabase não configurado no navegador.",
      howToFix:
        "Informe a URL do projeto e a chave PUBLICÁVEL (sb_publishable_...) em VITE_SUPABASE_ANON_KEY.",
    });
  } else {
    try {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session?.user) {
        probes.push({
          id: "supabase-auth",
          title: "Sessão e Login Supabase",
          status: "fail",
          detail: error?.message || "Nenhuma sessão ativa encontrada.",
          howToFix: "Faça login novamente com seu e-mail e senha do Supabase.",
        });
      } else {
        hasSession = true;
        probes.push({
          id: "supabase-auth",
          title: "Sessão e Login Supabase",
          status: "ok",
          detail: `Sessão ativa validada para ${data.session.user.email || data.session.user.id}.`,
        });
      }
    } catch (err) {
      probes.push({
        id: "supabase-auth",
        title: "Sessão e Login Supabase",
        status: "fail",
        detail: err instanceof Error ? err.message : "Erro ao verificar sessão Supabase.",
        howToFix: "Verifique a conexão com o projeto Supabase e refaça o login.",
      });
    }
  }

  // 2. Servidor Express /api/health
  const health = await checkAiHealth();
  const healthMissingSupa = health.online && health.supabaseAuthConfigured === false;
  const missingSupaVars: string[] = [];
  if (health.supabaseUrlConfigured === false) {
    missingSupaVars.push("VITE_SUPABASE_URL");
  }
  if (health.supabaseAnonKeyConfigured === false) {
    missingSupaVars.push("VITE_SUPABASE_ANON_KEY");
  }

  probes.push({
    id: "express-health",
    title: "Servidor Express (/api/health)",
    status: !health.online
      ? "fail"
      : !health.aiConfigured || healthMissingSupa
        ? "warn"
        : "ok",
    detail: health.online
      ? `Servidor online (${health.runtime || "express"}) · Modelo padrão: ${
          health.geminiModel || "n/d"
        } · Chave Gemini: ${
          health.aiConfigured ? "configurada" : "pendente (GEMINI_API_KEY)"
        } · Auth Supabase no servidor: ${
          health.supabaseAuthConfigured === true
            ? "configurada"
            : health.supabaseAuthConfigured === false
              ? `pendente (faltam: ${missingSupaVars.join(" e ") || "VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY"})`
              : "n/d"
        }`
      : health.htmlReturned
        ? `Modo somente estático ou proxy HTML detectado: /api/health retornou text/html (HTTP ${
            health.httpStatus ?? 200
          }).`
        : health.message || "Servidor /api não respondeu.",
    howToFix: !health.online
      ? "Este endereço está servindo apenas o frontend estático (sem backend Express). Abra o NEXLIC pela URL de desenvolvimento do AI Studio (onde `tsx server.ts` roda na porta 3000) ou confirme o encaminhamento de `/api/*` no proxy."
      : healthMissingSupa || !health.aiConfigured
        ? `Salve exatamente ${[
            ...missingSupaVars,
            ...(!health.aiConfigured ? ["GEMINI_API_KEY"] : []),
          ].join(", ")} em Settings > Secrets no AI Studio (o servidor também aceita SUPABASE_URL / SUPABASE_ANON_KEY) e reinicie o servidor Express para aplicar.`
        : undefined,
  });

  // 3. RPC public.nexlic_system_status() + 4. Storage probe + 5. Backend diagnostic
  let rpcStatus: SupabaseSystemStatusRpc | null = null;
  let rpcError: string | undefined;

  const rpcPromise = (async () => {
    if (!client || !hasSession) {
      rpcError = "Sessão Supabase ativa necessária para executar public.nexlic_system_status().";
      return;
    }
    try {
      const { data, error } = await client.rpc("nexlic_system_status");
      if (error) {
        rpcError = error.message;
        return;
      }
      if (data && typeof data === "object") {
        rpcStatus = data as SupabaseSystemStatusRpc;
      }
    } catch (err) {
      rpcError = err instanceof Error ? err.message : "Erro ao chamar nexlic_system_status().";
    }
  })();

  const storageProbePromise = runStorageLiveProbe(params.activeEmpresaId);

  const serverCheckPromise = (async (): Promise<ServerCheckPayload | null> => {
    let resp: Response;
    try {
      resp = await params.apiFetch("/api/system-check/run", {
        method: "POST",
        headers: { Accept: "application/json" },
        skipForceLogoutOn401: true,
      });
    } catch (err) {
      probes.push({
        id: "server-diagnostics",
        title: "Diagnóstico do Servidor (IA / PNCP / BrasilAPI)",
        status: "fail",
        detail:
          err instanceof Error
            ? `Erro de conexão ao consultar /api/system-check/run: ${err.message}`
            : "Erro de conexão ao consultar /api/system-check/run.",
        howToFix:
          "Verifique se sua sessão Supabase está ativa e se o servidor Node/Express está em execução na URL do AI Studio.",
      });
      return null;
    }

    let rawText = "";
    try {
      rawText = await resp.text();
    } catch {
      probes.push({
        id: "server-diagnostics",
        title: "Diagnóstico do Servidor (IA / PNCP / BrasilAPI)",
        status: "fail",
        detail: `Não foi possível ler a resposta de /api/system-check/run (HTTP ${resp.status}).`,
        howToFix:
          "Reinicie o servidor de desenvolvimento no AI Studio e execute a verificação novamente.",
      });
      return null;
    }

    const trimmed = rawText.trim();
    const contentType = resp.headers.get("content-type") || "desconhecido";
    const isHtml = isHtmlPayload(resp, trimmed);

    if (isHtml) {
      const secretsNote = healthMissingSupa
        ? " Além disso, VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY ainda estão pendentes nos Secrets do servidor."
        : "";
      probes.push({
        id: "server-diagnostics",
        title: "Diagnóstico do Servidor (IA / PNCP / BrasilAPI)",
        status: "fail",
        detail: `${AI_SERVER_UNREACHABLE_MSG} (/api/system-check/run recebeu HTML ${contentType} com HTTP ${resp.status} em vez de JSON).`,
        howToFix:
          resp.status === 200
            ? `O endereço atual devolveu a página HTML (SPA) para uma chamada POST /api/*. Abra o NEXLIC pela URL de desenvolvimento do AI Studio (onde o Express atende /api/* antes do Vite/SPA) ou verifique o proxy da publicação.${secretsNote}`
            : `O servidor ou proxy retornou página HTML HTTP ${resp.status} ao executar /api/system-check/run. Reinicie o servidor no AI Studio e confirme VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY e GEMINI_API_KEY em Settings > Secrets.${secretsNote}`,
      });
      return null;
    }

    let parsed: unknown = null;
    try {
      parsed = trimmed ? JSON.parse(trimmed) : null;
    } catch {
      parsed = null;
    }

    if (!parsed || typeof parsed !== "object") {
      probes.push({
        id: "server-diagnostics",
        title: "Diagnóstico do Servidor (IA / PNCP / BrasilAPI)",
        status: "fail",
        detail: `Resposta não-JSON de /api/system-check/run (HTTP ${resp.status}, tipo ${contentType}).`,
        howToFix:
          resp.status === 502 || resp.status === 504
            ? "O servidor ou proxy expirou ao testar IA/PNCP/BrasilAPI. Clique em 'Executar verificação completa' novamente ou reinicie o servidor no AI Studio."
            : "Reinicie o servidor Express no AI Studio e confirme se VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY e GEMINI_API_KEY estão configuradas em Settings > Secrets.",
      });
      return null;
    }

    const record = parsed as Record<string, unknown>;
    if (typeof record.error === "string" && record.error.trim().length > 0) {
      const errMsg = record.error.trim();
      let fixHint =
        "Verifique se o servidor Node/Express está ativo e se sua conta possui perfil 'admin' ativo no Supabase.";
      if (
        resp.status === 503 ||
        /VITE_SUPABASE_URL|VITE_SUPABASE_ANON_KEY|SUPABASE_URL|Invalid supabaseUrl/i.test(errMsg)
      ) {
        const invalidVar =
          typeof record.invalidUrlEnvVar === "string" && record.invalidUrlEnvVar.trim()
            ? record.invalidUrlEnvVar.trim()
            : null;
        fixHint = invalidVar
          ? `Revise a variável ${invalidVar} no ambiente do servidor (Render > Environment ou AI Studio > Secrets): informe a URL completa começando com https:// (ex.: https://seu-projeto.supabase.co) e reinicie o servidor.`
          : "Adicione ou revise SUPABASE_URL / VITE_SUPABASE_URL (começando com https://) e SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY no Render (ou Settings > Secrets no AI Studio) e reinicie o servidor Express.";
      } else if (resp.status === 403) {
        fixHint =
          "Confirme na tabela public.perfis_usuarios do Supabase que seu usuário tem role = 'admin' e ativo = true.";
      } else if (resp.status === 401) {
        fixHint =
          "O servidor retornou HTTP 401 (sessão não aceita pelo backend), mas seu login local foi preservado. Verifique se VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets do servidor correspondem ao mesmo projeto Supabase deste navegador ou tente renovar seu login.";
      } else if (resp.status === 404) {
        fixHint = "Reinicie o servidor de desenvolvimento para registrar a rota /api/system-check/run.";
      }
      probes.push({
        id: "server-diagnostics",
        title: "Diagnóstico do Servidor (IA / PNCP / BrasilAPI)",
        status: "fail",
        detail: `HTTP ${resp.status}: ${errMsg}`,
        howToFix: fixHint,
      });
      return null;
    }

    if (!resp.ok || !record.checks || !record.serverConfig) {
      probes.push({
        id: "server-diagnostics",
        title: "Diagnóstico do Servidor (IA / PNCP / BrasilAPI)",
        status: "fail",
        detail:
          resp.status === 401
            ? "HTTP 401: Autenticação rejeitada pelo servidor ao consultar /api/system-check/run."
            : `${AI_INCOMPLETE_RESPONSE_MSG} (HTTP ${resp.status}).`,
        howToFix:
          resp.status === 401
            ? "O servidor rejeitou o token JWT (HTTP 401), mantendo sua sessão local ativa. Confirme se VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets do servidor correspondem ao mesmo projeto Supabase deste navegador."
            : "Reinicie o servidor Express no AI Studio e execute o diagnóstico novamente.",
      });
      return null;
    }

    return parsed as ServerCheckPayload;
  })();

  const [, storageProbe, serverPayload] = await Promise.all([
    rpcPromise,
    storageProbePromise,
    serverCheckPromise,
  ]);

  if (serverPayload) {
    const cfg = serverPayload.serverConfig;
    const hasSupaUrl =
      cfg.hasSupabaseUrl ?? serverPayload.hasSupabaseUrl ?? cfg.supabaseUrlConfigured ?? cfg.supabaseAuthConfigured;
    const hasSupaKey =
      cfg.hasSupabaseAnonKey ?? serverPayload.hasSupabaseAnonKey ?? cfg.supabaseAnonKeyConfigured ?? cfg.supabaseAuthConfigured;
    const hasGemini = cfg.hasGeminiKey ?? serverPayload.hasGeminiKey ?? cfg.aiConfigured;
    const invalidUrlVar = cfg.invalidUrlEnvVar ?? serverPayload.invalidUrlEnvVar ?? null;
    const urlProblem = cfg.supabaseUrlProblem ?? serverPayload.supabaseUrlProblem ?? null;
    const serverDiagMsg = cfg.diagnosticMessage ?? serverPayload.diagnosticMessage ?? "";

    const missingRequiredSecrets = [
      ...(!hasSupaUrl && !invalidUrlVar ? ["SUPABASE_URL / VITE_SUPABASE_URL"] : []),
      ...(!hasSupaKey ? ["SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY"] : []),
      ...(!hasGemini ? ["GEMINI_API_KEY"] : []),
    ];
    const optionalWebhookNote = !cfg.bankWebhookSecretConfigured
      ? "Webhook PIX Secret (BANK_WEBHOOK_SECRET) é opcional caso o webhook PIX não esteja em uso."
      : "";

    const supaUrlLabel = hasSupaUrl
      ? "OK"
      : invalidUrlVar
        ? `Inválida em ${invalidUrlVar} (${urlProblem || "deve começar com https:// ou http://"})`
        : "Ausente (defina SUPABASE_URL ou VITE_SUPABASE_URL)";

    const fixParts: string[] = [];
    if (serverDiagMsg) {
      fixParts.push(serverDiagMsg);
    } else if (missingRequiredSecrets.length > 0) {
      fixParts.push(
        `Salve ${missingRequiredSecrets.join(
          ", "
        )} nas variáveis de ambiente do servidor (Render > Environment ou AI Studio Settings > Secrets) e reinicie o servidor Express.`
      );
    }
    if (optionalWebhookNote) {
      fixParts.push(optionalWebhookNote);
    }

    probes.push({
      id: "server-secrets",
      title: "Configuração do Servidor (Secrets)",
      status:
        hasGemini && hasSupaUrl && hasSupaKey
          ? cfg.bankWebhookSecretConfigured
            ? "ok"
            : "warn"
          : "fail",
      detail: `hasSupabaseUrl: ${supaUrlLabel} · hasSupabaseAnonKey: ${
        hasSupaKey ? "OK" : "Ausente (defina SUPABASE_ANON_KEY ou VITE_SUPABASE_ANON_KEY)"
      } · hasGeminiKey: ${
        hasGemini ? "OK" : "Ausente (defina GEMINI_API_KEY)"
      } · Webhook PIX Secret: ${
        cfg.bankWebhookSecretConfigured
          ? "OK"
          : "Não configurado (opcional se o webhook PIX não estiver em uso)"
      }`,
      howToFix: fixParts.length > 0 ? fixParts.join(" ") : undefined,
    });

    probes.push({
      id: "gemini-live",
      title: "IA Gemini (Teste Mínimo)",
      status: serverPayload.checks.gemini.status,
      latencyMs: serverPayload.checks.gemini.latencyMs,
      detail: serverPayload.checks.gemini.detail,
      howToFix: serverPayload.checks.gemini.howToFix,
    });

    probes.push({
      id: "pncp-live",
      title: "API PNCP (Consulta ao Vivo)",
      status: serverPayload.checks.pncp.status,
      latencyMs: serverPayload.checks.pncp.latencyMs,
      detail: serverPayload.checks.pncp.detail,
      howToFix: serverPayload.checks.pncp.howToFix,
    });

    probes.push({
      id: "brasilapi-live",
      title: "BrasilAPI (Consulta ao Vivo)",
      status: serverPayload.checks.brasilApi.status,
      latencyMs: serverPayload.checks.brasilApi.latencyMs,
      detail: serverPayload.checks.brasilApi.detail,
      howToFix: serverPayload.checks.brasilApi.howToFix,
    });
  }

  probes.push(storageProbe);

  // Avaliar RPC: Tabelas, Cron, Vault e Robô
  const typedRpc = rpcStatus as SupabaseSystemStatusRpc | null;
  if (!typedRpc) {
    probes.push({
      id: "supabase-rpc",
      title: "Banco de Dados, RLS, Cron e Vault (Supabase)",
      status: "fail",
      detail: rpcError || "Função public.nexlic_system_status() indisponível.",
      howToFix:
        "Execute todas as migrações SQL na ordem descrita em docs/MIGRACOES.md (especialmente 004_etapa3_fixes_and_price_bank.sql) no SQL Editor do Supabase.",
    });
  } else {
    const missingTables = typedRpc.tables.filter((t) => !t.exists).map((t) => t.name);
    const noRlsTables = typedRpc.tables.filter((t) => t.exists && !t.rls_enabled).map((t) => t.name);
    const noPolicyTables = typedRpc.tables
      .filter((t) => t.exists && t.policy_count === 0)
      .map((t) => t.name);

    probes.push({
      id: "db-schema-rls",
      title: "Tabelas, RLS e Políticas no Supabase",
      status:
        missingTables.length > 0 || noRlsTables.length > 0
          ? "fail"
          : noPolicyTables.length > 0
            ? "warn"
            : "ok",
      detail: `${typedRpc.tables.length - missingTables.length}/${typedRpc.tables.length} tabelas presentes · RLS ativo em ${
        typedRpc.tables.filter((t) => t.rls_enabled).length
      } · Sem políticas: ${noPolicyTables.length}`,
      howToFix:
        missingTables.length > 0
          ? `Faltam tabelas (${missingTables.slice(0, 6).join(", ")}${
              missingTables.length > 6 ? "..." : ""
            }). Rode os scripts de docs/MIGRACOES.md no SQL Editor.`
          : noRlsTables.length > 0 || noPolicyTables.length > 0
            ? `Rode supabase/migrations/005_fix_estoque_rls_and_robot_diag.sql no SQL Editor do Supabase para corrigir RLS/políticas em: ${[
                ...noRlsTables,
                ...noPolicyTables,
              ]
                .slice(0, 6)
                .join(", ")}.`
            : undefined,
    });

    const expectedVault = typedRpc.vault.expected_names || ["nexlic_edge_url", "nexlic_cron_secret"];
    const presentVault = typedRpc.vault.present_names || [];
    const missingVault = expectedVault.filter((n) => !presentVault.includes(n));
    const cron = typedRpc.cron_job;

    probes.push({
      id: "robot-cron-vault",
      title: "Robô 30m (pg_cron + Vault — apenas nomes)",
      status:
        cron.exists && cron.active && missingVault.length === 0
          ? "ok"
          : cron.exists || presentVault.length > 0
            ? "warn"
            : "fail",
      detail: `Extensões: pg_cron=${cron.extension_pg_cron ? "ON" : "OFF"}, pg_net=${
        cron.extension_pg_net ? "ON" : "OFF"
      } · Cron '${cron.jobname}': ${
        cron.exists ? (cron.active ? `ativo (${cron.schedule})` : "inativo") : "não agendado"
      } · Segredos no Vault: ${
        presentVault.length > 0 ? presentVault.join(", ") : "nenhum encontrado"
      }${
        typedRpc.robot.last_job
          ? ` · Última execução do Robô: ${typedRpc.robot.last_job.status} (${formatLocalDateTimeBR(
              typedRpc.robot.last_job.finalizado_em || typedRpc.robot.last_job.iniciado_em
            )})`
          : ""
      }${cron.error ? ` · Erro cron: ${cron.error}` : ""}${
        typedRpc.vault.error ? ` · Erro Vault: ${typedRpc.vault.error}` : ""
      }`,
      howToFix:
        !cron.extension_pg_cron || !cron.extension_pg_net
          ? "No Supabase, ative pg_cron e pg_net em Database > Extensions, execute supabase/migrations/005_fix_estoque_rls_and_robot_diag.sql e cadastre os segredos no Vault conforme docs/ATIVAR_ROBO.md."
          : !cron.exists
            ? "Execute supabase/migrations/005_fix_estoque_rls_and_robot_diag.sql no SQL Editor do Supabase para criar o agendamento 'nexlic-robot-runner-30m'."
            : missingVault.length > 0
              ? `Siga o guia docs/ATIVAR_ROBO.md para cadastrar no Vault os segredos pendentes (${missingVault.join(
                  ", "
                )}) e publicar a Edge Function nexlic-robot-runner.`
              : undefined,
    });
  }

  const tablesExpected = typedRpc?.tables.length ?? 0;
  const tablesPresent = typedRpc?.tables.filter((t) => t.exists).length ?? 0;
  const tablesWithRls = typedRpc?.tables.filter((t) => t.exists && t.rls_enabled).length ?? 0;
  const tablesMissingPolicy =
    typedRpc?.tables.filter((t) => t.exists && t.policy_count === 0).length ?? 0;

  const okCount = probes.filter((p) => p.status === "ok").length;
  const warnCount = probes.filter((p) => p.status === "warn").length;
  const failCount = probes.filter((p) => p.status === "fail").length;
  const overallStatus: ProbeStatus = failCount > 0 ? "fail" : warnCount > 0 ? "warn" : "ok";

  return {
    checkedAt,
    overallStatus,
    summary: {
      okCount,
      warnCount,
      failCount,
      tablesExpected,
      tablesPresent,
      tablesWithRls,
      tablesMissingPolicy,
    },
    probes,
    rpcStatus: typedRpc,
    rpcError,
  };
}

export function buildSanitizedSystemReportText(report: SystemCheckReport): string {
  const lines: string[] = [
    "=== RELATÓRIO DE VERIFICAÇÃO DO SISTEMA — NEXLIC ===",
    `Data/Hora (America/Bahia): ${formatLocalDateTimeBR(report.checkedAt)}`,
    `Resultado Geral: ${
      report.overallStatus === "ok"
        ? "OK"
        : report.overallStatus === "warn"
          ? "ATENÇÃO"
          : "FALHA"
    } (${report.summary.okCount} OK · ${report.summary.warnCount} Atenção · ${report.summary.failCount} Falha)`,
    "",
    "--- CHECKLIST DE SERVIÇOS ---",
  ];

  for (const p of report.probes) {
    const tag = p.status === "ok" ? "[OK]" : p.status === "warn" ? "[ATENÇÃO]" : "[FALHA]";
    lines.push(`${tag} ${p.title}: ${p.detail}`);
    if (p.howToFix) {
      lines.push(`   -> Como corrigir: ${p.howToFix}`);
    }
  }

  if (report.rpcStatus) {
    lines.push("");
    lines.push("--- BANCO DE DADOS & ROBÔ (SUPABASE) ---");
    lines.push(
      `Tabelas: ${report.summary.tablesPresent}/${report.summary.tablesExpected} · RLS ativo: ${report.summary.tablesWithRls} · Sem políticas: ${report.summary.tablesMissingPolicy}`
    );
    lines.push(
      `Extensões: pg_cron=${report.rpcStatus.cron_job.extension_pg_cron ? "ON" : "OFF"} · pg_net=${
        report.rpcStatus.cron_job.extension_pg_net ? "ON" : "OFF"
      }`
    );
    lines.push(
      `Vault (somente nomes): ${
        report.rpcStatus.vault.present_names.length > 0
          ? report.rpcStatus.vault.present_names.join(", ")
          : "nenhum"
      }${report.rpcStatus.vault.error ? ` (erro: ${report.rpcStatus.vault.error})` : ""}`
    );
    lines.push(
      `Cron '${report.rpcStatus.cron_job.jobname}': ${
        report.rpcStatus.cron_job.exists
          ? `${report.rpcStatus.cron_job.active ? "Ativo" : "Inativo"} (${report.rpcStatus.cron_job.schedule || "-"})`
          : "Não agendado"
      }${report.rpcStatus.cron_job.error ? ` (erro: ${report.rpcStatus.cron_job.error})` : ""}`
    );
    if (report.rpcStatus.robot.last_job) {
      const lj = report.rpcStatus.robot.last_job;
      const resParts = lj.resultado
        ? ` · checked=${lj.resultado.checked ?? 0}, changed=${lj.resultado.changed ?? 0}, failed=${
            lj.resultado.failed ?? 0
          }`
        : "";
      const durPart = typeof lj.duracao_ms === "number" ? ` · duração=${lj.duracao_ms}ms` : "";
      lines.push(
        `Última execução do Robô: ${lj.status} em ${formatLocalDateTimeBR(
          lj.finalizado_em || lj.iniciado_em
        )} (${report.rpcStatus.robot.active_monitors_count} monitoramentos ativos${resParts}${durPart})`
      );
    }

    const problemTables = report.rpcStatus.tables.filter(
      (t) => !t.exists || !t.rls_enabled || t.policy_count === 0
    );
    if (problemTables.length > 0) {
      lines.push("");
      lines.push("--- TABELAS COM PENDÊNCIA ---");
      for (const t of problemTables) {
        lines.push(
          `- ${t.name}: existe=${t.exists ? "sim" : "NÃO"}, rls=${t.rls_enabled ? "ativo" : "INATIVO"}, politicas=${t.policy_count}`
        );
      }
    }
  }

  return scrubSecrets(lines.join("\n"));
}

export interface RobotRunNowResponse {
  ok: boolean;
  checked?: number;
  changed?: number;
  failed?: number;
  externalAlertsSent?: number;
  error?: string;
  httpStatus?: number;
}

export async function triggerRobotRunNow(
  apiFetch: (input: string, init?: DiagnosticApiFetchInit) => Promise<Response>
): Promise<RobotRunNowResponse> {
  try {
    const resp = await apiFetch("/api/robot/run-now", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      skipForceLogoutOn401: true,
    });
    const text = await resp.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    if (!resp.ok) {
      return {
        ok: false,
        httpStatus: resp.status,
        error:
          typeof parsed.error === "string" && parsed.error.trim()
            ? parsed.error
            : `Falha HTTP ${resp.status} ao disparar o robô.`,
      };
    }
    return {
      ok: true,
      httpStatus: resp.status,
      checked: typeof parsed.checked === "number" ? parsed.checked : 0,
      changed: typeof parsed.changed === "number" ? parsed.changed : 0,
      failed: typeof parsed.failed === "number" ? parsed.failed : 0,
      externalAlertsSent:
        typeof parsed.externalAlertsSent === "number" ? parsed.externalAlertsSent : 0,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao chamar /api/robot/run-now.",
    };
  }
}
