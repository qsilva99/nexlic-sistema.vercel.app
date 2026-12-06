-- ============================================================================
-- NEXLIC • MIGRATION 004: ETAPA 3 — CORRECOES E FECHAMENTO
-- 1. Agendamento oficial do Robô ('nexlic-robot-runner-30m') lendo Vault
--    (`nexlic_edge_url`, `nexlic_cron_secret`) com cabeçalho `x-nexlic-cron-secret`
--    e registro explícito de evento caso os segredos não existam.
-- 2. Banco de Preços normalizado no Supabase (`produtos`, `precos_observados`,
--    `precos_alteracoes` imutável) com unicidade anti-duplicidade e RLS RBAC.
-- 3. Função `public.nexlic_system_status()` (Admin-only) para "Verificação do Sistema".
-- Totalmente idempotente — NÃO altera migrações anteriores.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. EVENTO DE AGENDAMENTO PENDENTE + AGENDAMENTO VIA SUPABASE VAULT (pg_cron)
-- ----------------------------------------------------------------------------

create or replace function public.nexlic_log_robot_unconfigured_event(p_detalhe text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_id text;
begin
  if to_regclass('public.eventos') is null then
    return;
  end if;

  v_event_id := 'evt-robo-sem-agendamento-' || to_char(timezone('America/Bahia', now()), 'YYYYMMDD');

  insert into public.eventos (
    id,
    licitacao_id,
    numero_pregao,
    origem,
    tipo_evento,
    gravidade,
    titulo,
    detalhe,
    usuario_nome,
    usuario_perfil,
    visivel_tecnico,
    criado_em
  )
  values (
    v_event_id,
    null,
    null,
    'robo',
    'agendamento_pendente',
    'IMPORTANTE',
    'robô sem agendamento configurado',
    coalesce(
      nullif(trim(p_detalhe), ''),
      'Segredos nexlic_edge_url e/ou nexlic_cron_secret não configurados no Supabase Vault. Siga docs/ATIVAR_ROBO.md.'
    ),
    'Agendador Supabase (pg_cron)',
    'robo',
    true,
    now()
  )
  on conflict (id) do nothing;
exception when others then
  null;
end;
$$;

revoke all on function public.nexlic_log_robot_unconfigured_event(text) from public, anon, authenticated;

-- Remove agendamento legado (que lia current_setting) e cria o agendamento oficial com Vault
do $$
declare
  v_has_cron boolean;
  v_has_net boolean;
  v_has_vault boolean;
  v_edge_url text := '';
  v_cron_secret text := '';
begin
  v_has_cron := exists (select 1 from pg_extension where extname = 'pg_cron');
  v_has_net := exists (select 1 from pg_extension where extname = 'pg_net');
  v_has_vault := to_regclass('vault.decrypted_secrets') is not null;

  if v_has_vault then
    begin
      select coalesce(decrypted_secret, '')
        into v_edge_url
      from vault.decrypted_secrets
      where name = 'nexlic_edge_url'
      limit 1;

      select coalesce(decrypted_secret, '')
        into v_cron_secret
      from vault.decrypted_secrets
      where name = 'nexlic_cron_secret'
      limit 1;
    exception when others then
      v_edge_url := '';
      v_cron_secret := '';
    end;
  end if;

  if nullif(trim(v_edge_url), '') is null or nullif(trim(v_cron_secret), '') is null then
    perform public.nexlic_log_robot_unconfigured_event(
      'Migração 004 aplicada: segredos nexlic_edge_url e/ou nexlic_cron_secret ausentes no Supabase Vault. Consulte docs/ATIVAR_ROBO.md.'
    );
  end if;

  if v_has_cron and v_has_net then
    perform cron.unschedule('nexlic-robot-runner-30m')
    where exists (select 1 from cron.job where jobname = 'nexlic-robot-runner-30m');

    -- Conforme documentação oficial "Scheduling Edge Functions" do Supabase (Vault + pg_net)
    perform cron.schedule(
      'nexlic-robot-runner-30m',
      '*/30 * * * *',
      $cron$
      do $job$
      declare
        v_url text := '';
        v_secret text := '';
      begin
        if to_regclass('vault.decrypted_secrets') is null then
          perform public.nexlic_log_robot_unconfigured_event(
            'Supabase Vault indisponível (vault.decrypted_secrets não encontrado). Consulte docs/ATIVAR_ROBO.md.'
          );
          return;
        end if;

        select coalesce(decrypted_secret, '')
          into v_url
        from vault.decrypted_secrets
        where name = 'nexlic_edge_url'
        limit 1;

        select coalesce(decrypted_secret, '')
          into v_secret
        from vault.decrypted_secrets
        where name = 'nexlic_cron_secret'
        limit 1;

        if nullif(trim(v_url), '') is null or nullif(trim(v_secret), '') is null then
          perform public.nexlic_log_robot_unconfigured_event(
            'robô sem agendamento configurado: crie os segredos nexlic_edge_url e nexlic_cron_secret no Vault do Supabase.'
          );
          return;
        end if;

        perform net.http_post(
          url := trim(v_url),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-nexlic-cron-secret', trim(v_secret)
          ),
          body := jsonb_build_object(
            'source', 'pg_cron',
            'triggeredAt', now()
          ),
          timeout_milliseconds := 10000
        );
      exception when others then
        perform public.nexlic_log_robot_unconfigured_event(
          'Falha ao disparar pg_cron para o robô: ' || coalesce(SQLERRM, 'erro desconhecido')
        );
      end
      $job$;
      $cron$
    );
  else
    perform public.nexlic_log_robot_unconfigured_event(
      'Extensões pg_cron e/ou pg_net não habilitadas no Supabase. Ative-as em Database > Extensions.'
    );
  end if;
