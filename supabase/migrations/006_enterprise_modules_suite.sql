-- ============================================================================
-- NEXLIC • MIGRATION 006: SUITE ENTERPRISE (COMANDOS 06 a 15)
-- CRM de Órgãos Públicos, Recursos Jurídicos, Logística, Pós-Venda/Chamados,
-- Catálogo Inteligente, Central de Documentos Internos, Inteligência
-- Competitiva e Metas Estratégicas.
-- Idempotente — NÃO altera ou apaga tabelas existentes.
-- ============================================================================

begin;

-- Snapshot JSONB resiliente em empresa_configs (sincronização imediata multi-usuário)
alter table if exists public.empresa_configs
  add column if not exists enterprise_suite_state jsonb not null default '{}'::jsonb;

-- Recria a view segura sem vazar campos sensíveis caso exista
do $$
begin
  if to_regclass('public.empresa_configs') is not null then
    execute $v$
      create or replace view public.empresa_configs_seguras as
      select
        empresa_id,
        company_profile,
        global_params,
        monthly_billing_goal,
        monthly_profit_goal,
        radar_keywords,
        radar_watchlists,
        radar_favorites,
        price_bank_state,
        decision_weights,
        bank_webhook_config,
        certificado_digital_meta,
        enterprise_suite_state,
        atualizado_em
      from public.empresa_configs
    $v$;
  end if;
exception when others then
  null;
end $$;

-- 1) COMANDO 06: CRM de Órgãos Públicos
create table if not exists public.orgaos_publicos_crm (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  dedup_key text not null,
  razao_social text not null,
  cnpj text not null default '',
  esfera text not null default 'Não informada',
  municipio text not null default '',
  uf text not null default '',
  relevancia text not null default 'Prospecção',
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now(),
  constraint uq_orgaos_crm_empresa_dedup unique (empresa_id, dedup_key)
);

-- 2) COMANDO 07: Central de Recursos, Impugnações e Esclarecimentos
create table if not exists public.recursos_juridicos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text,
  numero_pregao text not null default '',
  tipo text not null,
  status text not null default 'Rascunho',
  data_limite text not null default '',
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- 3) COMANDO 08: Logística e Controle de Entregas
create table if not exists public.logistica_entregas (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text,
  orgao text not null default '',
  status text not null default 'Planejada',
  prazo_previsto text not null default '',
  frete_previsto numeric(14,2) not null default 0,
  frete_realizado numeric(14,2) not null default 0,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- 4) COMANDO 09: Chamados de Garantias e Pós-Venda
create table if not exists public.garantias_chamados (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  warranty_id text not null,
  orgao text not null default '',
  fornecedor text not null default '',
  status text not null default 'Aberta',
  custo_total numeric(14,2) not null default 0,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- 5) COMANDO 10: Catálogo Inteligente de Produtos e Serviços
create table if not exists public.catalogo_produtos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  codigo_interno text not null default '',
  sku text not null default '',
  nome text not null,
  categoria text not null default 'Geral',
  status text not null default 'Disponível',
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- 6) COMANDO 11: Central de Documentos Corporativos e Aprovações Internas
create table if not exists public.documentos_corporativos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  categoria text not null default 'Documentos Operacionais',
  pasta text not null default 'Geral',
  titulo text not null,
  status_aprovacao text not null default 'Rascunho',
  versao_atual integer not null default 1,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- 7) COMANDO 14: Inteligência Competitiva
create table if not exists public.inteligencia_competitiva (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text,
  competitor_nome text not null,
  competitor_cnpj text not null default '',
  venceu_empresa boolean not null default false,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- 8) COMANDO 15: Metas Estratégicas
create table if not exists public.metas_estrategicas (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  periodo text not null default 'Mensal',
  competencia text not null default '',
  metrica text not null,
  valor_meta numeric(16,2) not null default 0,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- RLS ativo em todas as novas tabelas
alter table public.orgaos_publicos_crm enable row level security;
alter table public.recursos_juridicos enable row level security;
alter table public.logistica_entregas enable row level security;
alter table public.garantias_chamados enable row level security;
alter table public.catalogo_produtos enable row level security;
alter table public.documentos_corporativos enable row level security;
alter table public.inteligencia_competitiva enable row level security;
alter table public.metas_estrategicas enable row level security;

-- Políticas RBAC seguras (usuários ativos da empresa; metas restritas para escrita a admin)
drop policy if exists "CRM Orgaos usuarios ativos" on public.orgaos_publicos_crm;
create policy "CRM Orgaos usuarios ativos"
  on public.orgaos_publicos_crm for all to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Recursos Juridicos usuarios ativos" on public.recursos_juridicos;
create policy "Recursos Juridicos usuarios ativos"
  on public.recursos_juridicos for all to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Logistica usuarios ativos" on public.logistica_entregas;
create policy "Logistica usuarios ativos"
  on public.logistica_entregas for all to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Garantias Chamados usuarios ativos" on public.garantias_chamados;
create policy "Garantias Chamados usuarios ativos"
  on public.garantias_chamados for all to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Catalogo Produtos usuarios ativos" on public.catalogo_produtos;
create policy "Catalogo Produtos usuarios ativos"
  on public.catalogo_produtos for all to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Documentos Corporativos usuarios ativos" on public.documentos_corporativos;
create policy "Documentos Corporativos usuarios ativos"
  on public.documentos_corporativos for all to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Inteligencia Competitiva usuarios ativos" on public.inteligencia_competitiva;
create policy "Inteligencia Competitiva usuarios ativos"
  on public.inteligencia_competitiva for all to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Metas leitura usuarios ativos" on public.metas_estrategicas;
create policy "Metas leitura usuarios ativos"
  on public.metas_estrategicas for select to authenticated
  using (public.nexlic_is_active_user());

drop policy if exists "Metas escrita exclusiva admin" on public.metas_estrategicas;
create policy "Metas escrita exclusiva admin"
  on public.metas_estrategicas for all to authenticated
  using (public.nexlic_current_role() = 'admin')
  with check (public.nexlic_current_role() = 'admin');

-- Publicação Realtime (idempotente)
do $$
declare
  t text;
begin
  foreach t in array array[
    'orgaos_publicos_crm',
    'recursos_juridicos',
    'logistica_entregas',
    'garantias_chamados',
    'catalogo_produtos',
    'documentos_corporativos',
    'inteligencia_competitiva',
    'metas_estrategicas'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

commit;
