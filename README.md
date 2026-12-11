# NEXLIC — Gestão Inteligente de Licitações Públicas

Plataforma operacional e financeira para prospecção no PNCP, análise de editais (Lei 14.133/2021), precificação e sala de disputa, gestão de contratos, estoque, compras/NF-e e fluxo financeiro com RBAC multiusuário.

## Requisitos

- Node.js 20+
- Projeto Supabase (Auth, PostgreSQL + Realtime, Storage)
- Chave de API Gemini (`GEMINI_API_KEY`) para recursos de leitura de editais, certidões, rejeições fiscais e analisador de ofertas (opcionais — o sistema continua funcional em modo manual sem IA).

## Variáveis de Ambiente (Secrets)

Configure os seguintes Secrets no ambiente do servidor / Settings > Secrets (sem expor chaves privadas como `GEMINI_API_KEY` no cliente):

```env
GEMINI_API_KEY=sua_chave_gemini_server_side
GEMINI_MODEL=gemini-4-hydrogen
GEMINI_MODEL_FALLBACK=gemini-3.1-flash-lite
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua_chave_anon_ou_sb_publishable
APP_URL=https://seu-dominio-ou-preview
CORS_ORIGIN=https://seu-dominio-ou-preview
PORT=3000
```

- `GEMINI_API_KEY`: chave server-side do Google Gemini para análise de editais, leitura de certidões, diagnóstico NF-e e Analisador de Oferta.
- `GEMINI_MODEL` / `GEMINI_MODEL_FALLBACK`: modelos Gemini configuráveis (padrão ativo `gemini-4-hydrogen` com fallback automático para `gemini-3.1-flash-lite` em caso de `404/NOT_FOUND`).
- `VITE_SUPABASE_URL`: URL base do projeto Supabase (`https://<ref>.supabase.co`, sem `/rest/v1`).
- `VITE_SUPABASE_ANON_KEY`: chave pública `sb_publishable_...` ou JWT `anon` do Supabase (nunca cole `sb_secret_` / `service_role` no cliente). Caso configurada no navegador em **Configurar**, a configuração salva no `localStorage` tem prioridade sobre `VITE_*`.
- `APP_URL` / `CORS_ORIGIN`: origens permitidas pelo CORS em produção (além da própria origem do servidor e `localhost`).
- Variáveis opcionais para integrações server-side: `BANK_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXLIC_CRON_SECRET`, `DOU_OPEN_DATA_FEED_URL` (feed XML oficial de dados abertos do DOU/Imprensa Nacional).

### Observações de Segurança e Robustez

- Todas as rotas `/api/*` (exceto `/api/health`, `/api/auth/status` e `/api/webhooks/bank` autenticado por HMAC/secret) exigem `Authorization: Bearer <access_token do Supabase>`, validado no servidor via Supabase Auth (`getUser`) e confirmação de usuário ativo na tabela `perfis_usuarios`.
- Rotas administrativas, de usuários, certificados digitais A1 e diagnóstico fiscal/financeiro restringem acesso aos perfis `admin` ou `financeiro` (retornando `403` para `tecnico`).
- A chave `GEMINI_API_KEY` permanece exclusivamente no backend (`server.ts`).
- `helmet` e `cors` restritivo (sem curinga `*`) protegem as respostas e origens permitidas.
- `express-rate-limit` protege `/api/*` (120 req/min por IP) e aplica limites mais estritos em `/api/pncp`, `/api/receita`, `/api/robot`, `/api/webhooks` e `/api/agenda/ics`.
- O feed de calendário `GET /api/agenda/ics/:token` autentica por token aleatório de alta entropia armazenado apenas como hash SHA-256 em `agenda_ics_tokens`, respeita RBAC do titular (`tecnico` não recebe valores financeiros ou garantias no `.ics`) e pode ser revogado a qualquer momento na **Agenda Unificada**.
- O limite padrão de corpo JSON é `1 MB`; o limite ampliado (`25 MB`) é restrito exclusivamente às rotas de upload/leitura documental (`/api/analyze-bid`, `/api/read-compliance-doc`, `/api/tender/extract-requirements`, `/api/offer-analyzer/analyze`, `/api/certificate/inspect`).
- Consultas ao PNCP e à Receita Federal passam por validação estrita de identificadores para evitar SSRF.

