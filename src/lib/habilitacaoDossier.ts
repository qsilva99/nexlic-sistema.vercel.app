import JSZip from "jszip";
import {
  ensureMandatoryComplianceDocs,
  getComplianceDocSemaphore,
  getDefaultLei14133Requirements,
} from "../data/seed";
import {
  formatLocalDateBR,
  formatLocalDateTimeBR,
  parseLocalDateEndOfDay,
  todayLocalISO,
  toLocalISO,
} from "./dates";
import { exportUnifiedDeclarationAsDocxBlob } from "./docxExport";
import { newId } from "./ids";
import { safeParseApiResponse } from "./safeApiFetch";
import { getSupabaseClient } from "./supabaseClient";
import { SUPABASE_STORAGE_BUCKET } from "../services/supabaseSync";
import type {
  CompanyProfile,
  ComplianceDoc,
  Tender,
  TenderRequirement,
} from "../types";

export interface SanctionsCheckClientResult {
  cnpj: string;
  consultadoEm: string;
  fonte: string;
  status: "ok" | "needs_credentials" | "error";
  impedimentoEncontrado: boolean | null;
  registrosCeis: Array<Record<string, unknown>>;
  registrosCnep: Array<Record<string, unknown>>;
  mensagem: string;
}

export interface ComplianceGateEvaluationItem {
  req: TenderRequirement;
  doc?: ComplianceDoc;
  status: "ok" | "missing" | "expired" | "expiring_before_session";
  reason?: string;
}

export interface ComplianceGateResult {
  passed: boolean;
  blockedCount: number;
  blockingReasons: string[];
  missingDocs: string[];
  expiredDocs: string[];
  cguWarning: string | null;
  evaluations: ComplianceGateEvaluationItem[];
}

export interface ConsolidatedDossierZipResult {
  fileName: string;
  includedCount: number;
  includedFiles: string[];
  missingDocs: string[];
  skippedDownloads: string[];
}

function normalizeStr(s: string): string {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function sanitizeFilenameSegment(input: string, maxLen = 48): string {
  const clean = normalizeStr(input)
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (clean || "documento").slice(0, maxLen);
}

export function matchVaultDocForRequirement(
  req: TenderRequirement,
  vaultDocs: ComplianceDoc[]
): ComplianceDoc | undefined {
  if (req.documentoSugeridoId) {
    const direct = vaultDocs.find((d) => d.id === req.documentoSugeridoId);
    if (direct) return direct;
  }
  const target = normalizeStr(`${req.titulo} ${req.descricao}`);
  if (target.includes("fgts") || target.includes("crf")) {
    return vaultDocs.find((d) => d.id === "fixed-doc-fgts");
  }
  if (target.includes("trabalhista") || target.includes("cndt")) {
    return vaultDocs.find((d) => d.id === "fixed-doc-cndt");
  }
  if (
    target.includes("federal") ||
    target.includes("pgfn") ||
    target.includes("receita") ||
    target.includes("inss")
  ) {
    return vaultDocs.find((d) => d.id === "fixed-doc-federal");
  }
  if (target.includes("estadual") || target.includes("icms") || target.includes("sefaz")) {
    return vaultDocs.find((d) => d.id === "fixed-doc-estadual-ba");
  }
  if (target.includes("municipal") || target.includes("iss") || target.includes("mobiliaria")) {
    return vaultDocs.find((d) => d.id === "fixed-doc-municipal");
  }
  if (
    target.includes("contrato social") ||
    target.includes("cartao cnpj") ||
    target.includes("ato constitutivo") ||
    req.categoria === "Habilitação Jurídica"
  ) {
    return vaultDocs.find((d) => d.id === "fixed-doc-contrato-cnpj");
  }

  const words = target
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);
  return vaultDocs.find((d) => {
    const dn = normalizeStr(`${d.nome} ${d.orgaoEmissor}`);
    const hits = words.filter((w) => dn.includes(w));
    return hits.length >= 2;
  });
}

