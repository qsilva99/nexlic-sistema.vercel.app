-- ============================================================================
-- NEXLIC • MIGRATION 015: ETAPA 3 — PORTAL PÚBLICO RFQ, SCORECARD DE
-- FORNECEDORES, REAJUSTE/REEQUILÍBRIO CONTRATUAL & RELATÓRIOS AGENDADOS
-- Idempotente (IF NOT EXISTS / DROP POLICY IF EXISTS)
-- Multi-tenant estrito (empresa_id) e RBAC (admin / financeiro / tecnico).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) PORTAL PÚBLICO DE COTAÇÃO (RFQ COM TOKEN >= 128 BITS, ESCOPO RESTRITO E LOG)
-- ----------------------------------------------------------------------------
create table if not exists public.rfq_links_publicos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  token_hash text not null unique,
  token_prefix text not null default '',
  licitacao_id text not null default '',
  numero_pregao text not null default '',
  orgao_nome text not null default '',
  supplier_id text not null default '',
  supplier_nome text not null default '',
  prazo_entrega_local text not null default '',
  itens_json jsonb not null default '[]'::jsonb,
  expires_at timestamptz not null,
  revogado boolean not null default false,
  revogado_em timestamptz,
  revogado_por text,
  max_respostas integer not null default 5,
  usado_count integer not null default 0,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_rfq_links_empresa
  on public.rfq_links_publicos (empresa_id, licitacao_id, revogado);

alter table public.rfq_links_publicos enable row level security;

drop policy if exists "RFQ links leitura empresa" on public.rfq_links_publicos;
create policy "RFQ links leitura empresa"
  on public.rfq_links_publicos for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "RFQ links escrita empresa" on public.rfq_links_publicos;
create policy "RFQ links escrita empresa"
  on public.rfq_links_publicos for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

create table if not exists public.rfq_respostas_publicas (
  id text primary key,
  link_id text not null references public.rfq_links_publicos(id) on delete cascade,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text not null default '',
  supplier_id text not null default '',
  fornecedor_nome text not null default '',
  fornecedor_cnpj text not null default '',
  fornecedor_contato text not null default '',
  prazo_entrega text not null default '',
  validade_dias integer not null default 15,
  observacoes text not null default '',
  itens_json jsonb not null default '[]'::jsonb,
  anexo_nome text,
  anexo_mime text,
  anexo_tamanho_bytes integer,
  anexo_base64 text,
  lgpd_consentimento boolean not null default true,
  ip_hash text not null default '',
  user_agent text not null default '',
  honeypot_triggered boolean not null default false,
  importado_em timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_rfq_respostas_empresa_licitacao
  on public.rfq_respostas_publicas (empresa_id, licitacao_id, created_at desc);

alter table public.rfq_respostas_publicas enable row level security;

drop policy if exists "RFQ respostas leitura empresa" on public.rfq_respostas_publicas;
create policy "RFQ respostas leitura empresa"
  on public.rfq_respostas_publicas for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "RFQ respostas escrita empresa" on public.rfq_respostas_publicas;
create policy "RFQ respostas escrita empresa"
  on public.rfq_respostas_publicas for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- ----------------------------------------------------------------------------
-- 2) SCORECARD DE FORNECEDORES (PESOS CONFIGURÁVEIS + HISTÓRICO)
-- ----------------------------------------------------------------------------
create table if not exists public.fornecedor_scorecard_config (
  empresa_id uuid primary key default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  peso_preco numeric(5,2) not null default 35.00,
  peso_prazo numeric(5,2) not null default 25.00,
  peso_qualidade numeric(5,2) not null default 25.00,
  peso_resposta numeric(5,2) not null default 15.00,
  nota_minima_alerta numeric(5,2) not null default 65.00,
  alerta_queda_pts numeric(5,2) not null default 12.00,
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.fornecedor_scorecard_config enable row level security;

drop policy if exists "Scorecard config leitura empresa" on public.fornecedor_scorecard_config;
create policy "Scorecard config leitura empresa"
  on public.fornecedor_scorecard_config for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Scorecard config edicao admin ou financeiro" on public.fornecedor_scorecard_config;
create policy "Scorecard config edicao admin ou financeiro"
  on public.fornecedor_scorecard_config for all to authenticated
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

create table if not exists public.fornecedor_scorecard_historico (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  supplier_id text not null,
  supplier_nome text not null default '',
  score_total numeric(5,2) not null,
  score_preco numeric(5,2) not null default 0,
  score_prazo numeric(5,2) not null default 0,
  score_qualidade numeric(5,2) not null default 0,
  score_resposta numeric(5,2) not null default 0,
  detalhes_json jsonb not null default '{}'::jsonb,
  calculado_em timestamptz not null default now()
);

create index if not exists idx_scorecard_hist_empresa_sup
  on public.fornecedor_scorecard_historico (empresa_id, supplier_id, calculado_em desc);

alter table public.fornecedor_scorecard_historico enable row level security;

drop policy if exists "Scorecard historico leitura empresa" on public.fornecedor_scorecard_historico;
create policy "Scorecard historico leitura empresa"
  on public.fornecedor_scorecard_historico for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Scorecard historico escrita empresa" on public.fornecedor_scorecard_historico;
create policy "Scorecard historico escrita empresa"
  on public.fornecedor_scorecard_historico for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- ----------------------------------------------------------------------------
-- 3) REAJUSTE CONTRATUAL (ÍNDICES BCB/CSV + ADITIVOS)
-- ----------------------------------------------------------------------------
create table if not exists public.contratos_reajuste_series (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  indice text not null check (indice in ('IPCA', 'IGP-M', 'INPC')),
  mes_ano text not null, -- YYYY-MM
  valor_mensal_perc numeric(10,6) not null,
  fonte text not null default 'BCB SGS',
  importado_em timestamptz not null default now(),
  unique (empresa_id, indice, mes_ano)
);