### Módulos Operacionais & Governança
- **Agenda Unificada & Feed .ics**: Calendário mensal/semanal/diário integrando sessões, impugnações, certidões, vigências de atas/contratos, entregas, vencimentos financeiros, garantias e defesas, com alertas D-7/D-3/D-1 no Hub de Notificações.
- **Comentários e @Menções Compartilhados**: Thread única multiusuário (`comentarios`) para licitações, tarefas, atas, certidões e documentos, com histórico de leitura e notificações instantâneas.
- **Funil Kanban & Taxa de Conversão**: Quadro em 7 estágios em *Esteira Integrada* com valor ponderado por probabilidade, taxa de conversão por órgão/modalidade e motivo obrigatório ao perder/cancelar.
- **Alçadas de Aprovação de Propostas**: Regras de margem líquida mínima, teto global e desconto máximo sobre o edital com bloqueio de exportação fora de alçada e fila de aprovação (`financeiro`/`admin`).
- **Playbooks Automáticos Pós-Evento**: Criação idempotente de checklists em dias úteis (`addBusinessDays`) ao disparar ganho de licitação, ata assinada, empenho recebido, entrega atrasada ou penalidade recebida.
- **Inteligência de Mercado & Radar Avançado**: Monitor de Diários Oficiais (Querido Diário + XML DOU), Estimador de Lance Vencedor (mediana, P25–P75 e tendência), Radar de Contratos de Terceiros Vencendo (D-180/D-120/D-90), Radar de PCA (PNCP) integrado ao CRM de Órgãos e Fluxo de Adesão a Ata (Carona) com limites editáveis e minuta DOCX.

## Banco de Dados e Storage (Supabase)

1. Crie o bucket de Storage público/autenticado `documentos-nfs` para armazenamento de XMLs, PDFs de NF-e, editais e certidões.
2. Execute as migrações SQL em `supabase/migrations/` no SQL Editor do Supabase (`perfis_usuarios`, `licitacoes`, `estoque_itens`, `fornecedores`, `financeiro_lancamentos`, `certidoes`, `auditoria_logs`, `produtos`, `precos_observados`, `empresas`, entre outras).
3. Ative `supabase_realtime` para sincronização imediata entre os sócios e equipe.

## Execução Local (Desenvolvimento)

```bash
npm install
npm run dev
```

O comando `npm run dev` inicia o Express na porta `3000` com o Vite acoplado como middleware de desenvolvimento.

## Passo a Passo de Deploy (Produção)

1. **Instale as dependências no servidor de destino** (inclui `tsx` e `cross-env` em `dependencies` para execução direta do `server.ts` em produção):

```bash
npm install
```

2. **Configure as variáveis de ambiente** no provedor/painel (Secrets):
   - Obrigatórias para login e IA: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `GEMINI_API_KEY`.
   - Recomendadas para produção: `APP_URL`, `CORS_ORIGIN`, `PORT=3000` (e `BANK_WEBHOOK_SECRET` / `NEXLIC_CRON_SECRET` se utilizar webhooks ou robô agendado).

3. **Valide tipos, testes e gere o bundle estático (`dist/`)**:

```bash
npx tsc --noEmit
npm test
npm run build
```

4. **Inicie o servidor em modo produção**:

```bash
npm start
```

O script `npm start` executa `cross-env NODE_ENV=production tsx server.ts`, sobe a API `/api/*` e serve automaticamente o frontend compilado de `dist/` com fallback SPA somente para rotas fora de `/api/*`.

5. **Valide após subir**:
   - Acesse `GET /api/health` e confirme `ok: true`, `geminiReachable: true` e `supabaseKeyDiagnostics` sem erros de formato ou projeto.
   - Na tela de login, confira o status verde de conexão Supabase (ou clique em **Testar conexão**).

