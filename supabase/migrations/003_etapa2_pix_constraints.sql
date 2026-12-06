-- ============================================================================
-- NEXLIC - ETAPA 2: HARDENING DE IDEMPOTENCIA PIX & INDICES DE CONCILIACAO
-- ============================================================================
-- Seguro para reexecucao (idempotente).
-- Nao remove nem sobrescreve tabelas/politicas existentes.
-- ============================================================================

-- 1. Unicidade global de end_to_end_id no endpoint publico de webhook Pix
--    (evita duplicidade entre tenants ou concorrencia antes da identificacao de empresa)
create unique index if not exists uq_pix_eventos_end_to_end_id_global
  on public.pix_eventos (end_to_end_id)
  where end_to_end_id is not null and end_to_end_id <> '';

-- 2. Indices em expressoes JSONB de financeiro_lancamentos para consultas
--    rapidas de webhook por status, documentoRef e extratoRef
create index if not exists idx_financeiro_lancamentos_dados_status
  on public.financeiro_lancamentos ((dados->>'status'));

create index if not exists idx_financeiro_lancamentos_dados_doc_ref
  on public.financeiro_lancamentos ((dados->>'documentoRef'))
  where coalesce(dados->>'documentoRef', '') <> '';

create index if not exists idx_financeiro_lancamentos_dados_extrato_ref
  on public.financeiro_lancamentos ((dados->>'extratoRef'))
  where coalesce(dados->>'extratoRef', '') <> '';
