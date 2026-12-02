import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const STORAGE_URL_KEY = "nexlic_supabase_url";
const STORAGE_KEY_KEY = "nexlic_supabase_anon_key";

export interface SupabaseRuntimeConfig {
  url: string;
  anonKey: string;
  source: "env" | "local" | "none";
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return (
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        (u.hostname === "localhost" || u.hostname === "127.0.0.1"))
    );
  } catch {
    return false;
  }
}

export function getEnvSupabaseConfig(): { url: string; anonKey: string } {
  const url = String(import.meta.env.VITE_SUPABASE_URL || "").trim();
  const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();
  return { url, anonKey };
}

export function getSupabaseConfig(): SupabaseRuntimeConfig {
  const envCfg = getEnvSupabaseConfig();
  if (isValidHttpUrl(envCfg.url) && envCfg.anonKey.length > 10) {
    return {
      url: envCfg.url,
      anonKey: envCfg.anonKey,
      source: "env",
    };
  }

  try {
    const localUrl = String(localStorage.getItem(STORAGE_URL_KEY) || "").trim();
    const localKey = String(localStorage.getItem(STORAGE_KEY_KEY) || "").trim();
    if (isValidHttpUrl(localUrl) && localKey.length > 10) {
      return {
        url: localUrl,
        anonKey: localKey,
        source: "local",
      };
    }
  } catch {
    // ignore storage access issues
  }

  return { url: "", anonKey: "", source: "none" };
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = "";

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) {
    cachedClient = null;
    cachedSignature = "";
    return null;
  }

  const sig = `${cfg.url}::${cfg.anonKey}`;
  if (cachedClient && cachedSignature === sig) {
    return cachedClient;
  }

  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
  cachedSignature = sig;
  return cachedClient;
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig().source !== "none";
}

export function saveSupabaseConfig(url: string, anonKey: string): void {
  const cleanUrl = url.trim().replace(/\/+$/, "");
  const cleanKey = anonKey.trim();

  if (!isValidHttpUrl(cleanUrl)) {
    throw new Error(
      "URL do Supabase inválida. Use o endereço https://seu-projeto.supabase.co"
    );
  }
  if (cleanKey.length < 20) {
    throw new Error("Informe a chave pública Anon Key (VITE_SUPABASE_ANON_KEY) válida.");
  }

  localStorage.setItem(STORAGE_URL_KEY, cleanUrl);
  localStorage.setItem(STORAGE_KEY_KEY, cleanKey);
  cachedClient = null;
  cachedSignature = "";
}

export function clearSupabaseConfig(): void {
  try {
    localStorage.removeItem(STORAGE_URL_KEY);
    localStorage.removeItem(STORAGE_KEY_KEY);
  } catch {
    // ignore
  }
  cachedClient = null;
  cachedSignature = "";
}

export function resetSupabaseClient(): void {
  cachedClient = null;
  cachedSignature = "";
}

