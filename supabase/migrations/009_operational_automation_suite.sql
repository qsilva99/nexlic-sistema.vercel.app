-- ============================================================================
-- NEXLIC • MIGRATION 009: SUÍTE DE AUTOMAÇÃO OPERACIONAL, COMPLIANCE & BUSCA
-- Idempotente (IF NOT EXISTS / IF EXISTS), multi-tenant (empresa_id) e RBAC.
-- Nunca edita migrations já aplicadas (001 a 008).
-- ============================================================================

begin;

-- 1) Extensão pg_trgm para busca textual global rápida (tolerante caso sem superuser)
do $$
begin
  create extension if not exists pg_trgm;
exception when insufficient_privilege then
  null;
end $$;

-- 2) Unificação idempotente de public.notificacoes (compatível com nexlic_core_erp + 008 + robot runner)
alter table if exists public.notificacoes
  add column if not exists empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid,
  add column if not exists usuario_id uuid,
  add column if not exists dedup_key text,
  add column if not exists modulo text not null default 'sistema',
  add column if not exists severidade text not null default 'info',
  add column if not exists canal text not null default 'in_app',
  add column if not exists lida_em timestamptz,
  add column if not exists dados jsonb not null default '{}'::jsonb,
  add column if not exists usuario_nome text,
  add column if not exists perfil_destino text,
  add column if not exists licitacao_id text,
  add column if not exists numero_pregao text,
  add column if not exists evento_id text,
  add column if not exists gravidade text not null default 'IMPORTANTE',
  add column if not exists categoria text not null default 'geral',
  add column if not exists responsavel_nome text,
  add column if not exists prazo date,
  add column if not exists resolvida boolean not null default false,
  add column if not exists resolvida_por text,
  add column if not exists resolvida_em timestamptz,
  add column if not exists resolucao_nota text,
  add column if not exists canais_envio jsonb not null default '{"inApp": true}'::jsonb,
  add column if not exists visivel_tecnico boolean not null default true;

do $$
begin
  if to_regclass('public.notificacoes') is not null then
    alter table public.notificacoes alter column dedup_key drop not null;
  end if;
exception when others then
  null;
end $$;

create unique index if not exists uq_notificacoes_empresa_dedup
  on public.notificacoes (empresa_id, dedup_key)
  where dedup_key is not null;

-- 3) Índices e coluna multi-tenant para jobs (idempotência de alertas externos e lock de concorrência do robô)
alter table if exists public.jobs
  add column if not exists empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid;

create index if not exists idx_jobs_tipo_status_iniciado
  on public.jobs (tipo_job, status, iniciado_em desc);

-- 4) Auditoria de Overwrite/Justificativa na Trava de Compliance ("Aprovado para Disputa")
create table if not exists public.compliance_gate_overrides (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text not null,
  numero_pregao text not null default '',
  aprovado_por_id text not null default '',
  aprovado_por_nome text not null default '',
  justificativa text not null,
  pendencias jsonb not null default '[]'::jsonb,
  cgu_status text not null default '',
  criado_em timestamptz not null default now()
);

create index if not exists idx_compliance_overrides_empresa
  on public.compliance_gate_overrides (empresa_id, licitacao_id, criado_em desc);

alter table public.compliance_gate_overrides enable row level security;

drop policy if exists "Compliance overrides leitura empresa" on public.compliance_gate_overrides;
create policy "Compliance overrides leitura empresa"
  on public.compliance_gate_overrides for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Compliance overrides escrita admin financeiro" on public.compliance_gate_overrides;
create policy "Compliance overrides escrita admin financeiro"
  on public.compliance_gate_overrides for insert to authenticated
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  );

