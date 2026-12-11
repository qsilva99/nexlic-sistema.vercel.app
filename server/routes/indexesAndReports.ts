import crypto from "crypto";
import { Router, type NextFunction, type Response } from "express";
import {
  BCB_SGS_SERIES_CODES,
  buildBcbSgsDateChunks,
} from "../../src/lib/contractReadjustment.ts";
import {
  buildReportExecutionKey,
  generateScheduledReportFile,
  type ReportWorkspaceSnapshot,
} from "../../src/lib/scheduledReports.ts";
import { todayLocalISO } from "../../src/lib/dates.ts";
import { createAdminSupabaseClient, requireAuth } from "../middleware/auth.ts";
import { verifyWebhookSecretConstantTime } from "../middleware/security.ts";
import { sendReportEmailWithAttachment } from "../services/externalAlerts.ts";
import type { AuthenticatedRequest } from "../types.ts";
import type {
  ReajusteIndexCode,
  ReajusteSeriesPoint,
  ScheduledReportConfig,
  ScheduledReportExecution,
  ScheduledReportFormat,
  ScheduledReportType,
} from "../../src/types.ts";

const bcbSeriesCache = new Map<string, { expiresAt: number; points: ReajusteSeriesPoint[] }>();
const memoryReportSchedules = new Map<string, ScheduledReportConfig>();
const memoryReportExecutions: ScheduledReportExecution[] = [];

function normalizeIndex(raw: string): ReajusteIndexCode | null {
  const up = String(raw || "").trim().toUpperCase();
  if (up === "IPCA") return "IPCA";
  if (up === "IGP-M" || up === "IGPM") return "IGP-M";
  if (up === "INPC") return "INPC";
  return null;
}

function allowCronOrAdminFinance(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const cronSecret = process.env.CRON_SECRET || process.env.REPORT_CRON_SECRET || "";
  const providedCron = String(req.headers["x-cron-secret"] || "").trim();
  if (cronSecret && providedCron && verifyWebhookSecretConstantTime(providedCron, cronSecret)) {
    next();
    return;
  }
  void requireAuth(req, res, () => {
    if (req.authUser?.role === "tecnico") {
      res.status(403).json({
        error: "Perfil técnico não possui permissão para executar ou agendar relatórios gerenciais.",
      });
      return;
    }
    next();
  }).catch(next);
}

