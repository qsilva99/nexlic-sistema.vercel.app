-- ============================================================================
-- NEXLIC • MIGRATION 014: ETAPA 2 — MONITOR DE DIÁRIOS OFICIAIS, ESTIMADOR DE
-- LANCE VENCEDOR, CONTRATOS DE TERCEIROS VENCENDO, RADAR DE PCA E ADESÃO A ATA
-- Idempotente (IF NOT EXISTS / DROP POLICY IF EXISTS)
-- Multi-tenant estrito (empresa_id) e RBAC (admin / financeiro / tecnico).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) MONITOR DE DIÁRIOS OFICIAIS (Querido Diário + conector plugável DOU)
-- ----------------------------------------------------------------------------
create table if not exists public.diarios_oficiais_monitoramentos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  fonte text not null default 'Querido Diário',
  dedup_key text not null,
  termo_busca text not null default '',
  titulo text not null default '',
  trecho text not null default '',
  municipio text not null default '',
  uf text not null default '',
  codigo_ibge text not null default '',
  data_publicacao date not null,
  edicao text not null default '',
  url_oficial text not null default '',
  lido boolean not null default false,
  lido_em timestamptz,
  lido_por text,
  metadados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  unique (empresa_id, dedup_key)
);

create index if not exists idx_diarios_empresa_data
  on public.diarios_oficiais_monitoramentos (empresa_id, data_publicacao desc, lido);

alter table public.diarios_oficiais_monitoramentos enable row level security;

drop policy if exists "Diarios leitura empresa" on public.diarios_oficiais_monitoramentos;
create policy "Diarios leitura empresa"
  on public.diarios_oficiais_monitoramentos for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Diarios escrita empresa" on public.diarios_oficiais_monitoramentos;
create policy "Diarios escrita empresa"
  on public.diarios_oficiais_monitoramentos for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- ----------------------------------------------------------------------------
-- 2) CACHE / HISTÓRICO DO ESTIMADOR DE LANCE VENCEDOR
-- ----------------------------------------------------------------------------
create table if not exists public.estimador_lance_cache (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  cache_key text not null,
  item_descricao text not null default '',
  orgao text not null default '',
  uf text not null default '',
  sample_size integer not null default 0,
  mediana numeric(14,4) not null default 0,
  p25 numeric(14,4) not null default 0,
  p75 numeric(14,4) not null default 0,
  tendencia text not null default 'insuficiente'
    check (tendencia in ('queda', 'estavel', 'alta', 'insuficiente')),
  chance_qualitativa text not null default 'Média'
    check (chance_qualitativa in ('Baixa', 'Média', 'Alta')),
  payload_json jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null,
  criado_em timestamptz not null default now(),
  unique (empresa_id, cache_key)
);

create index if not exists idx_estimador_empresa_expires
  on public.estimador_lance_cache (empresa_id, expires_at desc);

alter table public.estimador_lance_cache enable row level security;

drop policy if exists "Estimador leitura empresa" on public.estimador_lance_cache;
create policy "Estimador leitura empresa"
  on public.estimador_lance_cache for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Estimador escrita empresa" on public.estimador_lance_cache;
create policy "Estimador escrita empresa"
  on public.estimador_lance_cache for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- ----------------------------------------------------------------------------
-- 3) RADAR DE CONTRATOS DE TERCEIROS VENCENDO (PNCP)
-- ----------------------------------------------------------------------------
create table if not exists public.contratos_terceiros_monitorados (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  numero_controle_pncp text not null,
  numero_contrato text not null default '',
  orgao text not null default '',
  cnpj_orgao text not null default '',
  uf text not null default '',
  fornecedor_nome text not null default '',
  fornecedor_cnpj text not null default '',
  objeto text not null default '',
  valor_global numeric(16,2) not null default 0,
  data_vigencia_fim date,
  link_pncp text not null default '',
  oportunidade_criada_id text,
  alerta_d180_enviado boolean not null default false,
  alerta_d120_enviado boolean not null default false,
  alerta_d90_enviado boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (empresa_id, numero_controle_pncp)
);

