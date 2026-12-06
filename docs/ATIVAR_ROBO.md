# Como Ativar o Robô Automático do NEXLIC no Supabase

Este guia explica passo a passo como colocar o **Robô de Acompanhamento (PNCP)** para rodar automaticamente a cada **30 minutos** diretamente nos servidores do Supabase, mesmo com seu computador desligado.

---

## Antes de começar: o que você precisa
- Acesso de administrador ao painel do seu projeto no [Supabase Dashboard](https://supabase.com/dashboard).
- Ter executado todas as migrações SQL na ordem descrita em `docs/MIGRACOES.md` (incluindo a `004_etapa3_fixes_and_price_bank.sql`).

---

## Passo 1 — Ativar as extensões no Supabase
1. No menu lateral do Supabase, clique em **Database** → **Extensions**.
2. Pesquise e ative as 3 extensões abaixo (basta clicar na chave para ligar):
   - **`pg_cron`** (agendador de tarefas)
   - **`pg_net`** (chamadas HTTP de dentro do banco)
   - **`supabase_vault`** (cofre seguro de senhas — normalmente já vem ativo)

---

## Passo 2 — Publicar a Edge Function `nexlic-robot-runner` pelo painel
1. No menu lateral do Supabase, clique em **Edge Functions**.
2. Clique em **Deploy a new function** → **Via Editor** (ou abra a função `nexlic-robot-runner` se já existir).
3. Dê o nome exato de:
   ```
   nexlic-robot-runner
   ```
4. Copie TODO o conteúdo do arquivo `supabase/functions/nexlic-robot-runner/index.ts` deste projeto e cole no editor do painel.
5. Em **Settings** da função (ou durante a criação), **desmarque** `"Verify JWT with legacy secret"` se aparecer, pois quem autentica a chamada automática é o cabeçalho `x-nexlic-cron-secret`.
6. Clique em **Deploy function**.
7. Copie a **URL da função** que aparecer no topo da página. Ela terá este formato:
   ```
   https://SEU-PROJETO-REF.supabase.co/functions/v1/nexlic-robot-runner
   ```

---

## Passo 3 — Criar uma senha forte para o Robô e salvar na Edge Function
1. Escolha uma senha longa e aleatória só para o Robô (por exemplo, gere uma frase/código com 32+ letras e números, como `nexlic_robo_9f4a8c2e7b1d6a3e5c0f8b2d`). **Guarde essa senha temporariamente** para usar no Passo 4.
2. Ainda no painel do Supabase, vá em **Edge Functions** → **Secrets** (ou **Project Settings** → **Edge Functions**).
3. Clique em **Add new secret**:
   - **Name**: `NEXLIC_CRON_SECRET`
   - **Value**: cole a senha forte que você criou acima.
4. Clique em **Save**.

> **Importante:** Sem o secret `NEXLIC_CRON_SECRET` configurado na Edge Function, o robô recusa execuções com erro `503 segredo do robô não configurado` por segurança.

---

## Passo 4 — Salvar a URL e a senha do Robô no Supabase Vault
1. No menu lateral do Supabase, clique em **SQL Editor** → **New query**.
2. Cole o bloco SQL abaixo, **substituindo** os dois valores pelos seus dados reais do Passo 2 e Passo 3:

```sql
-- Remove segredos antigos se você estiver atualizando-os
delete from vault.secrets
where name in ('nexlic_edge_url', 'nexlic_cron_secret');

-- 1) Salva a URL completa da Edge Function nexlic-robot-runner
select vault.create_secret(
  'https://SEU-PROJETO-REF.supabase.co/functions/v1/nexlic-robot-runner',
  'nexlic_edge_url',
  'URL da Edge Function nexlic-robot-runner usada pelo pg_cron'
);

-- 2) Salva o mesmo segredo configurado em NEXLIC_CRON_SECRET
select vault.create_secret(
  'COLE_AQUI_O_MESMO_SEGREDO_DE_NEXLIC_CRON_SECRET',
  'nexlic_cron_secret',
  'Segredo enviado no cabecalho x-nexlic-cron-secret pelo pg_cron'
);
```

3. Clique em **Run**.

---

## Passo 5 — Reexecutar o agendamento (se você rodou a migração 004/005 antes do Passo 1)
Se você só ativou `pg_cron` e `pg_net` agora, rode o arquivo `supabase/migrations/005_fix_estoque_rls_and_robot_diag.sql` no **SQL Editor** (ele é idempotente e seguro para rodar quantas vezes precisar).

---

## Passo 6 — Conferir se tudo está funcionando
1. No NEXLIC (logado como **Administrador**), abra no menu lateral **5. Administração → Verificação do Sistema**.
2. Clique em **Executar verificação completa**.
3. Confira os itens:
   - **Segredos no Vault**: deve mostrar `nexlic_edge_url` e `nexlic_cron_secret` em verde (sem exibir os valores).
   - **Agendamento pg_cron**: deve aparecer como **Ativo** (`*/30 * * * *`).
   - **Última execução do robô**: após até 30 minutos (ou ao clicar em testar no painel do Supabase), mostrará a data e o resultado da execução.
