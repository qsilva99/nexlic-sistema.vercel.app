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
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua_chave_anon_publica_supabase
```

- `GEMINI_API_KEY`: chave server-side do Google Gemini para análise de editais, leitura de certidões, diagnóstico NF-e e Analisador de Oferta.
- `VITE_SUPABASE_URL`: URL do projeto Supabase usada pelo cliente e pelo servidor (`server.ts`) para validar sessões JWT no Supabase Auth.
- `VITE_SUPABASE_ANON_KEY`: chave pública Anon do Supabase usada pelo cliente e pelo servidor (`server.ts`) para `getUser` e verificação de perfil ativo em `perfis_usuarios`.

### Observações de Segurança

- Todas as rotas `/api/*` (exceto `/api/health` e `/api/auth/status`) exigem `Authorization: Bearer <access_token do Supabase>`, validado no servidor via Supabase Auth (`getUser`) e confirmação de usuário ativo na tabela `perfis_usuarios`.
- Rotas administrativas, de usuários, certificados digitais A1 e diagnóstico fiscal/financeiro restringem acesso aos perfis `admin` ou `financeiro` (retornando `403` para `tecnico`).
- A chave `GEMINI_API_KEY` permanece exclusivamente no backend (`server.ts`).
- Consultas ao PNCP e à Receita Federal passam por validação estrita de identificadores para evitar SSRF.

## Banco de Dados e Storage (Supabase)

1. Crie o bucket de Storage público/autenticado `documentos-nfs` para armazenamento de XMLs, PDFs de NF-e, editais e certidões.
2. Garanta as tabelas esperadas pelo workspace:
   - `perfis_usuarios` (controle de acesso RBAC: `admin`, `financeiro`, `tecnico`, status `ativo`)
   - `licitacoes_data_show` (ou fallback `licitacoes`)
   - `estoque_itens`
   - `fornecedores`
   - `financeiro_lancamentos` (também armazena configurações globais e histórico do Analisador de Oferta)
   - `certidoes` (documentos obrigatórios e complementares do cofre)
   - `auditoria_logs`
3. Ative `supabase_realtime` para sincronização imediata entre os sócios e equipe.

## Execução Local

```bash
npm install
npm run dev
```

Build de produção:

```bash
npm run build
npm start
```