export function evaluateTenderComplianceGate(params: {
  tender: Tender;
  complianceDocs: ComplianceDoc[];
  nowMs?: number;
  sanctionsCheck?: SanctionsCheckClientResult | null;
}): ComplianceGateResult {
  const { tender, complianceDocs, nowMs = Date.now(), sanctionsCheck } = params;
  const vaultDocs = ensureMandatoryComplianceDocs(complianceDocs);
  const reqs: TenderRequirement[] =
    tender.exigenciasEdital && tender.exigenciasEdital.length > 0
      ? tender.exigenciasEdital
      : getDefaultLei14133Requirements();

  const sessionIso = toLocalISO(tender.dataSessao);
  const sessionEndMs = sessionIso ? parseLocalDateEndOfDay(sessionIso)?.getTime() ?? null : null;

  const evaluations: ComplianceGateEvaluationItem[] = [];
  const blockingReasons: string[] = [];
  const missingDocs: string[] = [];
  const expiredDocs: string[] = [];
  const checkedMandatoryDocIds = new Set<string>();

  const checkDocStatus = (
    label: string,
    doc: ComplianceDoc | undefined,
    isMandatory: boolean
  ): ComplianceGateEvaluationItem["status"] => {
    const sem = doc ? getComplianceDocSemaphore(doc) : null;
    if (!doc || !sem?.hasFile) {
      if (isMandatory) {
        missingDocs.push(label);
        blockingReasons.push(`Ausente ou sem arquivo no Cofre: ${label}`);
      }
      return "missing";
    }

    if (doc.validade) {
      const valIso = toLocalISO(doc.validade);
      const valMs = valIso ? parseLocalDateEndOfDay(valIso)?.getTime() ?? NaN : NaN;
      if (Number.isFinite(valMs)) {
        if (valMs < nowMs) {
          if (isMandatory) {
            expiredDocs.push(`${doc.nome} (venceu em ${formatLocalDateBR(doc.validade)})`);
            blockingReasons.push(
              `Certidão vencida: ${doc.nome} (validade ${formatLocalDateBR(doc.validade)})`
            );
          }
          return "expired";
        }
        if (sessionEndMs !== null && valMs < sessionEndMs) {
          if (isMandatory) {
            expiredDocs.push(
              `${doc.nome} (vence em ${formatLocalDateBR(doc.validade)}, antes da sessão ${formatLocalDateBR(sessionIso)})`
            );
            blockingReasons.push(
              `Validade insuficiente para a sessão: ${doc.nome} vence em ${formatLocalDateBR(doc.validade)} (sessão em ${formatLocalDateBR(sessionIso)})`
            );
          }
          return "expiring_before_session";
        }
      }
    }

    return "ok";
  };

  for (const req of reqs) {
    const doc = matchVaultDocForRequirement(req, vaultDocs);
    if (doc) checkedMandatoryDocIds.add(doc.id);
    const status = checkDocStatus(req.titulo, doc, req.obrigatorio);
    evaluations.push({
      req,
      doc,
      status,
      reason:
        status === "missing"
          ? "Documento não anexado no Cofre"
          : status === "expired"
            ? "Certidão vencida"
            : status === "expiring_before_session"
              ? "Vence antes da data da sessão"
              : undefined,
    });
  }

  // Garante verificação de todas as certidões obrigatórias fixas mesmo se o edital tiver exigências customizadas
  for (const mandatoryDoc of vaultDocs) {
    if (!mandatoryDoc.obrigatorioFixo || checkedMandatoryDocIds.has(mandatoryDoc.id)) continue;
    checkDocStatus(mandatoryDoc.nome, mandatoryDoc, true);
  }

  let cguWarning: string | null = null;
  if (sanctionsCheck) {
    if (sanctionsCheck.status === "ok" && sanctionsCheck.impedimentoEncontrado === true) {
      blockingReasons.push(
        `Sanção administrativa ativa detectada no CEIS/CNEP (${sanctionsCheck.registrosCeis.length} CEIS / ${sanctionsCheck.registrosCnep.length} CNEP).`
      );
    } else if (sanctionsCheck.status === "needs_credentials") {
      cguWarning =
        "PORTAL_TRANSPARENCIA_API_KEY ausente no servidor — consulta CEIS/CNEP requer verificação manual no Portal da Transparência.";
    }
  }

  const dedupedReasons = Array.from(new Set(blockingReasons));

  return {
    passed: dedupedReasons.length === 0,
    blockedCount: dedupedReasons.length,
    blockingReasons: dedupedReasons,
    missingDocs: Array.from(new Set(missingDocs)),
    expiredDocs: Array.from(new Set(expiredDocs)),
    cguWarning,
    evaluations,
  };
}

export async function fetchComplianceSanctionsViaApi(
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>,
  cnpjRaw: string
): Promise<SanctionsCheckClientResult> {
  const cnpj = String(cnpjRaw || "").replace(/\D/g, "");
  if (cnpj.length !== 14) {
    return {
      cnpj,
      consultadoEm: new Date().toISOString(),
      fonte: "CGU Portal da Transparência",
      status: "error",
      impedimentoEncontrado: null,
      registrosCeis: [],
      registrosCnep: [],
      mensagem: "Cadastre um CNPJ válido com 14 dígitos no perfil da empresa antes de consultar CEIS/CNEP.",
    };
  }

  const response = await apiFetch("/api/connectors/compliance-sanctions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cnpj }),
  });

  try {
    return await safeParseApiResponse<SanctionsCheckClientResult>(response, {
      defaultError: "Erro ao consultar Portal da Transparência (CGU)",
    });
  } catch (err) {
    return {
      cnpj,
      consultadoEm: new Date().toISOString(),
      fonte: "CGU Portal da Transparência",
      status: "error",
      impedimentoEncontrado: null,
      registrosCeis: [],
      registrosCnep: [],
      mensagem: err instanceof Error ? err.message : "Falha ao consultar sanções no servidor.",
    };
  }
}