export function createIndexesAndReportsRouter() {
  const router = Router();

  // ---- Séries oficiais BCB SGS (IPCA 433, IGP-M 189, INPC 188) em blocos <= 10 anos ----
  router.get("/indexes/bcb", async (req: AuthenticatedRequest, res: Response) => {
    try {
      const indice = normalizeIndex(String(req.query.indice || "IPCA"));
      if (!indice) {
        res.status(400).json({ error: "Índice inválido. Utilize IPCA, IGP-M ou INPC." });
        return;
      }

      const start = String(req.query.start || "").trim() || "2020-01-01";
      const end = String(req.query.end || "").trim() || todayLocalISO();
      const chunks = buildBcbSgsDateChunks(start, end);
      if (chunks.length === 0) {
        res.status(400).json({ error: "Intervalo de datas inválido para consulta BCB SGS (use YYYY-MM-DD)." });
        return;
      }

      const cacheKey = `${indice}:${start}:${end}`;
      const cached = bcbSeriesCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json({
          indice,
          codigoSgs: BCB_SGS_SERIES_CODES[indice],
          cached: true,
          points: cached.points,
        });
        return;
      }

      const codigoSgs = BCB_SGS_SERIES_CODES[indice];
      const byMes = new Map<string, ReajusteSeriesPoint>();

      for (const chunk of chunks) {
        const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${codigoSgs}/dados?formato=json&dataInicial=${encodeURIComponent(
          chunk.dataInicialBR
        )}&dataFinal=${encodeURIComponent(chunk.dataFinalBR)}`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        let resp: globalThis.Response;
        try {
          resp = await fetch(url, {
            headers: { Accept: "application/json", "User-Agent": "NEXLIC/1.0" },
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        if (!resp.ok) {
          res.status(502).json({
            error: `Serviço BCB SGS respondeu HTTP ${resp.status}. Você pode importar a série manualmente via CSV.`,
            codigoSgs,
          });
          return;
        }

        const rows = (await resp.json()) as Array<{ data?: string; valor?: string }>;
        if (Array.isArray(rows)) {
          for (const row of rows) {
            const parts = String(row.data || "").split("/");
            if (parts.length !== 3) continue;
            const mesAno = `${parts[2]}-${parts[1].padStart(2, "0")}`;
            const val = Number(String(row.valor || "").replace(",", "."));
            if (!Number.isFinite(val)) continue;
            byMes.set(mesAno, {
              indice,
              mesAno,
              valorMensalPerc: val,
              fonte: `BCB SGS #${codigoSgs}`,
            });
          }
        }
      }

      const points = Array.from(byMes.values()).sort((a, b) => a.mesAno.localeCompare(b.mesAno));
      bcbSeriesCache.set(cacheKey, { expiresAt: Date.now() + 12 * 3600 * 1000, points });

      const admin = createAdminSupabaseClient();
      if (admin && points.length > 0 && req.empresaId) {
        try {
          await admin.from("contratos_reajuste_series").upsert(
            points.map((pt) => ({
              empresa_id: req.empresaId,
              indice: pt.indice,
              mes_ano: pt.mesAno,
              valor_mensal_perc: pt.valorMensalPerc,
              fonte: pt.fonte,
            })),
            { onConflict: "empresa_id,indice,mes_ano" }
          );
        } catch {
          // cache em Supabase opcional
        }
      }

      res.json({
        indice,
        codigoSgs,
        cached: false,
        chunksCount: chunks.length,
        points,
      });
    } catch (err) {
      res.status(502).json({
        error: `Falha ao consultar BCB SGS: ${err instanceof Error ? err.message : "timeout ou rede indisponível"}. Utilize importação CSV manual como contingência.`,
      });
    }
  });

  // ---- Agendamento & execução de relatórios PDF / XLSX ----
  router.get("/reports/schedules", async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (req.authUser?.role === "tecnico") {
        res.status(403).json({ error: "Perfil técnico não possui acesso aos relatórios gerenciais." });
        return;
      }
      const empresaId = String(req.empresaId || "00000000-0000-0000-0000-000000000001");
      const admin = createAdminSupabaseClient();
      if (admin) {
        const { data, error } = await admin
          .from("relatorios_agendados")
          .select("*")
          .eq("empresa_id", empresaId)
          .order("criado_em", { ascending: false });
        if (!error && Array.isArray(data)) {
          res.json({
            schedules: data.map((row) => ({
              id: String(row.id),
              empresaId: String(row.empresa_id),
              userId: String(row.user_id || ""),
              userNome: String(row.user_nome || ""),
              nome: String(row.nome || ""),
              tipoRelatorio: row.tipo_relatorio as ScheduledReportType,
              formato: row.formato as ScheduledReportFormat,
              frequencia: row.frequencia,
              diaSemana: row.dia_semana ?? undefined,
              diaMes: row.dia_mes ?? undefined,
              horaUtc: String(row.hora_utc || "08:00"),
              destinatariosEmail: Array.isArray(row.destinatarios_email) ? row.destinatarios_email : [],
              ativo: Boolean(row.ativo),
              ultimoDisparoEm: row.ultimo_disparo_em ? String(row.ultimo_disparo_em) : undefined,
              criadoEm: String(row.criado_em),
            })),
          });
          return;
        }
      }
      const list = Array.from(memoryReportSchedules.values()).filter((s) => s.empresaId === empresaId);
      res.json({ schedules: list });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao listar agendamentos de relatórios." });
    }
  });

  router.post("/reports/schedules", async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (req.authUser?.role === "tecnico") {
        res.status(403).json({ error: "Apenas perfis Admin ou Financeiro podem agendar relatórios." });
        return;
      }
      const empresaId = String(req.empresaId || "00000000-0000-0000-0000-000000000001");
      const body = (req.body || {}) as Record<string, unknown>;
      const nome = String(body.nome || "").trim().slice(0, 120);
      const tipoRelatorio = String(body.tipoRelatorio || "") as ScheduledReportType;
      const formato = (body.formato === "xlsx" ? "xlsx" : "pdf") as ScheduledReportFormat;
      const frequencia = (
        body.frequencia === "diario" || body.frequencia === "mensal" ? body.frequencia : "semanal"
      ) as ScheduledReportConfig["frequencia"];
      const destinatariosEmail = Array.isArray(body.destinatariosEmail)
        ? body.destinatariosEmail
            .map((e) => String(e || "").trim())
            .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
        : [];

      if (!nome || !tipoRelatorio) {
        res.status(400).json({ error: "Informe nome e tipo do relatório para criar o agendamento." });
        return;
      }

      const schedule: ScheduledReportConfig = {
        id: `repsch-${crypto.randomUUID()}`,
        empresaId,
        userId: req.authUser?.sub || "",
        userNome: req.authUser?.email || "Usuário NEXLIC",
        nome,
        tipoRelatorio,
        formato,
        frequencia,
        diaSemana: typeof body.diaSemana === "number" ? body.diaSemana : 1,
        diaMes: typeof body.diaMes === "number" ? body.diaMes : 5,
        horaUtc: String(body.horaUtc || "08:00").slice(0, 5),
        destinatariosEmail,
        ativo: body.ativo !== false,
        criadoEm: new Date().toISOString(),
      };

      memoryReportSchedules.set(schedule.id, schedule);
      const admin = createAdminSupabaseClient();
      if (admin) {
        await admin.from("relatorios_agendados").insert({
          id: schedule.id,
          empresa_id: schedule.empresaId,
          user_id: schedule.userId || null,
          user_nome: schedule.userNome,
          nome: schedule.nome,
          tipo_relatorio: schedule.tipoRelatorio,
          formato: schedule.formato,
          frequencia: schedule.frequencia,
          dia_semana: schedule.diaSemana ?? null,
          dia_mes: schedule.diaMes ?? null,
          hora_utc: schedule.horaUtc,
          destinatarios_email: schedule.destinatariosEmail,
          ativo: schedule.ativo,
          criado_em: schedule.criadoEm,
        });
      }

      res.status(201).json({ schedule });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao salvar agendamento." });
    }
  });

  router.delete("/reports/schedules/:id", async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (req.authUser?.role === "tecnico") {
        res.status(403).json({ error: "Sem permissão para excluir agendamentos." });
        return;
      }
      const empresaId = String(req.empresaId || "00000000-0000-0000-0000-000000000001");
      const id = String(req.params.id || "");
      memoryReportSchedules.delete(id);
      const admin = createAdminSupabaseClient();
      if (admin) {
        await admin.from("relatorios_agendados").delete().eq("id", id).eq("empresa_id", empresaId);
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao excluir agendamento." });
    }
  });

  router.get("/reports/executions", async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (req.authUser?.role === "tecnico") {
        res.status(403).json({ error: "Sem permissão para visualizar histórico de relatórios." });
        return;
      }
      const empresaId = String(req.empresaId || "00000000-0000-0000-0000-000000000001");
      const admin = createAdminSupabaseClient();
      if (admin) {
        const { data, error } = await admin
          .from("relatorios_execucoes")
          .select("*")
          .eq("empresa_id", empresaId)
          .order("executado_em", { ascending: false })
          .limit(50);
        if (!error && Array.isArray(data)) {
          res.json({
            executions: data.map((row) => ({
              id: String(row.id),
              agendamentoId: row.agendamento_id ? String(row.agendamento_id) : undefined,
              empresaId: String(row.empresa_id),
              tipoRelatorio: row.tipo_relatorio as ScheduledReportType,
              formato: row.formato as ScheduledReportFormat,
              execucaoChave: String(row.execucao_chave),
              status: row.status,
              destinatariosCount: Number(row.destinatarios_count || 0),
              tamanhoBytes: Number(row.tamanho_bytes || 0),
              erroDetalhe: row.erro_detalhe ? String(row.erro_detalhe) : undefined,
              executadoEm: String(row.executado_em),
            })),
          });
          return;
        }
      }
      res.json({ executions: memoryReportExecutions.filter((e) => e.empresaId === empresaId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao listar execuções." });
    }
  });

  router.post("/reports/run", allowCronOrAdminFinance, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const empresaId = String(
        req.empresaId || (req.body?.empresaId as string) || "00000000-0000-0000-0000-000000000001"
      );
      const body = (req.body || {}) as Record<string, unknown>;
      const tipoRelatorio = String(body.tipoRelatorio || "carteira_atas") as ScheduledReportType;
      const formato = (body.formato === "xlsx" ? "xlsx" : "pdf") as ScheduledReportFormat;
      const agendamentoId = body.agendamentoId ? String(body.agendamentoId) : undefined;
      const sendEmail = body.sendEmail === true;
      const manualOnDemand = body.manual === true;
      const destinatariosEmail = Array.isArray(body.destinatariosEmail)
        ? body.destinatariosEmail.map((e) => String(e))
        : [];
      const snapshot = (body.snapshot && typeof body.snapshot === "object"
        ? body.snapshot
        : {}) as ReportWorkspaceSnapshot;

      const execKey = manualOnDemand
        ? `rep:manual:${crypto.randomUUID().slice(0, 12)}`
        : buildReportExecutionKey(agendamentoId || tipoRelatorio, todayLocalISO());

      const admin = createAdminSupabaseClient();
      if (!manualOnDemand && admin) {
        const { data: existing } = await admin
          .from("relatorios_execucoes")
          .select("id")
          .eq("execucao_chave", execKey)
          .maybeSingle();
        if (existing) {
          res.json({
            ok: true,
            deduplicated: true,
            message: "Relatório já executado hoje para este agendamento (chave idempotente).",
          });
          return;
        }
      }

      const generated = generateScheduledReportFile(tipoRelatorio, formato, snapshot);
      let status: ScheduledReportExecution["status"] = "gerado";
      let erroDetalhe: string | undefined;
      let emailMsg = "Arquivo gerado sob demanda.";

      if (sendEmail) {
        const emailResult = await sendReportEmailWithAttachment({
          recipients: destinatariosEmail,
          subject: `[NEXLIC Relatório] ${generated.titulo} (${todayLocalISO()})`,
          text: `Segue em anexo o relatório "${generated.titulo}" gerado em ${todayLocalISO()} com ${generated.rowCount} registro(s).`,
          attachment: {
            filename: generated.filename,
            content: generated.bytes,
            contentType: generated.mimeType,
          },
        });
        status = emailResult.ok ? "enviado" : "falhou";
        emailMsg = emailResult.message;
        if (!emailResult.ok) erroDetalhe = emailResult.message;
      }

      const execRecord: ScheduledReportExecution = {
        id: `repexec-${crypto.randomUUID()}`,
        agendamentoId,
        empresaId,
        tipoRelatorio,
        formato,
        execucaoChave: execKey,
        status,
        destinatariosCount: destinatariosEmail.length,
        tamanhoBytes: generated.bytes.byteLength,
        erroDetalhe,
        executadoEm: new Date().toISOString(),
      };

      memoryReportExecutions.unshift(execRecord);
      if (admin) {
        await admin.from("relatorios_execucoes").upsert(
          {
            id: execRecord.id,
            agendamento_id: execRecord.agendamentoId || null,
            empresa_id: execRecord.empresaId,
            tipo_relatorio: execRecord.tipoRelatorio,
            formato: execRecord.formato,
            execucao_chave: execRecord.execucaoChave,
            status: execRecord.status,
            destinatarios_count: execRecord.destinatariosCount,
            tamanho_bytes: execRecord.tamanhoBytes,
            erro_detalhe: execRecord.erroDetalhe || null,
            executado_em: execRecord.executadoEm,
          },
          { onConflict: "execucao_chave" }
        );
        if (agendamentoId) {
          await admin
            .from("relatorios_agendados")
            .update({ ultimo_disparo_em: execRecord.executadoEm })
            .eq("id", agendamentoId);
        }
      }

      res.json({
        ok: status !== "falhou",
        execution: execRecord,
        message: emailMsg,
        file: {
          filename: generated.filename,
          mimeType: generated.mimeType,
          base64: Buffer.from(generated.bytes).toString("base64"),
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao gerar relatório." });
    }
  });

  return router;
}
