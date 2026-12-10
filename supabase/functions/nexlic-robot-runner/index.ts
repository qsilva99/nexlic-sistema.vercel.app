// Supabase Edge Function: nexlic-robot-runner
// Scheduled externally by Supabase pg_cron + pg_net (see supabase/migrations/004_etapa3_fixes_and_price_bank.sql).
// Read-only monitor: fetches public PNCP state, compares deterministic snapshot hashes,
// logs real diffs in `eventos`, `notificacoes` and `jobs`, checks expiring `certidoes` (< 7d),
// and dispatches idempotent external alerts when ALERT_WEBHOOK_URL or RESEND_API_KEY + ALERT_EMAIL_TO are configured.

// @ts-expect-error Deno global runtime import inside Supabase Edge Functions
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

interface RobotSnapshot {
  situacaoNome: string;
  situacaoEdital: string;
  dataSessao?: string;
  dataAberturaProposta?: string;
  dataEncerramentoProposta?: string;
  valorEstimado?: number;
  arquivosAssinatura?: string;
  arquivosCount?: number;
  resultadoHomologado?: string;
  ataOuContratoRef?: string;
  objetoResumo?: string;
  verificadoEm: string;
}

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    const ba = i < aBytes.length ? aBytes[i] : 0;
    const bb = i < bBytes.length ? bBytes[i] : 0;
    diff |= ba ^ bb;
  }
  return diff === 0 && aBytes.length > 0;
}

function parsePncpControl(raw: string): { cnpj: string; ano: number; seq: number } | null {
  const m = raw.trim().match(/^(\d{14})-\d+-(\d{1,8})\/(\d{4})$/);
  if (!m) return null;
  return {
    cnpj: m[1],
    seq: Number(m[2]),
    ano: Number(m[3]),
  };
}