-- 5) Garantias Financeiras (Etapa 2 / Módulo 1 — preparação idempotente no schema)
create table if not exists public.garantias_financeiras (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  tipo text not null check (tipo in ('garantia de proposta', 'seguro-garantia', 'caução', 'retenção')),
  licitacao_id text,
  contrato_id text,
  ata_id text,
  numero_pregao text not null default '',
  orgao text not null default '',
  valor numeric(14,2) not null default 0,
  custo numeric(14,2) not null default 0,
  emissor text not null default '',
  apolice text not null default '',
  data_inicio date,
  data_vencimento date,
  status text not null default 'ativa'
    check (status in ('ativa', 'a renovar', 'liberada', 'executada')),
  documento_nome text,
  documento_path text,
  observacoes text not null default '',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_garantias_fin_empresa
  on public.garantias_financeiras (empresa_id, status, data_vencimento);

alter table public.garantias_financeiras enable row level security;

drop policy if exists "Garantias financeiras acesso admin financeiro" on public.garantias_financeiras;
create policy "Garantias financeiras acesso admin financeiro"
  on public.garantias_financeiras for all to authenticated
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

-- 6) Penalidades e Defesas (Etapa 2 / Módulo 2)
create table if not exists public.penalidades (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  tipo text not null check (tipo in ('advertência', 'multa', 'impedimento', 'declaração de inidoneidade')),
  orgao text not null default '',
  cnpj_orgao text not null default '',
  contrato_ref text not null default '',
  licitacao_id text,
  data_notificacao date not null,
  prazo_defesa_dias_uteis integer not null default 5,
  data_limite_defesa date not null,
  status text not null default 'em prazo'
    check (status in ('em prazo', 'defesa apresentada', 'decidida')),
  valor_multa numeric(14,2) not null default 0,
  resumo text not null default '',
  tarefa_id text,
  procedimento_juridico_id text,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_penalidades_empresa
  on public.penalidades (empresa_id, status, data_limite_defesa);

alter table public.penalidades enable row level security;

drop policy if exists "Penalidades leitura empresa" on public.penalidades;
create policy "Penalidades leitura empresa"
  on public.penalidades for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Penalidades escrita admin financeiro" on public.penalidades;
create policy "Penalidades escrita admin financeiro"
  on public.penalidades for all to authenticated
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

-- 7) Pós-Mortem de Disputas (Etapa 2 / Módulo 3)
create table if not exists public.disputas_pos_mortem (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text not null,
  numero_pregao text not null default '',
  orgao text not null default '',
  categoria text not null default '',
  resultado text not null default '',
  motivo_perda text not null default '',
  vencedor_nome text not null default '',
  vencedor_cnpj text not null default '',
  preco_vencedor numeric(14,2) not null default 0,
  meu_menor_lance numeric(14,2) not null default 0,
  diferenca_percentual numeric(8,2) not null default 0,
  margem_final_perc numeric(8,2) not null default 0,
  licoes_aprendidas text not null default '',
  dados jsonb not null default '{}'::jsonb,
  registrado_em timestamptz not null default now()
);

create unique index if not exists uq_disputas_pos_mortem_empresa_lic
  on public.disputas_pos_mortem (empresa_id, licitacao_id);

alter table public.disputas_pos_mortem enable row level security;

drop policy if exists "Pos mortem leitura empresa" on public.disputas_pos_mortem;
create policy "Pos mortem leitura empresa"
  on public.disputas_pos_mortem for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Pos mortem escrita empresa" on public.disputas_pos_mortem;
create policy "Pos mortem escrita empresa"
  on public.disputas_pos_mortem for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- 8) Índices GIN / FTS opcionais para Busca Global (Ctrl+K)
do $$
begin
  if to_regclass('public.licitacoes') is not null then
    create index if not exists idx_licitacoes_fts_dados
      on public.licitacoes using gin (to_tsvector('portuguese', coalesce(dados::text, '')));
  end if;
  if to_regclass('public.fornecedores') is not null then
    create index if not exists idx_fornecedores_fts_dados
      on public.fornecedores using gin (to_tsvector('portuguese', coalesce(dados::text, '')));
  end if;
  if to_regclass('public.contratos_atas') is not null then
    create index if not exists idx_contratos_atas_fts_dados
      on public.contratos_atas using gin (to_tsvector('portuguese', coalesce(dados::text, '')));
  end if;
exception when others then
  null;
end $$;

commit;
