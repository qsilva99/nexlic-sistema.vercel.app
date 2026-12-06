-- ============================================================================
-- NEXLIC • MIGRATION 002: MULTIEMPRESA (empresa_id) + MODULOS COMPLETOS + BOOTSTRAP ADMIN
-- Substitui integralmente o antigo Firestore como fonte oficial no Supabase.
-- Idempotente: segura para reexecução no SQL Editor do Supabase.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. EMPRESAS (MULTITENANT)
-- ----------------------------------------------------------------------------

create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  razao_social text,
  cnpj text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

insert into public.empresas (id, nome, razao_social, cnpj, ativo)
values (
  '00000000-0000-0000-0000-000000000001'::uuid,
  'NEXLIC Matriz',
  'NEXLIC Licitacoes e Suprimentos Ltda',
  '',
  true
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 2. COLUNA empresa_id EM TODAS AS TABELAS EXISTENTES + INDICES
-- ----------------------------------------------------------------------------

do $$
declare
  tbl text;
  existing_tables text[] := array[
    'perfis_usuarios',
    'licitacoes',
    'licitacoes_data_show',
    'estoque_itens',
    'notas_fiscais',
    'financeiro_lancamentos',
    'garantias_vendas',
    'certidoes',
    'auditoria_logs',
    'eventos',
    'tarefas',
    'notificacoes',
    'aprovacoes',
    'jobs',
    'banco_precos_registros',
    'robo_monitoramentos',
    'automacao_regras',
    'notificacoes_preferencias'
  ];
begin
  foreach tbl in array existing_tables loop
    if to_regclass('public.' || tbl) is not null then
      execute format(
        'alter table public.%I add column if not exists empresa_id uuid not null default ''00000000-0000-0000-0000-000000000001''::uuid',
        tbl
      );
      execute format(
        'create index if not exists %I on public.%I (empresa_id)',
        'idx_' || tbl || '_empresa_id',
        tbl
      );
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 3. FUNCOES AUXILIARES DE SEGURANCA, MULTITENANT & BOOTSTRAP ADMIN
-- ----------------------------------------------------------------------------

create or replace function public.nexlic_current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select lower(p.role)
      from public.perfis_usuarios p
      where p.id = auth.uid()
        and coalesce(p.ativo, true) = true
      limit 1
    ),
    'tecnico'
  );
$$;

create or replace function public.nexlic_is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.perfis_usuarios p
    where p.id = auth.uid()
      and coalesce(p.ativo, true) = true
  );
$$;

create or replace function public.nexlic_current_empresa_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select p.empresa_id
      from public.perfis_usuarios p
      where p.id = auth.uid()
        and coalesce(p.ativo, true) = true
      limit 1
    ),
    '00000000-0000-0000-0000-000000000001'::uuid
  );
$$;

create or replace function public.nexlic_same_empresa(row_empresa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(row_empresa_id, '00000000-0000-0000-0000-000000000001'::uuid)
         = public.nexlic_current_empresa_id();
$$;

-- Verifica de forma segura (sem expor PII) se ja existe algum admin ativo
create or replace function public.nexlic_has_any_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.perfis_usuarios p
    where lower(coalesce(p.role, '')) = 'admin'
      and coalesce(p.ativo, true) = true
  );
$$;

revoke all on function public.nexlic_has_any_admin() from public;
grant execute on function public.nexlic_has_any_admin() to anon, authenticated;

-- Bootstrap atomico do primeiro administrador quando 0 admins ativos existirem
create or replace function public.nexlic_bootstrap_first_admin(
  p_nome text default null,
  p_cargo text default null,
  p_whatsapp text default null
)
returns public.perfis_usuarios
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_has_admin boolean;
  v_result public.perfis_usuarios;
