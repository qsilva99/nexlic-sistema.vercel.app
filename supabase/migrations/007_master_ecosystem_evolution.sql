-- ============================================================================
-- NEXLIC • MIGRATION 007: EVOLUÇÃO COMPLETA DO ECOSSISTEMA (COMANDO MESTRE)
-- Gestão de Risco, Simulações de Margem, Propostas Comerciais Versionadas,
-- Histórico de Varredura do Radar, Verificações de Compliance/Sanções,
-- Governança LGPD e Painel Consolidado Multiempresa (Admin).
-- Idempotente — NÃO altera ou apaga tabelas existentes.
-- ============================================================================

begin;

-- Coluna opcional para restringir empresas acessíveis por usuário (RBAC multiempresa)
alter table if exists public.perfis_usuarios
  add column if not exists empresas_permitidas uuid[] not null default array['00000000-0000-0000-0000-000000000001'::uuid];

-- 1) Avaliações de Risco de Editais e Licitações (M4)
create table if not exists public.analises_risco_editais (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text,
  numero_pregao text not null default '',
  score_global numeric(5,2) not null default 0,
  nivel_geral text not null default 'Médio',
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_analises_risco_empresa on public.analises_risco_editais (empresa_id);

-- 2) Simulações de Margem e Rentabilidade (M6)
create table if not exists public.simulacoes_margem (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text,
  numero_pregao text not null default '',
  cenario_nome text not null default 'Cenário Padrão',
  margem_contribuicao_perc numeric(8,2) not null default 0,
  lucro_liquido numeric(14,2) not null default 0,
  alerta_deficit boolean not null default false,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_simulacoes_margem_empresa on public.simulacoes_margem (empresa_id);

-- 3) Propostas Comerciais Versionadas (M5)
create table if not exists public.propostas_comerciais (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text,
  numero_pregao text not null default '',
  titulo text not null default '',
  versao_atual integer not null default 1,
  valor_global numeric(14,2) not null default 0,
  status text not null default 'Rascunho',
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
create index if not exists idx_propostas_comerciais_empresa on public.propostas_comerciais (empresa_id);

-- 4) Histórico de Oportunidades & Varreduras do Radar (M1)
create table if not exists public.radar_historico_buscas (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  fonte text not null default 'PNCP',
  termo_busca text not null default '',
  cnae_filtro text not null default '',
  uf text not null default '',
  total_encontrados integer not null default 0,
  dados jsonb not null default '{}'::jsonb,
  executado_em timestamptz not null default now()
);
create index if not exists idx_radar_historico_empresa on public.radar_historico_buscas (empresa_id);

-- 5) Logs de Verificações de Compliance / Sanções Oficiais (M12)
create table if not exists public.compliance_sanctions_logs (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  cnpj_consultado text not null,
  razao_social text not null default '',
  status_consulta text not null default 'needs_credentials',
  possui_impedimento boolean,
  dados jsonb not null default '{}'::jsonb,
  consultado_em timestamptz not null default now()
);
create index if not exists idx_compliance_sanctions_empresa on public.compliance_sanctions_logs (empresa_id);