alter table public.contratos_reajuste_series enable row level security;

drop policy if exists "Reajuste series leitura empresa" on public.contratos_reajuste_series;
create policy "Reajuste series leitura empresa"
  on public.contratos_reajuste_series for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Reajuste series escrita empresa" on public.contratos_reajuste_series;
create policy "Reajuste series escrita empresa"
  on public.contratos_reajuste_series for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

create table if not exists public.contratos_aditivos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  ata_contract_id text not null,
  numero_ata text not null default '',
  tipo text not null,
  indice text not null default 'IPCA',
  data_base date,
  percentual_aplicado numeric(8,4) not null default 0,
  valor_anterior numeric(16,2) not null default 0,
  valor_novo numeric(16,2) not null default 0,
  limite_configurado_perc numeric(6,2) not null default 25.00,
  aviso_juridico_confirmado boolean not null default false,
  observacao text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_contratos_aditivos_empresa
  on public.contratos_aditivos (empresa_id, ata_contract_id, created_at desc);

alter table public.contratos_aditivos enable row level security;

drop policy if exists "Contratos aditivos leitura empresa" on public.contratos_aditivos;
create policy "Contratos aditivos leitura empresa"
  on public.contratos_aditivos for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Contratos aditivos escrita admin ou financeiro" on public.contratos_aditivos;
create policy "Contratos aditivos escrita admin ou financeiro"
  on public.contratos_aditivos for all to authenticated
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

-- ----------------------------------------------------------------------------
-- 4) RELATÓRIOS AGENDADOS & EXECUÇÕES IDEMPOTENTES
-- ----------------------------------------------------------------------------
create table if not exists public.relatorios_agendados (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  user_id text not null,
  user_nome text not null default '',
  nome text not null,
  tipo_relatorio text not null check (tipo_relatorio in (
    'dre_contrato',
    'carteira_atas',
    'inadimplencia_orgao',
    'fluxo_caixa_90d',
    'desempenho_radar',
    'pos_mortem_disputas'
  )),
  formato text not null check (formato in ('pdf', 'xlsx')),
  frequencia text not null check (frequencia in ('diario', 'semanal', 'mensal')),
  dia_semana integer,
  dia_mes integer,
  hora_utc text not null default '08:00',
  destinatarios_email text[] not null default array[]::text[],
  filtros_json jsonb not null default '{}'::jsonb,
  ativo boolean not null default true,
  ultimo_disparo_em timestamptz,
  criado_em timestamptz not null default now()
);

create index if not exists idx_relatorios_agendados_empresa
  on public.relatorios_agendados (empresa_id, ativo, frequencia);

alter table public.relatorios_agendados enable row level security;

drop policy if exists "Relatorios agendados leitura empresa" on public.relatorios_agendados;
create policy "Relatorios agendados leitura empresa"
  on public.relatorios_agendados for select to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  );

drop policy if exists "Relatorios agendados escrita empresa" on public.relatorios_agendados;
create policy "Relatorios agendados escrita empresa"
  on public.relatorios_agendados for all to authenticated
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

create table if not exists public.relatorios_execucoes (
  id text primary key,
  agendamento_id text references public.relatorios_agendados(id) on delete set null,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  tipo_relatorio text not null,
  formato text not null check (formato in ('pdf', 'xlsx')),
  execucao_chave text not null unique,
  status text not null check (status in ('gerado', 'enviado', 'falhou')),
  destinatarios_count integer not null default 0,
  tamanho_bytes integer not null default 0,
  erro_detalhe text,
  executado_em timestamptz not null default now()
);

create index if not exists idx_relatorios_execucoes_empresa
  on public.relatorios_execucoes (empresa_id, executado_em desc);

alter table public.relatorios_execucoes enable row level security;

drop policy if exists "Relatorios execucoes leitura empresa" on public.relatorios_execucoes;
create policy "Relatorios execucoes leitura empresa"
  on public.relatorios_execucoes for select to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and public.nexlic_current_role() in ('admin', 'financeiro')
  );

drop policy if exists "Relatorios execucoes escrita empresa" on public.relatorios_execucoes;
create policy "Relatorios execucoes escrita empresa"
  on public.relatorios_execucoes for all to authenticated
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

notify pgrst, 'reload schema';

commit;
