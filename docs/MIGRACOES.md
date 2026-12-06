# Guia de Migrações SQL do NEXLIC (Supabase)

Todas as migrações do NEXLIC são **idempotentes** (podem ser reexecutadas sem apagar dados existentes). Nunca edite arquivos de migração já aplicados — novas alterações sempre entram em um arquivo numerado seguinte.

---

## Ordem obrigatória de execução no SQL Editor do Supabase

Execute no **SQL Editor** do painel do Supabase exatamente nesta ordem:

| Ordem | Arquivo | O que cria / corrige |
| :---: | :--- | :--- |
| **0** *(apenas se o banco estiver vazio)* | `SUPABASE_SETUP_SQL` (disponível na tela inicial de login / `src/lib/supabaseClient.ts`) | Tabelas base (`perfis_usuarios`, `licitacoes`, `estoque_itens`, `notas_fiscais`, `auditoria_logs`, `financeiro_lancamentos`, `garantias_vendas`, `certidoes`), funções RBAC iniciais, bucket `documentos-nfs` e `empresas`. |
| **1** | `supabase/migrations/nexlic_core_erp.sql` | Tabelas centrais `eventos`, `tarefas`, `notificacoes`, `aprovacoes`, `jobs`, tabelas de apoio do Robô/Automação, políticas RBAC e migração de tarefas/comentários legados. |
| **2** | `supabase/migrations/002_complete_erp_multitenant.sql` | Suporte multiempresa (`empresa_id`) em todas as tabelas, bootstrap seguro do primeiro Admin (`nexlic_bootstrap_first_admin`), e tabelas dedicadas (`empresa_configs`, `fornecedores`, `portal_fees`, `atas_contratos`, `nfes_emitidas`, `contas_bancarias_pj`, `pix_eventos`, `analises_ofertas`). |
| **3** | `supabase/migrations/003_etapa2_pix_constraints.sql` | Garantia de idempotência global de `end_to_end_id` em `pix_eventos` e índices de conciliação em `financeiro_lancamentos`. |
| **4** | `supabase/migrations/004_etapa3_fixes_and_price_bank.sql` | Agendamento oficial do Robô (`nexlic-robot-runner-30m`) lendo segredos do Vault (`nexlic_edge_url`, `nexlic_cron_secret`), tabelas do Banco de Preços (`produtos`, `precos_observados`, `precos_alteracoes` imutável) com RLS, e função `public.nexlic_system_status()`. |
| **5** | `supabase/migrations/005_fix_estoque_rls_and_robot_diag.sql` | Cria as políticas RLS multiempresa em `estoque_itens`, tenta ativar `pg_cron`/`pg_net`, garante o agendamento de `nexlic-robot-runner-30m` e adiciona diagnóstico de erro de permissão em `nexlic_system_status()`. |

---

## Como verificar o que já está aplicado no seu Supabase

### Opção 1 (Mais rápida) — Pela tela **Verificação do Sistema** no NEXLIC
Logado como **Administrador**, acesse **5. Administração → Verificação do Sistema** no menu lateral. A tela chama automaticamente a função `public.nexlic_system_status()` e mostra um semáforo completo com todas as tabelas, RLS, políticas, Vault, cron e armazenamento.

### Opção 2 — Pelo SQL Editor do Supabase
Cole e execute o comando abaixo no **SQL Editor**:

```sql
-- 1) Lista tabelas existentes, se RLS está ligado e quantas políticas cada uma tem
select
  c.relname as tabela,
  c.relrowsecurity as rls_ativo,
  (
    select count(*)
    from pg_catalog.pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname
  ) as politicas
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
order by c.relname;

-- 2) Confirma funções essenciais das migrações 002 e 004
select proname as funcao
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and proname in (
    'nexlic_current_role',
    'nexlic_current_empresa_id',
    'nexlic_bootstrap_first_admin',
    'nexlic_system_status'
  )
order by proname;

-- 3) Confirma índices da migração 003 e agendamento da migração 004
select indexname from pg_indexes where schemaname = 'public' and indexname like 'uq_pix_eventos%';
select jobname, schedule, active from cron.job where jobname = 'nexlic-robot-runner-30m';
```

### Interpretando rapidamente o resultado:
- Se `produtos`, `precos_observados`, `precos_alteracoes` e a função `nexlic_system_status` aparecerem: **Migração 004 já foi aplicada**.
- Se `uq_pix_eventos_end_to_end_id_global` aparecer: **Migração 003 já foi aplicada**.
- Se `empresas`, `empresa_configs`, `pix_eventos` e `nexlic_bootstrap_first_admin` aparecerem: **Migração 002 já foi aplicada**.
- Se `eventos`, `tarefas`, `notificacoes`, `aprovacoes`, `jobs` aparecerem: **Migração `nexlic_core_erp.sql` já foi aplicada**.
