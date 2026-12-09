-- ============================================================================
-- NEXLIC • MIGRATION 012: SUITE EFFECTI / EASYLIC / ANÁLISE DE CNPJ / PORTAIS
-- Idempotente (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / DROP POLICY IF EXISTS)
-- Multi-tenant (empresa_id) e compatível com RBAC (admin / financeiro / tecnico).
-- ============================================================================

begin;

-- 1) Conexões configuradas com portais de licitação na empresa
alter table if exists public.empresas
  add column if not exists portais_conexoes jsonb not null default '[]'::jsonb;

-- 2) Histórico e favoritos de Análise de CNPJ / Raio-X do Licitante
create table if not exists public.cnpj_consultas_historico (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  cnpj text not null,
  razao_social text not null default '',
  nome_fantasia text not null default '',
  uf text not null default '',
  situacao text not null default '',
  aptidao_status text not null default 'pendente',
  contratos_pncp integer not null default 0,
  itens_ganhos_5a integer not null default 0,
  favorito boolean not null default false,
  is_meu_cnpj boolean not null default false,
  resumo_json jsonb not null default '{}'::jsonb,
  consultado_por_id text not null default '',
  consultado_por_nome text not null default '',
  consultado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_cnpj_consultas_empresa_cnpj
  on public.cnpj_consultas_historico (empresa_id, cnpj, consultado_em desc);

alter table public.cnpj_consultas_historico enable row level security;

drop policy if exists "CNPJ consultas leitura empresa" on public.cnpj_consultas_historico;
create policy "CNPJ consultas leitura empresa"
  on public.cnpj_consultas_historico for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "CNPJ consultas escrita empresa" on public.cnpj_consultas_historico;
create policy "CNPJ consultas escrita empresa"
  on public.cnpj_consultas_historico for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- 3) Feedback de Triagem do Radar ("IA que aprende com cada clique")
create table if not exists public.radar_triage_feedback (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  opportunity_key text not null,
  decisao text not null check (decisao in ('approve', 'reject')),
  motivo_rejeicao text not null default '',
  objeto text not null default '',
  orgao text not null default '',
  uf text not null default '',
  valor_estimado numeric not null default 0,
  tokens jsonb not null default '[]'::jsonb,
  autor_id text not null default '',
  autor_nome text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_radar_triage_feedback_empresa
  on public.radar_triage_feedback (empresa_id, criado_em desc);

alter table public.radar_triage_feedback enable row level security;

drop policy if exists "Radar feedback leitura empresa" on public.radar_triage_feedback;
create policy "Radar feedback leitura empresa"
  on public.radar_triage_feedback for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Radar feedback escrita empresa" on public.radar_triage_feedback;
create policy "Radar feedback escrita empresa"
  on public.radar_triage_feedback for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- 4) Auditoria de Lances Executados & Chat com o Pregoeiro por Licitação
create table if not exists public.tender_portal_bidding_logs (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text not null,
  tipo_registro text not null check (tipo_registro in ('bid_execution', 'pregoeiro_chat')),
  item_numero integer,
  portal text not null default '',
  payload_json jsonb not null default '{}'::jsonb,
  autor_id text not null default '',
  autor_nome text not null default '',
  criado_em timestamptz not null default now()
);

create index if not exists idx_tender_portal_logs_empresa
  on public.tender_portal_bidding_logs (empresa_id, licitacao_id, criado_em desc);

alter table public.tender_portal_bidding_logs enable row level security;

drop policy if exists "Portal logs leitura empresa" on public.tender_portal_bidding_logs;
create policy "Portal logs leitura empresa"
  on public.tender_portal_bidding_logs for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Portal logs escrita empresa" on public.tender_portal_bidding_logs;
create policy "Portal logs escrita empresa"
  on public.tender_portal_bidding_logs for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

commit;