function decodeDataUrlBytes(dataUrl: string): { bytes: Uint8Array; ext: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const b64 = match[2];
  const binaryStr = atob(b64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const ext = mime.includes("pdf")
    ? "pdf"
    : mime.includes("png")
      ? "png"
      : mime.includes("jpeg") || mime.includes("jpg")
        ? "jpg"
        : mime.includes("webp")
          ? "webp"
          : mime.includes("text")
            ? "txt"
            : "bin";
  return { bytes, ext };
}

function inferExtensionFromNameOrPath(name?: string, path?: string, fallback = "pdf"): string {
  const raw = (name || path || "").trim().toLowerCase();
  const dotIdx = raw.lastIndexOf(".");
  if (dotIdx !== -1 && dotIdx < raw.length - 1) {
    const ext = raw.slice(dotIdx + 1).replace(/[^a-z0-9]/g, "");
    if (ext && ext.length <= 6) return ext;
  }
  return fallback;
}

async function resolveComplianceDocRawBytes(
  doc: ComplianceDoc
): Promise<{ bytes: Uint8Array; ext: string } | null> {
  if (doc.arquivoPath) {
    const client = getSupabaseClient();
    if (client) {
      const { data, error } = await client.storage
        .from(SUPABASE_STORAGE_BUCKET)
        .download(doc.arquivoPath);
      if (!error && data) {
        const buffer = await data.arrayBuffer();
        const ext = inferExtensionFromNameOrPath(doc.arquivoNome, doc.arquivoPath, "pdf");
        return { bytes: new Uint8Array(buffer), ext };
      }
    }
  }

  if (doc.arquivoDataUrl) {
    const decoded = decodeDataUrlBytes(doc.arquivoDataUrl);
    if (decoded) {
      const ext = inferExtensionFromNameOrPath(doc.arquivoNome, doc.arquivoPath, decoded.ext);
      return { bytes: decoded.bytes, ext };
    }
  }

  return null;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function exportConsolidatedHabilitacaoZip(params: {
  tender: Tender;
  company: CompanyProfile;
  complianceDocs: ComplianceDoc[];
  sanctionsCheck?: SanctionsCheckClientResult | null;
}): Promise<ConsolidatedDossierZipResult> {
  const { tender, company, complianceDocs, sanctionsCheck } = params;
  const zip = new JSZip();
  const vaultDocs = ensureMandatoryComplianceDocs(complianceDocs);
  const reqs: TenderRequirement[] =
    tender.exigenciasEdital && tender.exigenciasEdital.length > 0
      ? tender.exigenciasEdital
      : getDefaultLei14133Requirements();

  const seenDocIds = new Set<string>();
  const orderedDocs: Array<{ label: string; doc: ComplianceDoc }> = [];
  const missingDocs: string[] = [];

  for (const req of reqs) {
    const doc = matchVaultDocForRequirement(req, vaultDocs);
    const sem = doc ? getComplianceDocSemaphore(doc) : null;
    if (!doc || !sem?.hasFile) {
      missingDocs.push(`${req.titulo} (${req.obrigatorio ? "Obrigatório" : "Opcional"})`);
      continue;
    }
    if (!seenDocIds.has(doc.id)) {
      seenDocIds.add(doc.id);
      orderedDocs.push({ label: req.titulo || doc.nome, doc });
    }
  }

  // Inclui demais documentos anexados do cofre obrigatório que não tenham sido mapeados diretamente
  for (const doc of vaultDocs) {
    const sem = getComplianceDocSemaphore(doc);
    if (doc.obrigatorioFixo && sem.hasFile && !seenDocIds.has(doc.id)) {
      seenDocIds.add(doc.id);
      orderedDocs.push({ label: doc.nome, doc });
    }
  }

  const includedFiles: string[] = [];
  const skippedDownloads: string[] = [];
  let seq = 1;

  for (const entry of orderedDocs) {
    try {
      const resolved = await resolveComplianceDocRawBytes(entry.doc);
      if (!resolved || resolved.bytes.byteLength === 0) {
        skippedDownloads.push(`${entry.doc.nome} (sem bytes acessíveis)`);
        continue;
      }
      const prefix = String(seq).padStart(2, "0");
      seq += 1;
      const fileSlug = sanitizeFilenameSegment(entry.doc.nome || entry.label, 44);
      const entryName = `${prefix}_${fileSlug}.${resolved.ext}`;
      // Grava os bytes originais exatamente como enviados ao Cofre sem alterar PDF/imagem
      zip.file(entryName, resolved.bytes, { binary: true });
      includedFiles.push(entryName);
    } catch (err) {
      skippedDownloads.push(
        `${entry.doc.nome} (${err instanceof Error ? err.message : "erro ao baixar"})`
      );
    }
  }

  const pregaoSafe = sanitizeFilenameSegment(tender.numeroPregao || tender.id, 36);
  try {
    const declBlob = await exportUnifiedDeclarationAsDocxBlob(tender, company);
    const declBuffer = await declBlob.arrayBuffer();
    const declName = `99_Declaracao_Unificada_${pregaoSafe}.docx`;
    zip.file(declName, declBuffer, { binary: true });
    includedFiles.push(declName);
  } catch (err) {
    skippedDownloads.push(
      `Declaração Unificada DOCX (${err instanceof Error ? err.message : "falha ao gerar"})`
    );
  }

  const cguLine = sanctionsCheck
    ? sanctionsCheck.status === "ok"
      ? `CGU CEIS/CNEP: ${sanctionsCheck.impedimentoEncontrado ? "COM APONTAMENTO" : "NADA CONSTA"} (consultado em ${formatLocalDateTimeBR(sanctionsCheck.consultadoEm)})`
      : sanctionsCheck.status === "needs_credentials"
        ? "CGU CEIS/CNEP: PORTAL_TRANSPARENCIA_API_KEY não configurada no servidor — realizar conferência manual em https://portaldatransparencia.gov.br/"
        : `CGU CEIS/CNEP: Erro na consulta (${sanctionsCheck.mensagem})`
    : "CGU CEIS/CNEP: Consulta não executada nesta sessão — verifique manualmente antes do protocolo.";

  const summaryLines = [
    "NEXLIC — DOSSIÊ CONSOLIDADO DE HABILITAÇÃO",
    "============================================================",
    `Pregão / Processo: ${tender.numeroPregao}`,
    `Órgão: ${tender.orgao}`,
    `Portal: ${tender.portal}`,
    `Data da Sessão: ${tender.dataSessao ? formatLocalDateBR(tender.dataSessao) : "Não definida"}`,
    `Licitante: ${company.razaoSocial} | CNPJ: ${company.cnpj || "-"}`,
    `Gerado em (America/Bahia): ${formatLocalDateTimeBR(new Date())} (${todayLocalISO()})`,
    "",
    cguLine,
    "",
    `DOCUMENTOS INCLUÍDOS NO PACOTE (${includedFiles.length}):`,
    ...includedFiles.map((f) => `  [OK] ${f}`),
    "",
    `EXIGÊNCIAS SEM DOCUMENTO NO COFRE (${missingDocs.length}):`,
    ...(missingDocs.length > 0
      ? missingDocs.map((m) => `  [PENDENTE] ${m}`)
      : ["  Nenhuma pendência detectada no checklist."]),
    "",
    ...(skippedDownloads.length > 0
      ? [
          `FALHAS DE LEITURA NO STORAGE (${skippedDownloads.length}):`,
          ...skippedDownloads.map((s) => `  [AVISO] ${s}`),
        ]
      : []),
  ];

  zip.file("00_Resumo_Checklist_Habilitacao.txt", summaryLines.join("\n"));

  const zipBlob = await zip.generateAsync({ type: "blob" });
  const zipFileName = `Dossie_Habilitacao_${pregaoSafe}.zip`;
  triggerBlobDownload(zipBlob, zipFileName);

  return {
    fileName: zipFileName,
    includedCount: includedFiles.length,
    includedFiles,
    missingDocs,
    skippedDownloads,
  };
}

export async function recordComplianceGateOverrideInSupabase(params: {
  empresaId: string;
  tender: Tender;
  actorId: string;
  actorName: string;
  justificativa: string;
  pendencias: string[];
  cguStatus?: string;
}): Promise<void> {
  try {
    const client = getSupabaseClient();
    if (!client) return;
    await client.from("compliance_gate_overrides").insert({
      id: newId(),
      empresa_id: params.empresaId,
      licitacao_id: params.tender.id,
      numero_pregao: params.tender.numeroPregao || "",
      aprovado_por_id: params.actorId || "",
      aprovado_por_nome: params.actorName || "Administrador",
      justificativa: params.justificativa.trim(),
      pendencias: params.pendencias,
      cgu_status: params.cguStatus || "",
    });
  } catch {
    // Registro de trilha complementar não interrompe o fluxo caso offline
  }
}