begin
  if v_uid is null then
    raise exception 'Sessao Supabase obrigatoria para criar o administrador inicial.';
  end if;

  perform pg_advisory_xact_lock(918273645);

  select exists (
    select 1
    from public.perfis_usuarios p
    where lower(coalesce(p.role, '')) = 'admin'
      and coalesce(p.ativo, true) = true
      and p.id <> v_uid
  ) into v_has_admin;

  if v_has_admin then
    raise exception 'Ja existe um administrador ativo cadastrado. Solicite a liberacao do seu acesso ao administrador.';
  end if;

  select u.email into v_email from auth.users u where u.id = v_uid;

  insert into public.perfis_usuarios (
    id,
    email,
    nome,
    cargo,
    whatsapp,
    role,
    ativo,
    empresa_id,
    ultimo_acesso
  )
  values (
    v_uid,
    coalesce(v_email, ''),
    coalesce(nullif(trim(p_nome), ''), split_part(coalesce(v_email, 'Admin'), '@', 1)),
    coalesce(nullif(trim(p_cargo), ''), 'Administrador Geral'),
    coalesce(trim(p_whatsapp), ''),
    'admin',
    true,
    '00000000-0000-0000-0000-000000000001'::uuid,
    now()
  )
  on conflict (id) do update
  set
    role = 'admin',
    ativo = true,
    nome = coalesce(nullif(trim(p_nome), ''), public.perfis_usuarios.nome),
    cargo = coalesce(nullif(trim(p_cargo), ''), public.perfis_usuarios.cargo),
    whatsapp = coalesce(nullif(trim(p_whatsapp), ''), public.perfis_usuarios.whatsapp),
    ultimo_acesso = now()
  returning * into v_result;

  return v_result;
end;
$$;

revoke all on function public.nexlic_bootstrap_first_admin(text, text, text) from public;
grant execute on function public.nexlic_bootstrap_first_admin(text, text, text) to authenticated;

