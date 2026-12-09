-- ============================================================================
-- NEXLIC • MIGRATION 010: INTELIGÊNCIA DE MERCADO, PERGUNTE AO EDITAL,
-- BOLETIM DIÁRIO, BIBLIOTECA DE TESES, DISPUTA ASSISTIDA E UASG NO RADAR
-- Idempotente (IF NOT EXISTS / DROP POLICY IF EXISTS), multi-tenant (empresa_id)
-- e compatível com RBAC (admin / financeiro / tecnico).
-- ============================================================================

begin;

-- 1) Unidades Compradoras (UASG via Dados Abertos + aprendidas pelo Radar, cache 24h)
create table if not exists public.unidades_compradoras (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  codigo_unidade text not null,
  codigo_sem_zeros text not null default '',
  nome_unidade text not null default '',
  orgao_nome text not null default '',
  cnpj_orgao text not null default '',
  uf text not null default '',
  municipio text not null default '',
  ativo boolean not null default true,
  fonte text not null default 'radar',
  consultado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create unique index if not exists uq_unidades_compradoras_empresa_codigo
  on public.unidades_compradoras (empresa_id, codigo_unidade);

create index if not exists idx_unidades_compradoras_busca
  on public.unidades_compradoras (empresa_id, uf, cnpj_orgao, codigo_sem_zeros);

alter table public.unidades_compradoras enable row level security;

drop policy if exists "Unidades compradoras leitura empresa" on public.unidades_compradoras;
create policy "Unidades compradoras leitura empresa"
  on public.unidades_compradoras for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Unidades compradoras escrita empresa" on public.unidades_compradoras;
create policy "Unidades compradoras escrita empresa"
  on public.unidades_compradoras for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- 2) Pergunte ao Edital — histórico de perguntas e respostas por licitação/análise
create table if not exists public.edital_chat_mensagens (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text not null default '',
  analise_id text not null default '',
  numero_pregao text not null default '',
  pergunta text not null,
  resposta text not null,
  citacoes jsonb not null default '[]'::jsonb,
  nao_consta boolean not null default false,
  autor_id text not null default '',
  autor_nome text not null default '',
  criado_em timestamptz not null default now()
);

create index if not exists idx_edital_chat_empresa_lic
  on public.edital_chat_mensagens (empresa_id, licitacao_id, analise_id, criado_em asc);

alter table public.edital_chat_mensagens enable row level security;

drop policy if exists "Edital chat leitura empresa" on public.edital_chat_mensagens;
create policy "Edital chat leitura empresa"
  on public.edital_chat_mensagens for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Edital chat escrita empresa" on public.edital_chat_mensagens;
create policy "Edital chat escrita empresa"
  on public.edital_chat_mensagens for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- 3) Boletim Diário — configuração por usuário + registro idempotente por usuário/dia
create table if not exists public.boletim_diario_configs (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  usuario_id text not null,
  usuario_nome text not null default '',
  usuario_email text not null default '',
  nome_perfil text not null default 'Boletim Principal',
  ativo boolean not null default true,
  palavras_chave jsonb not null default '[]'::jsonb,
  uf text not null default 'TODOS',
  modalidade text not null default 'TODOS',
  uasg text not null default '',
  valor_min numeric(14,2) not null default 0,
  valor_max numeric(14,2) not null default 0,
  email_destino text not null default '',
  whatsapp_numero text not null default '',
  enviar_email boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_boletim_configs_empresa_user
  on public.boletim_diario_configs (empresa_id, usuario_id, ativo);

alter table public.boletim_diario_configs enable row level security;

drop policy if exists "Boletim config leitura empresa" on public.boletim_diario_configs;
create policy "Boletim config leitura empresa"
  on public.boletim_diario_configs for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Boletim config escrita usuario" on public.boletim_diario_configs;
create policy "Boletim config escrita usuario"
  on public.boletim_diario_configs for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (usuario_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (usuario_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  );

create table if not exists public.boletim_diario_envios (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  usuario_id text not null,
  data_ref date not null,
  canal text not null default 'in_app',
  provedor text not null default 'none',
  total_oportunidades integer not null default 0,
  status text not null default 'gerado',
  resumo_texto text not null default '',
  oportunidades jsonb not null default '[]'::jsonb,
  whatsapp_url text not null default '',
  enviado_em timestamptz not null default now()
);

create unique index if not exists uq_boletim_envios_empresa_user_dia
  on public.boletim_diario_envios (empresa_id, usuario_id, data_ref);

alter table public.boletim_diario_envios enable row level security;

drop policy if exists "Boletim envios leitura empresa" on public.boletim_diario_envios;
create policy "Boletim envios leitura empresa"
  on public.boletim_diario_envios for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Boletim envios escrita usuario" on public.boletim_diario_envios;
create policy "Boletim envios escrita usuario"
  on public.boletim_diario_envios for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (usuario_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (usuario_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  );

-- 4) Biblioteca de Teses Jurídicas para Peças (Impugnação, Recurso, Contrarrazões)
create table if not exists public.teses_juridicas (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  tema text not null,
  tipos_peca jsonb not null default '["impugnacao","recurso","contrarrazoes"]'::jsonb,
  resumo text not null default '',
  texto_base text not null,
  fundamento_legal text not null default '',
  fonte_tipo text not null default '',
  fonte_numero text not null default '',
  fonte_ano text not null default '',
  fonte_orgao text not null default '',
  fonte_link text not null default '',
  status text not null default 'rascunho'
    check (status in ('rascunho', 'revisada por advogado')),
  autor_id text not null default '',
  autor_nome text not null default '',
  revisado_por text not null default '',
  revisado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_teses_juridicas_empresa
  on public.teses_juridicas (empresa_id, status, tema);

alter table public.teses_juridicas enable row level security;

drop policy if exists "Teses leitura empresa" on public.teses_juridicas;
create policy "Teses leitura empresa"
  on public.teses_juridicas for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Teses escrita empresa" on public.teses_juridicas;
create policy "Teses escrita empresa"
  on public.teses_juridicas for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

-- 5) Sala de Disputa Assistida — registro auditável de lances por item
create table if not exists public.disputa_lances_historico (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text not null,
  item_id text not null,
  item_numero integer not null default 1,
  valor_lance numeric(14,2) not null,
  piso_minimo numeric(14,2) not null default 0,
  margem_liquida_perc numeric(8,2) not null default 0,
  abaixo_piso boolean not null default false,
  referencia_concorrente numeric(14,2) not null default 0,
  observacao text not null default '',
  registrado_por text not null default '',
  criado_em timestamptz not null default now()
);

create index if not exists idx_disputa_lances_empresa_lic
  on public.disputa_lances_historico (empresa_id, licitacao_id, criado_em desc);

alter table public.disputa_lances_historico enable row level security;

drop policy if exists "Disputa lances leitura empresa" on public.disputa_lances_historico;
create policy "Disputa lances leitura empresa"
  on public.disputa_lances_historico for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Disputa lances escrita admin financeiro" on public.disputa_lances_historico;
create policy "Disputa lances escrita admin financeiro"
  on public.disputa_lances_historico for all to authenticated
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

commit;
