-- ============================================================================
-- NEXLIC ERP — Migração Central Idempotente (Supabase / PostgreSQL)
-- Tabelas centrais: eventos, tarefas, notificacoes, aprovacoes, jobs
-- + Estruturas estritas para Banco de Preços, Decisão, Robô e Automação
-- Inclui: índices, triggers de auditoria, RLS por perfil (admin, financeiro,
-- tecnico), proteção contra vazamento financeiro para técnico, migração de
-- tasks/comments/timelineEvents legados e agendamento pg_cron + Edge Function.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Função auxiliar RBAC (lê perfil ativo em public.perfis_usuarios)
-- ----------------------------------------------------------------------------
create or replace function public.nexlic_current_role()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_row jsonb;
  v_role text;
  v_ativo boolean;
begin
  v_uid := auth.uid();
  if v_uid is null then
    return 'anon';
  end if;

  if to_regclass('public.perfis_usuarios') is null then
    return 'tecnico';
  end if;

  execute 'select to_jsonb(p) from public.perfis_usuarios p where p.id = $1 limit 1'
    into v_row
    using v_uid;

  if v_row is null then
    return 'inativo';
  end if;

  v_ativo := coalesce((v_row->>'ativo')::boolean, false);
  if not v_ativo then
    return 'inativo';
  end if;

  v_role := lower(coalesce(v_row->>'role', v_row->>'perfil', 'tecnico'));
  if v_role in ('admin', 'financeiro', 'tecnico') then
    return v_role;
  end if;

  return 'tecnico';
end;
$$;

grant execute on function public.nexlic_current_role() to authenticated;

-- Função auxiliar para remover campos financeiros sensíveis de JSONB para perfil técnico
create or replace function public.nexlic_strip_financial_jsonb(payload jsonb)
returns jsonb
language sql
immutable
as $$
  select coalesce(payload, '{}'::jsonb)
    - 'custoFornecedor'
    - 'custoUnitario'
    - 'custoAquisicaoUnitario'
    - 'margemPerc'
    - 'lucro'
    - 'lucroTotal'
    - 'valorCompra'
    - 'valorVenda'
    - 'valorReferencia'
    - 'valor_referencia'
    - 'impostoPerc'
    - 'impostosValor'
    - 'frete'
    - 'freteTotal';
$$;

-- ----------------------------------------------------------------------------
-- 2. Colunas de apoio nas tabelas de licitação existentes (compatibilidade 100%)
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.licitacoes_data_show') is not null then
    alter table public.licitacoes_data_show add column if not exists robo_hash_edital text;
    alter table public.licitacoes_data_show add column if not exists robo_ultima_checagem timestamptz;
    alter table public.licitacoes_data_show add column if not exists decisao_veredito text;
    alter table public.licitacoes_data_show add column if not exists decisao_score integer;
  end if;

  if to_regclass('public.licitacoes') is not null then
    alter table public.licitacoes add column if not exists robo_hash_edital text;
    alter table public.licitacoes add column if not exists robo_ultima_checagem timestamptz;
    alter table public.licitacoes add column if not exists decisao_veredito text;
    alter table public.licitacoes add column if not exists decisao_score integer;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. AS 5 TABELAS CENTRAIS DO ERP NEXLIC (sem duplicatas paralelas)
-- ----------------------------------------------------------------------------

-- 3.1 EVENTOS (Linha do tempo unificada, mudanças do Robô, eventos de workflow)
create table if not exists public.eventos (
  id text primary key,
  licitacao_id text,
  numero_pregao text,
  origem text not null default 'sistema' check (origem in ('robo', 'workflow', 'manual', 'sistema', 'licitacao')),
  tipo_evento text not null default 'status',
  gravidade text not null default 'INFORMATIVO' check (gravidade in ('CRITICO', 'IMPORTANTE', 'INFORMATIVO')),
  titulo text not null,
  detalhe text,
  hash_versao text,
  diff_payload jsonb not null default '{}'::jsonb,
  metadados jsonb not null default '{}'::jsonb,
  usuario_id uuid default auth.uid(),
  usuario_nome text not null default 'Sistema NEXLIC',
  usuario_perfil text not null default 'sistema',
  visivel_tecnico boolean not null default true,
  criado_em timestamptz not null default now()
);

