import { Router } from "express";
import {
  createAdminSupabaseClient,
  getSupabaseServerConfig,
  requireAdmin,
  requireAuth,
} from "../middleware/auth.ts";
import { parseUpstreamJsonSafe } from "./pncp.ts";
import { parsePncpControlParts } from "../services/pncp.ts";
import { cleanSecretInput } from "../../src/lib/supabaseDiagnostics.ts";
import type { AuthenticatedRequest } from "../types.ts";

export function createRobotRouter(): Router {
  const router = Router();

  router.post(
    "/robot/run-now",
    requireAuth,
    requireAdmin,
    async (_req: AuthenticatedRequest, res) => {
      const sbCfg = getSupabaseServerConfig();
      const cronSecret = cleanSecretInput(process.env.NEXLIC_CRON_SECRET);

      if (!sbCfg.url) {
        res.status(503).json({
          error: "VITE_SUPABASE_URL (ou SUPABASE_URL) não configurada nos Secrets do servidor.",
        });
        return;
      }
      if (!cronSecret) {
        res.status(503).json({
          error: "NEXLIC_CRON_SECRET não configurado nos Secrets do servidor Express.",
        });
        return;
      }

      const admin = createAdminSupabaseClient();
      if (admin) {
        try {
          const fiveMinutesAgoIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
          const { data: runningJobs, error: checkErr } = await admin
            .from("jobs")
            .select("id, iniciado_em")
            .eq("tipo_job", "robo_acompanhamento")
            .eq("status", "executando")
            .gte("iniciado_em", fiveMinutesAgoIso)
            .limit(1);
          if (!checkErr && Array.isArray(runningJobs) && runningJobs.length > 0) {
            res.status(409).json({
              error:
                "Já existe uma execução do robô em andamento nos últimos minutos. Aguarde a conclusão.",
            });
            return;
          }
        } catch {
          // Não bloqueia se a verificação de concorrência não estiver acessível
        }
      }

      const edgeUrl = `${sbCfg.url.replace(/\/+$/, "")}/functions/v1/nexlic-robot-runner`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      try {
        const upstreamRes = await fetch(edgeUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-nexlic-cron-secret": cronSecret,
          },
          body: JSON.stringify({ trigger: "manual_admin_diagnostico" }),
          signal: controller.signal,
        });

        const rawText = await upstreamRes.text();
        let parsedBody: Record<string, unknown> | null = null;
        try {
          parsedBody = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
        } catch {
          parsedBody = null;
        }

        if (!upstreamRes.ok) {
          const upstreamError =
            (parsedBody && typeof parsedBody.error === "string" && parsedBody.error) ||
            rawText.slice(0, 260) ||
            `Edge Function retornou HTTP ${upstreamRes.status}.`;
          res.status(upstreamRes.status).json({
            ok: false,
            upstreamStatus: upstreamRes.status,
            error: upstreamError,
          });
          return;
        }

        res.json({
          ok: true,
          ...(parsedBody || {}),
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.name === "AbortError"
              ? "Tempo esgotado (25s) aguardando resposta da Edge Function nexlic-robot-runner."
              : err.message
            : "Falha ao chamar a Edge Function nexlic-robot-runner.";
        res.status(502).json({ ok: false, error: msg });
      } finally {
        clearTimeout(timeout);
      }
    }
  );

  router.post("/robot/check-target", requireAuth, async (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawQuery = String(body.numeroControle || body.urlManual || "").trim();
    const urlMatch = rawQuery.match(/\/editais\/(\d{14})\/(\d{4})\/(\d+)/i);
    const rawControl = urlMatch ? "" : rawQuery;
    const rawCnpj = String(urlMatch?.[1] || body.cnpj || "").replace(/\D/g, "");
    const rawAno = String(urlMatch?.[2] || body.ano || "").replace(/\D/g, "");
    const rawSeq = String(urlMatch?.[3] || body.sequencial || "").replace(/\D/g, "");

    const parsed = parsePncpControlParts(rawControl, rawCnpj, rawAno, rawSeq);
    if (!/^\d{14}$/.test(parsed.cnpj) || parsed.ano < 2020 || parsed.ano > 2100 || parsed.seq < 1) {
      res.status(400).json({
        error:
          "Informe um Número de Controle PNCP válido para monitoramento automatizado ou utilize acompanhamento manual.",
      });
      return;
    }

    const baseCompraUrl = `https://pncp.gov.br/api/consulta/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}`;
    const filesUrl = `https://pncp.gov.br/api/pncp/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/arquivos`;
    const atasUrl = `https://pncp.gov.br/api/consulta/v1/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/atas`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const [compraRes, filesRes, atasRes] = await Promise.all([
        fetch(baseCompraUrl, { headers: { Accept: "application/json" }, signal: controller.signal }),
        fetch(filesUrl, { headers: { Accept: "application/json" }, signal: controller.signal }).catch(
          () => null
        ),
        fetch(atasUrl, { headers: { Accept: "application/json" }, signal: controller.signal }).catch(
          () => null
        ),
      ]);

      if (!compraRes.ok) {
        res.status(compraRes.status === 404 ? 404 : 502).json({
          error: `PNCP retornou status ${compraRes.status} para ${parsed.cnpj}/${parsed.ano}/${parsed.seq}.`,
        });
        return;
      }

      const parsedCompra = await parseUpstreamJsonSafe<Record<string, unknown>>(compraRes);
      if (!parsedCompra.ok || !parsedCompra.data || typeof parsedCompra.data !== "object") {
        res.status(502).json({
          error: "PNCP retornou resposta inválida (não-JSON) ao verificar monitoramento.",
        });
        return;
      }
      const compra = parsedCompra.data;
      const parsedFiles = filesRes && filesRes.ok ? await parseUpstreamJsonSafe<unknown>(filesRes) : null;
      const rawFiles = parsedFiles && parsedFiles.ok ? parsedFiles.data : [];
      const filesList = Array.isArray(rawFiles) ? rawFiles : [];
      const parsedAtas = atasRes && atasRes.ok ? await parseUpstreamJsonSafe<unknown>(atasRes) : null;
      const rawAtas = parsedAtas && parsedAtas.ok ? parsedAtas.data : [];
      const atasList = Array.isArray(rawAtas)
        ? rawAtas
        : Array.isArray((rawAtas as { data?: unknown[] })?.data)
          ? (rawAtas as { data: unknown[] }).data
          : [];

      const arquivosAssinatura = filesList
        .map((f, idx) => {
          const rec = (f as Record<string, unknown>) || {};
          return `${Number(rec.sequencialDocumento) || idx + 1}:${String(
            rec.titulo || rec.tipoDocumentoNome || "doc"
          )}`;
        })
        .sort()
        .join("|");

      const ataRefs = atasList
        .map((a) => {
          const rec = (a as Record<string, unknown>) || {};
          return String(rec.numeroAtaRegistroPreco || rec.numeroControlePNCPAta || "Ata").trim();
        })
        .filter(Boolean)
        .join(", ");

      const situacaoNome = String(
        compra.situacaoCompraNome || compra.situacaoCompraId || "Divulgada no PNCP"
      );
      const homologada = Number(compra.valorTotalHomologado || 0);
      const resultadoHomologado =
        homologada > 0
          ? `Homologado R$ ${homologada.toFixed(2)}`
          : situacaoNome;

      const snapshot = {
        situacaoNome,
        situacaoEdital: String(compra.modalidadeNome || "Edital"),
        dataSessao: String(compra.dataAberturaProposta || compra.dataEncerramentoProposta || ""),
        dataAberturaProposta: compra.dataAberturaProposta ? String(compra.dataAberturaProposta) : "",
        dataEncerramentoProposta: compra.dataEncerramentoProposta
          ? String(compra.dataEncerramentoProposta)
          : "",
        valorEstimado: Number(compra.valorTotalEstimado) || 0,
        arquivosAssinatura,
        arquivosCount: filesList.length,
        resultadoHomologado,
        ataOuContratoRef: ataRefs,
        objetoResumo: String(compra.objetoCompra || "").slice(0, 220),
        verificadoEm: new Date().toISOString(),
      };

      res.json({
        ok: true,
        fonte: "api_pncp",
        numeroControlePNCP: String(
          compra.numeroControlePNCP || `${parsed.cnpj}-1-${parsed.seq}/${parsed.ano}`
        ),
        linkPncp: `https://pncp.gov.br/app/editais/${parsed.cnpj}/${parsed.ano}/${parsed.seq}`,
        snapshot,
      });
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Falha ao consultar snapshot de monitoramento no PNCP.";
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timeout);
    }
  });

  return router;
}
