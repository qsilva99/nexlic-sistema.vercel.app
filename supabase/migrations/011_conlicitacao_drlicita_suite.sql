-- ============================================================================
-- NEXLIC • MIGRATION 011: SUITE RADAR INTELIGENTE & COPILOTO JURÍDICO/COMERCIAL
-- Idempotente (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / DROP POLICY IF EXISTS)
-- Multi-tenant (empresa_id) e compatível com RBAC (admin / financeiro / tecnico).
-- ============================================================================

begin;

-- 1) Complementos em edital_chat_mensagens (Pergunte ao Edital multi-contexto + trilha de modelo)
alter table if exists public.edital_chat_mensagens
  add column if not exists context_key text not null default '',
  add column if not exists model_used text not null default '';

create index if not exists idx_edital_chat_context_key
  on public.edital_chat_mensagens (empresa_id, context_key, criado_em asc);

-- 2) Complementos em boletim_diario_configs (sinônimos e vínculo com watchlist)
alter table if exists public.boletim_diario_configs
  add column if not exists sinonimos_ativos boolean not null default true,
  add column if not exists watchlists_json jsonb not null default '[]'::jsonb;

-- 3) Peças Jurídicas Estruturadas Geradas (Esclarecimento, Impugnação, Recurso, Contrarrazões, Reequilíbrio/Aditivo)
create table if not exists public.pecas_juridicas_geradas (
  id text primary key,
  empresa_id uuid not null default '00000000-0000-0000-0000-000000000001'::uuid
    references public.empresas(id) on delete cascade,
  licitacao_id text not null default '',
  numero_pregao text not null default '',
  orgao text not null default '',
  tipo text not null,
  motivo_guiado text not null default '',
  clausula_alvo text not null default '',
  titulo text not null,
  minuta_texto text not null default '',
  fatos text not null default '',
  argumentos text not null default '',
  pedidos text not null default '',
  fundamentos jsonb not null default '[]'::jsonb,
  autor_id text not null default '',
  autor_nome text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_pecas_juridicas_empresa
  on public.pecas_juridicas_geradas (empresa_id, licitacao_id, criado_em desc);

alter table public.pecas_juridicas_geradas enable row level security;

drop policy if exists "Pecas juridicas leitura empresa" on public.pecas_juridicas_geradas;
create policy "Pecas juridicas leitura empresa"
  on public.pecas_juridicas_geradas for select to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

drop policy if exists "Pecas juridicas escrita empresa" on public.pecas_juridicas_geradas;
create policy "Pecas juridicas escrita empresa"
  on public.pecas_juridicas_geradas for all to authenticated
  using (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id))
  with check (public.nexlic_is_active_user() and public.nexlic_same_empresa(empresa_id));

commit;
