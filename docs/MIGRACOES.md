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
| **6** | `supabase/migrations/006_enterprise_modules_suite.sql` | Tabelas enterprise de entregas logísticas, garantias financeiras, penalidades e controles contratuais multiempresa com RLS. |
| **7** | `supabase/migrations/007_master_ecosystem_evolution.sql` | Função consolidada de grupo (`admin_consolidated_empresa_summary`), logs consolidados e atualização de schema do ecossistema. |
| **8** | `supabase/migrations/008_tax_radar_fit_empenho_flow.sql` | Campos tributários, fit do Radar de Oportunidades e fluxo detalhado de empenho/recebimento com RLS. |
| **9** | `supabase/migrations/009_operational_automation_suite.sql` | Suíte de automações operacionais, regras de acompanhamento e histórico de execuções. |
| **10** | `supabase/migrations/010_market_intelligence_and_radar_uasg.sql` | Inteligência de mercado e monitoramento de UASGs no Radar. |
| **11** | `supabase/migrations/011_conlicitacao_drlicita_suite.sql` | Memória de exequibilidade, sinônimos de compatibilidade e digest diário. |
| **12** | `supabase/migrations/012_effecti_easylic_cnpj_portal_suite.sql` | Estratégia de robô de lances, aprendizado da triagem IA e dossiê Raio-X CNPJ. |
| **13** | `supabase/migrations/013_agenda_comentarios_kanban_alcadas_playbooks.sql` | Tabelas `agenda_ics_tokens`, `comentarios`, `alcadas_proposta_regras`, `aprovacoes_proposta`, `playbook_modelos`, `playbook_execucoes` e colunas `kanban_stage`/`motivo_perda`/`kanban_atualizado_em` em `licitacoes`, com RLS estrita por `empresa_id` e RBAC. |
| **14** | `supabase/migrations/014_diarios_estimador_contratos_pca_carona.sql` | Tabelas `diarios_oficiais_monitoramentos`, `estimador_lance_cache`, `contratos_terceiros_monitorados`, `pca_itens_acompanhados`, `adesao_carona_limites` e `adesao_carona_pedidos`, com RLS multiempresa por `empresa_id` e RBAC (`admin`/`financeiro` para edição de limites de carona). |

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

-- 2) Confirma funções essenciais das migrações 002, 004 e 007
select proname as funcao
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and proname in (
    'nexlic_current_role',
    'nexlic_current_empresa_id',
    'nexlic_bootstrap_first_admin',
    'nexlic_system_status',
    'admin_consolidated_empresa_summary'
  )
order by proname;

-- 3) Confirma tabelas e colunas da Migração 013 (Agenda, Comentários, Kanban, Alçadas, Playbooks)
select tablename
from pg_tables
where schemaname = 'public'
  and tablename in (
    'agenda_ics_tokens',
    'comentarios',
    'alcadas_proposta_regras',
    'aprovacoes_proposta',
    'playbook_modelos',
    'playbook_execucoes'
  )
order by tablename;

select column_name
from information_schema.columns
where table_schema = 'public'
  and table_name = 'licitacoes'
  and column_name in ('kanban_stage', 'motivo_perda', 'kanban_atualizado_em');

-- 4) Confirma tabelas da Migração 014 (Diários, Estimador, Contratos Vencendo, PCA, Carona)
select tablename
from pg_tables
where schemaname = 'public'
  and tablename in (
    'diarios_oficiais_monitoramentos',
    'estimador_lance_cache',
    'contratos_terceiros_monitorados',
    'pca_itens_acompanhados',
    'adesao_carona_limites',
    'adesao_carona_pedidos'
  )
order by tablename;

-- 5) Confirma índices da migração 003 e agendamento da migração 004
select indexname from pg_indexes where schemaname = 'public' and indexname like 'uq_pix_eventos%';
select jobname, schedule, active from cron.job where jobname = 'nexlic-robot-runner-30m';
```

### Interpretando rapidamente o resultado:
- Se `diarios_oficiais_monitoramentos`, `estimador_lance_cache`, `contratos_terceiros_monitorados`, `pca_itens_acompanhados`, `adesao_carona_limites` e `adesao_carona_pedidos` aparecerem com RLS ativo: **Migração 014 já foi aplicada**.
- Se `agenda_ics_tokens`, `comentarios`, `alcadas_proposta_regras`, `aprovacoes_proposta`, `playbook_modelos`, `playbook_execucoes` e a coluna `kanban_stage` aparecerem com RLS ativo: **Migração 013 já foi aplicada**.
- Se `produtos`, `precos_observados`, `precos_alteracoes` e a função `nexlic_system_status` aparecerem: **Migração 004 já foi aplicada**.
- Se `uq_pix_eventos_end_to_end_id_global` aparecer: **Migração 003 já foi aplicada**.
- Se `empresas`, `empresa_configs`, `pix_eventos` e `nexlic_bootstrap_first_admin` aparecerem: **Migração 002 já foi aplicada**.
- Se `eventos`, `tarefas`, `notificacoes`, `aprovacoes`, `jobs` aparecerem: **Migração `nexlic_core_erp.sql` já foi aplicada**.

