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
  v_result jsonb;
begin
  v_role := public.nexlic_current_role();
  if v_role <> 'admin' then
    raise exception 'Acesso negado: somente administradores podem consultar o consolidado multiempresa.';
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  into v_result
  from (
    select
      e.id as empresa_id,
      e.nome,
      e.razao_social,
      e.cnpj,
      e.ativo,
      (select count(*) from public.licitacoes l where l.empresa_id = e.id) as total_licitacoes,
      (select count(*) from public.licitacoes l where l.empresa_id = e.id and l.resultado in ('Vencida', 'Ganho / Homologado')) as total_vencidas,
      (select coalesce(sum(l.valor_final_vencedor), 0) from public.licitacoes l where l.empresa_id = e.id and l.resultado in ('Vencida', 'Ganho / Homologado')) as valor_contratado,
      (select coalesce(sum(f.valor), 0) from public.financeiro_lancamentos f where f.empresa_id = e.id and f.tipo = 'receber' and f.status = 'Liquidado') as total_recebido,
      (select coalesce(sum(f.valor), 0) from public.financeiro_lancamentos f where f.empresa_id = e.id and f.tipo = 'pagar' and f.status = 'Liquidado') as total_pago,
      (select count(*) from public.notas_fiscais nf where nf.empresa_id = e.id and nf.status <> 'Cancelada') as total_nfes
    from public.empresas e
    order by e.criado_em asc
  ) t;

  return v_result;
end;
$$;

revoke all on function public.admin_consolidated_empresa_summary() from public;
grant execute on function public.admin_consolidated_empresa_summary() to authenticated;

commit;