-- 6) Políticas LGPD por Empresa (M12)
create table if not exists public.lgpd_politicas_empresa (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  encarregado_dpo text not null default '',
  email_dpo text not null default '',
  retencao_dias_logs integer not null default 1825,
  retencao_dias_propostas integer not null default 1825,
  anonimizar_dados_pessoais_export boolean not null default true,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- RLS estrito por empresa_id
alter table public.analises_risco_editais enable row level security;
alter table public.simulacoes_margem enable row level security;
alter table public.propostas_comerciais enable row level security;
alter table public.radar_historico_buscas enable row level security;
alter table public.compliance_sanctions_logs enable row level security;
alter table public.lgpd_politicas_empresa enable row level security;

drop policy if exists "Riscos por empresa" on public.analises_risco_editais;
create policy "Riscos por empresa"
  on public.analises_risco_editais for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Simulacoes margem por empresa" on public.simulacoes_margem;
create policy "Simulacoes margem por empresa"
  on public.simulacoes_margem for all to authenticated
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

drop policy if exists "Propostas comerciais por empresa" on public.propostas_comerciais;
create policy "Propostas comerciais por empresa"
  on public.propostas_comerciais for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Radar historico por empresa" on public.radar_historico_buscas;
create policy "Radar historico por empresa"
  on public.radar_historico_buscas for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Compliance sanctions por empresa" on public.compliance_sanctions_logs;
create policy "Compliance sanctions por empresa"
  on public.compliance_sanctions_logs for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "LGPD politicas leitura por empresa" on public.lgpd_politicas_empresa;
create policy "LGPD politicas leitura por empresa"
  on public.lgpd_politicas_empresa for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "LGPD politicas escrita admin" on public.lgpd_politicas_empresa;
create policy "LGPD politicas escrita admin"
  on public.lgpd_politicas_empresa for all to authenticated
  using (public.nexlic_current_role() = 'admin' and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_current_role() = 'admin' and public.nexlic_same_empresa(empresa_id));

-- RPC Consolidado do Grupo Econômico (Exclusivo Admin — M15)
create or replace function public.admin_consolidated_empresa_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_emp record;
  v_items jsonb := '[]'::jsonb;
  v_has_lds boolean := to_regclass('public.licitacoes_data_show') is not null;
  v_has_lic boolean := to_regclass('public.licitacoes') is not null;
  v_has_nf_reg boolean := to_regclass('public.notas_fiscais') is not null;
  v_has_nfes boolean := to_regclass('public.nfes_emitidas') is not null;
  v_has_fin boolean := to_regclass('public.financeiro_lancamentos') is not null;
  v_has_est boolean := to_regclass('public.estoque_itens') is not null;
  v_has_atas boolean := to_regclass('public.atas_contratos') is not null;
  v_total_lic bigint;
  v_venc_lic bigint;
  v_val_lic numeric;
  v_fat_nfe numeric;
  v_rec_aberto numeric;
  v_pag_aberto numeric;
  v_itens_est bigint;
  v_atas_ativas bigint;
begin
  v_role := public.nexlic_current_role();
  if v_role <> 'admin' then
    raise exception 'Acesso negado: somente administradores podem consultar o consolidado multiempresa.';
  end if;

  for v_emp in
    select e.id, e.nome, e.razao_social, e.cnpj, e.ativo
    from public.empresas e
    order by e.criado_em asc
  loop
    v_total_lic := 0;
    v_venc_lic := 0;
    v_val_lic := 0;
    v_fat_nfe := 0;
    v_rec_aberto := 0;
    v_pag_aberto := 0;
    v_itens_est := 0;
    v_atas_ativas := 0;

    if v_has_lds then
      execute $q$
        select
          count(*),
          count(*) filter (where coalesce(dados->>'resultado', '') in ('Vencida', 'Ganho / Homologado')),
          coalesce(sum(
            case
              when coalesce(dados->>'valorFinalVencedor', '') ~ '^[0-9]+(\.[0-9]+)?$'
                   and (dados->>'valorFinalVencedor')::numeric > 0
                then (dados->>'valorFinalVencedor')::numeric
              when coalesce(dados->>'valorEstimado', '') ~ '^[0-9]+(\.[0-9]+)?$'
                then (dados->>'valorEstimado')::numeric
              else 0
            end
          ), 0)
        from public.licitacoes_data_show
        where empresa_id = $1
      $q$ into v_total_lic, v_venc_lic, v_val_lic using v_emp.id;
    end if;

    if v_total_lic = 0 and v_has_lic then
      execute $q$
        select
          count(*),
          count(*) filter (where coalesce(resultado, '') in ('Vencida', 'Ganho / Homologado')),
          coalesce(sum(coalesce(nullif(valor_final_vencedor, 0), valor_estimado, 0)), 0)
        from public.licitacoes
        where empresa_id = $1
      $q$ into v_total_lic, v_venc_lic, v_val_lic using v_emp.id;
    end if;

    if v_has_nfes then
      execute $q$
        select coalesce(sum(valor_total), 0)
        from public.nfes_emitidas
        where empresa_id = $1
          and coalesce(status, '') <> 'Cancelada'
      $q$ into v_fat_nfe using v_emp.id;
    end if;

    if v_fat_nfe = 0 and v_has_nf_reg then
      execute $q$
        select coalesce(sum(valor_venda), 0)
        from public.notas_fiscais
        where empresa_id = $1
          and coalesce(status_recebimento, '') <> 'Cancelada'
      $q$ into v_fat_nfe using v_emp.id;
    end if;

    if v_has_fin then
      execute $q$
        select
          coalesce(sum(
            case
              when coalesce(dados->>'tipo', 'receber') = 'receber'
                   and coalesce(dados->>'status', 'Pendente') not in ('Liquidado', 'Cancelado')
                   and coalesce(dados->>'valor', '') ~ '^[0-9]+(\.[0-9]+)?$'
                then (dados->>'valor')::numeric
              else 0
            end
          ), 0),
          coalesce(sum(
            case
              when coalesce(dados->>'tipo', '') = 'pagar'
                   and coalesce(dados->>'status', 'Pendente') not in ('Liquidado', 'Cancelado')
                   and coalesce(dados->>'valor', '') ~ '^[0-9]+(\.[0-9]+)?$'
                then (dados->>'valor')::numeric
              else 0
            end
          ), 0)
        from public.financeiro_lancamentos
        where empresa_id = $1
          and id not like 'cfg-%'
          and id not like 'offer-analysis-%'
          and coalesce(dados->>'recordKind', '') = ''
      $q$ into v_rec_aberto, v_pag_aberto using v_emp.id;
    end if;

    if v_has_est then
      execute $q$
        select count(*)
        from public.estoque_itens
        where empresa_id = $1
      $q$ into v_itens_est using v_emp.id;
    end if;

    if v_has_atas then
      execute $q$
        select count(*)
        from public.atas_contratos
        where empresa_id = $1
          and coalesce(status, 'Vigente') = 'Vigente'
      $q$ into v_atas_ativas using v_emp.id;
    end if;

    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'empresa_id', v_emp.id,
        'nome_empresa', coalesce(nullif(trim(v_emp.nome), ''), nullif(trim(v_emp.razao_social), ''), 'Empresa'),
        'razao_social', coalesce(v_emp.razao_social, ''),
        'cnpj', coalesce(v_emp.cnpj, ''),
        'ativo', coalesce(v_emp.ativo, true),
        'total_licitacoes', v_total_lic,
        'licitacoes_vencidas', v_venc_lic,
        'valor_estimado_licitacoes', v_val_lic,
        'faturamento_nfe', v_fat_nfe,
        'contas_receber_aberto', v_rec_aberto,
        'contas_pagar_aberto', v_pag_aberto,
        'itens_estoque', v_itens_est,
        'atas_vigentes', v_atas_ativas
      )
    );
  end loop;

  return v_items;
end;
$$;

revoke all on function public.admin_consolidated_empresa_summary() from public;
grant execute on function public.admin_consolidated_empresa_summary() to authenticated;

commit;

-- Atualiza imediatamente o schema cache do PostgREST para reconhecer a RPC sem parâmetros
notify pgrst, 'reload schema';

