import crypto from "crypto";
import { Router, type Response } from "express";
import { buildIcsCalendar, buildUnifiedAgendaEvents } from "../../src/lib/agenda.ts";
import { mapRowToTender } from "../../src/services/supabaseSync.ts";
import {
  createAdminSupabaseClient,
  requireAuth,
} from "../middleware/auth.ts";
import { agendaIcsRateLimit } from "../middleware/security.ts";
import { buildAppEndpointUrl } from "../services/appUrl.ts";
import type { AuthenticatedRequest, UserRole } from "../types.ts";
import type {
  ArpContract,
  ComplianceDoc,
  CoreTask,
  FinanceiroLancamento,
  FinancialGuarantee,
  PenaltyRecord,
  Tender,
} from "../../src/types.ts";

export function hashIcsToken(rawToken: string): string {
  return crypto.createHash("sha256").update(String(rawToken || ""), "utf8").digest("hex");
}

function isValidTokenFormat(token: string): boolean {
  return /^[A-Za-z0-9_-]{24,128}$/.test(token);
}

export function createAgendaRouter(): Router {
  const router = Router();

  // Lista metadados de tokens (sem expor token bruto)
  router.get(
    "/agenda/ics-tokens",
    requireAuth,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const user = req.authUser!;
        const client = req.supabaseClient;
        if (!client) {
          res.status(503).json({ error: "Cliente Supabase indisponível nesta requisição." });
          return;
        }
        const empresaId = user.empresaId || "00000000-0000-0000-0000-000000000001";
        let query = client
          .from("agenda_ics_tokens")
          .select("id, user_id, user_nome, user_role, created_at, last_used_at, revoked_at")
          .eq("empresa_id", empresaId)
          .order("created_at", { ascending: false })
          .limit(30);

        if (user.role !== "admin") {
          query = query.eq("user_id", user.sub);
        }

        const { data, error } = await query;
        if (error) {
          res.status(500).json({ error: `Erro ao consultar tokens ICS: ${error.message}` });
          return;
        }

        res.json({
          tokens: (data || []).map((r: Record<string, unknown>) => ({
            id: String(r.id || ""),
            userId: String(r.user_id || ""),
            userNome: String(r.user_nome || ""),
            userRole: (r.user_role || "tecnico") as UserRole,
            createdAt: String(r.created_at || ""),
            lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
            revokedAt: r.revoked_at ? String(r.revoked_at) : null,
          })),
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Erro ao listar tokens de agenda.",
        });
      }
    }
  );

  // Gera novo token revogável de alta entropia (exibe URL bruta uma única vez)
  router.post(
    "/agenda/ics-tokens",
    requireAuth,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const user = req.authUser!;
        const client = req.supabaseClient;
        if (!client) {
          res.status(503).json({ error: "Cliente Supabase indisponível nesta requisição." });
          return;
        }

        const empresaId = user.empresaId || "00000000-0000-0000-0000-000000000001";
        const rawToken = crypto.randomBytes(24).toString("base64url");
        const tokenHash = hashIcsToken(rawToken);
        const id = crypto.randomUUID();
        const createdAt = new Date().toISOString();

        const { error } = await client.from("agenda_ics_tokens").insert({
          id,
          empresa_id: empresaId,
          user_id: user.sub,
          user_nome: user.nome,
          user_role: user.role,
          token_hash: tokenHash,
          created_at: createdAt,
        });

        if (error) {
          res.status(500).json({ error: `Erro ao criar token de agenda: ${error.message}` });
          return;
        }

        const feedUrl = buildAppEndpointUrl(req, `/api/agenda/ics/${rawToken}`);
        res.status(201).json({
          tokenRecord: {
            id,
            userId: user.sub,
            userNome: user.nome,
            userRole: user.role,
            createdAt,
            lastUsedAt: null,
            revokedAt: null,
          },
          feedUrl,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Erro ao gerar link .ics.",
        });
      }
    }
  );

  // Revoga token existente
  router.delete(
    "/agenda/ics-tokens/:id",
    requireAuth,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const user = req.authUser!;
        const client = req.supabaseClient;
        if (!client) {
          res.status(503).json({ error: "Cliente Supabase indisponível." });
          return;
        }
        const tokenId = String(req.params.id || "").trim();
        if (!tokenId) {
          res.status(400).json({ error: "Identificador do token obrigatório." });
          return;
        }
        const empresaId = user.empresaId || "00000000-0000-0000-0000-000000000001";
        let query = client
          .from("agenda_ics_tokens")
          .update({ revoked_at: new Date().toISOString() })
          .eq("id", tokenId)
          .eq("empresa_id", empresaId);

        if (user.role !== "admin") {
          query = query.eq("user_id", user.sub);
        }

        const { error } = await query;
        if (error) {
          res.status(500).json({ error: `Erro ao revogar token: ${error.message}` });
          return;
        }

        res.json({ ok: true, id: tokenId });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Erro ao revogar token de agenda.",
        });
      }
    }
  );

  // Endpoint público protegido pelo token revogável de alta entropia (para Google Calendar / Outlook)
  router.get(
    "/agenda/ics/:token",
    agendaIcsRateLimit,
    async (req, res: Response): Promise<void> => {
      try {
        const rawToken = String(req.params.token || "").trim();
        if (!isValidTokenFormat(rawToken)) {
          res.status(400).json({ error: "Token de calendário inválido." });
          return;
        }

        const adminClient = createAdminSupabaseClient();
        if (!adminClient) {
          res.status(503).json({
            error:
              "Feed .ics indisponível: configure SUPABASE_SERVICE_ROLE_KEY no servidor para assinaturas externas.",
          });
          return;
        }

        const tokenHash = hashIcsToken(rawToken);
        const { data: tokenRow, error: tokenErr } = await adminClient
          .from("agenda_ics_tokens")
          .select("*")
          .eq("token_hash", tokenHash)
          .is("revoked_at", null)
          .maybeSingle();

        if (tokenErr) {
          res.status(500).json({ error: `Erro ao validar feed: ${tokenErr.message}` });
          return;
        }
        if (!tokenRow) {
          res.status(404).json({ error: "Feed .ics não encontrado ou token revogado." });
          return;
        }

        const empresaId = String(tokenRow.empresa_id || "");
        const role = (tokenRow.user_role || "tecnico") as UserRole;
        const userNome = String(tokenRow.user_nome || "Equipe");

        void adminClient
          .from("agenda_ics_tokens")
          .update({ last_used_at: new Date().toISOString() })
          .eq("id", String(tokenRow.id));

        const [licRes, certRes, arpRes, taskRes, penRes, finRes, garRes] = await Promise.all([
          adminClient.from("licitacoes").select("*").eq("empresa_id", empresaId).limit(250),
          adminClient.from("certidoes").select("*").eq("empresa_id", empresaId).limit(200),
          adminClient.from("atas_contratos").select("*").eq("empresa_id", empresaId).limit(200),
          adminClient.from("tarefas").select("*").eq("empresa_id", empresaId).limit(300),
          adminClient.from("penalidades").select("*").eq("empresa_id", empresaId).limit(200),
          role !== "tecnico"
            ? adminClient
                .from("financeiro_lancamentos")
                .select("*")
                .eq("empresa_id", empresaId)
                .limit(300)
            : Promise.resolve({ data: [] }),
          role !== "tecnico"
            ? adminClient
                .from("garantias_financeiras")
                .select("*")
                .eq("empresa_id", empresaId)
                .limit(200)
            : Promise.resolve({ data: [] }),
        ]);

        const tenders: Tender[] = Array.isArray(licRes.data)
          ? licRes.data.map((r) => mapRowToTender(r as Record<string, unknown>))
          : [];

        const complianceDocs: ComplianceDoc[] = Array.isArray(certRes.data)
          ? certRes.data.map((r) => {
              const row = r as Record<string, unknown>;
              const extra = (row.dados_json as Record<string, unknown>) || {};
              return {
                id: String(row.id || ""),
                nome: String(row.nome || extra.nome || "Certidão"),
                emissao: String(row.emissao || extra.emissao || ""),
                validade: String(row.validade || extra.validade || ""),
                orgaoEmissor: String(row.orgao_emissor || extra.orgaoEmissor || ""),
              };
            })
          : [];

        const arpContracts: ArpContract[] = Array.isArray(arpRes.data)
          ? arpRes.data.map((r) => {
              const row = r as Record<string, unknown>;
              const dados = (row.dados as Record<string, unknown>) || row;
              return {
                id: String(row.id || dados.id || ""),
                numeroAta: String(dados.numeroAta || row.numero_ata || "Ata"),
                numeroPregao: String(dados.numeroPregao || ""),
                orgao: String(dados.orgao || row.orgao || ""),
                objeto: String(dados.objeto || row.objeto || ""),
                dataAssinatura: String(dados.dataAssinatura || dados.dataVigenciaInicio || ""),
                dataVigenciaFim: String(dados.dataVigenciaFim || ""),
                status: (dados.status || "Vigente") as ArpContract["status"],
                itens: [],
                empenhosParciais: [],
              };
            })
          : [];

        const coreTasks: CoreTask[] = Array.isArray(taskRes.data)
          ? taskRes.data.map((r) => {
              const row = r as Record<string, unknown>;
              return {
                id: String(row.id || ""),
                titulo: String(row.titulo || "Tarefa"),
                categoria: String(row.categoria || "Operações"),
                prioridade: (row.prioridade || "media") as CoreTask["prioridade"],
                status: (row.status || "a fazer") as CoreTask["status"],
                prazo: row.prazo ? String(row.prazo) : "",
                responsavelNome: String(row.responsavel_nome || "Equipe"),
                criadoPor: String(row.criado_por || "Sistema"),
                origem: (row.origem || "manual") as CoreTask["origem"],
                comentarios: [],
                anexos: [],
                historico: [],
                visivelTecnico: row.visivel_tecnico !== false,
                criadoEm: String(row.criado_em || ""),
              };
            })
          : [];

        const penalties: PenaltyRecord[] = Array.isArray(penRes.data)
          ? penRes.data.map((r) => {
              const row = r as Record<string, unknown>;
              return {
                id: String(row.id || ""),
                tipo: (row.tipo || "advertência") as PenaltyRecord["tipo"],
                orgao: String(row.orgao || ""),
                cnpjOrgao: String(row.cnpj_orgao || ""),
                contratoRef: String(row.contrato_ref || ""),
                dataNotificacao: String(row.data_notificacao || ""),
                prazoDefesaDiasUteis: Number(row.prazo_defesa_dias_uteis || 5),
                dataLimiteDefesa: String(row.data_limite_defesa || ""),
                status: (row.status || "em prazo") as PenaltyRecord["status"],
                valorMulta: role === "tecnico" ? 0 : Number(row.valor_multa || 0),
                resumo: String(row.resumo || ""),
                criadoEm: String(row.criado_em || ""),
                atualizadoEm: String(row.atualizado_em || ""),
              };
            })
          : [];

        const financeiroLancamentos: FinanceiroLancamento[] =
          role !== "tecnico" && Array.isArray(finRes.data)
            ? finRes.data
                .map((r) => {
                  const row = r as Record<string, unknown>;
                  const d = (row.dados as Record<string, unknown>) || {};
                  if (!d.dataVencimento || !d.descricao) return null;
                  const rawTipo = String(d.tipo || "pagar").toLowerCase();
                  return {
                    id: String(row.id || ""),
                    tipo: (rawTipo === "receber" ? "receber" : "pagar") as FinanceiroLancamento["tipo"],
                    descricao: String(d.descricao || ""),
                    categoria: String(d.categoria || "Financeiro"),
                    contraparte: String(d.contraparte || ""),
                    documentoRef: String(d.documentoRef || ""),
                    dataVencimento: String(d.dataVencimento || ""),
                    valor: Number(d.valor || 0),
                    status: (d.status || "Pendente") as FinanceiroLancamento["status"],
                    contaBancaria: String(d.contaBancaria || ""),
                    formaPagamento: String(d.formaPagamento || ""),
                    conciliadoBancario: Boolean(d.conciliadoBancario),
                  } satisfies FinanceiroLancamento;
                })
                .filter((x): x is FinanceiroLancamento => Boolean(x))
            : [];

        const financialGuarantees: FinancialGuarantee[] =
          role !== "tecnico" && Array.isArray(garRes.data)
            ? garRes.data.map((r) => {
                const row = r as Record<string, unknown>;
                return {
                  id: String(row.id || ""),
                  tipo: (row.tipo || "seguro-garantia") as FinancialGuarantee["tipo"],
                  numeroPregao: String(row.numero_pregao || ""),
                  orgao: String(row.orgao || ""),
                  valor: Number(row.valor || 0),
                  custo: Number(row.custo || 0),
                  emissor: String(row.emissor || ""),
                  apolice: String(row.apolice || ""),
                  dataInicio: String(row.data_inicio || ""),
                  dataVencimento: String(row.data_vencimento || ""),
                  status: (row.status || "ativa") as FinancialGuarantee["status"],
                  observacoes: "",
                  criadoEm: String(row.criado_em || ""),
                  atualizadoEm: String(row.atualizado_em || ""),
                };
              })
            : [];

        const events = buildUnifiedAgendaEvents({
          activeRole: role,
          tenders,
          complianceDocs,
          arpContracts,
          coreTasks,
          penalties,
          financeiroLancamentos,
          financialGuarantees,
        });

        const icsContent = buildIcsCalendar(
          events,
          `NEXLIC • Agenda (${userNome})`
        );

        res
          .status(200)
          .type("text/calendar; charset=utf-8")
          .setHeader("Content-Disposition", 'attachment; filename="nexlic-agenda.ics"')
          .setHeader("Cache-Control", "no-store")
          .send(icsContent);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Erro ao gerar calendário .ics.",
        });
      }
    }
  );

  return router;
}
