-- ============================================================================
-- NEXLIC • MIGRATION 005: CORRECAO DE POLITICAS RLS EM estoque_itens + ROBO pg_cron
-- 1. Cria políticas RLS multiempresa (empresa_id) em public.estoque_itens
--    (corrige alerta "estoque_itens: existe=sim, rls=ativo, politicas=0").
-- 2. Tenta ativar pg_cron / pg_net (se permitido pelo papel atual) e garante
--    o agendamento idempotente de 'nexlic-robot-runner-30m' lendo Vault.
-- 3. Atualiza public.nexlic_system_status() para expor erros de permissão de
--    leitura do cron/vault (sem nunca ler decrypted_secret).
-- Totalmente idempotente — NÃO altera migrações anteriores.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. RLS E POLITICAS EM public.estoque_itens (MULTITENANT POR empresa_id)
-- ----------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.estoque_itens') is not null then
    alter table public.estoque_itens
      add column if not exists empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid;

    create index if not exists idx_estoque_itens_empresa_id
      on public.estoque_itens (empresa_id);

    alter table public.estoque_itens enable row level security;

    -- Remove eventuais políticas antigas antes de recriar de forma limpa
    execute 'drop policy if exists "Estoque autenticado" on public.estoque_itens';
    execute 'drop policy if exists "Usuarios ativos acessam estoque" on public.estoque_itens';
    execute 'drop policy if exists "estoque_itens_empresa_all" on public.estoque_itens';
    execute 'drop policy if exists "estoque_itens_empresa_select" on public.estoque_itens';
    execute 'drop policy if exists "estoque_itens_empresa_insert" on public.estoque_itens';
    execute 'drop policy if exists "estoque_itens_empresa_update" on public.estoque_itens';
    execute 'drop policy if exists "estoque_itens_empresa_delete" on public.estoque_itens';

    execute 'create policy "estoque_itens_empresa_select" on public.estoque_itens
      for select to authenticated
      using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))';

    execute 'create policy "estoque_itens_empresa_insert" on public.estoque_itens
      for insert to authenticated
      with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))';

    execute 'create policy "estoque_itens_empresa_update" on public.estoque_itens
      for update to authenticated
      using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
      with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))';

    execute 'create policy "estoque_itens_empresa_delete" on public.estoque_itens
      for delete to authenticated
      using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. TENTATIVA SEGURA DE ATIVAR EXTENSOES + REAGENDAMENTO DO ROBO 30m (Vault)
-- ----------------------------------------------------------------------------

do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    null;
  end;

  begin
    create extension if not exists pg_net;
  exception when others then
    null;
  end;

  begin
    create extension if not exists supabase_vault;
  exception when others then
    null;
  end;
end $$;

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

  if v_has_cron and v_has_net then
    perform cron.unschedule('nexlic-robot-runner-30m')
    where exists (select 1 from cron.job where jobname = 'nexlic-robot-runner-30m');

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

    if nullif(trim(v_edge_url), '') is null or nullif(trim(v_cron_secret), '') is null then
      perform public.nexlic_log_robot_unconfigured_event(
        'Cron nexlic-robot-runner-30m agendado, porém segredos nexlic_edge_url e/ou nexlic_cron_secret ainda estão ausentes no Vault. Consulte docs/ATIVAR_ROBO.md.'
      );
    end if;
  else
    perform public.nexlic_log_robot_unconfigured_event(
      'Extensões pg_cron e/ou pg_net ainda não estão habilitadas no Supabase. Ative-as em Database > Extensions e rode novamente a migração 005.'
    );
  end if;
exception when others then
  perform public.nexlic_log_robot_unconfigured_event(
    'Não foi possível agendar o robô na migração 005: ' || coalesce(SQLERRM, 'erro')
  );
end $$;

-- ----------------------------------------------------------------------------
-- 3. ATUALIZACAO DE public.nexlic_system_status() COM DIAGNOSTICO DE ERROS
--    (Admin-only; nunca lê decrypted_secret!)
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
  v_cron_error text := null;

  v_vault_accessible boolean := false;
  v_vault_names text[] := array[]::text[];
  v_vault_error text := null;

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
      v_cron_error := left(coalesce(SQLERRM, 'erro ao consultar cron.job'), 180);
    end;
  end if;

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
    else
      v_vault_error := 'Tabela vault.secrets não encontrada (extensão supabase_vault desativada).';
    end if;
  exception when others then
    v_vault_accessible := false;
    v_vault_names := array[]::text[];
    v_vault_error := left(coalesce(SQLERRM, 'erro ao consultar vault.secrets'), 180);
  end;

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
      'last_run_message', v_cron_last_msg,
      'error', v_cron_error
    ),
    'vault', jsonb_build_object(
      'accessible', v_vault_accessible,
      'expected_names', array['nexlic_edge_url', 'nexlic_cron_secret'],
      'present_names', to_jsonb(coalesce(v_vault_names, array[]::text[])),
      'error', v_vault_error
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