create index if not exists idx_contratos_terceiros_empresa_vigencia
  on public.contratos_terceiros_monitorados (empresa_id, data_vigencia_fim asc);

alter table public.contratos_terceiros_monitorados enable row level security;

drop policy if exists "Contratos terceiros leitura empresa" on public.contratos_terceiros_monitorados;
create policy "Contratos terceiros leitura empresa"
  on public.contratos_terceiros_monitorados for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Contratos terceiros escrita empresa" on public.contratos_terceiros_monitorados;
create policy "Contratos terceiros escrita empresa"
  on public.contratos_terceiros_monitorados for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- ----------------------------------------------------------------------------
-- 4) RADAR DE PCA (Plano de Contratações Anual - PNCP)
-- ----------------------------------------------------------------------------
create table if not exists public.pca_itens_acompanhados (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  ano_pca integer not null,
  numero_controle_pca text not null,
  orgao text not null default '',
  cnpj_orgao text not null default '',
  uasg text not null default '',
  uf text not null default '',
  municipio text not null default '',
  descricao text not null default '',
  categoria text not null default '',
  valor_estimado numeric(16,2) not null default 0,
  data_desejada text not null default '',
  acompanhar_crm boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (empresa_id, numero_controle_pca)
);

create index if not exists idx_pca_empresa_ano
  on public.pca_itens_acompanhados (empresa_id, ano_pca desc, uf);

alter table public.pca_itens_acompanhados enable row level security;

drop policy if exists "PCA leitura empresa" on public.pca_itens_acompanhados;
create policy "PCA leitura empresa"
  on public.pca_itens_acompanhados for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "PCA escrita empresa" on public.pca_itens_acompanhados;
create policy "PCA escrita empresa"
  on public.pca_itens_acompanhados for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- ----------------------------------------------------------------------------
-- 5) OPORTUNIDADES DE ADESÃO A ATA (CARONA) E LIMITES CONFIGURÁVEIS
-- ----------------------------------------------------------------------------
create table if not exists public.adesao_carona_limites (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  esfera text not null default 'Geral',
  nome_regra text not null default 'Regra Padrão de Adesão (validar com o jurídico)',
  limite_individual_perc numeric(6,2) not null default 50.00,
  limite_global_perc numeric(6,2) not null default 200.00,
  prazo_minimo_vigencia_dias integer not null default 30,
  exige_justificativa_vantajosidade boolean not null default true,
  observacao text not null default '',
  atualizado_por text not null default 'Equipe NEXLIC',
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_carona_limites_empresa
  on public.adesao_carona_limites (empresa_id, esfera);

alter table public.adesao_carona_limites enable row level security;

drop policy if exists "Carona limites leitura empresa" on public.adesao_carona_limites;
create policy "Carona limites leitura empresa"
  on public.adesao_carona_limites for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Carona limites edicao admin ou financeiro" on public.adesao_carona_limites;
create policy "Carona limites edicao admin ou financeiro"
  on public.adesao_carona_limites for all to authenticated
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

create table if not exists public.adesao_carona_pedidos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  numero_controle_ata text not null default '',
  numero_ata text not null default '',
  orgao_gerenciador text not null default '',
  contato_gerenciador text not null default '',
  orgao_aderente text not null default '',
  vigencia_fim date,
  saldo_estimado numeric(16,4) not null default 0,
  quantidade_solicitada numeric(16,4) not null default 0,
  valor_estimado numeric(16,2) not null default 0,
  validacao_juridica_confirmada boolean not null default false,
  observacoes text not null default '',
  criado_por text not null default '',
  criado_em timestamptz not null default now()
);

create index if not exists idx_carona_pedidos_empresa
  on public.adesao_carona_pedidos (empresa_id, criado_em desc);

alter table public.adesao_carona_pedidos enable row level security;

drop policy if exists "Carona pedidos leitura empresa" on public.adesao_carona_pedidos;
create policy "Carona pedidos leitura empresa"
  on public.adesao_carona_pedidos for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Carona pedidos escrita empresa" on public.adesao_carona_pedidos;
create policy "Carona pedidos escrita empresa"
  on public.adesao_carona_pedidos for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

notify pgrst, 'reload schema';

commit;