function computeSnapshotHash(snap: Omit<RobotSnapshot, "verificadoEm">): string {
  const normalized = JSON.stringify({
    situacaoNome: String(snap.situacaoNome || "").trim(),
    situacaoEdital: String(snap.situacaoEdital || "").trim(),
    dataSessao: String(snap.dataSessao || "").trim(),
    dataAberturaProposta: String(snap.dataAberturaProposta || "").trim(),
    dataEncerramentoProposta: String(snap.dataEncerramentoProposta || "").trim(),
    valorEstimado: Number(snap.valorEstimado || 0),
    arquivosAssinatura: String(snap.arquivosAssinatura || "").trim(),
    arquivosCount: Number(snap.arquivosCount || 0),
    resultadoHomologado: String(snap.resultadoHomologado || "").trim(),
    ataOuContratoRef: String(snap.ataOuContratoRef || "").trim(),
    objetoResumo: String(snap.objetoResumo || "").trim(),
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `snap_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

function sanitizeAlertText(raw: string): string {
  return String(raw || "")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF_OCULTO]")
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [OCULTO]")
    .trim();
}

async function dispatchExternalEdgeAlertIdempotent(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  params: {
    empresaId: string;
    dedupKey: string;
    severity: "CRITICO" | "IMPORTANTE";
    modulo: string;
    numeroPregao?: string;
    title: string;
    message: string;
  }
): Promise<boolean> {
  const webhookUrl = String(Deno.env.get("ALERT_WEBHOOK_URL") || "").trim();
  const resendKey = String(Deno.env.get("RESEND_API_KEY") || "").trim();
  const emailToRaw = String(Deno.env.get("ALERT_EMAIL_TO") || "").trim();
  const recipients = emailToRaw
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));

  if (!webhookUrl && (!resendKey || recipients.length === 0)) {
    return false;
  }

  const idempotencyKey = `ext:${params.empresaId}:${params.dedupKey}`.slice(0, 180);
  const { data: existingJob } = await supabase
    .from("jobs")
    .select("id, status")
    .eq("chave_idempotencia", idempotencyKey)
    .maybeSingle();

  if (existingJob && existingJob.status === "concluido") {
    return false;
  }

  const safeTitle = sanitizeAlertText(params.title).slice(0, 180);
  const safeMessage = sanitizeAlertText(params.message).slice(0, 1800);
  let sentAny = false;
  const deliveryErrors: string[] = [];

  if (webhookUrl) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6500);
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "NEXLIC_ROBOT",
          severity: params.severity,
          modulo: params.modulo,
          numeroPregao: params.numeroPregao || undefined,
          title: safeTitle,
          message: safeMessage,
          text: `[NEXLIC • ${params.severity}] ${safeTitle}\n${safeMessage}`,
          sentAt: new Date().toISOString(),
        }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) sentAny = true;
      else deliveryErrors.push(`Webhook HTTP ${res.status}`);
    } catch (e) {
      deliveryErrors.push(e instanceof Error ? e.message : "Webhook timeout/network");
    }
  }

  if (resendKey && recipients.length > 0) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6500);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from:
            String(
              Deno.env.get("RESEND_FROM") ||
                Deno.env.get("ALERT_EMAIL_FROM") ||
                Deno.env.get("SMTP_FROM") ||
                ""
            )
              .trim()
              .replace(/^["'`]+|["'`]+$/g, "") || "NEXLIC Alertas <alertas@nexlic.com.br>",
          to: recipients,
          subject: `[NEXLIC • ${params.severity}] ${safeTitle}`,
          text: `${safeTitle}\n\nMódulo: ${params.modulo}${
            params.numeroPregao ? `\nProcesso: ${params.numeroPregao}` : ""
          }\n\n${safeMessage}`,
        }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) sentAny = true;
      else deliveryErrors.push(`Resend HTTP ${res.status}`);
    } catch (e) {
      deliveryErrors.push(e instanceof Error ? e.message : "Resend timeout/network");
    }
  }

  const tsIso = new Date().toISOString();
  await supabase.from("jobs").upsert(
    {
      id: `job-edge-ext-${crypto.randomUUID().slice(0, 12)}`,
      empresa_id: params.empresaId,
      tipo_job: "notificacao_dispatch",
      chave_idempotencia: idempotencyKey,
      status: sentAny ? "concluido" : "falhou",
      tentativas: 1,
      max_tentativas: 3,
      agendado_para: tsIso,
      iniciado_em: tsIso,
      finalizado_em: tsIso,
      duracao_ms: 0,
      payload: { dedupKey: params.dedupKey, modulo: params.modulo, severity: params.severity },
      resultado: { sentAny },
      erro_detalhe: deliveryErrors.length > 0 ? deliveryErrors.join("; ") : null,
      criado_por: "pg_cron",
    },
    { onConflict: "chave_idempotencia" }
  );

  return sentAny;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Segredo obrigatório — nunca registrar o valor do segredo em log
  const cronSecret = String(Deno.env.get("NEXLIC_CRON_SECRET") || "").trim();
  if (!cronSecret) {
    return new Response(
      JSON.stringify({ error: "segredo do robô não configurado" }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const providedSecret = String(req.headers.get("x-nexlic-cron-secret") || "").trim();
  if (!constantTimeEqual(providedSecret, cronSecret)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const startedAt = Date.now();
  const nowIso = new Date().toISOString();
  const runJobId = `job-edge-${crypto.randomUUID().slice(0, 12)}`;

  // Registra job inicial 'executando' para prevenir concorrência simultânea
  await supabase.from("jobs").insert({
    id: runJobId,
    tipo_job: "robo_acompanhamento",
    chave_idempotencia: `edge:${nowIso.slice(0, 16)}:${runJobId.slice(-6)}`,
    status: "executando",
    tentativas: 1,
    max_tentativas: 3,
    agendado_para: nowIso,
    iniciado_em: nowIso,
    criado_por: "pg_cron",
  });

  const { data: monitors, error: monErr } = await supabase
    .from("robo_monitoramentos")
    .select("*")
    .eq("ativo", true)
    .eq("modo_coleta", "api_pncp")
    .limit(50);

  if (monErr) {
    await supabase
      .from("jobs")
      .update({
        status: "falhou",
        finalizado_em: new Date().toISOString(),
        duracao_ms: Date.now() - startedAt,
        erro_detalhe: monErr.message,
      })
      .eq("id", runJobId);

    return new Response(JSON.stringify({ error: monErr.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  let checked = 0;
  let changed = 0;
  let failed = 0;
  let externalAlertsSent = 0;

  for (const mon of monitors || []) {
    const pncp = parsePncpControl(String(mon.numero_controle_pncp || ""));
    if (!pncp) continue;
    checked++;
    const empresaId = String(mon.empresa_id || DEFAULT_EMPRESA_ID);

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const compraUrl = `https://pncp.gov.br/api/consulta/v1/orgaos/${pncp.cnpj}/compras/${pncp.ano}/${pncp.seq}`;
      const filesUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${pncp.cnpj}/compras/${pncp.ano}/${pncp.seq}/arquivos`;

      const [compraRes, filesRes] = await Promise.all([
        fetch(compraUrl, { headers: { Accept: "application/json" }, signal: controller.signal }),
        fetch(filesUrl, { headers: { Accept: "application/json" }, signal: controller.signal }).catch(
          () => null
        ),
      ]);
      clearTimeout(timer);

      if (!compraRes.ok) {
        failed++;
        await supabase
          .from("robo_monitoramentos")
          .update({
            ultima_execucao: nowIso,
            ultimo_erro: `PNCP HTTP ${compraRes.status}`,
          })
          .eq("id", mon.id);
        continue;
      }

      const compra = (await compraRes.json()) as Record<string, unknown>;
      const filesRaw = filesRes && filesRes.ok ? await filesRes.json() : [];
      const files = Array.isArray(filesRaw) ? filesRaw : [];

      const nextSnapshot: RobotSnapshot = {
        situacaoNome: String(compra.situacaoCompraNome || "Divulgada"),
        situacaoEdital: String(compra.modalidadeNome || "Edital"),
        dataSessao: String(compra.dataAberturaProposta || compra.dataEncerramentoProposta || ""),
        dataAberturaProposta: String(compra.dataAberturaProposta || ""),
        dataEncerramentoProposta: String(compra.dataEncerramentoProposta || ""),
        valorEstimado: Number(compra.valorTotalEstimado || 0),
        arquivosAssinatura: files
          .map((f: Record<string, unknown>, idx: number) => `${f.sequencialDocumento || idx + 1}:${f.titulo || ""}`)
          .sort()
          .join("|"),
        arquivosCount: files.length,
        resultadoHomologado:
          Number(compra.valorTotalHomologado || 0) > 0
            ? `Homologado R$ ${Number(compra.valorTotalHomologado).toFixed(2)}`
            : String(compra.situacaoCompraNome || ""),
        ataOuContratoRef: "",
        objetoResumo: String(compra.objetoCompra || "").slice(0, 220),
        verificadoEm: nowIso,
      };

      const nextHash = computeSnapshotHash(nextSnapshot);
      const hashChanged = Boolean(mon.ultimo_hash && mon.ultimo_hash !== nextHash);
      const prevSession = String((mon.snapshot_atual as Record<string, unknown> | null)?.dataSessao || "");
      const sessionChanged = Boolean(prevSession && nextSnapshot.dataSessao && prevSession !== nextSnapshot.dataSessao);

      await supabase
        .from("robo_monitoramentos")
        .update({
          ultimo_hash: nextHash,
          snapshot_atual: nextSnapshot,
          ultima_execucao: nowIso,
          proxima_execucao: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
          ultimo_erro: null,
        })
        .eq("id", mon.id);

      if (hashChanged) {
        changed++;
        const eventId = `evt-edge-${crypto.randomUUID().slice(0, 12)}`;
        const isCritical =
          sessionChanged ||
          /suspens|revog|anul|cancel|convoc/i.test(
            `${nextSnapshot.situacaoNome} ${nextSnapshot.resultadoHomologado}`
          );
        const dedupKey = `robo:pncp:${mon.id}:${nextHash}`;
        const notifTitle = `Mudança detectada pelo Robô (${mon.numero_pregao})`;
        const notifMsg = `${mon.orgao} — Situação atual: ${nextSnapshot.situacaoNome}${
          sessionChanged ? ` · Data sessão alterada para ${nextSnapshot.dataSessao}` : ""
        }.`;

        await supabase.from("eventos").insert({
          id: eventId,
          empresa_id: empresaId,
          licitacao_id: mon.licitacao_id || null,
          numero_pregao: mon.numero_pregao,
          origem: "robo",
          tipo_evento: isCritical ? "alteracao_critica_pncp" : "atualizacao_pncp",
          gravidade: isCritical ? "CRITICO" : "IMPORTANTE",
          titulo: `Atualização PNCP detectada — ${mon.numero_pregao}`,
          detalhe: `${mon.orgao}: Situação "${nextSnapshot.situacaoNome}" | Anexos: ${nextSnapshot.arquivosCount}`,
          hash_versao: nextHash,
          usuario_nome: "Robô NEXLIC (pg_cron)",
          usuario_perfil: "robo",
          visivel_tecnico: true,
        });

        await supabase.from("notificacoes").upsert(
          {
            id: `ntf-edge-${crypto.randomUUID().slice(0, 12)}`,
            empresa_id: empresaId,
            dedup_key: dedupKey,
            modulo: "robo",
            severidade: isCritical ? "critical" : "warning",
            canal: "in_app",
            perfil_destino: "todos",
            licitacao_id: mon.licitacao_id || null,
            numero_pregao: mon.numero_pregao,
            evento_id: eventId,
            gravidade: isCritical ? "CRITICO" : "IMPORTANTE",
            categoria: "Robô PNCP",
            titulo: notifTitle,
            mensagem: notifMsg,
            visivel_tecnico: true,
            dados: { hash: nextHash, situacaoNome: nextSnapshot.situacaoNome },
          },
          { onConflict: "empresa_id,dedup_key", ignoreDuplicates: true }
        );

        if (isCritical) {
          const sent = await dispatchExternalEdgeAlertIdempotent(supabase, {
            empresaId,
            dedupKey,
            severity: "CRITICO",
            modulo: "Robô PNCP",
            numeroPregao: String(mon.numero_pregao || ""),
            title: notifTitle,
            message: notifMsg,
          });
          if (sent) externalAlertsSent++;
        }
      }
    } catch (err) {
      failed++;
      await supabase
        .from("robo_monitoramentos")
        .update({
          ultima_execucao: nowIso,
          ultimo_erro: err instanceof Error ? err.message : "Erro ao consultar PNCP",
        })
        .eq("id", mon.id);
    }
  }

  // Varredura idempotente de certidões próximas do vencimento (< 7 dias) para alerta externo único por faixa
  try {
    const { data: certs } = await supabase.from("certidoes").select("id, empresa_id, dados").limit(200);
    const todayMs = Date.now();
    for (const row of certs || []) {
      const dados = (row.dados as Record<string, unknown>) || {};
      const validade = String(dados.dataValidade || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}/.test(validade)) continue;
      const expMs = new Date(`${validade.slice(0, 10)}T23:59:59-03:00`).getTime();
      if (Number.isNaN(expMs)) continue;
      const daysLeft = Math.ceil((expMs - todayMs) / 86_400_000);
      if (daysLeft >= 7) continue;

      const band = daysLeft <= 0 ? "vencida" : daysLeft <= 3 ? "d3" : "d7";
      const empresaId = String(row.empresa_id || DEFAULT_EMPRESA_ID);
      const certNome = String(dados.nome || "Certidão / Documento de Habilitação");
      const dedupKey = `cert:vencendo:${row.id}:${band}`;
      const certTitle =
        daysLeft <= 0
          ? `Certidão vencida: ${certNome}`
          : `Certidão vencendo em ${daysLeft} dia(s): ${certNome}`;
      const certMsg = `Documento "${certNome}" com validade em ${validade.slice(0, 10)}. Regularize antes da sessão de disputa.`;

      await supabase.from("notificacoes").upsert(
        {
          id: `ntf-cert-${crypto.randomUUID().slice(0, 12)}`,
          empresa_id: empresaId,
          dedup_key: dedupKey,
          modulo: "habilitacao",
          severidade: "critical",
          canal: "in_app",
          perfil_destino: "todos",
          gravidade: "CRITICO",
          categoria: "Certidões & Compliance",
          titulo: certTitle,
          mensagem: certMsg,
          visivel_tecnico: true,
          dados: { certId: row.id, band, dataValidade: validade.slice(0, 10) },
        },
        { onConflict: "empresa_id,dedup_key", ignoreDuplicates: true }
      );

      const sent = await dispatchExternalEdgeAlertIdempotent(supabase, {
        empresaId,
        dedupKey,
        severity: "CRITICO",
        modulo: "Certidões & Compliance",
        title: certTitle,
        message: certMsg,
      });
      if (sent) externalAlertsSent++;
    }
  } catch {
    // non-fatal if certidoes check fails
  }

  await supabase
    .from("jobs")
    .update({
      status: failed > 0 && checked === failed ? "falhou" : "concluido",
      finalizado_em: new Date().toISOString(),
      duracao_ms: Date.now() - startedAt,
      resultado: { checked, changed, failed, externalAlertsSent },
    })
    .eq("id", runJobId);

  return new Response(
    JSON.stringify({ ok: true, checked, changed, failed, externalAlertsSent }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
});