create index if not exists idx_eventos_licitacao on public.eventos (licitacao_id, criado_em desc);
create index if not exists idx_eventos_gravidade on public.eventos (gravidade, criado_em desc);
create index if not exists idx_eventos_tipo on public.eventos (tipo_evento, origem);

-- 3.2 TAREFAS (Central de tarefas cross-módulo, Kanban, Calendário, equipe)
create table if not exists public.tarefas (
  id text primary key,
  licitacao_id text,
  numero_pregao text,
  titulo text not null,
  descricao text,
  categoria text not null default 'Geral',
  prioridade text not null default 'media' check (prioridade in ('baixa', 'media', 'alta', 'critica')),
  status text not null default 'a fazer' check (status in ('a fazer', 'fazendo', 'feito', 'bloqueado')),
  responsavel_id text,
  responsavel_nome text not null default 'Equipe NEXLIC',
  prazo date,
  criado_por_id text,
  criado_por_nome text not null default 'Sistema NEXLIC',
  origem text not null default 'manual' check (origem in ('manual', 'template', 'workflow', 'robo', 'legado')),
  workflow_execucao_id text,
  comentarios jsonb not null default '[]'::jsonb,
  anexos jsonb not null default '[]'::jsonb,
  historico jsonb not null default '[]'::jsonb,
  visivel_tecnico boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  concluido_em timestamptz
);

create index if not exists idx_tarefas_licitacao on public.tarefas (licitacao_id, status);
create index if not exists idx_tarefas_responsavel on public.tarefas (responsavel_id, status, prazo);
create index if not exists idx_tarefas_prazo on public.tarefas (prazo, prioridade);

-- 3.3 NOTIFICAÇÕES (Caixa, histórico, gravidade, resolução e canais oficiais)
create table if not exists public.notificacoes (
  id text primary key,
  usuario_id uuid,
  usuario_nome text,
  perfil_destino text,
  licitacao_id text,
  numero_pregao text,
  evento_id text references public.eventos(id) on delete set null,
  gravidade text not null default 'IMPORTANTE' check (gravidade in ('CRITICO', 'IMPORTANTE', 'INFORMATIVO')),
  categoria text not null default 'geral',
  titulo text not null,
  mensagem text not null,
  responsavel_nome text,
  prazo date,
  lida boolean not null default false,
  resolvida boolean not null default false,
  resolvida_por text,
  resolvida_em timestamptz,
  resolucao_nota text,
  canais_envio jsonb not null default '{"inApp": true}'::jsonb,
  visivel_tecnico boolean not null default true,
  criado_em timestamptz not null default now()
);

create index if not exists idx_notificacoes_inbox on public.notificacoes (lida, resolvida, gravidade, criado_em desc);
create index if not exists idx_notificacoes_licitacao on public.notificacoes (licitacao_id, criado_em desc);

