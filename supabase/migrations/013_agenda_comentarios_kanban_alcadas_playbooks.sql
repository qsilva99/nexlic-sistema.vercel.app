-- ============================================================================
-- NEXLIC • MIGRATION 013: ETAPA 1 (AGENDA UNIFICADA + ICS TOKENS, COMENTÁRIOS
-- & @MENÇÕES, FUNIL KANBAN, ALÇADAS DE PROPOSTA E PLAYBOOKS POR EVENTO)
-- Idempotente (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / DROP POLICY IF EXISTS)
-- Multi-tenant (empresa_id) e RBAC estrito (admin / financeiro / tecnico).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) TOKENS REVOGÁVEIS PARA FEED .ICS DA AGENDA UNIFICADA
-- Armazena exclusivamente token_hash (SHA-256), nunca o token bruto.
-- ----------------------------------------------------------------------------
create table if not exists public.agenda_ics_tokens (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  user_id text not null,
  user_nome text not null default '',
  user_role text not null check (user_role in ('admin', 'financeiro', 'tecnico')),
  token_hash text not null unique,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_agenda_ics_tokens_empresa_user
  on public.agenda_ics_tokens (empresa_id, user_id, created_at desc);

alter table public.agenda_ics_tokens enable row level security;

drop policy if exists "Agenda ICS leitura proprio ou admin" on public.agenda_ics_tokens;
create policy "Agenda ICS leitura proprio ou admin"
  on public.agenda_ics_tokens for select to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (user_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  );

drop policy if exists "Agenda ICS escrita proprio ou admin" on public.agenda_ics_tokens;
create policy "Agenda ICS escrita proprio ou admin"
  on public.agenda_ics_tokens for all to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (user_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (user_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  );

-- ----------------------------------------------------------------------------
-- 2) COMENTÁRIOS E @MENÇÕES COMPARTILHADOS POR ENTIDADE
-- Suporta: licitacao, tarefa, documento, ata, proposta
-- ----------------------------------------------------------------------------
create table if not exists public.comentarios (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  entidade_tipo text not null check (
    entidade_tipo in ('licitacao', 'tarefa', 'documento', 'ata', 'proposta')
  ),
  entidade_id text not null,
  entidade_label text not null default '',
  autor_id text not null,
  autor_nome text not null default '',
  autor_perfil text not null check (autor_perfil in ('admin', 'financeiro', 'tecnico')),
  texto text not null,
  mencionados jsonb not null default '[]'::jsonb,
  lido_por jsonb not null default '[]'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_comentarios_empresa_entidade
  on public.comentarios (empresa_id, entidade_tipo, entidade_id, criado_em desc);

alter table public.comentarios enable row level security;

drop policy if exists "Comentarios leitura empresa" on public.comentarios;
create policy "Comentarios leitura empresa"
  on public.comentarios for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Comentarios insercao empresa" on public.comentarios;
create policy "Comentarios insercao empresa"
  on public.comentarios for insert to authenticated
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Comentarios atualizacao leitura empresa" on public.comentarios;
create policy "Comentarios atualizacao leitura empresa"
  on public.comentarios for update to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Comentarios exclusao autor ou admin" on public.comentarios;
create policy "Comentarios exclusao autor ou admin"
  on public.comentarios for delete to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (autor_id = auth.uid()::text or public.nexlic_current_role() = 'admin')
  );

-- ----------------------------------------------------------------------------
-- 3) COLUNAS DO FUNIL KANBAN NA TABELA DE LICITAÇÕES
-- ----------------------------------------------------------------------------
alter table if exists public.licitacoes
  add column if not exists kanban_stage text,
  add column if not exists motivo_perda text,
  add column if not exists kanban_atualizado_em timestamptz;

