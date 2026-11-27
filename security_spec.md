# Security Specification — LicitPro Firestore Rules

## 1. Data Invariants
1. **Default-Deny Safety Net**: Every path not explicitly matched is denied (`allow read, write: if false`).
2. **Email Verification Mandate**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Workspace Ownership & Master Gate**: Every subcollection under `/workspaces/{workspaceId}` verifies parent workspace ownership via `get(/databases/$(database)/documents/workspaces/$(workspaceId)).data.ownerUid == request.auth.uid` on single-document reads/writes (`get`, `create`, `update`, `delete`), or `isBootstrappedAdmin()` (`Q.Silva99@gmail.com` with `email_verified == true`).
4. **Secure List Queries (Zero `get()`/`exists()` inside `allow list`)**: Every `allow list` validates `resource.data.ownerUid == request.auth.uid || (isBootstrappedAdmin() && workspaceId == 'licitpro-main')`.
5. **PII Isolation**: `/users/{userId}` and `/workspaces/{workspaceId}/teamMembers/{memberId}` are strictly restricted to owner or admin.
6. **Immutable Fields & Temporal Integrity**: `ownerUid`, `id`, and `createdAt` cannot change after creation; `createdAt == request.time` on create and `updatedAt == request.time` on update.
7. **Terminal State Locking**: `IssuedNfe` documents with `status == 'Cancelada'` cannot be modified except by admin override.
8. **Volumetric Bounds**: Every string has `.size()` caps, IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128`), and arrays have `.size() <= MAX` bounds to prevent Denial-of-Wallet and 1MB document overflow.
9. **No Plaintext Secrets**: `pins/{role}` only accepts salted hex `pinHash` (`>= 32` chars) and `salt` (`>= 16` chars), never raw PIN digits; `certificateMeta` only holds non-secret X.509 public metadata.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: `auth = null` trying `get` or `create` on `/workspaces/licitpro-main/tenders/lic-1` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoofing**: `auth = { uid: 'attacker', token: { email: 'Q.Silva99@gmail.com', email_verified: false } }` trying to read `/workspaces/licitpro-main` -> `PERMISSION_DENIED`.
3. **Cross-Tenant Workspace Hijack**: User B trying to read/write `/workspaces/ws-userA/suppliers/sup-1` -> `PERMISSION_DENIED`.
4. **Shadow / Ghost Field Injection**: Creating a `PinConfig` or `Tender` with an extra `{ isSuperAdmin: true }` field -> `PERMISSION_DENIED` (blocked by `hasOnly`).
5. **ID Poisoning**: Creating a document at `/workspaces/licitpro-main/tenders/${'a'.repeat(300)}` or `bad/id$!` -> `PERMISSION_DENIED` (`isValidId`).
6. **OwnerUid Spoofing on Create**: User B creating a tender inside User B's workspace with `ownerUid: 'userA'` -> `PERMISSION_DENIED`.
7. **Immutable Field Mutation**: Updating `ownerUid` or `createdAt` on an existing `FinancialRecord` -> `PERMISSION_DENIED`.
8. **Client-Forged Timestamp**: Creating or updating a `Supplier` with `createdAt: new Date('2020-01-01')` instead of `serverTimestamp()` -> `PERMISSION_DENIED` (`== request.time`).
9. **PII Cross-User Scrape (`users`)**: User B attempting `get` or `list` on `/users/userA` -> `PERMISSION_DENIED`.
10. **Blanket List Without Owner Match**: Attempting `list` on `/workspaces/ws-userA/tenders` as User B -> `PERMISSION_DENIED`.
11. **Terminal State Bypass (`IssuedNfe`)**: Non-admin attempting to update a cancelled NF-e (`status: 'Cancelada'`) back to `'Emitida (Pronta p/ SEFAZ)'` -> `PERMISSION_DENIED`.
12. **Audit Log Tampering / Deletion**: Any user (non-admin) attempting to `update` or `delete` an immutable entry in `auditLogs` -> `PERMISSION_DENIED`.
