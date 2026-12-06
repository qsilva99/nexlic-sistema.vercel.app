# Especificação de Segurança — NEXLIC (Supabase Auth + RLS + Multi-Empresa)

## 1. Arquitetura Oficial de Autenticação e Dados
1. **Fonte Única de Verdade**: Supabase Auth (`auth.users`) e PostgreSQL com Row Level Security (`public.*`) são a única fonte oficial de autenticação, perfis RBAC e persistência em nuvem.
2. **Isolamento Multi-Empresa (`empresa_id`)**: Todas as tabelas de negócio carregam `empresa_id uuid` vinculado a `public.empresas`, com escopo automático via `public.nexlic_current_empresa_id()`.
3. **Bootstrap Seguro de Administrador**: Não há e-mail hardcoded no código-fonte. O administrador inicial é configurado via `INITIAL_ADMIN_EMAIL` (variável de ambiente no servidor) ou pelo fluxo de primeiro acesso (`public.nexlic_bootstrap_first_admin` com advisory lock) somente enquanto existirem `0` administradores ativos em `public.perfis_usuarios`.

## 2. Regras RBAC (`admin`, `financeiro`, `tecnico`)
- **`admin`**: Acesso integral a todos os módulos, gestão de empresas, aprovação dupla de exclusão financeira (`exclusao_solicitada` / `aprovacoes_exclusao`), auditoria imutável e gestão de usuários.
- **`financeiro`**: Acesso ao pipeline operacional, Financeiro, NF-e, Compras, Fornecedores, Atas, Documentos e Estoque; bloqueado no módulo de Auditoria Global e na gestão de usuários/administração do sistema.
- **`tecnico`**: Acesso a Radar, Analisador de Editais, Analisador de Ofertas, Sala de Disputa, Estoque, Fornecedores, Documentos, Atas, Tarefas & Alertas, Robô & Automações e Inteligência (sem dados financeiros sensíveis). Bloqueado nas políticas RLS e na interface para `financeiro_lancamentos`, `notas_fiscais`, `nfes_emitidas`, `contas_bancarias_pj`, `pix_eventos`, `auditoria_logs` e campos financeiros sensíveis (`custo`, `margem`, `metas`, `aprovacoes_seguras`).

## 3. Proteções de API e Infraestrutura
- **Rotas Autenticadas**: Toda rota `/api/*` protegida valida o JWT Bearer via Supabase Auth (`requireAuth`) e verifica perfil ativo em `perfis_usuarios`.
- **Webhook Pix**: `/api/webhooks/bank-pix` exige `x-webhook-secret` comparado em tempo constante (`crypto.timingSafeEqual`) com `BANK_WEBHOOK_SECRET`.
- **Segredos e Certificados**: Certificados A1 (`.pfx`/`.p12`) e suas senhas nunca são persistidos em texto puro no cliente ou banco; apenas metadados públicos X.509 são armazenados.