exception when others then
  perform public.nexlic_log_robot_unconfigured_event(
    'Não foi possível registrar o agendamento automático do robô: ' || coalesce(SQLERRM, 'erro')
  );
end $$;

-- ----------------------------------------------------------------------------
-- 2. BANCO DE PREÇOS NO SUPABASE (produtos, precos_observados, precos_alteracoes)
-- ----------------------------------------------------------------------------

create table if not exists public.produtos (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  nome text not null,
  descricao_detalhada text not null default '',
  categoria text not null default 'Geral',
  marca text not null default '',
  modelo text not null default '',
  unidade text not null default 'UN',
  sku text not null default '',
  ean text not null default '',
  especificacoes_tecnicas text not null default '',
  needs_human_validation boolean not null default false,
  validation_reason text,
  validated_by text,
  validated_at timestamptz,
  overrides jsonb not null default '{}'::jsonb,
  criado_por text not null default 'Equipe NEXLIC',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_produtos_empresa_nome
  on public.produtos (empresa_id, nome);
create index if not exists idx_produtos_empresa_sku_ean
  on public.produtos (empresa_id, sku, ean);

create table if not exists public.precos_observados (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  produto_id text not null references public.produtos(id) on delete cascade,
  produto_nome text not null default '',
  tipo_preco text not null
    check (tipo_preco in ('cotado', 'contratado', 'homologado', 'comprado', 'estimado')),
  valor_unitario numeric(14,4) not null check (valor_unitario >= 0),
  quantidade numeric(14,3) not null default 1 check (quantidade > 0),
  unidade text not null default 'UN',
  data_coleta date not null default current_date,
  uf text not null default 'BR',
  municipio text not null default '',
  fonte text not null default '',
  fonte_identificador text not null,
  fornecedor_ou_orgao text not null default '',
  cnpj_parte text,
  origem_link text,
  condicoes_pagamento text not null default 'A combinar',
  prazo_entrega text not null default 'A combinar',
  frete_unitario numeric(14,4) not null default 0,
  imposto_perc numeric(7,3) not null default 0,
  custos_extras numeric(14,4) not null default 0,
  status text not null default 'Validado Manualmente',
  observacao text,
  manual_entry boolean not null default true,
  criado_por text not null default 'Equipe NEXLIC',
  criado_por_id uuid default auth.uid(),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint uq_precos_observados_empresa_tipo_fonte
    unique (empresa_id, tipo_preco, fonte_identificador)
);

create index if not exists idx_precos_obs_empresa_tipo_data
  on public.precos_observados (empresa_id, tipo_preco, data_coleta desc);
create index if not exists idx_precos_obs_produto
  on public.precos_observados (empresa_id, produto_id);

-- Histórico imutável de alterações manuais (quem, quando, antes, depois)
create table if not exists public.precos_alteracoes (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  preco_observado_id text,
  produto_id text,
  acao text not null check (acao in ('create', 'edit', 'validate', 'delete', 'import')),
  quem_id uuid default auth.uid(),
  quem_nome text not null,
  quem_perfil text not null default 'tecnico',
  quando timestamptz not null default now(),
  antes jsonb,
  depois jsonb,
  detalhe text not null default ''
);

create index if not exists idx_precos_alt_empresa_quando
  on public.precos_alteracoes (empresa_id, quando desc);
create index if not exists idx_precos_alt_preco_id
  on public.precos_alteracoes (preco_observado_id);

create or replace function public.nexlic_precos_alteracoes_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Histórico de alterações do Banco de Preços é imutável (operação % bloqueada).', TG_OP;
end;
$$;

drop trigger if exists trg_precos_alteracoes_immutable on public.precos_alteracoes;
create trigger trg_precos_alteracoes_immutable
  before update or delete on public.precos_alteracoes
  for each row execute function public.nexlic_precos_alteracoes_immutable();

-- View segura RBAC: oculta tipo 'comprado' e zera campos de custo/imposto para Técnico
create or replace view public.precos_observados_seguros as
select
  p.id,
  p.empresa_id,
  p.produto_id,
  p.produto_nome,
  p.tipo_preco,
  p.valor_unitario,
  p.quantidade,
  p.unidade,
  p.data_coleta,
  p.uf,
  p.municipio,
  p.fonte,
  p.fonte_identificador,
  p.fornecedor_ou_orgao,
  p.cnpj_parte,
  p.origem_link,
  p.condicoes_pagamento,
  p.prazo_entrega,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then p.frete_unitario
    else 0::numeric(14,4)
  end as frete_unitario,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then p.imposto_perc
    else 0::numeric(7,3)
  end as imposto_perc,
  case
    when public.nexlic_current_role() in ('admin', 'financeiro') then p.custos_extras
    else 0::numeric(14,4)
  end as custos_extras,
  p.status,
  p.observacao,
  p.manual_entry,
  p.criado_por,
  p.criado_por_id,
  p.criado_em,
  p.atualizado_em
from public.precos_observados p
where public.nexlic_same_empresa(p.empresa_id)
  and (
    public.nexlic_current_role() in ('admin', 'financeiro')
    or p.tipo_preco <> 'comprado'
  );

-- RLS estrita por empresa e perfil
alter table public.produtos enable row level security;
alter table public.precos_observados enable row level security;
alter table public.precos_alteracoes enable row level security;

drop policy if exists "produtos_empresa_select" on public.produtos;
create policy "produtos_empresa_select" on public.produtos
  for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "produtos_empresa_insert" on public.produtos;
create policy "produtos_empresa_insert" on public.produtos
  for insert to authenticated
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "produtos_empresa_update" on public.produtos;
create policy "produtos_empresa_update" on public.produtos
  for update to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "produtos_empresa_delete_admin" on public.produtos;
create policy "produtos_empresa_delete_admin" on public.produtos
  for delete to authenticated
  using (public.nexlic_current_role() = 'admin' and public.nexlic_same_empresa(empresa_id));

-- precos_observados: tecnico nunca lê, grava ou apaga tipo_preco = 'comprado'
drop policy if exists "precos_obs_select_rbac" on public.precos_observados;
create policy "precos_obs_select_rbac" on public.precos_observados
  for select to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() in ('admin', 'financeiro')
      or tipo_preco <> 'comprado'
    )
  );