export const SUPABASE_SETUP_SQL = `-- Execute no SQL Editor do seu projeto Supabase (NEXLIC)
create table if not exists public.perfis_usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default 'Usuário NEXLIC',
  email text not null default '',
  cargo text default '',
  whatsapp text default '',
  role text not null default 'tecnico' check (role in ('admin', 'tecnico', 'financeiro')),
  ativo boolean not null default true,
  ultimo_acesso timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.perfis_usuarios
  add column if not exists ativo boolean not null default true;
alter table public.perfis_usuarios
  add column if not exists ultimo_acesso timestamptz;
alter table public.perfis_usuarios
  add column if not exists updated_at timestamptz default now();

create or replace function public.nexlic_is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.perfis_usuarios p
    where p.id = auth.uid()
      and p.ativo = true
  );
$$;

create or replace function public.nexlic_current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.role
  from public.perfis_usuarios p
  where p.id = auth.uid()
    and p.ativo = true
  limit 1;
$$;

create table if not exists public.licitacoes (
  id text primary key,
  orgao text not null,
  numero_pregao text not null,
  portal text not null default 'Compras.gov.br',
  objeto text not null default '',
  data_sessao text default '',
  prazo_impugnacao text default '',
  valor_estimado numeric default 0,
  categoria text default 'Outros',
  criterio_julgamento text default 'Menor Preço por Item',
  status text not null default 'Em Cotação',
  resultado text default 'Em Andamento',
  valor_final_vencedor numeric default 0,
  observacao_financeiro text default '',
  aprovado_por text default '',
  data_aprovacao text default '',
  dados_json jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.estoque_itens (
  id text primary key,
  sku text not null,
  nome text not null,
  categoria text default 'Outros',
  unidade text default 'UN',
  localizacao text default '',
  quantidade_atual numeric not null default 0,
  estoque_minimo numeric not null default 0,
  custo_medio_unitario numeric not null default 0,
  licitacao_id text,
  numero_pregao text,
  nf_compra text,
  fornecedor_nome text,
  ultima_atualizacao text default '',
  dados_json jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.notas_fiscais (
  id text primary key,
  licitacao_id text default '',
  numero_pregao text default '',
  orgao text default '',
  fornecedor text default '',
  itens_cobertos text default '',
  garantia_meses integer default 12,
  numero_nf_compra text default '',
  nf_compra_nome text default '',
  nf_compra_path text,
  numero_nf_venda text default '',
  nf_venda_nome text default '',
  nf_venda_path text,
  numero_empenho text default '',
  valor_venda numeric default 0,
  valor_compra numeric default 0,
  frete_total numeric default 0,
  custo_participacao numeric default 0,
  impostos_valor numeric default 0,
  status_recebimento text default 'NF Emitida',
  data_registro text default '',
  data_entrega_atesto text,
  prazo_pagamento_dias integer default 30,
  categoria text,
  dados_json jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.auditoria_logs (
  id text primary key,
  timestamp text not null,
  usuario text not null,
  role text not null default 'tecnico',
  processo text not null,
  acao text not null,
  modulo text,
  operacao text,
  registro_id text,
  antes jsonb,
  depois jsonb,
  origem text,
  resultado text,
  user_id uuid references auth.users(id),
  created_at timestamptz default now()
);

alter table public.auditoria_logs
  add column if not exists modulo text;
alter table public.auditoria_logs
  add column if not exists operacao text;
alter table public.auditoria_logs
  add column if not exists registro_id text;
alter table public.auditoria_logs
  add column if not exists antes jsonb;
alter table public.auditoria_logs
  add column if not exists depois jsonb;
alter table public.auditoria_logs
  add column if not exists origem text;
alter table public.auditoria_logs
  add column if not exists resultado text;

create table if not exists public.financeiro_lancamentos (
  id text primary key,
  dados jsonb not null,
  atualizado_em timestamptz default now()
);

create table if not exists public.garantias_vendas (
  id text primary key,
  dados jsonb not null,
  atualizado_em timestamptz default now()
);

create table if not exists public.certidoes (
  id text primary key,
  dados jsonb not null,
  atualizado_em timestamptz default now()
);

alter table public.perfis_usuarios enable row level security;
alter table public.licitacoes enable row level security;
alter table public.estoque_itens enable row level security;
alter table public.notas_fiscais enable row level security;
alter table public.auditoria_logs enable row level security;
alter table public.financeiro_lancamentos enable row level security;
alter table public.garantias_vendas enable row level security;
alter table public.certidoes enable row level security;

drop policy if exists "Perfis autenticados leitura" on public.perfis_usuarios;
create policy "Perfis autenticados leitura"
  on public.perfis_usuarios
  for select
  to authenticated
  using (id = auth.uid() or public.nexlic_is_active_user());

drop policy if exists "Admins atualizam perfis" on public.perfis_usuarios;
create policy "Admins atualizam perfis"
  on public.perfis_usuarios
  for update
  to authenticated
  using (public.nexlic_current_role() = 'admin')
  with check (public.nexlic_current_role() = 'admin');

drop policy if exists "Usuario atualiza ultimo acesso" on public.perfis_usuarios;
create policy "Usuario atualiza ultimo acesso"
  on public.perfis_usuarios
  for update
  to authenticated
  using (id = auth.uid() and ativo = true)
  with check (
    id = auth.uid()
    and ativo = true
    and role = public.nexlic_current_role()
  );

drop policy if exists "Acesso autenticado financeiro" on public.financeiro_lancamentos;
create policy "Financeiro e Admin acessam lancamentos"
  on public.financeiro_lancamentos
  for all
  to authenticated
  using (public.nexlic_current_role() in ('admin', 'financeiro'))
  with check (public.nexlic_current_role() in ('admin', 'financeiro'));

drop policy if exists "Notas fiscais autenticadas" on public.notas_fiscais;
create policy "Financeiro e Admin acessam notas fiscais"
  on public.notas_fiscais
  for all
  to authenticated
  using (public.nexlic_current_role() in ('admin', 'financeiro'))
  with check (public.nexlic_current_role() in ('admin', 'financeiro'));

drop policy if exists "Garantias autenticadas" on public.garantias_vendas;
create policy "Usuarios ativos acessam garantias"
  on public.garantias_vendas
  for all
  to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Certidoes usuarios ativos" on public.certidoes;
create policy "Certidoes usuarios ativos"
  on public.certidoes
  for all
  to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Licitacoes autenticadas" on public.licitacoes;
create policy "Usuarios ativos acessam licitacoes"
  on public.licitacoes
  for all
  to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Estoque autenticado" on public.estoque_itens;
create policy "Usuarios ativos acessam estoque"
  on public.estoque_itens
  for all
  to authenticated
  using (public.nexlic_is_active_user())
  with check (public.nexlic_is_active_user());

drop policy if exists "Auditoria autenticada" on public.auditoria_logs;
drop policy if exists "Auditoria insercao usuarios ativos" on public.auditoria_logs;
create policy "Auditoria insercao usuarios ativos"
  on public.auditoria_logs
  for insert
  to authenticated
  with check (public.nexlic_is_active_user());

drop policy if exists "Auditoria leitura exclusiva Admin" on public.auditoria_logs;
create policy "Auditoria leitura exclusiva Admin"
  on public.auditoria_logs
  for select
  to authenticated
  using (public.nexlic_current_role() = 'admin');

alter publication supabase_realtime add table public.perfis_usuarios;
alter publication supabase_realtime add table public.financeiro_lancamentos;
alter publication supabase_realtime add table public.garantias_vendas;
alter publication supabase_realtime add table public.certidoes;
alter publication supabase_realtime add table public.licitacoes;
alter publication supabase_realtime add table public.estoque_itens;
alter publication supabase_realtime add table public.notas_fiscais;
alter publication supabase_realtime add table public.auditoria_logs;

insert into storage.buckets (id, name, public)
values ('documentos-nfs', 'documentos-nfs', false)
on conflict (id) do nothing;

drop policy if exists "Storage documentos-nfs leitura" on storage.objects;
create policy "Storage documentos-nfs leitura" on storage.objects
  for select to authenticated using (bucket_id = 'documentos-nfs' and public.nexlic_is_active_user());
drop policy if exists "Storage documentos-nfs escrita" on storage.objects;
create policy "Storage documentos-nfs escrita" on storage.objects
  for insert to authenticated with check (bucket_id = 'documentos-nfs' and public.nexlic_is_active_user());
drop policy if exists "Storage documentos-nfs atualizacao" on storage.objects;
create policy "Storage documentos-nfs atualizacao" on storage.objects
  for update to authenticated using (bucket_id = 'documentos-nfs' and public.nexlic_is_active_user());
drop policy if exists "Storage documentos-nfs exclusao" on storage.objects;
create policy "Storage documentos-nfs exclusao" on storage.objects
  for delete to authenticated using (bucket_id = 'documentos-nfs' and public.nexlic_is_active_user());
`;
