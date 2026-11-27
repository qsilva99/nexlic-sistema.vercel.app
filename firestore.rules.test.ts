/**
 * Phase 0 Security Test Specification for LicitPro Firestore Rules.
 * Verifies the "Dirty Dozen" adversarial payloads against the Eight Pillars.
 */
export interface AdversarialCase {
  name: string;
  operation: "get" | "list" | "create" | "update" | "delete";
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: "PERMISSION_DENIED";
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    name: "01. Unauthenticated tender read",
    operation: "get",
    path: "/workspaces/licitpro-main/tenders/lic-101",
    auth: null,
    expected: "PERMISSION_DENIED",
  },
  {
    name: "02. Unverified admin email spoofing",
    operation: "get",
    path: "/workspaces/licitpro-main",
    auth: { uid: "spoof-uid", email: "Q.Silva99@gmail.com", email_verified: false },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "03. Cross-tenant supplier read",
    operation: "get",
    path: "/workspaces/ws-userA/suppliers/sup-1",
    auth: { uid: "userB", email: "userb@example.com", email_verified: true },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "04. Shadow field injection on PinConfig",
    operation: "create",
    path: "/workspaces/licitpro-main/pins/admin",
    auth: { uid: "admin-uid", email: "Q.Silva99@gmail.com", email_verified: true },
    payload: {
      role: "admin",
      pinHash: "0123456789abcdef0123456789abcdef",
      salt: "0123456789abcdef",
      iterations: 100000,
      ownerUid: "admin-uid",
      ghostAdminFlag: true,
    },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "05. ID Poisoning (>128 chars)",
    operation: "create",
    path: `/workspaces/licitpro-main/tenders/${"x".repeat(200)}`,
    auth: { uid: "admin-uid", email: "Q.Silva99@gmail.com", email_verified: true },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "06. OwnerUid spoofing on Supplier create",
    operation: "create",
    path: "/workspaces/ws-userB/suppliers/sup-1",
    auth: { uid: "userB", email: "userb@example.com", email_verified: true },
    payload: {
      id: "sup-1",
      ownerUid: "userA",
      razaoSocial: "Fornecedor Teste",
      nomeFantasia: "Fornecedor",
      produtos: [],
      ocorrencias: [],
    },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "07. Immutable ownerUid mutation on FinancialRecord update",
    operation: "update",
    path: "/workspaces/ws-userB/financialRecords/fin-1",
    auth: { uid: "userB", email: "userb@example.com", email_verified: true },
    payload: {
      ownerUid: "attacker-uid",
      statusRecebimento: "Pago",
    },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "08. Client-forged createdAt timestamp on create",
    operation: "create",
    path: "/workspaces/ws-userB/complianceDocs/doc-1",
    auth: { uid: "userB", email: "userb@example.com", email_verified: true },
    payload: {
      id: "doc-1",
      ownerUid: "userB",
      nome: "CND Federal",
      emissao: "2026-01-01",
      validade: "2027-01-01",
      orgaoEmissor: "RFB",
      createdAt: "2020-01-01T00:00:00Z",
      updatedAt: "2020-01-01T00:00:00Z",
    },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "09. Cross-user PII read in /users",
    operation: "get",
    path: "/users/userA",
    auth: { uid: "userB", email: "userb@example.com", email_verified: true },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "10. Cross-user list query scraping on /users",
    operation: "list",
    path: "/users",
    auth: { uid: "userB", email: "userb@example.com", email_verified: true },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "11. Terminal state bypass on cancelled IssuedNfe",
    operation: "update",
    path: "/workspaces/ws-userB/issuedNfes/nfe-1",
    auth: { uid: "userB", email: "userb@example.com", email_verified: true },
    payload: {
      status: "Emitida (Pronta p/ SEFAZ)",
    },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "12. Audit log tampering / deletion",
    operation: "delete",
    path: "/workspaces/licitpro-main/auditLogs/log-1",
    auth: { uid: "admin-uid", email: "Q.Silva99@gmail.com", email_verified: true },
    expected: "PERMISSION_DENIED",
  },
];