drop policy if exists "precos_obs_insert_rbac" on public.precos_observados;
create policy "precos_obs_insert_rbac" on public.precos_observados
  for insert to authenticated
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() in ('admin', 'financeiro')
      or (tipo_preco <> 'comprado' and coalesce(custos_extras, 0) = 0 and coalesce(imposto_perc, 0) = 0)
    )
  );

drop policy if exists "precos_obs_update_rbac" on public.precos_observados;
create policy "precos_obs_update_rbac" on public.precos_observados
  for update to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() in ('admin', 'financeiro')
      or tipo_preco <> 'comprado'
    )
  )
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() in ('admin', 'financeiro')
      or (tipo_preco <> 'comprado' and coalesce(custos_extras, 0) = 0 and coalesce(imposto_perc, 0) = 0)
    )
  );

drop policy if exists "precos_obs_delete_rbac" on public.precos_observados;
create policy "precos_obs_delete_rbac" on public.precos_observados
  for delete to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() in ('admin', 'financeiro')
      or tipo_preco <> 'comprado'
    )
  );

-- precos_alteracoes: tecnico não vê alterações de itens 'comprado'; ninguém altera/apaga
drop policy if exists "precos_alt_select_rbac" on public.precos_alteracoes;
create policy "precos_alt_select_rbac" on public.precos_alteracoes
  for select to authenticated
  using (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() in ('admin', 'financeiro')
      or (
        coalesce(antes->>'sourceType', antes->>'tipo_preco', '') <> 'comprado'
        and coalesce(depois->>'sourceType', depois->>'tipo_preco', '') <> 'comprado'
      )
    )
  );

