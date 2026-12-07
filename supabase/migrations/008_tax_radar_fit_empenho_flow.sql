-- ============================================================================
-- NEXLIC • MIGRATION 008: MOTOR TRIBUTÁRIO, ADERÊNCIA DO RADAR & FLUXO DE EMPENHO
-- Etapas 1, 2 e 3 — Idempotente (IF NOT EXISTS), multi-tenant (empresa_id) e RBAC
-- Nunca edita migrations já aplicadas (001 a 007).
-- ============================================================================

begin;

-- 1) Configuração Tributária Editável por Empresa (Etapa 1)
create table if not exists public.empresa_config_tributaria (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  regime_tributario text not null default 'Simples Nacional'
    check (regime_tributario in ('Simples Nacional', 'Lucro Presumido', 'Lucro Real')),
  simples_anexo text not null default 'Anexo I'
    check (simples_anexo in ('Anexo I', 'Anexo II', 'Anexo III', 'Anexo IV', 'Anexo V')),
  simples_faixa integer not null default 1
    check (simples_faixa between 1 and 6),
  uf_origem text not null default 'BA',
  tabela_aliquotas jsonb not null default '{}'::jsonb,
  atualizado_por text not null default '',
  atualizado_em timestamptz not null default now()
);

alter table public.empresa_config_tributaria enable row level security;

drop policy if exists "Config tributaria leitura por empresa" on public.empresa_config_tributaria;
create policy "Config tributaria leitura por empresa"
  on public.empresa_config_tributaria for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Config tributaria escrita admin financeiro" on public.empresa_config_tributaria;
create policy "Config tributaria escrita admin financeiro"
  on public.empresa_config_tributaria for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  );

-- 2) Hub Unificado de Notificações com Deduplicação (Etapas 2 e 3)
create table if not exists public.notificacoes (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  usuario_id uuid,
  dedup_key text not null,
  modulo text not null default 'sistema',
  severidade text not null default 'info'
    check (severidade in ('info', 'warning', 'critical')),
  canal text not null default 'in_app'
    check (canal in ('in_app', 'email', 'whatsapp')),
  titulo text not null,
  mensagem text not null,
  lida boolean not null default false,
  lida_em timestamptz,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  constraint uq_notificacoes_empresa_dedup unique (empresa_id, dedup_key)
);

create index if not exists idx_notificacoes_empresa_criado
  on public.notificacoes (empresa_id, lida, criado_em desc);

alter table public.notificacoes enable row level security;

drop policy if exists "Notificacoes leitura por empresa" on public.notificacoes;
create policy "Notificacoes leitura por empresa"
  on public.notificacoes for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Notificacoes escrita por empresa" on public.notificacoes;
create policy "Notificacoes escrita por empresa"
  on public.notificacoes for insert to authenticated
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Notificacoes atualizacao por empresa" on public.notificacoes;
create policy "Notificacoes atualizacao por empresa"
  on public.notificacoes for update to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Notificacoes exclusao admin" on public.notificacoes;
create policy "Notificacoes exclusao admin"
  on public.notificacoes for delete to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'admin'
  );

-- 3) Cache de Score de Aderência no Radar (Etapa 2)
create table if not exists public.radar_score_cache (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  oportunidade_key text not null,
  cache_hash text not null,
  score numeric(5,2) not null default 0,
  breakdown jsonb not null default '{}'::jsonb,
  calculado_em timestamptz not null default now(),
  constraint uq_radar_score_cache_key unique (empresa_id, oportunidade_key)
);

create index if not exists idx_radar_score_cache_empresa
  on public.radar_score_cache (empresa_id, score desc);

alter table public.radar_score_cache enable row level security;

drop policy if exists "Radar score cache por empresa" on public.radar_score_cache;
create policy "Radar score cache por empresa"
  on public.radar_score_cache for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- 4) Fluxo Completo de Empenho e Previsão de Recebimento por Órgão (Etapa 3)
create table if not exists public.empenhos_contratos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  contrato_id text not null,
  licitacao_id text,
  numero_empenho text not null,
  orgao text not null default '',
  cnpj_orgao text not null default '',
  valor_empenhado numeric(14,2) not null default 0,
  prazo_pagamento_contrato_dias integer not null default 30,
  etapa_atual text not null default 'nota_empenho'
    check (etapa_atual in ('nota_empenho', 'ordem_fornecimento', 'entrega', 'atesto', 'pagamento')),
  dias_atraso_real integer,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_empenhos_contratos_empresa
  on public.empenhos_contratos (empresa_id, contrato_id);
create index if not exists idx_empenhos_contratos_orgao
  on public.empenhos_contratos (empresa_id, orgao);

alter table public.empenhos_contratos enable row level security;

drop policy if exists "Empenhos leitura por empresa" on public.empenhos_contratos;
create policy "Empenhos leitura por empresa"
  on public.empenhos_contratos for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Empenhos escrita admin financeiro" on public.empenhos_contratos;
create policy "Empenhos escrita admin financeiro"
  on public.empenhos_contratos for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  );

create table if not exists public.empenho_eventos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  empenho_id text not null references public.empenhos_contratos(id) on delete cascade,
  etapa text not null
    check (etapa in ('nota_empenho', 'ordem_fornecimento', 'entrega', 'atesto', 'pagamento')),
  data_evento date not null,
  responsavel_nome text not null default '',
  observacao text not null default '',
  criado_em timestamptz not null default now()
);

create index if not exists idx_empenho_eventos_empenho
  on public.empenho_eventos (empresa_id, empenho_id, data_evento);

alter table public.empenho_eventos enable row level security;

drop policy if exists "Empenho eventos leitura por empresa" on public.empenho_eventos;
create policy "Empenho eventos leitura por empresa"
  on public.empenho_eventos for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Empenho eventos escrita admin financeiro" on public.empenho_eventos;
create policy "Empenho eventos escrita admin financeiro"
  on public.empenho_eventos for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  );

drop policy if exists "Empenho eventos entrega tecnico" on public.empenho_eventos;
create policy "Empenho eventos entrega tecnico"
  on public.empenho_eventos for insert to authenticated
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() = 'tecnico'
    and etapa = 'entrega'
  );

commit;