-- Troca de empresa ativa (somente Admin)
create or replace function public.nexlic_switch_empresa(p_empresa_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or public.nexlic_current_role() <> 'admin' then
    raise exception 'Apenas Administradores podem alternar a empresa ativa.';
  end if;

  if not exists (select 1 from public.empresas e where e.id = p_empresa_id and e.ativo = true) then
    raise exception 'Empresa informada nao encontrada ou inativa.';
  end if;

  update public.perfis_usuarios
  set empresa_id = p_empresa_id
  where id = v_uid;

  return p_empresa_id;
end;
$$;

revoke all on function public.nexlic_switch_empresa(uuid) from public;
grant execute on function public.nexlic_switch_empresa(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. NOVAS TABELAS DEDICADAS (SUBSTITUICAO COMPLETA DO FIRESTORE)
-- ----------------------------------------------------------------------------

-- 4.1 Configuracoes da Empresa (companyProfile, globalParams, metas, radar, pesos, webhook, cert meta)
create table if not exists public.empresa_configs (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  company_profile jsonb not null default '{}'::jsonb,
  global_params jsonb not null default '{}'::jsonb,
  monthly_billing_goal numeric(14,2) not null default 50000,
  monthly_profit_goal numeric(14,2) not null default 12000,
  radar_keywords jsonb not null default '[]'::jsonb,
  radar_watchlists jsonb not null default '[]'::jsonb,
  radar_favorites jsonb not null default '[]'::jsonb,
  price_bank_state jsonb not null default '{}'::jsonb,
  decision_weights jsonb not null default '{}'::jsonb,
  bank_webhook_config jsonb not null default '{}'::jsonb,
  certificado_digital_meta jsonb,
  atualizado_em timestamptz not null default now()
);

-- View segura para ocultar metas financeiras, webhook e metadados fiscais do perfil tecnico
create or replace view public.empresa_configs_seguras as
select
  ec.empresa_id,
  ec.company_profile,
  case
    when public.nexlic_current_role() = 'tecnico' then
      (ec.global_params - 'defaultImposto' - 'defaultMargem' - 'custoFixoPerc' - 'alertaMargemMinimaPerc')
    else ec.global_params
  end as global_params,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then ec.monthly_billing_goal
    else null
  end as monthly_billing_goal,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then ec.monthly_profit_goal
    else null
  end as monthly_profit_goal,
  ec.radar_keywords,
  ec.radar_watchlists,
  ec.radar_favorites,
  ec.price_bank_state,
  ec.decision_weights,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then ec.bank_webhook_config
    else null
  end as bank_webhook_config,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then ec.certificado_digital_meta
    else null
  end as certificado_digital_meta,
  ec.atualizado_em
from public.empresa_configs ec
where public.nexlic_same_empresa(ec.empresa_id);

-- 4.2 Fornecedores
create table if not exists public.fornecedores (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid references public.empresas(id) on delete cascade,
  razao_social text not null,
  nome_fantasia text not null,
  cnpj text,
  categoria text,
  whatsapp text,
  cidade_uf text,
  prazo_entrega text,
  avaliacao numeric(3,1) not null default 5,
  produtos jsonb not null default '[]'::jsonb,
  ocorrencias jsonb not null default '[]'::jsonb,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_fornecedores_empresa_id on public.fornecedores (empresa_id);
create index if not exists idx_fornecedores_cnpj on public.fornecedores (cnpj);

-- 4.3 Taxas de Portais
create table if not exists public.portal_fees (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid references public.empresas(id) on delete cascade,
  portal text not null,
  tipo text not null default 'fixo',
  valor numeric(12,4) not null default 0,
  observacao text,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_portal_fees_empresa_id on public.portal_fees (empresa_id);

-- 4.4 Atas & Contratos (ARP)
create table if not exists public.atas_contratos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid references public.empresas(id) on delete cascade,
  licitacao_id text,
  numero_ata text not null,
  numero_pregao text,
  orgao text not null,
  cnpj_orgao text,
  objeto text,
  categoria text,
  data_assinatura text,
  data_vigencia_fim text,
  status text not null default 'Vigente',
  itens jsonb not null default '[]'::jsonb,
  empenhos_parciais jsonb not null default '[]'::jsonb,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_atas_contratos_empresa_id on public.atas_contratos (empresa_id);
create index if not exists idx_atas_contratos_vigencia on public.atas_contratos (data_vigencia_fim);

-- 4.5 NF-e Emitidas (restrito a admin e financeiro)
create table if not exists public.nfes_emitidas (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid references public.empresas(id) on delete cascade,
  numero text not null,
  serie text not null default '1',
  status text not null,
  licitacao_id text,
  valor_total numeric(14,2) not null default 0,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_nfes_emitidas_empresa_id on public.nfes_emitidas (empresa_id);

-- 4.6 Contas Bancarias PJ (restrito a admin e financeiro)
create table if not exists public.contas_bancarias_pj (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid references public.empresas(id) on delete cascade,
  banco text not null,
  agencia text,
  conta text,
  chave_pix text,
  saldo_inicial numeric(14,2) not null default 0,
  principal boolean not null default false,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_contas_bancarias_pj_empresa_id on public.contas_bancarias_pj (empresa_id);

-- 4.7 Eventos Pix Recebidos (idempotencia por end_to_end_id + auditoria de conciliacao)
create table if not exists public.pix_eventos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid references public.empresas(id) on delete cascade,
  end_to_end_id text,
  txid text,
  lancamento_id text,
  documento_ref text,
  valor numeric(14,2) not null default 0,
  pagador text,
  evento text,
  status_processamento text not null default 'recebido',
  dados jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now()
);
create unique index if not exists uq_pix_eventos_empresa_e2e
  on public.pix_eventos (empresa_id, end_to_end_id)
  where end_to_end_id is not null and end_to_end_id <> '';
create index if not exists idx_pix_eventos_empresa_received on public.pix_eventos (empresa_id, received_at desc);

-- 4.8 Analises de Ofertas
create table if not exists public.analises_ofertas (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid references public.empresas(id) on delete cascade,
  numero_pregao text,
  orgao text,
  veredito text,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_analises_ofertas_empresa_id on public.analises_ofertas (empresa_id);

-- ----------------------------------------------------------------------------
-- 5. RLS ESTRITO POR PERFIL + EMPRESA
-- ----------------------------------------------------------------------------

alter table public.empresas enable row level security;
alter table public.empresa_configs enable row level security;
alter table public.fornecedores enable row level security;
alter table public.portal_fees enable row level security;
alter table public.atas_contratos enable row level security;
alter table public.nfes_emitidas enable row level security;
alter table public.contas_bancarias_pj enable row level security;
alter table public.pix_eventos enable row level security;
alter table public.analises_ofertas enable row level security;

-- Empresas: usuarios ativos veem empresas ativas; somente admin cria/edita
drop policy if exists "empresas_select" on public.empresas;
create policy "empresas_select" on public.empresas
  for select to authenticated
  using (public.nexlic_is_active_user() and (ativo = true or public.nexlic_current_role() = 'admin'));

drop policy if exists "empresas_admin_write" on public.empresas;
create policy "empresas_admin_write" on public.empresas
  for all to authenticated
  using (public.nexlic_current_role() = 'admin')
  with check (public.nexlic_current_role() = 'admin');

-- Empresa configs: leitura para ativos da empresa (preferir view segura no front para tecnico); escrita admin/financeiro
drop policy if exists "empresa_configs_select" on public.empresa_configs;
create policy "empresa_configs_select" on public.empresa_configs
  for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "empresa_configs_write" on public.empresa_configs;
create policy "empresa_configs_write" on public.empresa_configs
  for all to authenticated
  using (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id));

-- Fornecedores: todos ativos da empresa
drop policy if exists "fornecedores_empresa_all" on public.fornecedores;
create policy "fornecedores_empresa_all" on public.fornecedores
  for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- Portal fees: leitura para todos ativos; escrita admin/financeiro
drop policy if exists "portal_fees_select" on public.portal_fees;
create policy "portal_fees_select" on public.portal_fees
  for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "portal_fees_write" on public.portal_fees;
create policy "portal_fees_write" on public.portal_fees
  for all to authenticated
  using (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id));

-- Atas/Contratos: todos ativos da empresa
drop policy if exists "atas_contratos_empresa_all" on public.atas_contratos;
create policy "atas_contratos_empresa_all" on public.atas_contratos
  for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- NF-e emitidas: bloqueado para tecnico
drop policy if exists "nfes_emitidas_fin_admin" on public.nfes_emitidas;
create policy "nfes_emitidas_fin_admin" on public.nfes_emitidas
  for all to authenticated
  using (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id));

-- Contas bancarias PJ: bloqueado para tecnico
drop policy if exists "contas_bancarias_fin_admin" on public.contas_bancarias_pj;
create policy "contas_bancarias_fin_admin" on public.contas_bancarias_pj
  for all to authenticated
  using (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id));

-- Pix eventos: bloqueado para tecnico
drop policy if exists "pix_eventos_fin_admin" on public.pix_eventos;
create policy "pix_eventos_fin_admin" on public.pix_eventos
  for all to authenticated
  using (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_current_role() in ('admin', 'financeiro') and public.nexlic_same_empresa(empresa_id));

-- Analises de ofertas: todos ativos da empresa
drop policy if exists "analises_ofertas_empresa_all" on public.analises_ofertas;
create policy "analises_ofertas_empresa_all" on public.analises_ofertas
  for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- Endurecimento multi-empresa nas tabelas core existentes
do $$
begin
  if to_regclass('public.financeiro_lancamentos') is not null then
    alter table public.financeiro_lancamentos enable row level security;
    execute 'drop policy if exists "financeiro_rbac_empresa_all" on public.financeiro_lancamentos';
    execute 'create policy "financeiro_rbac_empresa_all" on public.financeiro_lancamentos
      for all to authenticated
      using (public.nexlic_current_role() in (''admin'', ''financeiro'') and public.nexlic_same_empresa(empresa_id))
      with check (public.nexlic_current_role() in (''admin'', ''financeiro'') and public.nexlic_same_empresa(empresa_id))';
  end if;

  if to_regclass('public.notas_fiscais') is not null then
    alter table public.notas_fiscais enable row level security;
    execute 'drop policy if exists "notas_fiscais_rbac_empresa_all" on public.notas_fiscais';
    execute 'create policy "notas_fiscais_rbac_empresa_all" on public.notas_fiscais
      for all to authenticated
      using (public.nexlic_current_role() in (''admin'', ''financeiro'') and public.nexlic_same_empresa(empresa_id))
      with check (public.nexlic_current_role() in (''admin'', ''financeiro'') and public.nexlic_same_empresa(empresa_id))';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 6. REALTIME PUBLICATION
-- ----------------------------------------------------------------------------

do $$
declare
  t text;
  rt_tables text[] := array[
    'empresa_configs',
    'fornecedores',
    'portal_fees',
    'atas_contratos',
    'nfes_emitidas',
    'contas_bancarias_pj',
    'pix_eventos',
    'analises_ofertas'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array rt_tables loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;