drop policy if exists "precos_alt_insert_rbac" on public.precos_alteracoes;
create policy "precos_alt_insert_rbac" on public.precos_alteracoes
  for insert to authenticated
  with check (
    public.nexlic_is_active_user()
    and public.nexlic_same_empresa(empresa_id)
    and (
      public.nexlic_current_role() in ('admin', 'financeiro')
      or (
        coalesce(antes->>'sourceType', antes->>'tipo_preco', '') <> 'comprado'
        and coalesce(depois->>'sourceType', depois->>'tipo_preco', '') <> 'comprado'
      )
    )
  );

do $$
declare
  t text;
  rt_tables text[] := array['produtos', 'precos_observados', 'precos_alteracoes'];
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

-- ----------------------------------------------------------------------------
-- 3. FUNÇÃO ADMIN-ONLY: public.nexlic_system_status()
--    Retorna tabelas existentes, RLS ativo, contagem de políticas, status do
--    cron 'nexlic-robot-runner-30m', NOMES (NUNCA valores) dos segredos no Vault,
--    última execução do robô e bucket Storage.
-- ----------------------------------------------------------------------------

create or replace function public.nexlic_system_status()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_role text;
  v_expected_tables text[] := array[
    'empresas',
    'empresa_configs',
    'perfis_usuarios',
    'licitacoes',
    'estoque_itens',
    'notas_fiscais',
    'financeiro_lancamentos',
    'garantias_vendas',
    'certidoes',
    'auditoria_logs',
    'fornecedores',
    'portal_fees',
    'atas_contratos',
    'nfes_emitidas',
    'contas_bancarias_pj',
    'pix_eventos',
    'analises_ofertas',
    'eventos',
    'tarefas',
    'notificacoes',
    'aprovacoes',
    'jobs',
    'banco_precos_registros',
    'robo_monitoramentos',
    'automacao_regras',
    'notificacoes_preferencias',
    'produtos',
    'precos_observados',
    'precos_alteracoes'
  ];
  v_tbl text;
  v_oid oid;
  v_rls boolean;
  v_policy_count integer;
  v_tables_json jsonb := '[]'::jsonb;

  v_pg_cron boolean := false;
  v_pg_net boolean := false;
  v_cron_exists boolean := false;
  v_cron_schedule text := null;
  v_cron_active boolean := false;
  v_cron_job_id bigint := null;
  v_cron_last_run_at timestamptz := null;
  v_cron_last_status text := null;
  v_cron_last_msg text := null;

  v_vault_accessible boolean := false;
  v_vault_names text[] := array[]::text[];

  v_last_job jsonb := null;
  v_monitors_active integer := 0;
  v_last_monitor_at timestamptz := null;

  v_bucket_exists boolean := false;
  v_bucket_public boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sessão Supabase obrigatória.';
  end if;

  v_role := public.nexlic_current_role();
  if v_role <> 'admin' then
    raise exception 'Acesso restrito ao perfil Administrador.';
  end if;

  -- 3.1 Tabelas esperadas, RLS e contagem de políticas
  foreach v_tbl in array v_expected_tables loop
    select c.oid, c.relrowsecurity
      into v_oid, v_rls
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = v_tbl
      and c.relkind in ('r', 'p')
    limit 1;

    if v_oid is not null then
      select count(*)::integer
        into v_policy_count
      from pg_catalog.pg_policies p
      where p.schemaname = 'public'
        and p.tablename = v_tbl;
    else
      v_rls := false;
      v_policy_count := 0;
    end if;

    v_tables_json := v_tables_json || jsonb_build_array(
      jsonb_build_object(
        'name', v_tbl,
        'exists', (v_oid is not null),
        'rls_enabled', coalesce(v_rls, false),
        'policy_count', coalesce(v_policy_count, 0)
      )
    );
  end loop;

  -- 3.2 Extensões e cron job 'nexlic-robot-runner-30m'
  v_pg_cron := exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron');
  v_pg_net := exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net');

  if v_pg_cron then
    begin
      select j.jobid, j.schedule, j.active
        into v_cron_job_id, v_cron_schedule, v_cron_active
      from cron.job j
      where j.jobname = 'nexlic-robot-runner-30m'
      limit 1;

      v_cron_exists := (v_cron_job_id is not null);

      if v_cron_job_id is not null then
        select d.start_time, d.status, left(coalesce(d.return_message, ''), 200)
          into v_cron_last_run_at, v_cron_last_status, v_cron_last_msg
        from cron.job_run_details d
        where d.jobid = v_cron_job_id
        order by d.start_time desc
        limit 1;
      end if;
    exception when others then
      v_cron_exists := false;
    end;
  end if;

  -- 3.3 Nomes dos segredos no Vault (NUNCA lê decrypted_secret!)
  begin
    if to_regclass('vault.secrets') is not null then
      v_vault_accessible := true;
      select coalesce(array_agg(s.name order by s.name), array[]::text[])
        into v_vault_names
      from vault.secrets s
      where s.name in ('nexlic_edge_url', 'nexlic_cron_secret')
         or s.name like 'nexlic_%';
    elsif to_regclass('vault.decrypted_secrets') is not null then
      v_vault_accessible := true;
      select coalesce(array_agg(s.name order by s.name), array[]::text[])
        into v_vault_names
      from vault.decrypted_secrets s
      where s.name in ('nexlic_edge_url', 'nexlic_cron_secret')
         or s.name like 'nexlic_%';
    end if;
  exception when others then
    v_vault_accessible := false;
    v_vault_names := array[]::text[];
  end;

  -- 3.4 Última execução registrada do Robô (jobs e robo_monitoramentos)
  if to_regclass('public.jobs') is not null then
    begin
      select jsonb_build_object(
        'id', j.id,
        'status', j.status,
        'criado_por', j.criado_por,
        'iniciado_em', j.iniciado_em,
        'finalizado_em', j.finalizado_em,
        'duracao_ms', j.duracao_ms,
        'resultado', j.resultado,
        'erro_detalhe', j.erro_detalhe
      )
      into v_last_job
      from public.jobs j
      where j.tipo_job = 'robo_acompanhamento'
      order by coalesce(j.finalizado_em, j.iniciado_em, j.criado_em) desc
      limit 1;
    exception when others then
      v_last_job := null;
    end;
  end if;

  if to_regclass('public.robo_monitoramentos') is not null then
    begin
      select count(*)::integer, max(ultima_execucao)
        into v_monitors_active, v_last_monitor_at
      from public.robo_monitoramentos
      where ativo = true;
    exception when others then
      v_monitors_active := 0;
    end;
  end if;

  -- 3.5 Bucket de Storage
  begin
    select true, b.public
      into v_bucket_exists, v_bucket_public
    from storage.buckets b
    where b.id = 'documentos-nfs'
    limit 1;
    v_bucket_exists := coalesce(v_bucket_exists, false);
    v_bucket_public := coalesce(v_bucket_public, false);
  exception when others then
    v_bucket_exists := false;
  end;

  return jsonb_build_object(
    'checked_at', now(),
    'empresa_id', public.nexlic_current_empresa_id(),
    'tables', v_tables_json,
    'cron_job', jsonb_build_object(
      'extension_pg_cron', v_pg_cron,
      'extension_pg_net', v_pg_net,
      'exists', v_cron_exists,
      'jobname', 'nexlic-robot-runner-30m',
      'schedule', v_cron_schedule,
      'active', v_cron_active,
      'last_run_at', v_cron_last_run_at,
      'last_run_status', v_cron_last_status,
      'last_run_message', v_cron_last_msg
    ),
    'vault', jsonb_build_object(
      'accessible', v_vault_accessible,
      'expected_names', array['nexlic_edge_url', 'nexlic_cron_secret'],
      'present_names', to_jsonb(coalesce(v_vault_names, array[]::text[]))
    ),
    'robot', jsonb_build_object(
      'last_job', v_last_job,
      'active_monitors_count', v_monitors_active,
      'last_monitor_check_at', v_last_monitor_at
    ),
    'storage', jsonb_build_object(
      'bucket', 'documentos-nfs',
      'exists', v_bucket_exists,
      'public', v_bucket_public
    )
  );
end;
$$;

revoke all on function public.nexlic_system_status() from public, anon;
grant execute on function public.nexlic_system_status() to authenticated;

commit;