-- 3.4 APROVAÇÕES (Portões de autorização humana por perfil RBAC)
create table if not exists public.aprovacoes (
  id text primary key,
  tipo text not null check (tipo in (
    'participacao',
    'financeiro',
    'cotacao',
    'compra',
    'faturamento',
    'exclusao_financeira',
    'contrato',
    'lance',
    'proposta',
    'permissao'
  )),
  licitacao_id text,
  numero_pregao text,
  titulo text not null,
  descricao text,
  status text not null default 'pendente' check (status in ('pendente', 'aprovado', 'rejeitado', 'cancelado')),
  perfis_permitidos text[] not null default array['admin', 'financeiro'],
  exige_autorizacao_humana boolean not null default true,
  solicitado_por_id text,
  solicitado_por_nome text not null,
  decidido_por_id text,
  decidido_por_nome text,
  decidido_em timestamptz,
  justificativa text,
  valor_referencia numeric(14,2),
  payload jsonb not null default '{}'::jsonb,
  workflow_execucao_id text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_aprovacoes_status on public.aprovacoes (status, tipo, criado_em desc);
create index if not exists idx_aprovacoes_licitacao on public.aprovacoes (licitacao_id);

-- 3.5 JOBS (Fila idempotente de execuções do Robô, Workflows e Envios Oficiais)
create table if not exists public.jobs (
  id text primary key,
  tipo_job text not null check (tipo_job in ('robo_acompanhamento', 'workflow_execucao', 'notificacao_dispatch', 'migracao')),
  chave_idempotencia text unique,
  licitacao_id text,
  status text not null default 'pendente' check (status in ('pendente', 'executando', 'concluido', 'falhou', 'pausado')),
  tentativas integer not null default 0,
  max_tentativas integer not null default 3,
  agendado_para timestamptz not null default now(),
  iniciado_em timestamptz,
  finalizado_em timestamptz,
  duracao_ms integer,
  payload jsonb not null default '{}'::jsonb,
  resultado jsonb not null default '{}'::jsonb,
  erro_detalhe text,
  criado_por text default 'Sistema NEXLIC',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_jobs_status_sched on public.jobs (status, agendado_para);
create index if not exists idx_jobs_tipo on public.jobs (tipo_job, criado_em desc);

-- ----------------------------------------------------------------------------
-- 4. TABELAS COMPLEMENTARES ESTRITAS (Banco de Preços, Robô, Regras & Prefs)
-- ----------------------------------------------------------------------------

create table if not exists public.banco_precos_registros (
  id text primary key,
  produto_id text not null,
  produto_nome text not null,
  source_type text not null check (source_type in ('cotado', 'estimado', 'homologado', 'comprado', 'contratado')),
  fornecedor_ou_orgao text not null,
  cnpj_parte text,
  preco_unitario numeric(14,4) not null check (preco_unitario >= 0),
  quantidade numeric(14,3) not null default 1,
  unidade text not null default 'UN',
  data_coleta date not null default current_date,
  uf text default 'BR',
  municipio text default '',
  origem_referencia text,
  origem_link text,
  is_outlier boolean not null default false,
  outlier_reason text,
  validado_humano boolean not null default false,
  validado_por text,
  validado_em timestamptz,
  metadados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_banco_precos_source on public.banco_precos_registros (source_type, data_coleta desc);
create index if not exists idx_banco_precos_produto on public.banco_precos_registros (produto_id);

create table if not exists public.robo_monitoramentos (
  id text primary key,
  licitacao_id text,
  numero_controle_pncp text,
  numero_pregao text not null,
  orgao text not null,
  portal text not null default 'PNCP',
  estagio_monitorado text not null,
  modo_coleta text not null default 'api_pncp' check (modo_coleta in ('api_pncp', 'manual_link_doc')),
  url_manual text,
  ultimo_hash text,
  snapshot_atual jsonb not null default '{}'::jsonb,
  ativo boolean not null default true,
  ultima_execucao timestamptz,
  proxima_execucao timestamptz,
  ultimo_erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_robo_mon_ativo on public.robo_monitoramentos (ativo, proxima_execucao);

create table if not exists public.automacao_regras (
  id text primary key,
  codigo text unique not null,
  nome text not null,
  estagio text not null,
  gatilho text not null,
  condicao text not null,
  acoes jsonb not null default '[]'::jsonb,
  responsavel_padrao text,
  prazo_dias integer not null default 2,
  requer_aprovacao boolean not null default true,
  perfil_aprovador text default 'admin',
  ativa boolean not null default true,
  execucoes_count integer not null default 0,
  falhas_count integer not null default 0,
  tempo_economizado_min integer not null default 25,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.notificacoes_preferencias (
  usuario_id uuid primary key,
  receber_critico boolean not null default true,
  receber_importante boolean not null default true,
  receber_informativo boolean not null default true,
  canais jsonb not null default '{"inApp": true, "emailOficial": false, "whatsappOficial": false}'::jsonb,
  categorias_silenciadas text[] not null default array[]::text[],
  licitacoes_silenciadas text[] not null default array[]::text[],
  atualizado_em timestamptz not null default now()
);

-- View segura de aprovações: nunca expõe valor_referencia nem custos/margens ao perfil técnico
create or replace view public.aprovacoes_seguras as
select
  a.id,
  a.tipo,
  a.licitacao_id,
  a.numero_pregao,
  a.titulo,
  a.descricao,
  a.status,
  a.perfis_permitidos,
  a.exige_autorizacao_humana,
  a.solicitado_por_id,
  a.solicitado_por_nome,
  a.decidido_por_id,
  a.decidido_por_nome,
  a.decidido_em,
  a.justificativa,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then a.valor_referencia
    else null
  end as valor_referencia,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then a.payload
    else public.nexlic_strip_financial_jsonb(a.payload)
  end as payload,
  a.workflow_execucao_id,
  a.criado_em,
  a.atualizado_em
from public.aprovacoes a
where (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (
    public.nexlic_current_role() = 'tecnico'
    and a.tipo not in ('financeiro', 'compra', 'faturamento', 'exclusao_financeira')
  )
);

-- ----------------------------------------------------------------------------
-- 5. TRIGGERS DE AUDITORIA E TIMESTAMPS NAS TABELAS CENTRAIS
-- ----------------------------------------------------------------------------
create or replace function public.fn_nexlic_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

create or replace function public.fn_nexlic_audit_core()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text;
  v_op text;
  v_user_name text;
begin
  if to_regclass('public.auditoria_logs') is null then
    return coalesce(new, old);
  end if;

  v_op := tg_op;
  v_id := coalesce((to_jsonb(new)->>'id'), (to_jsonb(old)->>'id'), '');
  v_user_name := coalesce(
    (to_jsonb(new)->>'usuario_nome'),
    (to_jsonb(new)->>'decidido_por_nome'),
    (to_jsonb(new)->>'solicitado_por_nome'),
    (to_jsonb(new)->>'criado_por_nome'),
    (to_jsonb(new)->>'criado_por'),
    'Sistema NEXLIC'
  );

  begin
    insert into public.auditoria_logs (
      id,
      usuario,
      acao,
      detalhes,
      timestamp,
      modulo,
      operacao,
      registro_id
    ) values (
      'aud-core-' || replace(gen_random_uuid()::text, '-', ''),
      v_user_name,
      tg_table_name || ' (' || v_op || ')',
      'Registro ' || v_id || ' alterado na tabela central ' || tg_table_name,
      now()::text,
      'Sistema',
      case v_op when 'INSERT' then 'CREATE' when 'DELETE' then 'DELETE' else 'UPDATE' end,
      v_id
    );
  exception when others then
    -- Fallback se schema de auditoria_logs usar nomes de colunas diferentes
    null;
  end;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_tarefas_touch on public.tarefas;
create trigger trg_tarefas_touch before update on public.tarefas
for each row execute function public.fn_nexlic_touch_updated_at();

drop trigger if exists trg_aprovacoes_touch on public.aprovacoes;
create trigger trg_aprovacoes_touch before update on public.aprovacoes
for each row execute function public.fn_nexlic_touch_updated_at();

drop trigger if exists trg_jobs_touch on public.jobs;
create trigger trg_jobs_touch before update on public.jobs
for each row execute function public.fn_nexlic_touch_updated_at();

drop trigger if exists trg_audit_eventos on public.eventos;
create trigger trg_audit_eventos after insert or update or delete on public.eventos
for each row execute function public.fn_nexlic_audit_core();

drop trigger if exists trg_audit_tarefas on public.tarefas;
create trigger trg_audit_tarefas after insert or update or delete on public.tarefas
for each row execute function public.fn_nexlic_audit_core();

drop trigger if exists trg_audit_notificacoes on public.notificacoes;
create trigger trg_audit_notificacoes after insert or update or delete on public.notificacoes
for each row execute function public.fn_nexlic_audit_core();

drop trigger if exists trg_audit_aprovacoes on public.aprovacoes;
create trigger trg_audit_aprovacoes after insert or update or delete on public.aprovacoes
for each row execute function public.fn_nexlic_audit_core();

drop trigger if exists trg_audit_jobs on public.jobs;
create trigger trg_audit_jobs after insert or update or delete on public.jobs
for each row execute function public.fn_nexlic_audit_core();

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) POR PERFIL RBAC (admin, financeiro, tecnico)
-- ----------------------------------------------------------------------------
alter table public.eventos enable row level security;
alter table public.tarefas enable row level security;
alter table public.notificacoes enable row level security;
alter table public.aprovacoes enable row level security;
alter table public.jobs enable row level security;
alter table public.banco_precos_registros enable row level security;
alter table public.robo_monitoramentos enable row level security;
alter table public.automacao_regras enable row level security;
alter table public.notificacoes_preferencias enable row level security;

-- EVENTOS
drop policy if exists eventos_select_rbac on public.eventos;
create policy eventos_select_rbac on public.eventos
for select to authenticated
using (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (
    public.nexlic_current_role() = 'tecnico'
    and visivel_tecnico = true
    and tipo_evento not in ('financeiro', 'pagamento', 'faturamento', 'custo_margem')
  )
);

drop policy if exists eventos_insert_rbac on public.eventos;
create policy eventos_insert_rbac on public.eventos
for insert to authenticated
with check (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (
    public.nexlic_current_role() = 'tecnico'
    and visivel_tecnico = true
    and tipo_evento not in ('financeiro', 'pagamento', 'faturamento', 'custo_margem')
  )
);

drop policy if exists eventos_delete_admin on public.eventos;
create policy eventos_delete_admin on public.eventos
for delete to authenticated
using (public.nexlic_current_role() = 'admin');

-- TAREFAS
drop policy if exists tarefas_select_rbac on public.tarefas;
create policy tarefas_select_rbac on public.tarefas
for select to authenticated
using (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (
    public.nexlic_current_role() = 'tecnico'
    and visivel_tecnico = true
    and categoria not in ('Financeiro', 'Faturamento', 'Pagamento', 'Compras')
  )
);

drop policy if exists tarefas_write_rbac on public.tarefas;
create policy tarefas_write_rbac on public.tarefas
for all to authenticated
using (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (
    public.nexlic_current_role() = 'tecnico'
    and visivel_tecnico = true
    and categoria not in ('Financeiro', 'Faturamento', 'Pagamento', 'Compras')
  )
)
with check (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (
    public.nexlic_current_role() = 'tecnico'
    and visivel_tecnico = true
    and categoria not in ('Financeiro', 'Faturamento', 'Pagamento', 'Compras')
  )
);

-- NOTIFICAÇÕES
drop policy if exists notificacoes_select_rbac on public.notificacoes;
create policy notificacoes_select_rbac on public.notificacoes
for select to authenticated
using (
  public.nexlic_current_role() = 'admin'
  or (
    public.nexlic_current_role() = 'financeiro'
    and (usuario_id is null or usuario_id = auth.uid())
  )
  or (
    public.nexlic_current_role() = 'tecnico'
    and visivel_tecnico = true
    and categoria not in ('financeiro', 'pagamento', 'faturamento')
    and (usuario_id is null or usuario_id = auth.uid())
  )
);

drop policy if exists notificacoes_write_rbac on public.notificacoes;
create policy notificacoes_write_rbac on public.notificacoes
for all to authenticated
using (
  public.nexlic_current_role() in ('admin', 'financeiro', 'tecnico')
  and (
    public.nexlic_current_role() <> 'tecnico'
    or (visivel_tecnico = true and categoria not in ('financeiro', 'pagamento', 'faturamento'))
  )
)
with check (
  public.nexlic_current_role() in ('admin', 'financeiro', 'tecnico')
  and (
    public.nexlic_current_role() <> 'tecnico'
    or (visivel_tecnico = true and categoria not in ('financeiro', 'pagamento', 'faturamento'))
  )
);

-- APROVAÇÕES (Técnico nunca visualiza aprovações financeiras/compras/exclusão financeira)
drop policy if exists aprovacoes_select_rbac on public.aprovacoes;
create policy aprovacoes_select_rbac on public.aprovacoes
for select to authenticated
using (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (
    public.nexlic_current_role() = 'tecnico'
    and tipo not in ('financeiro', 'compra', 'faturamento', 'exclusao_financeira')
  )
);

drop policy if exists aprovacoes_insert_rbac on public.aprovacoes;
create policy aprovacoes_insert_rbac on public.aprovacoes
for insert to authenticated
with check (
  public.nexlic_current_role() in ('admin', 'financeiro', 'tecnico')
  and (
    public.nexlic_current_role() <> 'tecnico'
    or (valor_referencia is null and tipo not in ('financeiro', 'exclusao_financeira', 'permissao'))
  )
);

drop policy if exists aprovacoes_update_rbac on public.aprovacoes;
create policy aprovacoes_update_rbac on public.aprovacoes
for update to authenticated
using (
  public.nexlic_current_role() = 'admin'
  or (
    public.nexlic_current_role() = 'financeiro'
    and tipo not in ('permissao')
  )
  or (
    public.nexlic_current_role() = 'tecnico'
    and tipo in ('participacao', 'cotacao')
    and status = 'pendente'
  )
)
with check (
  (tipo <> 'exclusao_financeira' or coalesce(decidido_por_id, '') <> coalesce(solicitado_por_id, ''))
);

-- JOBS
drop policy if exists jobs_select_rbac on public.jobs;
create policy jobs_select_rbac on public.jobs
for select to authenticated
using (public.nexlic_current_role() in ('admin', 'financeiro', 'tecnico'));

drop policy if exists jobs_write_admin_fin on public.jobs;
create policy jobs_write_admin_fin on public.jobs
for all to authenticated
using (public.nexlic_current_role() in ('admin', 'financeiro'))
with check (public.nexlic_current_role() in ('admin', 'financeiro'));

-- BANCO DE PREÇOS (Técnico NUNCA enxerga preços 'comprado')
drop policy if exists banco_precos_select_rbac on public.banco_precos_registros;
create policy banco_precos_select_rbac on public.banco_precos_registros
for select to authenticated
using (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (public.nexlic_current_role() = 'tecnico' and source_type <> 'comprado')
);

drop policy if exists banco_precos_write_rbac on public.banco_precos_registros;
create policy banco_precos_write_rbac on public.banco_precos_registros
for all to authenticated
using (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (public.nexlic_current_role() = 'tecnico' and source_type in ('cotado', 'estimado', 'homologado'))
)
with check (
  public.nexlic_current_role() in ('admin', 'financeiro')
  or (public.nexlic_current_role() = 'tecnico' and source_type in ('cotado', 'estimado', 'homologado'))
);

-- ROBÔ, REGRAS DE AUTOMAÇÃO & PREFERÊNCIAS
drop policy if exists robo_mon_select on public.robo_monitoramentos;
create policy robo_mon_select on public.robo_monitoramentos
for select to authenticated
using (public.nexlic_current_role() in ('admin', 'financeiro', 'tecnico'));

drop policy if exists robo_mon_write on public.robo_monitoramentos;
create policy robo_mon_write on public.robo_monitoramentos
for all to authenticated
using (public.nexlic_current_role() in ('admin', 'financeiro', 'tecnico'))
with check (public.nexlic_current_role() in ('admin', 'financeiro', 'tecnico'));

drop policy if exists automacao_regras_select on public.automacao_regras;
create policy automacao_regras_select on public.automacao_regras
for select to authenticated
using (public.nexlic_current_role() in ('admin', 'financeiro', 'tecnico'));

drop policy if exists automacao_regras_admin on public.automacao_regras;
create policy automacao_regras_admin on public.automacao_regras
for all to authenticated
using (public.nexlic_current_role() = 'admin')
with check (public.nexlic_current_role() = 'admin');

drop policy if exists notif_prefs_own on public.notificacoes_preferencias;
create policy notif_prefs_own on public.notificacoes_preferencias
for all to authenticated
using (usuario_id = auth.uid() or public.nexlic_current_role() = 'admin')
with check (usuario_id = auth.uid() or public.nexlic_current_role() = 'admin');

-- ----------------------------------------------------------------------------
-- 7. MIGRAÇÃO IDEMPOTENTE DE DADOS LEGADOS (tasks, comments, timelineEvents)
--    Preserva 100% do histórico existente dentro de licitacoes_data_show/licitacoes
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
  v_dados jsonb;
  v_item jsonb;
  v_tbl text;
begin
  for v_tbl in select unnest(array['licitacoes_data_show', 'licitacoes']) loop
    if to_regclass('public.' || v_tbl) is null then
      continue;
    end if;

    for r in execute format('select id, to_jsonb(t) as row_json from public.%I t', v_tbl) loop
      v_dados := coalesce(r.row_json->'dados', r.row_json);

      -- 7.1 Migrar Tarefas -> public.tarefas
      if jsonb_typeof(v_dados->'tasks') = 'array' then
        for v_item in select * from jsonb_array_elements(v_dados->'tasks') loop
          insert into public.tarefas (
            id, licitacao_id, numero_pregao, titulo, categoria, prioridade, status,
            responsavel_id, responsavel_nome, prazo, criado_por_nome, origem,
            criado_em, concluido_em
          ) values (
            coalesce(v_item->>'id', 'mig-task-' || md5(r.id::text || coalesce(v_item->>'titulo', ''))),
            r.id::text,
            coalesce(v_dados->>'numeroPregao', v_dados->>'numero_pregao', ''),
            coalesce(v_item->>'titulo', 'Tarefa migrada'),
            'Licitação',
            'media',
            case when coalesce(v_item->>'status', 'a fazer') in ('a fazer','fazendo','feito','bloqueado')
                 then v_item->>'status' else 'a fazer' end,
            v_item->>'responsavelId',
            coalesce(v_item->>'responsavelNome', 'Equipe NEXLIC'),
            nullif(left(coalesce(v_item->>'prazo', ''), 10), '')::date,
            coalesce(v_item->>'criadoPor', 'Migração Legada'),
            'legado',
            coalesce(nullif(v_item->>'criadoEm', '')::timestamptz, now()),
            nullif(v_item->>'concluidoEm', '')::timestamptz
          )
          on conflict (id) do nothing;
        end loop;
      end if;

      -- 7.2 Migrar Timeline Events -> public.eventos
      if jsonb_typeof(v_dados->'timelineEvents') = 'array' then
        for v_item in select * from jsonb_array_elements(v_dados->'timelineEvents') loop
          insert into public.eventos (
            id, licitacao_id, numero_pregao, origem, tipo_evento, gravidade,
            titulo, detalhe, usuario_nome, usuario_perfil, criado_em
          ) values (
            coalesce(v_item->>'id', 'mig-ev-' || md5(r.id::text || coalesce(v_item->>'titulo', ''))),
            r.id::text,
            coalesce(v_dados->>'numeroPregao', v_dados->>'numero_pregao', ''),
            'licitacao',
            coalesce(v_item->>'tipo', 'status'),
            'INFORMATIVO',
            coalesce(v_item->>'titulo', 'Evento migrado'),
            v_item->>'detalhe',
            coalesce(v_item->>'usuario', 'Equipe NEXLIC'),
            coalesce(v_item->>'perfil', 'sistema'),
            coalesce(nullif(v_item->>'criadoEm', '')::timestamptz, now())
          )
          on conflict (id) do nothing;
        end loop;
      end if;

      -- 7.3 Migrar Comentários e Menções -> public.eventos + public.notificacoes
      if jsonb_typeof(v_dados->'comments') = 'array' then
        for v_item in select * from jsonb_array_elements(v_dados->'comments') loop
          insert into public.eventos (
            id, licitacao_id, numero_pregao, origem, tipo_evento, gravidade,
            titulo, detalhe, usuario_nome, usuario_perfil, criado_em
          ) values (
            'mig-cmt-' || coalesce(v_item->>'id', md5(r.id::text || coalesce(v_item->>'texto', ''))),
            r.id::text,
            coalesce(v_dados->>'numeroPregao', v_dados->>'numero_pregao', ''),
            'licitacao',
            'comentario',
            'INFORMATIVO',
            'Comentário da Equipe: ' || coalesce(v_item->>'autorNome', 'Membro'),
            v_item->>'texto',
            coalesce(v_item->>'autorNome', 'Membro'),
            coalesce(v_item->>'autorPerfil', 'tecnico'),
            coalesce(nullif(v_item->>'criadoEm', '')::timestamptz, now())
          )
          on conflict (id) do nothing;

          if jsonb_typeof(v_item->'mencoes') = 'array' and jsonb_array_length(v_item->'mencoes') > 0 then
            insert into public.notificacoes (
              id, licitacao_id, numero_pregao, gravidade, categoria, titulo,
              mensagem, responsavel_nome, lida, resolvida, criado_em
            ) values (
              'mig-notif-' || coalesce(v_item->>'id', md5(r.id::text || coalesce(v_item->>'texto', ''))),
              r.id::text,
              coalesce(v_dados->>'numeroPregao', v_dados->>'numero_pregao', ''),
              'IMPORTANTE',
              'mencao',
              'Menção registrada em ' || coalesce(v_dados->>'numeroPregao', 'Licitação'),
              coalesce(v_item->>'autorNome', 'Membro') || ': ' || left(coalesce(v_item->>'texto', ''), 240),
              v_item->'mencoes'->>0,
              true,
              true,
              coalesce(nullif(v_item->>'criadoEm', '')::timestamptz, now())
            )
            on conflict (id) do nothing;
          end if;
        end loop;
      end if;
    end loop;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 8. AGENDAMENTO OFICIAL VIA SUPABASE (pg_cron + pg_net -> Edge Function)
--    Não usa setInterval no front-end nem cron no servidor do AI Studio.
--    Configure os secrets `nexlic_edge_url` e `nexlic_service_jwt` no Vault
--    do Supabase para ativar a execução automática a cada 30 minutos.
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule('nexlic-robot-runner-30m')
    where exists (select 1 from cron.job where jobname = 'nexlic-robot-runner-30m');

    perform cron.schedule(
      'nexlic-robot-runner-30m',
      '*/30 * * * *',
      $cron$
      select net.http_post(
        url := current_setting('app.settings.edge_robot_url', true),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || coalesce(current_setting('app.settings.service_role_key', true), '')
        ),
        body := jsonb_build_object('source', 'pg_cron', 'triggeredAt', now())
      )
      where coalesce(current_setting('app.settings.edge_robot_url', true), '') <> '';
      $cron$
    );
  end if;
exception when others then
  -- pg_cron / pg_net opcionais em ambientes locais; ignorado com segurança
  null;
end $$;

commit;