-- ----------------------------------------------------------------------------
-- 4) ALÇADAS DE APROVAÇÃO DE PROPOSTA (REGRAS CONFIGURADAS PELO ADMIN + SOLICITAÇÕES)
-- ----------------------------------------------------------------------------
create table if not exists public.alcadas_proposta_regras (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  nome text not null default 'Alçada Padrão de Proposta',
  margem_liquida_minima_perc numeric not null default 8,
  valor_total_maximo numeric not null default 250000,
  desconto_maximo_perc numeric not null default 25,
  perfil_aprovador text not null default 'admin' check (perfil_aprovador in ('admin', 'financeiro')),
  ativa boolean not null default true,
  atualizado_por text not null default '',
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_alcadas_regras_empresa
  on public.alcadas_proposta_regras (empresa_id, ativa);

alter table public.alcadas_proposta_regras enable row level security;

drop policy if exists "Alcadas regras leitura empresa" on public.alcadas_proposta_regras;
create policy "Alcadas regras leitura empresa"
  on public.alcadas_proposta_regras for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Alcadas regras escrita apenas admin" on public.alcadas_proposta_regras;
create policy "Alcadas regras escrita apenas admin"
  on public.alcadas_proposta_regras for all to authenticated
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

create table if not exists public.aprovacoes_proposta (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  proposta_id text not null,
  licitacao_id text not null,
  numero_pregao text not null default '',
  orgao text not null default '',
  regra_id text not null default '',
  regra_nome text not null default '',
  motivos_violacao jsonb not null default '[]'::jsonb,
  valor_total numeric not null default 0,
  margem_liquida_perc numeric not null default 0,
  desconto_sobre_edital_perc numeric not null default 0,
  perfil_aprovador text not null default 'admin' check (perfil_aprovador in ('admin', 'financeiro')),
  status text not null default 'pendente' check (status in ('pendente', 'aprovado', 'rejeitado')),
  solicitado_por_id text not null default '',
  solicitado_por_nome text not null default '',
  decidido_por_id text,
  decidido_por_nome text,
  justificativa text not null default '',
  criado_em timestamptz not null default now(),
  decidido_em timestamptz
);

create index if not exists idx_aprovacoes_proposta_empresa_lic
  on public.aprovacoes_proposta (empresa_id, licitacao_id, criado_em desc);

alter table public.aprovacoes_proposta enable row level security;

drop policy if exists "Aprovacoes proposta leitura empresa" on public.aprovacoes_proposta;
create policy "Aprovacoes proposta leitura empresa"
  on public.aprovacoes_proposta for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Aprovacoes proposta solicitacao empresa" on public.aprovacoes_proposta;
create policy "Aprovacoes proposta solicitacao empresa"
  on public.aprovacoes_proposta for insert to authenticated
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Aprovacoes proposta decisao alcada" on public.aprovacoes_proposta;
create policy "Aprovacoes proposta decisao alcada"
  on public.aprovacoes_proposta for update to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() = 'admin'
      or (
        public.nexlic_current_role() = 'financeiro'
        and perfil_aprovador = 'financeiro'
      )
    )
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() = 'admin'
      or (
        public.nexlic_current_role() = 'financeiro'
        and perfil_aprovador = 'financeiro'
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 5) PLAYBOOKS AUTOMÁTICOS POR EVENTO (MODELOS & EXECUÇÕES IDEMPOTENTES)
-- ----------------------------------------------------------------------------
create table if not exists public.playbook_modelos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  gatilho text not null check (
    gatilho in (
      'licitacao_ganha',
      'ata_assinada',
      'empenho_recebido',
      'entrega_atrasada',
      'penalidade_recebida'
    )
  ),
  nome text not null,
  descricao text not null default '',
  ativo boolean not null default true,
  itens jsonb not null default '[]'::jsonb,
  atualizado_por text not null default '',
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_playbook_modelos_empresa_gatilho
  on public.playbook_modelos (empresa_id, gatilho);

alter table public.playbook_modelos enable row level security;

drop policy if exists "Playbooks leitura empresa" on public.playbook_modelos;
create policy "Playbooks leitura empresa"
  on public.playbook_modelos for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Playbooks escrita apenas admin" on public.playbook_modelos;
create policy "Playbooks escrita apenas admin"
  on public.playbook_modelos for all to authenticated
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

create table if not exists public.playbook_execucoes (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  gatilho text not null check (
    gatilho in (
      'licitacao_ganha',
      'ata_assinada',
      'empenho_recebido',
      'entrega_atrasada',
      'penalidade_recebida'
    )
  ),
  chave_idempotencia text not null,
  entidade_id text not null default '',
  playbook_id text not null default '',
  tarefas_geradas integer not null default 0,
  executado_por text not null default '',
  criado_em timestamptz not null default now(),
  constraint uq_playbook_execucoes_empresa_chave unique (empresa_id, chave_idempotencia)
);

create index if not exists idx_playbook_execucoes_empresa
  on public.playbook_execucoes (empresa_id, criado_em desc);

alter table public.playbook_execucoes enable row level security;

drop policy if exists "Playbook execucoes leitura empresa" on public.playbook_execucoes;
create policy "Playbook execucoes leitura empresa"
  on public.playbook_execucoes for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Playbook execucoes insercao empresa" on public.playbook_execucoes;
create policy "Playbook execucoes insercao empresa"
  on public.playbook_execucoes for insert to authenticated
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

notify pgrst, 'reload schema';

commit;
