import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase";
import {
  INITIAL_ARP_CONTRACTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_COMPANY,
  INITIAL_COMPLIANCE_DOCS,
  INITIAL_FINANCIAL_RECORDS,
  INITIAL_INVENTORY,
  INITIAL_PORTAL_FEES,
  INITIAL_TENDERS,
  INITIAL_USERS,
} from "../data/seed";
import type {
  ActiveRole,
  ArpContract,
  AuditLog,
  CompanyProfile,
  ComplianceDoc,
  DigitalCertificateInfo,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  IssuedNfe,
  PortalFee,
  RbacUser,
  Supplier,
  Tender,
} from "../types";

export const BOOTSTRAPPED_ADMIN_EMAIL = "q.silva99@gmail.com";

const DEFAULT_ROLE_PINS: Record<ActiveRole, string> = {
  admin: "102030",
  financeiro: "102031",
  tecnico: "102032",
};

const PBKDF2_ITERATIONS = 100000;

export interface WorkspaceContext {
  workspaceId: string;
  ownerUid: string;
}

export interface WorkspaceSnapshotCallbacks {
  onWorkspaceMeta: (meta: {
    company: CompanyProfile;
    monthlyBillingGoal: number;
    monthlyProfitGoal: number;
    globalParams: GlobalParams;
    certificateMeta: DigitalCertificateInfo | null;
  }) => void;
  onTenders: (tenders: Tender[]) => void;
  onSuppliers: (suppliers: Supplier[]) => void;
  onComplianceDocs: (docs: ComplianceDoc[]) => void;
  onFinancialRecords: (records: FinancialRecord[]) => void;
  onIssuedNfes: (nfes: IssuedNfe[]) => void;
  onPortalFees: (fees: PortalFee[]) => void;
  onTeamMembers: (members: RbacUser[]) => void;
  onAuditLogs: (logs: AuditLog[]) => void;
  onInventory: (items: InventoryItem[]) => void;
  onArpContracts: (contracts: ArpContract[]) => void;
  onError: (err: Error) => void;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  const arr = new Uint8Array(clean.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

async function derivePinHashHex(pin: string, saltHex: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const saltBytes = fromHex(saltHex);
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return toHex(new Uint8Array(derived));
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 128);
  return cleaned || `id-${Date.now()}`;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (typeof val !== "object" || val === null) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function sanitizeForFirestore<T>(input: T): T {
  if (input === null || input === undefined) {
    return input;
  }
  if (Array.isArray(input)) {
    return input
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (isPlainObject(input)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return input;
}

function truncateStr(val: unknown, maxLen: number): string {
  return String(val ?? "").slice(0, maxLen);
}

function prepareTenderPayload(tender: Tender, ownerUid: string, isNew: boolean) {
  const base = sanitizeForFirestore({
    id: sanitizeId(tender.id),
    ownerUid,
    orgao: truncateStr(tender.orgao || "Órgão Público", 300),
    numeroPregao: truncateStr(tender.numeroPregao || "Processo", 120),
    portal: truncateStr(tender.portal || "Compras.gov.br", 100),
    objeto: truncateStr(tender.objeto || "Objeto", 4000),
    dataSessao: truncateStr(tender.dataSessao, 64),
    prazoImpugnacao: truncateStr(tender.prazoImpugnacao, 64),
    valorEstimado: Math.max(0, Number(tender.valorEstimado) || 0),
    ...(tender.categoria ? { categoria: truncateStr(tender.categoria, 120) } : {}),
    criterioJulgamento: truncateStr(tender.criterioJulgamento || "Menor Preço por Item", 150),
    status: tender.status,
    resultado: truncateStr(tender.resultado || "Em Andamento", 80),
    valorFinalVencedor: Number(tender.valorFinalVencedor) || 0,
    observacaoFinanceiro: truncateStr(tender.observacaoFinanceiro, 1000),
    aprovadoPor: truncateStr(tender.aprovadoPor, 150),
    dataAprovacao: truncateStr(tender.dataAprovacao, 64),
    empenho: tender.empenho,
    dossieDisputa: (tender.dossieDisputa || []).slice(0, 30),
    historicoLances: (tender.historicoLances || []).slice(0, 100),
    riscos: tender.riscos,
    itens: (tender.itens || []).slice(0, 200),
    updatedAt: serverTimestamp(),
  });
  return isNew ? { ...base, createdAt: serverTimestamp() } : base;
}

function prepareSupplierPayload(sup: Supplier, ownerUid: string, isNew: boolean) {
  const base = sanitizeForFirestore({
    id: sanitizeId(sup.id),
    ownerUid,
    razaoSocial: truncateStr(sup.razaoSocial || sup.nomeFantasia || "Fornecedor", 250),
    nomeFantasia: truncateStr(sup.nomeFantasia || sup.razaoSocial || "Fornecedor", 250),
    cnpj: truncateStr(sup.cnpj, 32),
    categoria: truncateStr(sup.categoria, 120),
    whatsapp: truncateStr(sup.whatsapp, 40),
    cidadeUf: truncateStr(sup.cidadeUf, 120),
    prazoEntrega: truncateStr(sup.prazoEntrega, 80),
    avaliacao: Math.min(5, Math.max(0, Number(sup.avaliacao) || 5)),
    produtos: (sup.produtos || []).slice(0, 200),
    ocorrencias: (sup.ocorrencias || []).slice(0, 100),
    updatedAt: serverTimestamp(),
  });
  return isNew ? { ...base, createdAt: serverTimestamp() } : base;
}

function prepareComplianceDocPayload(docItem: ComplianceDoc, ownerUid: string, isNew: boolean) {
  const hasLargeDataUrl =
    typeof docItem.arquivoDataUrl === "string" && docItem.arquivoDataUrl.length > 250000;
  const obsBase = truncateStr(docItem.observacaoLeitura, 900);
  const obsFinal =
    hasLargeDataUrl && !obsBase.includes("limite")
      ? `${obsBase ? obsBase + " | " : ""}Arquivo grande (>250KB): validade e dados salvos na nuvem.`
      : obsBase;

  const payload: Record<string, unknown> = {
    id: sanitizeId(docItem.id),
    ownerUid,
    nome: truncateStr(docItem.nome || "Documento", 250),
    emissao: truncateStr(docItem.emissao || new Date().toISOString().slice(0, 10), 32),
    validade: truncateStr(docItem.validade || new Date().toISOString().slice(0, 10), 32),
    orgaoEmissor: truncateStr(docItem.orgaoEmissor || "Órgão Emissor", 200),
    updatedAt: serverTimestamp(),
  };

  if (docItem.categoria) payload.categoria = truncateStr(docItem.categoria, 80);
  if (docItem.arquivoNome) payload.arquivoNome = truncateStr(docItem.arquivoNome, 255);
  if (docItem.arquivoPath) payload.arquivoPath = truncateStr(docItem.arquivoPath, 500);
  if (docItem.arquivoDataUrl && !hasLargeDataUrl) {
    payload.arquivoDataUrl = docItem.arquivoDataUrl;
  }
  if (docItem.codigoAutenticacao) {
    payload.codigoAutenticacao = truncateStr(docItem.codigoAutenticacao, 200);
  }
  if (obsFinal) {
    payload.observacaoLeitura = truncateStr(obsFinal, 1000);
  }

  return isNew ? { ...payload, createdAt: serverTimestamp() } : payload;
}

function prepareFinancialRecordPayload(rec: FinancialRecord, ownerUid: string, isNew: boolean) {
  const payload: Record<string, unknown> = sanitizeForFirestore({
    id: sanitizeId(rec.id),
    ownerUid,
    licitacaoId: truncateStr(rec.licitacaoId, 128),
    numeroPregao: truncateStr(rec.numeroPregao || "Processo", 150),
    orgao: truncateStr(rec.orgao || "Órgão", 250),
    fornecedor: truncateStr(rec.fornecedor || "Fornecedor", 250),
    itensCobertos: truncateStr(rec.itensCobertos, 2000),
    garantiaMeses: Number(rec.garantiaMeses) || 0,
    numeroNfCompra: truncateStr(rec.numeroNfCompra, 64),
    nfCompraNome: truncateStr(rec.nfCompraNome, 255),
    numeroNfVenda: truncateStr(rec.numeroNfVenda, 64),
    nfVendaNome: truncateStr(rec.nfVendaNome, 255),
    numeroEmpenho: truncateStr(rec.numeroEmpenho, 100),
    valorVenda: Math.max(0, Number(rec.valorVenda) || 0),
    valorCompra: Math.max(0, Number(rec.valorCompra) || 0),
    freteTotal: Number(rec.freteTotal) || 0,
    custoParticipacao: Number(rec.custoParticipacao) || 0,
    impostosValor: Number(rec.impostosValor) || 0,
    statusRecebimento: truncateStr(rec.statusRecebimento || "Aguardando", 80),
    dataRegistro: truncateStr(rec.dataRegistro || new Date().toISOString().slice(0, 10), 32),
    updatedAt: serverTimestamp(),
  });
  if (rec.dataEntregaAtesto) payload.dataEntregaAtesto = truncateStr(rec.dataEntregaAtesto, 32);
  if (rec.prazoPagamentoDias !== undefined) {
    payload.prazoPagamentoDias = Math.min(365, Math.max(0, Number(rec.prazoPagamentoDias) || 30));
  }
  if (rec.categoria) payload.categoria = truncateStr(rec.categoria, 120);
  return isNew ? { ...payload, createdAt: serverTimestamp() } : payload;
}

function prepareIssuedNfePayload(nfe: IssuedNfe, ownerUid: string, isNew: boolean) {
  const payload: Record<string, unknown> = sanitizeForFirestore({
    id: sanitizeId(nfe.id),
    ownerUid,
    numero: truncateStr(nfe.numero || "1", 32),
    serie: truncateStr(nfe.serie || "1", 16),
    modelo: nfe.modelo === "NFS-e" ? "NFS-e" : "55",
    ambiente: nfe.ambiente || "Homologação",
    finalidade: truncateStr(nfe.finalidade, 64),
    naturezaOperacao: truncateStr(nfe.naturezaOperacao, 200),
    cfopPrincipal: truncateStr(nfe.cfopPrincipal, 16),
    dataEmissao: truncateStr(nfe.dataEmissao, 64),
    chaveAcesso: truncateStr(nfe.chaveAcesso, 64),
    protocolo: truncateStr(nfe.protocolo, 64),
    status: nfe.status,
    licitacaoId: truncateStr(nfe.licitacaoId, 128),
    numeroPregao: truncateStr(nfe.numeroPregao, 150),
    numeroEmpenho: truncateStr(nfe.numeroEmpenho, 100),
    destinatarioNome: truncateStr(nfe.destinatarioNome || "Destinatário", 250),
    destinatarioCnpj: truncateStr(nfe.destinatarioCnpj, 32),
    destinatarioIe: truncateStr(nfe.destinatarioIe, 32),
    destinatarioEndereco: truncateStr(nfe.destinatarioEndereco, 300),
    destinatarioMunicipio: truncateStr(nfe.destinatarioMunicipio, 120),
    destinatarioUf: truncateStr(nfe.destinatarioUf, 8),
    destinatarioCep: truncateStr(nfe.destinatarioCep, 16),
    modalidadeFrete: truncateStr(nfe.modalidadeFrete, 64),
    transportadoraNome: truncateStr(nfe.transportadoraNome, 200),
    transportadoraCnpj: truncateStr(nfe.transportadoraCnpj, 32),
    volumes: Number(nfe.volumes) || 0,
    pesoBrutoKg: Number(nfe.pesoBrutoKg) || 0,
    formaPagamento: truncateStr(nfe.formaPagamento, 100),
    valorProdutos: Number(nfe.valorProdutos) || 0,
    valorFrete: Number(nfe.valorFrete) || 0,
    valorDesconto: Number(nfe.valorDesconto) || 0,
    valorImpostosEstimados: Number(nfe.valorImpostosEstimados) || 0,
    valorTotal: Math.max(0, Number(nfe.valorTotal) || 0),
    informacoesComplementares: truncateStr(nfe.informacoesComplementares, 2000),
    itens: (nfe.itens || []).slice(0, 100),
    xmlContent: truncateStr(nfe.xmlContent || "<NFe />", 180000),
    updatedAt: serverTimestamp(),
  });
  if (nfe.cartaCorrecao) {
    payload.cartaCorrecao = truncateStr(nfe.cartaCorrecao, 1500);
  }
  return isNew ? { ...payload, createdAt: serverTimestamp() } : payload;
}

function preparePortalFeePayload(fee: PortalFee, ownerUid: string, isNew: boolean) {
  const base = sanitizeForFirestore({
    id: sanitizeId(fee.id),
    ownerUid,
    portal: truncateStr(fee.portal, 120),
    tipo: fee.tipo,
    valor: Math.max(0, Number(fee.valor) || 0),
    observacao: truncateStr(fee.observacao, 500),
    updatedAt: serverTimestamp(),
  });
  return isNew ? { ...base, createdAt: serverTimestamp() } : base;
}

function prepareTeamMemberPayload(member: RbacUser, ownerUid: string, isNew: boolean) {
  const base = sanitizeForFirestore({
    id: sanitizeId(member.id),
    ownerUid,
    nome: truncateStr(member.nome, 150),
    email: truncateStr(member.email, 200),
    whatsapp: truncateStr(member.whatsapp, 40),
    cargo: truncateStr(member.cargo, 120),
    role: member.role,
    isDefaultApprover: Boolean(member.isDefaultApprover),
    updatedAt: serverTimestamp(),
  });
  return isNew ? { ...base, createdAt: serverTimestamp() } : base;
}

function prepareInventoryItemPayload(item: InventoryItem, ownerUid: string, isNew: boolean) {
  const payload: Record<string, unknown> = sanitizeForFirestore({
    id: sanitizeId(item.id),
    ownerUid,
    sku: truncateStr(item.sku || `SKU-${Date.now().toString().slice(-5)}`, 64),
    nome: truncateStr(item.nome || "Material", 250),
    categoria: truncateStr(item.categoria || "Outros", 120),
    unidade: truncateStr(item.unidade || "UN", 24),
    localizacao: truncateStr(item.localizacao || "", 150),
    quantidadeAtual: Math.max(0, Number(item.quantidadeAtual) || 0),
    estoqueMinimo: Math.max(0, Number(item.estoqueMinimo) || 0),
    custoMedioUnitario: Math.max(0, Number(item.custoMedioUnitario) || 0),
    ultimaAtualizacao: truncateStr(item.ultimaAtualizacao || new Date().toISOString(), 64),
    reservas: (item.reservas || []).slice(0, 100),
    movimentacoes: (item.movimentacoes || []).slice(0, 200),
    updatedAt: serverTimestamp(),
  });
  if (item.licitacaoId) payload.licitacaoId = truncateStr(item.licitacaoId, 128);
  if (item.numeroPregao) payload.numeroPregao = truncateStr(item.numeroPregao, 150);
  if (item.nfCompra) payload.nfCompra = truncateStr(item.nfCompra, 64);
  if (item.fornecedorNome) payload.fornecedorNome = truncateStr(item.fornecedorNome, 200);
  return isNew ? { ...payload, createdAt: serverTimestamp() } : payload;
}

function prepareArpContractPayload(contract: ArpContract, ownerUid: string, isNew: boolean) {
  const payload: Record<string, unknown> = sanitizeForFirestore({
    id: sanitizeId(contract.id),
    ownerUid,
    numeroAta: truncateStr(contract.numeroAta || "ARP", 120),
    numeroPregao: truncateStr(contract.numeroPregao || "Pregão", 150),
    orgao: truncateStr(contract.orgao || "Órgão Público", 300),
    objeto: truncateStr(contract.objeto || "Registro de Preços", 2000),
    dataAssinatura: truncateStr(contract.dataAssinatura || new Date().toISOString().slice(0, 10), 32),
    dataVigenciaFim: truncateStr(contract.dataVigenciaFim || new Date().toISOString().slice(0, 10), 32),
    status: contract.status || "Vigente",
    itens: (contract.itens || []).slice(0, 200),
    empenhosParciais: (contract.empenhosParciais || []).slice(0, 200),
    updatedAt: serverTimestamp(),
  });
  if (contract.licitacaoId) payload.licitacaoId = truncateStr(contract.licitacaoId, 128);
  if (contract.cnpjOrgao) payload.cnpjOrgao = truncateStr(contract.cnpjOrgao, 32);
  if (contract.categoria) payload.categoria = truncateStr(contract.categoria, 120);
  return isNew ? { ...payload, createdAt: serverTimestamp() } : payload;
}

export async function ensureWorkspaceInitialized(user: User): Promise<WorkspaceContext> {
  const emailLower = (user.email || "").trim().toLowerCase();
  const isBootstrapped = emailLower === BOOTSTRAPPED_ADMIN_EMAIL;
  const workspaceId = isBootstrapped ? "licitpro-main" : `ws-${sanitizeId(user.uid)}`;

  // 1. Register bootstrapped admin doc if applicable
  if (isBootstrapped) {
    const adminRef = doc(db, "admins", user.uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: user.uid,
          email: user.email || BOOTSTRAPPED_ADMIN_EMAIL,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `admins/${user.uid}`);
    }
  }

  // 2. Ensure private user profile doc exists
  const userRef = doc(db, "users", user.uid);
  try {
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: user.email || "",
        displayName: user.displayName || user.email || "Usuário NEXLIC",
        workspaceId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }

  // 3. Check / initialize workspace root document
  const wsRef = doc(db, "workspaces", workspaceId);
  let ownerUid = user.uid;
  try {
    const wsSnap = await getDoc(wsRef);
    if (!wsSnap.exists()) {
      await setDoc(wsRef, {
        id: workspaceId,
        ownerUid: user.uid,
        monthlyBillingGoal: 50000,
        monthlyProfitGoal: 12000,
        company: sanitizeForFirestore(INITIAL_COMPANY),
        globalParams: { defaultImposto: 6.0, defaultMargem: 18.0 },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const wsData = wsSnap.data() as { ownerUid?: string };
      if (wsData.ownerUid) {
        ownerUid = wsData.ownerUid;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}`);
  }

  // 3b. Seed initial operational collections if not yet seeded (handles partial init recovery too)
  const sentinelFeeRef = doc(db, "workspaces", workspaceId, "portalFees", "pf-1");
  let needsInitialSeed = false;
  try {
    const sentinelSnap = await getDoc(sentinelFeeRef);
    needsInitialSeed = !sentinelSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `workspaces/${workspaceId}/portalFees/pf-1`);
  }

  if (needsInitialSeed) {
    for (const tender of INITIAL_TENDERS) {
      const id = sanitizeId(tender.id);
      const ref = doc(db, "workspaces", workspaceId, "tenders", id);
      try {
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, prepareTenderPayload(tender, ownerUid, true));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/tenders/${id}`);
      }
    }
    for (const complianceDoc of INITIAL_COMPLIANCE_DOCS) {
      const id = sanitizeId(complianceDoc.id);
      const ref = doc(db, "workspaces", workspaceId, "complianceDocs", id);
      try {
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, prepareComplianceDocPayload(complianceDoc, ownerUid, true));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/complianceDocs/${id}`);
      }
    }
    for (const rec of INITIAL_FINANCIAL_RECORDS) {
      const id = sanitizeId(rec.id);
      const ref = doc(db, "workspaces", workspaceId, "financialRecords", id);
      try {
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, prepareFinancialRecordPayload(rec, ownerUid, true));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/financialRecords/${id}`);
      }
    }
    for (const fee of INITIAL_PORTAL_FEES) {
      const id = sanitizeId(fee.id);
      const ref = doc(db, "workspaces", workspaceId, "portalFees", id);
      try {
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, preparePortalFeePayload(fee, ownerUid, true));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/portalFees/${id}`);
      }
    }
    for (const member of INITIAL_USERS) {
      const id = sanitizeId(member.id);
      const ref = doc(db, "workspaces", workspaceId, "teamMembers", id);
      try {
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, prepareTeamMemberPayload(member, ownerUid, true));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/teamMembers/${id}`);
      }
    }
    for (const log of INITIAL_AUDIT_LOGS) {
      const id = sanitizeId(log.id);
      const ref = doc(db, "workspaces", workspaceId, "auditLogs", id);
      try {
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, {
            id,
            ownerUid,
            timestamp: truncateStr(log.timestamp, 64),
            user: truncateStr(log.user, 150),
            role: log.role,
            process: truncateStr(log.process, 200),
            action: truncateStr(log.action, 1000),
            createdAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/auditLogs/${id}`);
      }
    }
    for (const invItem of INITIAL_INVENTORY) {
      const id = sanitizeId(invItem.id);
      const ref = doc(db, "workspaces", workspaceId, "inventory", id);
      try {
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, prepareInventoryItemPayload(invItem, ownerUid, true));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/inventory/${id}`);
      }
    }
  }

  // 3b-bis. Seed starter ARP contracts if arpContracts subcollection is currently empty
  try {
    const arpSnap = await getDocs(
      query(collection(db, "workspaces", workspaceId, "arpContracts"), where("ownerUid", "==", ownerUid))
    );
    if (arpSnap.empty) {
      for (const arp of INITIAL_ARP_CONTRACTS) {
        const id = sanitizeId(arp.id);
        const ref = doc(db, "workspaces", workspaceId, "arpContracts", id);
        if (!(await getDoc(ref)).exists()) {
          await setDoc(ref, prepareArpContractPayload(arp, ownerUid, true));
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `workspaces/${workspaceId}/arpContracts`);
  }

  // 3c. Remove legacy Gestor Financeiro / Gestor Técnico members if present in Firestore
  for (const legacyId of ["u2", "u3", "u-financeiro", "u-tecnico"]) {
    const legacyRef = doc(db, "workspaces", workspaceId, "teamMembers", legacyId);
    try {
      if ((await getDoc(legacyRef)).exists()) {
        await deleteDoc(legacyRef);
      }
    } catch {
      // Non-blocking cleanup
    }
  }

  // 4. Ensure all 3 profile PIN hashes exist in Firestore
  const roles: ActiveRole[] = ["admin", "financeiro", "tecnico"];
  for (const role of roles) {
    const pinRef = doc(db, "workspaces", workspaceId, "pins", role);
    try {
      const snap = await getDoc(pinRef);
      if (!snap.exists()) {
        const saltHex = toHex(crypto.getRandomValues(new Uint8Array(16)));
        const pinHash = await derivePinHashHex(DEFAULT_ROLE_PINS[role], saltHex, PBKDF2_ITERATIONS);
        await setDoc(pinRef, {
          role,
          pinHash,
          salt: saltHex,
          iterations: PBKDF2_ITERATIONS,
          ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}/pins/${role}`);
    }
  }

  return { workspaceId, ownerUid };
}

export async function verifyWorkspacePin(
  workspaceId: string,
  pin: string,
  requestedRole?: ActiveRole
): Promise<ActiveRole | null> {
  const candidates: ActiveRole[] = requestedRole
    ? [requestedRole]
    : ["admin", "financeiro", "tecnico"];

  for (const role of candidates) {
    const path = `workspaces/${workspaceId}/pins/${role}`;
    try {
      const snap = await getDoc(doc(db, "workspaces", workspaceId, "pins", role));
      if (!snap.exists()) continue;
      const data = snap.data() as {
        pinHash?: string;
        salt?: string;
        iterations?: number;
      };
      if (!data.pinHash || !data.salt) continue;
      const computed = await derivePinHashHex(
        pin,
        data.salt,
        Number(data.iterations) || PBKDF2_ITERATIONS
      );
      if (timingSafeHexEqual(computed, data.pinHash)) {
        return role;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }
  return null;
}

export async function updateWorkspacePinInFirestore(
  ctx: WorkspaceContext,
  callerRole: ActiveRole,
  targetRole: ActiveRole,
  currentPin: string | undefined,
  newPin: string
): Promise<{ ok: boolean; error?: string }> {
  if (!/^\d{4,12}$/.test(newPin)) {
    return { ok: false, error: "O novo PIN deve conter entre 4 e 12 dígitos numéricos." };
  }
  if (callerRole !== "admin" && targetRole !== callerRole) {
    return { ok: false, error: "Você só pode alterar o PIN do seu próprio perfil." };
  }

  if (callerRole !== "admin" || targetRole === callerRole) {
    if (!currentPin) {
      return { ok: false, error: "Informe o PIN atual do perfil." };
    }
    const matched = await verifyWorkspacePin(ctx.workspaceId, currentPin, targetRole);
    if (!matched) {
      return { ok: false, error: "PIN atual incorreto." };
    }
  }

  // Guarantee unique PIN across the 3 profiles
  const otherRoles = (["admin", "financeiro", "tecnico"] as ActiveRole[]).filter(
    (r) => r !== targetRole
  );
  for (const other of otherRoles) {
    const duplicate = await verifyWorkspacePin(ctx.workspaceId, newPin, other);
    if (duplicate) {
      return {
        ok: false,
        error: "Este PIN já está em uso por outro perfil. Escolha um PIN exclusivo.",
      };
    }
  }

  const saltHex = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const pinHash = await derivePinHashHex(newPin, saltHex, PBKDF2_ITERATIONS);
  const path = `workspaces/${ctx.workspaceId}/pins/${targetRole}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "pins", targetRole), {
      pinHash,
      salt: saltHex,
      iterations: PBKDF2_ITERATIONS,
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeWorkspace(
  ctx: WorkspaceContext,
  callbacks: WorkspaceSnapshotCallbacks
): () => void {
  const unsubs: Unsubscribe[] = [];
  const { workspaceId, ownerUid } = ctx;

  // Root workspace config
  const wsPath = `workspaces/${workspaceId}`;
  unsubs.push(
    onSnapshot(
      doc(db, "workspaces", workspaceId),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as {
          company?: CompanyProfile;
          monthlyBillingGoal?: number;
          monthlyProfitGoal?: number;
          globalParams?: GlobalParams;
          certificateMeta?: DigitalCertificateInfo | null;
        };
        callbacks.onWorkspaceMeta({
          company: d.company || INITIAL_COMPANY,
          monthlyBillingGoal: Number(d.monthlyBillingGoal ?? 50000),
          monthlyProfitGoal: Number(d.monthlyProfitGoal ?? 12000),
          globalParams: d.globalParams || { defaultImposto: 6.0, defaultMargem: 18.0 },
          certificateMeta: d.certificateMeta || null,
        });
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, wsPath);
        } catch (wrapped) {
          callbacks.onError(wrapped as Error);
        }
      }
    )
  );

  const subscribeCol = <T>(
    colName: string,
    handler: (items: T[]) => void
  ) => {
    const colPath = `workspaces/${workspaceId}/${colName}`;
    const q = query(collection(db, "workspaces", workspaceId, colName), where("ownerUid", "==", ownerUid));
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as T);
          handler(rows);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, colPath);
          } catch (wrapped) {
            callbacks.onError(wrapped as Error);
          }
        }
      )
    );
  };

  subscribeCol<Tender>("tenders", (rows) => {
    rows.sort((a, b) => (b.dataSessao || "").localeCompare(a.dataSessao || ""));
    callbacks.onTenders(rows);
  });

  subscribeCol<Supplier>("suppliers", (rows) => {
    rows.sort((a, b) => (a.nomeFantasia || "").localeCompare(b.nomeFantasia || ""));
    callbacks.onSuppliers(rows);
  });

  subscribeCol<ComplianceDoc>("complianceDocs", (rows) => {
    rows.sort((a, b) => (a.validade || "").localeCompare(b.validade || ""));
    callbacks.onComplianceDocs(rows);
  });

  subscribeCol<FinancialRecord>("financialRecords", (rows) => {
    rows.sort((a, b) => (b.dataRegistro || "").localeCompare(a.dataRegistro || ""));
    callbacks.onFinancialRecords(rows);
  });

  subscribeCol<IssuedNfe>("issuedNfes", (rows) => {
    rows.sort((a, b) => (b.dataEmissao || "").localeCompare(a.dataEmissao || ""));
    callbacks.onIssuedNfes(rows);
  });

  subscribeCol<PortalFee>("portalFees", (rows) => {
    rows.sort((a, b) => (a.id || "").localeCompare(b.id || ""));
    callbacks.onPortalFees(rows);
  });

  subscribeCol<RbacUser>("teamMembers", (rows) => {
    const filtered = rows.filter(
      (r) =>
        r.role === "admin" &&
        r.id !== "u2" &&
        r.id !== "u3" &&
        r.id !== "u-financeiro" &&
        r.id !== "u-tecnico"
    );
    filtered.sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
    callbacks.onTeamMembers(filtered);
  });

  subscribeCol<AuditLog>("auditLogs", (rows) => {
    rows.sort((a, b) => (b.timestamp || "").localeCompare(a.timestamp || ""));
    callbacks.onAuditLogs(rows);
  });

  subscribeCol<InventoryItem>("inventory", (rows) => {
    rows.sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
    callbacks.onInventory(rows);
  });

  subscribeCol<ArpContract>("arpContracts", (rows) => {
    rows.sort((a, b) => (a.dataVigenciaFim || "").localeCompare(b.dataVigenciaFim || ""));
    callbacks.onArpContracts(rows);
  });

  return () => {
    for (const u of unsubs) u();
  };
}

