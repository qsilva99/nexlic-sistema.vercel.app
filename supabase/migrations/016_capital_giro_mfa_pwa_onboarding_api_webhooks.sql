-- ============================================================================
-- NEXLIC • MIGRATION 016: ETAPA 4 — CAPITAL DE GIRO, POLÍTICA MFA/SESSÕES,
-- WEB PUSH PWA, ONBOARDING & CENTRAL DE AJUDA, CHAVES API PÚBLICA & WEBHOOKS
-- Idempotente (IF NOT EXISTS / DROP POLICY IF EXISTS)
-- Multi-tenant estrito (empresa_id) e RBAC (admin / financeiro / tecnico).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) CONFIGURAÇÃO DE SEGURANÇA (MFA POR PERFIL) E PARÂMETROS DE CAPITAL DE GIRO
-- ----------------------------------------------------------------------------
create table if not exists public.empresa_seguranca_config (
  empresa_id uuid primary key default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  mfa_obrigatorio_admin boolean not null default false,
  mfa_obrigatorio_financeiro boolean not null default false,
  mfa_obrigatorio_tecnico boolean not null default false,
  simulacao_taxa_juros_mes numeric(6,3) not null default 1.850,
  simulacao_taxa_antecipacao_mes numeric(6,3) not null default 2.250,
  saldo_caixa_referencia numeric(16,2) not null default 0,
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.empresa_seguranca_config enable row level security;

drop policy if exists "Empresa seguranca leitura empresa" on public.empresa_seguranca_config;
create policy "Empresa seguranca leitura empresa"
  on public.empresa_seguranca_config for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Empresa seguranca escrita admin" on public.empresa_seguranca_config;
create policy "Empresa seguranca escrita admin"
  on public.empresa_seguranca_config for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  );

-- ----------------------------------------------------------------------------
-- 2) ASSINATURAS DE WEB PUSH PWA (VAPID)
-- ----------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  user_id text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth_secret text not null,
  user_agent text not null default '',
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subs_empresa_user
  on public.push_subscriptions (empresa_id, user_id, ativo);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Push subs leitura propria ou admin" on public.push_subscriptions;
create policy "Push subs leitura propria ou admin"
  on public.push_subscriptions for select to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (user_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  );

drop policy if exists "Push subs escrita propria" on public.push_subscriptions;
create policy "Push subs escrita propria"
  on public.push_subscriptions for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and user_id = auth.uid()::text
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and user_id = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- 3) PROGRESSO DE ONBOARDING E CENTRAL DE AJUDA POR USUÁRIO/EMPRESA
-- ----------------------------------------------------------------------------
create table if not exists public.onboarding_progresso (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  user_id text not null,
  tour_concluido boolean not null default false,
  tour_pulado boolean not null default false,
  steps_manuais_json jsonb not null default '[]'::jsonb,
  artigos_lidos_json jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  unique (empresa_id, user_id)
);

alter table public.onboarding_progresso enable row level security;

drop policy if exists "Onboarding leitura propria" on public.onboarding_progresso;
create policy "Onboarding leitura propria"
  on public.onboarding_progresso for select to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and user_id = auth.uid()::text
  );

drop policy if exists "Onboarding escrita propria" on public.onboarding_progresso;
create policy "Onboarding escrita propria"
  on public.onboarding_progresso for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and user_id = auth.uid()::text
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and user_id = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- 4) CHAVES DE API PÚBLICA (SHA-256 ONLY) E LOG DE AUDITORIA DA API
-- ----------------------------------------------------------------------------
create table if not exists public.api_chaves (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  nome text not null,
  key_prefix text not null,
  key_hash text not null unique,
  escopos text[] not null default array['licitacoes:read', 'atas:read', 'lancamentos:read']::text[],
  rate_limit_rpm integer not null default 60,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_api_chaves_empresa
  on public.api_chaves (empresa_id, revoked_at);

alter table public.api_chaves enable row level security;

drop policy if exists "API chaves restrito admin" on public.api_chaves;
create policy "API chaves restrito admin"
  on public.api_chaves for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  );

create table if not exists public.api_audit_logs (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  api_key_id text references public.api_chaves(id) on delete set null,
  metodo text not null,
  endpoint text not null,
  status_code integer not null,
  ip_hash text not null default '',
  duration_ms integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_api_audit_empresa_data
  on public.api_audit_logs (empresa_id, created_at desc);

alter table public.api_audit_logs enable row level security;

drop policy if exists "API audit leitura admin" on public.api_audit_logs;
create policy "API audit leitura admin"
  on public.api_audit_logs for select to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  );

drop policy if exists "API audit insercao admin" on public.api_audit_logs;
create policy "API audit insercao admin"
  on public.api_audit_logs for insert to authenticated
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  );

-- ----------------------------------------------------------------------------
-- 5) WEBHOOKS DE SAÍDA (HMAC-SHA256, RETRIES & ANTI-SSRF HTTPS)
-- ----------------------------------------------------------------------------
create table if not exists public.webhooks_saida (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  nome text not null,
  url_https text not null,
  eventos text[] not null default array[]::text[],
  hmac_secret_prefix text not null default '',
  hmac_secret_hash text not null,
  hmac_secret_cipher text not null,
  ativo boolean not null default true,
  max_tentativas integer not null default 3,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_webhooks_saida_empresa
  on public.webhooks_saida (empresa_id, ativo);

alter table public.webhooks_saida enable row level security;

drop policy if exists "Webhooks saida restrito admin" on public.webhooks_saida;
create policy "Webhooks saida restrito admin"
  on public.webhooks_saida for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  );

create table if not exists public.webhooks_entregas (
  id text primary key,
  webhook_id text not null references public.webhooks_saida(id) on delete cascade,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  evento text not null,
  payload_json jsonb not null default '{}'::jsonb,
  tentativa integer not null default 1,
  status_http integer,
  sucesso boolean not null default false,
  erro_detalhe text,
  delivered_at timestamptz not null default now()
);

create index if not exists idx_webhooks_entregas_empresa
  on public.webhooks_entregas (empresa_id, webhook_id, delivered_at desc);

alter table public.webhooks_entregas enable row level security;

drop policy if exists "Webhooks entregas restrito admin" on public.webhooks_entregas;
create policy "Webhooks entregas restrito admin"
  on public.webhooks_entregas for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  );

notify pgrst, 'reload schema';

commit;
