// Supabase Edge Function: nexlic-robot-runner
// Scheduled externally by Supabase pg_cron + pg_net (see supabase/migrations/004_etapa3_fixes_and_price_bank.sql).
// Read-only monitor: fetches public PNCP state, compares deterministic snapshot hashes,
// logs real diffs in `eventos`, `notificacoes` and `jobs`, and NEVER executes restricted actions.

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

  const { data: monitors, error: monErr } = await supabase
    .from("robo_monitoramentos")
    .select("*")
    .eq("ativo", true)
    .eq("modo_coleta", "api_pncp")
    .limit(50);

  if (monErr) {
    return new Response(JSON.stringify({ error: monErr.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  let checked = 0;
  let changed = 0;
  let failed = 0;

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
        const isCritical = /suspens|revog|anul|cancel|convoc/i.test(
          `${nextSnapshot.situacaoNome} ${nextSnapshot.resultadoHomologado}`
        );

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

        await supabase.from("notificacoes").insert({
          id: `ntf-edge-${crypto.randomUUID().slice(0, 12)}`,
          empresa_id: empresaId,
          perfil_destino: "todos",
          licitacao_id: mon.licitacao_id || null,
          numero_pregao: mon.numero_pregao,
          evento_id: eventId,
          gravidade: isCritical ? "CRITICO" : "IMPORTANTE",
          categoria: "Robô PNCP",
          titulo: `Mudança detectada pelo Robô (${mon.numero_pregao})`,
          mensagem: `${mon.orgao} — Situação atual: ${nextSnapshot.situacaoNome}.`,
          visivel_tecnico: true,
        });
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

  await supabase.from("jobs").insert({
    id: `job-edge-${crypto.randomUUID().slice(0, 12)}`,
    tipo_job: "robo_acompanhamento",
    chave_idempotencia: `edge:${nowIso.slice(0, 16)}`,
    status: failed > 0 && checked === failed ? "falhou" : "concluido",
    tentativas: 1,
    max_tentativas: 3,
    agendado_para: nowIso,
    iniciado_em: nowIso,
    finalizado_em: new Date().toISOString(),
    duracao_ms: Date.now() - startedAt,
    resultado: { checked, changed, failed },
    criado_por: "pg_cron",
  });

  return new Response(
    JSON.stringify({ ok: true, checked, changed, failed }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
});
