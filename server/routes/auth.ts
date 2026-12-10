import { Router } from "express";
import { createClient } from "@supabase/supabase-js";
import {
  createAdminSupabaseClient,
  createRequestSupabaseClient,
  getSupabaseConfigDiagnosticMessage,
  getSupabaseServerConfig,
  invalidateSupabaseTokenCache,
  MISSING_SUPABASE_SECRETS_MSG,
  requireAdmin,
  requireAuth,
  validateSupabaseHttpUrl,
} from "../middleware/auth.ts";
import type { AuthenticatedRequest, UserRole } from "../types.ts";

export function createAuthRouter(): Router {
  const router = Router();

  // Público antes do login: informa se já existe ao menos 1 administrador ativo
  router.get("/auth/bootstrap-status", async (_req, res) => {
    const sbCfg = getSupabaseServerConfig();
    const { url, anonKey } = sbCfg;
    if (!sbCfg.urlValid || !url || !anonKey) {
      res.status(503).json({ hasAdmin: true, error: getSupabaseConfigDiagnosticMessage(sbCfg) });
      return;
    }
    try {
      const adminClient = createAdminSupabaseClient();
      if (adminClient) {
        const { count, error } = await adminClient
          .from("perfis_usuarios")
          .select("id", { count: "exact", head: true })
          .eq("role", "admin")
          .eq("ativo", true);
        if (!error && typeof count === "number") {
          res.json({
            hasAdmin: count > 0,
            initialAdminEnvConfigured: Boolean(String(process.env.INITIAL_ADMIN_EMAIL || "").trim()),
          });
          return;
        }
      }

      if (!validateSupabaseHttpUrl(url).valid) {
        res.json({
          hasAdmin: true,
          initialAdminEnvConfigured: Boolean(String(process.env.INITIAL_ADMIN_EMAIL || "").trim()),
        });
        return;
      }

      const anonClient = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data: rpcHasAdmin, error: rpcErr } = await anonClient.rpc("nexlic_has_any_admin");
      if (!rpcErr && typeof rpcHasAdmin === "boolean") {
        res.json({
          hasAdmin: rpcHasAdmin,
          initialAdminEnvConfigured: Boolean(String(process.env.INITIAL_ADMIN_EMAIL || "").trim()),
        });
        return;
      }

      // Fail-closed: na dúvida não expõe fluxo de bootstrap público
      res.json({
        hasAdmin: true,
        initialAdminEnvConfigured: Boolean(String(process.env.INITIAL_ADMIN_EMAIL || "").trim()),
      });
    } catch {
      res.json({
        hasAdmin: true,
        initialAdminEnvConfigured: Boolean(String(process.env.INITIAL_ADMIN_EMAIL || "").trim()),
      });
    }
  });

  // Auto-cadastro / reivindicação do Administrador Inicial (via INITIAL_ADMIN_EMAIL ou 0 admins existentes)
  router.post("/auth/bootstrap-admin", async (req, res) => {
    const sbCfg = getSupabaseServerConfig();
    const { url, anonKey } = sbCfg;
    if (!sbCfg.urlValid || !url || !anonKey) {
      res.status(503).json({ error: getSupabaseConfigDiagnosticMessage(sbCfg) });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "Autentique-se no Supabase antes de inicializar o administrador." });
      return;
    }
    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      res.status(401).json({ error: "Token de sessão ausente." });
      return;
    }

    try {
      const userClient = createRequestSupabaseClient(url, anonKey, token);
      const { data: userData, error: userErr } = await userClient.auth.getUser(token);
      const authUser = userData?.user;
      if (userErr || !authUser?.id) {
        res.status(401).json({ error: "Sessão Supabase inválida para inicialização de administrador." });
        return;
      }

      const email = String(authUser.email || "").trim().toLowerCase();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const nome = String(body.nome || email.split("@")[0] || "Administrador").trim();
      const cargo = String(body.cargo || "Administrador Geral").trim();
      const whatsapp = String(body.whatsapp || "").trim();

      const envInitialEmail = String(process.env.INITIAL_ADMIN_EMAIL || "")
        .trim()
        .toLowerCase();
      const matchesEnvAdmin = Boolean(envInitialEmail && email && email === envInitialEmail);

      // Tenta primeiro via função SQL atômica com advisory lock
      const { data: rpcRow, error: rpcErr } = await userClient.rpc("nexlic_bootstrap_first_admin", {
        p_nome: nome,
        p_cargo: cargo,
        p_whatsapp: whatsapp,
      });
      if (!rpcErr && rpcRow) {
        invalidateSupabaseTokenCache(token);
        res.json({ ok: true, profile: rpcRow, method: "rpc" });
        return;
      }

      const adminClient = createAdminSupabaseClient();
      if (adminClient) {
        const { count } = await adminClient
          .from("perfis_usuarios")
          .select("id", { count: "exact", head: true })
          .eq("role", "admin")
          .eq("ativo", true);
        const noAdminsYet = typeof count === "number" && count === 0;

        if (!noAdminsYet && !matchesEnvAdmin) {
          res.status(403).json({
            error:
              "Já existe administrador ativo configurado e este e-mail não corresponde ao INITIAL_ADMIN_EMAIL.",
          });
          return;
        }

        const { data: upserted, error: upsertErr } = await adminClient
          .from("perfis_usuarios")
          .upsert(
            {
              id: authUser.id,
              email,
              nome,
              cargo,
              whatsapp,
              role: "admin",
              ativo: true,
              atualizado_em: new Date().toISOString(),
            },
            { onConflict: "id" }
          )
          .select("*")
          .single();

        if (upsertErr) {
          res.status(400).json({ error: upsertErr.message });
          return;
        }
        invalidateSupabaseTokenCache(token);
        res.json({ ok: true, profile: upserted, method: "service-role" });
        return;
      }

      res.status(403).json({
        error:
          rpcErr?.message ||
          "Não foi possível inicializar o administrador. Execute a migration SQL 002 no Supabase.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao inicializar administrador.";
      res.status(500).json({ error: msg });
    }
  });

  router.get("/auth/me", requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.authUser!;
    res.json({
      user: {
        id: auth.sub,
        nome: auth.nome,
        email: auth.email,
        whatsapp: auth.whatsapp,
        cargo: auth.cargo,
        role: auth.role,
        empresaId: auth.empresaId,
        isDefaultApprover: auth.role === "admin" || auth.role === "financeiro",
      },
    });
  });

  // List team directory strictly from perfis_usuarios (Admin only)
  router.get("/auth/users", requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.supabaseClient) {
        res.status(503).json({ error: MISSING_SUPABASE_SECRETS_MSG });
        return;
      }
      const { data, error } = await req.supabaseClient
        .from("perfis_usuarios")
        .select("*")
        .order("nome", { ascending: true });

      if (error || !Array.isArray(data)) {
        res.status(503).json({
          error: error?.message || "Falha ao consultar tabela perfis_usuarios no Supabase.",
        });
        return;
      }

      const users = data.map((row) => {
        const r = row as Record<string, unknown>;
        const roleRaw = String(r.role ?? r.perfil ?? "tecnico").toLowerCase();
        const resolvedRole: UserRole =
          roleRaw === "admin" || roleRaw === "financeiro" || roleRaw === "tecnico"
            ? roleRaw
            : "tecnico";
        return {
          id: String(r.id || ""),
          nome: String(r.nome || ""),
          email: String(r.email || ""),
          whatsapp: String(r.whatsapp || ""),
          cargo: String(r.cargo || ""),
          role: resolvedRole,
          ativo: r.ativo === true,
          empresaId: r.empresa_id ? String(r.empresa_id) : undefined,
          ultimoAcesso: r.ultimo_acesso ? String(r.ultimo_acesso) : undefined,
          createdAt: r.created_at ? String(r.created_at) : undefined,
          isDefaultApprover: resolvedRole === "admin" || resolvedRole === "financeiro",
        };
      });
      res.json({ users });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao listar usuários.";
      res.status(500).json({ error: msg });
    }
  });

  // Listar empresas acessíveis (suporte a multiempresa)
  router.get("/auth/empresas", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.supabaseClient) {
        res.status(503).json({ error: MISSING_SUPABASE_SECRETS_MSG });
        return;
      }
      const { data, error } = await req.supabaseClient
        .from("empresas")
        .select("id, razao_social, nome_fantasia, cnpj, ativo")
        .order("razao_social", { ascending: true });
      if (error) {
        res.json({ empresas: [] });
        return;
      }
      res.json({ empresas: Array.isArray(data) ? data : [] });
    } catch {
      res.json({ empresas: [] });
    }
  });

  // Legacy local user provisioning disabled — managed strictly via Supabase Auth + perfis_usuarios
  router.post("/auth/users", requireAuth, requireAdmin, (_req: AuthenticatedRequest, res) => {
    res.status(410).json({
      error:
        "Cadastro local desativado por segurança. Crie o usuário no Supabase Authentication e vincule o perfil em perfis_usuarios.",
    });
  });

  router.delete("/auth/users/:id", requireAuth, requireAdmin, (_req: AuthenticatedRequest, res) => {
    res.status(410).json({
      error:
        "Exclusão local desativada por segurança. Utilize o controle Ativo / Vago (Inativo) na tabela perfis_usuarios.",
    });
  });

  return router;
}