// ============================================================================
// MUTATION HELPERS
// ============================================================================

export async function saveWorkspaceCompany(
  ctx: WorkspaceContext,
  company: CompanyProfile
): Promise<void> {
  const path = `workspaces/${ctx.workspaceId}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId), {
      company: sanitizeForFirestore(company),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveWorkspaceGlobalParams(
  ctx: WorkspaceContext,
  globalParams: GlobalParams
): Promise<void> {
  const path = `workspaces/${ctx.workspaceId}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId), {
      globalParams: sanitizeForFirestore(globalParams),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveWorkspaceBillingGoal(
  ctx: WorkspaceContext,
  monthlyBillingGoal: number
): Promise<void> {
  const path = `workspaces/${ctx.workspaceId}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId), {
      monthlyBillingGoal: Math.max(0, Number(monthlyBillingGoal) || 0),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveWorkspaceProfitGoal(
  ctx: WorkspaceContext,
  monthlyProfitGoal: number
): Promise<void> {
  const path = `workspaces/${ctx.workspaceId}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId), {
      monthlyProfitGoal: Math.max(0, Number(monthlyProfitGoal) || 0),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveWorkspaceCertificateMeta(
  ctx: WorkspaceContext,
  cert: DigitalCertificateInfo | null
): Promise<void> {
  const path = `workspaces/${ctx.workspaceId}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId), {
      certificateMeta: cert ? sanitizeForFirestore(cert) : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createTenderInFirestore(ctx: WorkspaceContext, tender: Tender): Promise<void> {
  const id = sanitizeId(tender.id);
  const path = `workspaces/${ctx.workspaceId}/tenders/${id}`;
  try {
    await setDoc(
      doc(db, "workspaces", ctx.workspaceId, "tenders", id),
      prepareTenderPayload(tender, ctx.ownerUid, true)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTenderInFirestore(
  ctx: WorkspaceContext,
  tenderId: string,
  patch: Partial<Tender>
): Promise<void> {
  const id = sanitizeId(tenderId);
  const path = `workspaces/${ctx.workspaceId}/tenders/${id}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "tenders", id), {
      ...sanitizeForFirestore(patch),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createSupplierInFirestore(ctx: WorkspaceContext, sup: Supplier): Promise<void> {
  const id = sanitizeId(sup.id);
  const path = `workspaces/${ctx.workspaceId}/suppliers/${id}`;
  try {
    await setDoc(
      doc(db, "workspaces", ctx.workspaceId, "suppliers", id),
      prepareSupplierPayload(sup, ctx.ownerUid, true)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSupplierInFirestore(
  ctx: WorkspaceContext,
  supplierId: string,
  patch: Partial<Supplier>
): Promise<void> {
  const id = sanitizeId(supplierId);
  const path = `workspaces/${ctx.workspaceId}/suppliers/${id}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "suppliers", id), {
      ...sanitizeForFirestore(patch),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSupplierInFirestore(
  ctx: WorkspaceContext,
  supplierId: string
): Promise<void> {
  const id = sanitizeId(supplierId);
  const path = `workspaces/${ctx.workspaceId}/suppliers/${id}`;
  try {
    await deleteDoc(doc(db, "workspaces", ctx.workspaceId, "suppliers", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertComplianceDocInFirestore(
  ctx: WorkspaceContext,
  docItem: ComplianceDoc,
  isNew: boolean
): Promise<void> {
  const id = sanitizeId(docItem.id);
  const path = `workspaces/${ctx.workspaceId}/complianceDocs/${id}`;
  try {
    if (isNew) {
      await setDoc(
        doc(db, "workspaces", ctx.workspaceId, "complianceDocs", id),
        prepareComplianceDocPayload(docItem, ctx.ownerUid, true)
      );
    } else {
      const payload = prepareComplianceDocPayload(docItem, ctx.ownerUid, false);
      delete payload.id;
      delete payload.ownerUid;
      await updateDoc(doc(db, "workspaces", ctx.workspaceId, "complianceDocs", id), payload);
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateComplianceValidityInFirestore(
  ctx: WorkspaceContext,
  docId: string,
  validade: string
): Promise<void> {
  const id = sanitizeId(docId);
  const path = `workspaces/${ctx.workspaceId}/complianceDocs/${id}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "complianceDocs", id), {
      validade: truncateStr(validade, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateComplianceCategoryInFirestore(
  ctx: WorkspaceContext,
  docId: string,
  categoria: string
): Promise<void> {
  const id = sanitizeId(docId);
  const path = `workspaces/${ctx.workspaceId}/complianceDocs/${id}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "complianceDocs", id), {
      categoria: truncateStr(categoria, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteComplianceDocInFirestore(
  ctx: WorkspaceContext,
  docId: string
): Promise<void> {
  const id = sanitizeId(docId);
  const path = `workspaces/${ctx.workspaceId}/complianceDocs/${id}`;
  try {
    await deleteDoc(doc(db, "workspaces", ctx.workspaceId, "complianceDocs", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createFinancialRecordInFirestore(
  ctx: WorkspaceContext,
  rec: FinancialRecord
): Promise<void> {
  const id = sanitizeId(rec.id);
  const path = `workspaces/${ctx.workspaceId}/financialRecords/${id}`;
  try {
    await setDoc(
      doc(db, "workspaces", ctx.workspaceId, "financialRecords", id),
      prepareFinancialRecordPayload(rec, ctx.ownerUid, true)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFinancialStatusInFirestore(
  ctx: WorkspaceContext,
  recordId: string,
  statusRecebimento: string
): Promise<void> {
  const id = sanitizeId(recordId);
  const path = `workspaces/${ctx.workspaceId}/financialRecords/${id}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "financialRecords", id), {
      statusRecebimento: truncateStr(statusRecebimento, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateFinancialRecordInFirestore(
  ctx: WorkspaceContext,
  recordId: string,
  patch: Partial<Pick<FinancialRecord, "statusRecebimento" | "dataEntregaAtesto" | "prazoPagamentoDias">>
): Promise<void> {
  const id = sanitizeId(recordId);
  const path = `workspaces/${ctx.workspaceId}/financialRecords/${id}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.statusRecebimento !== undefined) {
      clean.statusRecebimento = truncateStr(patch.statusRecebimento, 80);
    }
    if (patch.dataEntregaAtesto !== undefined) {
      clean.dataEntregaAtesto = truncateStr(patch.dataEntregaAtesto, 32);
    }
    if (patch.prazoPagamentoDias !== undefined) {
      clean.prazoPagamentoDias = Math.min(365, Math.max(0, Number(patch.prazoPagamentoDias) || 30));
    }
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "financialRecords", id), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createIssuedNfeInFirestore(
  ctx: WorkspaceContext,
  nfe: IssuedNfe
): Promise<void> {
  const id = sanitizeId(nfe.id);
  const path = `workspaces/${ctx.workspaceId}/issuedNfes/${id}`;
  try {
    await setDoc(
      doc(db, "workspaces", ctx.workspaceId, "issuedNfes", id),
      prepareIssuedNfePayload(nfe, ctx.ownerUid, true)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateIssuedNfeInFirestore(
  ctx: WorkspaceContext,
  nfeId: string,
  patch: Partial<IssuedNfe>
): Promise<void> {
  const id = sanitizeId(nfeId);
  const path = `workspaces/${ctx.workspaceId}/issuedNfes/${id}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "issuedNfes", id), {
      ...sanitizeForFirestore(patch),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePortalFeeInFirestore(
  ctx: WorkspaceContext,
  feeId: string,
  patch: Partial<PortalFee>
): Promise<void> {
  const id = sanitizeId(feeId);
  const path = `workspaces/${ctx.workspaceId}/portalFees/${id}`;
  try {
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "portalFees", id), {
      ...sanitizeForFirestore(patch),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createTeamMemberInFirestore(
  ctx: WorkspaceContext,
  member: RbacUser
): Promise<void> {
  const id = sanitizeId(member.id);
  const path = `workspaces/${ctx.workspaceId}/teamMembers/${id}`;
  try {
    await setDoc(
      doc(db, "workspaces", ctx.workspaceId, "teamMembers", id),
      prepareTeamMemberPayload(member, ctx.ownerUid, true)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTeamMemberInFirestore(
  ctx: WorkspaceContext,
  memberId: string
): Promise<void> {
  const id = sanitizeId(memberId);
  const path = `workspaces/${ctx.workspaceId}/teamMembers/${id}`;
  try {
    await deleteDoc(doc(db, "workspaces", ctx.workspaceId, "teamMembers", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function appendAuditLogInFirestore(
  ctx: WorkspaceContext,
  entry: AuditLog
): Promise<void> {
  const id = sanitizeId(entry.id);
  const path = `workspaces/${ctx.workspaceId}/auditLogs/${id}`;
  try {
    await setDoc(doc(db, "workspaces", ctx.workspaceId, "auditLogs", id), {
      id,
      ownerUid: ctx.ownerUid,
      timestamp: truncateStr(entry.timestamp, 64),
      user: truncateStr(entry.user, 150),
      role: entry.role,
      process: truncateStr(entry.process, 200),
      action: truncateStr(entry.action, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createInventoryItemInFirestore(
  ctx: WorkspaceContext,
  item: InventoryItem
): Promise<void> {
  const id = sanitizeId(item.id);
  const path = `workspaces/${ctx.workspaceId}/inventory/${id}`;
  try {
    await setDoc(
      doc(db, "workspaces", ctx.workspaceId, "inventory", id),
      prepareInventoryItemPayload(item, ctx.ownerUid, true)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInventoryItemInFirestore(
  ctx: WorkspaceContext,
  itemId: string,
  patch: Partial<InventoryItem>
): Promise<void> {
  const id = sanitizeId(itemId);
  const path = `workspaces/${ctx.workspaceId}/inventory/${id}`;
  try {
    const cleanPatch = sanitizeForFirestore({
      ...patch,
      updatedAt: serverTimestamp(),
    }) as Record<string, unknown>;
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "inventory", id), cleanPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInventoryItemInFirestore(
  ctx: WorkspaceContext,
  itemId: string
): Promise<void> {
  const id = sanitizeId(itemId);
  const path = `workspaces/${ctx.workspaceId}/inventory/${id}`;
  try {
    await deleteDoc(doc(db, "workspaces", ctx.workspaceId, "inventory", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createArpContractInFirestore(
  ctx: WorkspaceContext,
  contract: ArpContract
): Promise<void> {
  const id = sanitizeId(contract.id);
  const path = `workspaces/${ctx.workspaceId}/arpContracts/${id}`;
  try {
    await setDoc(
      doc(db, "workspaces", ctx.workspaceId, "arpContracts", id),
      prepareArpContractPayload(contract, ctx.ownerUid, true)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateArpContractInFirestore(
  ctx: WorkspaceContext,
  contractId: string,
  patch: Partial<ArpContract>
): Promise<void> {
  const id = sanitizeId(contractId);
  const path = `workspaces/${ctx.workspaceId}/arpContracts/${id}`;
  try {
    const cleanPatch = sanitizeForFirestore({
      ...patch,
      updatedAt: serverTimestamp(),
    }) as Record<string, unknown>;
    await updateDoc(doc(db, "workspaces", ctx.workspaceId, "arpContracts", id), cleanPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteArpContractInFirestore(
  ctx: WorkspaceContext,
  contractId: string
): Promise<void> {
  const id = sanitizeId(contractId);
  const path = `workspaces/${ctx.workspaceId}/arpContracts/${id}`;
  try {
    await deleteDoc(doc(db, "workspaces", ctx.workspaceId, "arpContracts", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
