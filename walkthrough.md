# Security Summary

Etapa 1 completed the authentication and access-control hardening across frontend, backend (`server.ts`), and Supabase Row Level Security (`SUPABASE_SETUP_SQL`):

1. **Removed Unauthenticated Local Bypass**:
   - Removed `onQuickEnter` ("Continuar em Modo Local (Sem Supabase)") from `src/components/AuthScreen.tsx` and `src/App.tsx`.
   - Gated all application modules (`Sidebar`, `TopHeader`, `<main>`, and workspace modals) behind `showAuthScreen || !supabaseUser`, defaulting initial/signed-out client state to unauthenticated (`ativo: false`, `role: "tecnico"`) instead of `"admin"`.

2. **Eliminated Legacy PIN & Local `.data/users.json` Flows**:
   - Deleted legacy `src/components/PinModal.tsx`.
   - Removed `DEFAULT_ROLE_PINS`, PBKDF2 PIN seeding, and `verifyWorkspacePin` / `updateWorkspacePinInFirestore` from `src/services/firestoreWorkspace.ts`.
   - Removed `DEFAULT_TEAM_DIRECTORY` (`admin@nexlic.com.br`), `.data/users.json` readers/writers (`readStoredUsers` / `writeStoredUsers`), and local user provisioning from `server.ts`. `GET /api/auth/users` now queries `perfis_usuarios` strictly via the authenticated Supabase client (restricted to `admin`), while `POST` and `DELETE /api/auth/users` return `410 Gone`.

3. **Strict Database-Backed RBAC & Session Lifecycle**:
   - Removed `user_metadata` role fallback in `fetchUserProfileFromSupabase` (`src/services/supabaseSync.ts`). Users authenticated in Supabase Auth without an active row (`ativo === true`) in `perfis_usuarios` are immediately signed out and blocked.
   - Added `recordSupabaseLastAccess` (`ultimo_acesso`) and surfaced `Criado em` and `Último Acesso` in `src/components/CompanyView.tsx` for `admin` governance, alongside existing 30-minute inactivity auto-logout and Supabase password recovery.

4. **Hardened PostgreSQL RLS (`src/lib/supabaseClient.ts`)**:
   - Replaced permissive `using (true)` policies across `financeiro_lancamentos`, `notas_fiscais`, `licitacoes`, `estoque_itens`, `garantias_vendas`, `auditoria_logs`, `certidoes`, and `documentos-nfs` storage with `public.nexlic_is_active_user()` and `public.nexlic_current_role()` checks.
   - Restricted `financeiro_lancamentos` and `notas_fiscais` to `admin` and `financeiro` at database level (preventing `tecnico` access via direct API queries).
   - Restricted `auditoria_logs` to append-only (`INSERT` for active users, `SELECT` exclusively for `admin`, no `UPDATE`/`DELETE` policies).
   - Fixed the `perfis_usuarios` update policy (removed broken `p.perfil` column reference) and scoped self-updates strictly to `ultimo_acesso` without allowing role or status escalation.

## PoC Verification

- **Static & Build Checks**:
  - `grep -rnE "onQuickEnter|PinModal|DEFAULT_ROLE_PINS|readStoredUsers|writeStoredUsers" src server.ts --exclude-dir=node_modules` -> `CLEAN` (zero matches).
  - `npx tsc --noEmit` (`lint_applet`) -> exited with 0 errors.
  - `npm run build` (`compile_applet`) -> succeeded cleanly.
- **Runtime Endpoint Fail-Closed Verification (`http://127.0.0.1:3000` after restart)**:
  - `GET /api/health` -> `200 {"ok":true,"aiConfigured":true,"supabaseAuthConfigured":false,"message":"Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets"}`
  - `GET /api/auth/status` -> `200 {"mode":"supabase-jwt","initialized":false,"supabaseAuthConfigured":false,...}`
  - `GET /api/auth/users` (no auth) -> `503 {"error":"Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets"}` (fail-closed; no fallback to `.data/users.json`)
  - `POST /api/auth/users` (no auth) -> `503` (fail-closed)
  - `GET /api/certificate/status` (no auth) -> `503` (fail-closed)
  - `POST /api/nfe/explain-rejection` (no auth) -> `503` (fail-closed)
  - `GET /api/auth/users` (invalid Bearer token) -> `503` (fail-closed)
  - `GET /api/pncp/opportunities` (forged Bearer token) -> `503` (fail-closed)
