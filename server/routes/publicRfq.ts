import crypto from "crypto";
import { Router, type Response } from "express";
import { createAdminSupabaseClient } from "../middleware/auth.ts";
import { publicRfqRateLimit } from "../middleware/security.ts";
import { resolveAppBaseUrlFromRequest } from "../services/appUrl.ts";
import type { AuthenticatedRequest } from "../types.ts";

export const MAX_PUBLIC_RFQ_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export interface StoredPublicRfqLink {
  id: string;
  empresaId: string;
  tokenHash: string;
  tokenPrefix: string;
  licitacaoId: string;
  numeroPregao: string;
  orgaoNome: string;
  supplierId: string;
  supplierNome: string;
  prazoEntregaLocal: string;
  itens: Array<{
    itemId: string;
    numero: number;
    descricao: string;
    unidade: string;
    qtd: number;
    marcaReferencia?: string;
  }>;
  expiresAt: string;
  revogado: boolean;
  maxRespostas: number;
  usadoCount: number;
  createdBy: string;
  createdAt: string;
}

export interface StoredPublicRfqSubmission {
  id: string;
  linkId: string;
  empresaId: string;
  licitacaoId: string;
  supplierId: string;
  fornecedorNome: string;
  fornecedorCnpj: string;
  fornecedorContato: string;
  prazoEntrega: string;
  validadeDias: number;
  observacoes: string;
  itens: Array<{
    itemId: string;
    numero: number;
    descricao: string;
    unidade: string;
    qtd: number;
    precoUnitario: number;
    freteUnitario: number;
    prazoEntregaItem?: string;
    marcaOfertada?: string;
    observacao?: string;
  }>;
  anexoNome?: string;
  anexoMime?: string;
  anexoTamanhoBytes?: number;
  anexoBase64?: string;
  lgpdConsentimento: boolean;
  createdAt: string;
}

const memoryLinks = new Map<string, StoredPublicRfqLink>();
const memorySubmissions: StoredPublicRfqSubmission[] = [];

export function hashPublicRfqToken(token: string): string {
  return crypto.createHash("sha256").update(String(token || "").trim(), "utf8").digest("hex");
}

export function sanitizePublicRfqItems(rawItens: unknown): StoredPublicRfqLink["itens"] {
  if (!Array.isArray(rawItens)) return [];
  return rawItens
    .map((item, idx) => {
      const obj = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      // Extrai SOMENTE dados técnicos neutros do item. Nunca preços internos, custos, margem ou cotações de concorrentes.
      return {
        itemId: String(obj.itemId || obj.id || `item-${idx + 1}`).slice(0, 80),
        numero: Math.max(1, Math.round(Number(obj.numero) || idx + 1)),
        descricao: String(obj.descricao || "").trim().slice(0, 500),
        unidade: String(obj.unidade || "UN").trim().slice(0, 20),
        qtd: Math.max(0.01, Number(obj.qtd) || 1),
        marcaReferencia: obj.marcaReferencia ? String(obj.marcaReferencia).trim().slice(0, 120) : undefined,
      };
    })
    .filter((it) => it.descricao.length > 0);
}

export function buildPublicRfqPayloadForSupplier(link: StoredPublicRfqLink) {
  return {
    linkId: link.id,
    numeroPregao: link.numeroPregao,
    orgaoNome: link.orgaoNome,
    prazoEntregaLocal: link.prazoEntregaLocal,
    expiresAt: link.expiresAt,
    supplierNome: link.supplierNome,
    itens: sanitizePublicRfqItems(link.itens),
    lgpdAviso:
      "Este portal público coleta exclusivamente os dados necessários para cotação de fornecimento (identificação comercial, preços ofertados, prazo, contato comercial e anexo de proposta), sem exposição de valores internos ou propostas de terceiros.",
  };
}

export function validatePublicRfqAttachment(input: {
  nome?: string;
  mime?: string;
  base64?: string;
}): {
  ok: boolean;
  cleanedBase64?: string;
  sizeBytes?: number;
  safeMime?: string;
  safeName?: string;
  error?: string;
} {
  if (!input.base64) return { ok: true };
  const rawName = String(input.nome || "").trim().slice(0, 160);
  const lower = rawName.toLowerCase();
  if (!lower.endsWith(".pdf") && !lower.endsWith(".xlsx") && !lower.endsWith(".xls")) {
    return { ok: false, error: "Apenas anexos PDF ou planilha XLSX/XLS são permitidos." };
  }

  const cleanB64 = String(input.base64)
    .replace(/^data:[^;]+;base64,/i, "")
    .replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
    return { ok: false, error: "Arquivo anexo em formato base64 inválido." };
  }

  const buf = Buffer.from(cleanB64, "base64");
  if (buf.byteLength === 0) {
    return { ok: false, error: "O arquivo anexo enviado está vazio." };
  }
  if (buf.byteLength > MAX_PUBLIC_RFQ_ATTACHMENT_BYTES) {
    return { ok: false, error: "Anexo excede o limite máximo de 10 MB." };
  }

  const isPdf = buf.subarray(0, 5).toString("ascii") === "%PDF-";
  const isZipXlsx = buf.byteLength >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  const isOleXls = buf.byteLength >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;

  if (lower.endsWith(".pdf") && !isPdf) {
    return { ok: false, error: "Assinatura do arquivo não corresponde a um PDF válido (%PDF-)." };
  }
  if ((lower.endsWith(".xlsx") || lower.endsWith(".xls")) && !isZipXlsx && !isOleXls) {
    return { ok: false, error: "Assinatura do arquivo não corresponde a uma planilha XLSX/XLS válida." };
  }

  const safeMime = lower.endsWith(".pdf")
    ? "application/pdf"
    : lower.endsWith(".xlsx")
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "application/vnd.ms-excel";

  return {
    ok: true,
    cleanedBase64: cleanB64,
    sizeBytes: buf.byteLength,
    safeMime,
    safeName: rawName.replace(/[^a-zA-Z0-9._\-\s]/g, "_"),
  };
}

async function findLinkByToken(token: string): Promise<StoredPublicRfqLink | null> {
  const tokenHash = hashPublicRfqToken(token);
  const admin = createAdminSupabaseClient();
  if (admin) {
    const { data, error } = await admin
      .from("rfq_links_publicos")
      .select("*")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (!error && data) {
      return {
        id: String(data.id),
        empresaId: String(data.empresa_id),
        tokenHash: String(data.token_hash),
        tokenPrefix: String(data.token_prefix),
        licitacaoId: String(data.licitacao_id),
        numeroPregao: String(data.numero_pregao || ""),
        orgaoNome: String(data.orgao_nome || ""),
        supplierId: String(data.supplier_id || ""),
        supplierNome: String(data.supplier_nome || ""),
        prazoEntregaLocal: String(data.prazo_entrega_local || ""),
        itens: sanitizePublicRfqItems(data.itens),
        expiresAt: String(data.expires_at),
        revogado: Boolean(data.revogado),
        maxRespostas: Number(data.max_respostas || 5),
        usadoCount: Number(data.usado_count || 0),
        createdBy: String(data.created_by || ""),
        createdAt: String(data.created_at),
      };
    }
  }
  return memoryLinks.get(tokenHash) || null;
}

function checkLinkUsability(link: StoredPublicRfqLink | null): { ok: boolean; status: number; error?: string } {
  if (!link) return { ok: false, status: 404, error: "Link público de cotação inválido ou não encontrado." };
  if (link.revogado) return { ok: false, status: 410, error: "Este link de cotação foi revogado pelo solicitante." };
  if (Date.now() > new Date(link.expiresAt).getTime()) {
    return { ok: false, status: 410, error: "Prazo de validade deste link de cotação expirado." };
  }
  if (link.usadoCount >= link.maxRespostas) {
    return { ok: false, status: 410, error: "Este link já atingiu o limite máximo de envios permitidos." };
  }
  return { ok: true, status: 200 };
}

export function createPublicRfqRouter() {
  const router = Router();

  // ---- Rotas autenticadas (usuário interno NEXLIC) ----
  router.get("/rfq-links", async (req: AuthenticatedRequest, res: Response) => {
    try {
      const empresaId = String(req.empresaId || "00000000-0000-0000-0000-000000000001");
      const tenderId = req.query.tenderId ? String(req.query.tenderId) : "";
      const admin = createAdminSupabaseClient();
      if (admin) {
        let query = admin
          .from("rfq_links_publicos")
          .select("id, empresa_id, token_prefix, licitacao_id, numero_pregao, orgao_nome, supplier_id, supplier_nome, prazo_entrega_local, itens, expires_at, revogado, max_respostas, usado_count, created_by, created_at")
          .eq("empresa_id", empresaId)
          .order("created_at", { ascending: false })
          .limit(100);
        if (tenderId) query = query.eq("licitacao_id", tenderId);
        const { data, error } = await query;
        if (!error && Array.isArray(data)) {
          res.json({
            links: data.map((row) => ({
              id: String(row.id),
              empresaId: String(row.empresa_id),
              tokenPrefix: String(row.token_prefix),
              licitacaoId: String(row.licitacao_id),
              numeroPregao: String(row.numero_pregao || ""),
              orgaoNome: String(row.orgao_nome || ""),
              supplierId: String(row.supplier_id || ""),
              supplierNome: String(row.supplier_nome || ""),
              prazoEntregaLocal: String(row.prazo_entrega_local || ""),
              itens: sanitizePublicRfqItems(row.itens),
              expiresAt: String(row.expires_at),
              revogado: Boolean(row.revogado),
              maxRespostas: Number(row.max_respostas || 5),
              usadoCount: Number(row.usado_count || 0),
              createdBy: String(row.created_by || ""),
              createdAt: String(row.created_at),
            })),
          });
          return;
        }
      }

      const localLinks = Array.from(memoryLinks.values())
        .filter((l) => l.empresaId === empresaId && (!tenderId || l.licitacaoId === tenderId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ links: localLinks });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao listar links públicos de cotação." });
    }
  });

  router.get("/rfq-links/submissions", async (req: AuthenticatedRequest, res: Response) => {
    try {
      const empresaId = String(req.empresaId || "00000000-0000-0000-0000-000000000001");
      const tenderId = req.query.tenderId ? String(req.query.tenderId) : "";
      const admin = createAdminSupabaseClient();
      if (admin) {
        let query = admin
          .from("rfq_respostas_publicas")
          .select("*")
          .eq("empresa_id", empresaId)
          .order("created_at", { ascending: false })
          .limit(100);
        if (tenderId) query = query.eq("licitacao_id", tenderId);
        const { data, error } = await query;
        if (!error && Array.isArray(data)) {
          res.json({
            submissions: data.map((row) => ({
              id: String(row.id),
              linkId: String(row.link_id),
              empresaId: String(row.empresa_id),
              licitacaoId: String(row.licitacao_id),
              supplierId: String(row.supplier_id || ""),
              fornecedorNome: String(row.fornecedor_nome || ""),
              fornecedorCnpj: String(row.fornecedor_cnpj || ""),
              fornecedorContato: String(row.fornecedor_contato || ""),
              prazoEntrega: String(row.prazo_entrega || ""),
              validadeDias: Number(row.validade_dias || 15),
              observacoes: String(row.observacoes || ""),
              itens: Array.isArray(row.itens) ? row.itens : [],
              anexoNome: row.anexo_nome ? String(row.anexo_nome) : undefined,
              anexoMime: row.anexo_mime ? String(row.anexo_mime) : undefined,
              anexoTamanhoBytes: row.anexo_tamanho_bytes ? Number(row.anexo_tamanho_bytes) : undefined,
              anexoBase64: row.anexo_base64 ? String(row.anexo_base64) : undefined,
              lgpdConsentimento: Boolean(row.lgpd_consentimento),
              createdAt: String(row.created_at),
            })),
          });
          return;
        }
      }

      const local = memorySubmissions.filter(
        (s) => s.empresaId === empresaId && (!tenderId || s.licitacaoId === tenderId)
      );
      res.json({ submissions: local });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao buscar respostas públicas." });
    }
  });

  router.post("/rfq-links", async (req: AuthenticatedRequest, res: Response) => {
    try {
      const empresaId = String(req.empresaId || "00000000-0000-0000-0000-000000000001");
      const body = (req.body || {}) as Record<string, unknown>;
      const licitacaoId = String(body.licitacaoId || "").trim();
      const numeroPregao = String(body.numeroPregao || "").trim().slice(0, 80);
      const orgaoNome = String(body.orgaoNome || "").trim().slice(0, 180);
      const supplierId = String(body.supplierId || "").trim().slice(0, 80);
      const supplierNome = String(body.supplierNome || "Fornecedor convidado").trim().slice(0, 160);
      const prazoEntregaLocal = String(body.prazoEntregaLocal || "").trim().slice(0, 240);
      const validadeHoras = Math.max(1, Math.min(720, Math.round(Number(body.validadeHoras) || 72)));
      const maxRespostas = Math.max(1, Math.min(50, Math.round(Number(body.maxRespostas) || 5)));
      const itens = sanitizePublicRfqItems(body.itens);

      if (!licitacaoId || itens.length === 0) {
        res.status(400).json({ error: "Informe a licitação e ao menos um item técnico para gerar o link público." });
        return;
      }

      // >= 192 bits de entropia aleatória (supera o mínimo de 128 bits)
      const token = crypto.randomBytes(24).toString("base64url");
      const tokenHash = hashPublicRfqToken(token);
      const tokenPrefix = token.slice(0, 8);
      const id = `rfqlink-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + validadeHoras * 3600 * 1000).toISOString();

      const record: StoredPublicRfqLink = {
        id,
        empresaId,
        tokenHash,
        tokenPrefix,
        licitacaoId,
        numeroPregao,
        orgaoNome,
        supplierId,
        supplierNome,
        prazoEntregaLocal,
        itens,
        expiresAt,
        revogado: false,
        maxRespostas,
        usadoCount: 0,
        createdBy: req.authUser?.email || "Usuário NEXLIC",
        createdAt: nowIso,
      };

      memoryLinks.set(tokenHash, record);

      const admin = createAdminSupabaseClient();
      if (admin) {
        await admin.from("rfq_links_publicos").insert({
          id: record.id,
          empresa_id: record.empresaId,
          token_hash: record.tokenHash,
          token_prefix: record.tokenPrefix,
          licitacao_id: record.licitacaoId,
          numero_pregao: record.numeroPregao,
          orgao_nome: record.orgaoNome,
          supplier_id: record.supplierId,
          supplier_nome: record.supplierNome,
          prazo_entrega_local: record.prazoEntregaLocal,
          itens: record.itens,
          expires_at: record.expiresAt,
          revogado: false,
          max_respostas: record.maxRespostas,
          usado_count: 0,
          created_by: record.createdBy,
          created_at: record.createdAt,
        });
      }

      const baseUrl = resolveAppBaseUrlFromRequest(req);
      const publicUrl = `${baseUrl}/cotacao/${token}`;
      res.status(201).json({
        link: {
          ...record,
          tokenHash: undefined,
          publicUrl,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao gerar link público de cotação." });
    }
  });

  router.post("/rfq-links/:id/revoke", async (req: AuthenticatedRequest, res: Response) => {
    try {
      const empresaId = String(req.empresaId || "00000000-0000-0000-0000-000000000001");
      const linkId = String(req.params.id || "").trim();
      for (const [k, v] of memoryLinks.entries()) {
        if (v.id === linkId && v.empresaId === empresaId) {
          memoryLinks.set(k, { ...v, revogado: true });
        }
      }

      const admin = createAdminSupabaseClient();
      if (admin) {
        await admin
          .from("rfq_links_publicos")
          .update({ revogado: true })
          .eq("id", linkId)
          .eq("empresa_id", empresaId);
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao revogar link de cotação." });
    }
  });

  // ---- Rotas públicas para fornecedor convidado (rate limit + token >=128 bits) ----
  router.get("/public/rfq/:token", publicRfqRateLimit, async (req, res: Response) => {
    try {
      const token = String(req.params.token || "").trim();
      if (token.length < 20 || token.length > 128) {
        res.status(400).json({ error: "Token de cotação inválido." });
        return;
      }
      const link = await findLinkByToken(token);
      const check = checkLinkUsability(link);
      if (!check.ok || !link) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      res.json(buildPublicRfqPayloadForSupplier(link));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao abrir portal de cotação." });
    }
  });

  router.post("/public/rfq/:token", publicRfqRateLimit, async (req, res: Response) => {
    try {
      const token = String(req.params.token || "").trim();
      if (token.length < 20 || token.length > 128) {
        res.status(400).json({ error: "Token de cotação inválido." });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;

      // Honeypot anti-bot
      if (String(body.website_url || body.hp_field || "").trim().length > 0) {
        res.status(400).json({ error: "Submissão rejeitada pela verificação anti-robô." });
        return;
      }

      if (body.lgpdConsentimento !== true) {
        res.status(400).json({
          error: "Confirme a ciência LGPD para envio da cotação comercial.",
        });
        return;
      }

      const link = await findLinkByToken(token);
      const check = checkLinkUsability(link);
      if (!check.ok || !link) {
        res.status(check.status).json({ error: check.error });
        return;
      }

      const fornecedorNome = String(body.fornecedorNome || link.supplierNome || "").trim().slice(0, 160);
      const fornecedorCnpj = String(body.fornecedorCnpj || "").trim().slice(0, 24);
      const fornecedorContato = String(body.fornecedorContato || "").trim().slice(0, 160);
      const prazoEntrega = String(body.prazoEntrega || "").trim().slice(0, 120);
      const validadeDias = Math.max(1, Math.min(365, Math.round(Number(body.validadeDias) || 15)));
      const observacoes = String(body.observacoes || "").trim().slice(0, 1000);

      if (!fornecedorNome || !prazoEntrega) {
        res.status(400).json({ error: "Razão social/nome do fornecedor e prazo de entrega são obrigatórios." });
        return;
      }

      const rawItens = Array.isArray(body.itens) ? body.itens : [];
      const linkItemsById = new Map(link.itens.map((it) => [it.itemId, it]));
      const quotedItems: StoredPublicRfqSubmission["itens"] = [];

      for (const raw of rawItens) {
        const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
        const itemId = String(obj.itemId || "");
        const ref = linkItemsById.get(itemId);
        if (!ref) continue;
        const precoUnitario = Number(obj.precoUnitario) || 0;
        const freteUnitario = Math.max(0, Number(obj.freteUnitario) || 0);
        if (precoUnitario <= 0) continue;
        quotedItems.push({
          itemId: ref.itemId,
          numero: ref.numero,
          descricao: ref.descricao,
          unidade: ref.unidade,
          qtd: ref.qtd,
          precoUnitario: Number(precoUnitario.toFixed(4)),
          freteUnitario: Number(freteUnitario.toFixed(4)),
          prazoEntregaItem: obj.prazoEntregaItem ? String(obj.prazoEntregaItem).trim().slice(0, 80) : undefined,
          marcaOfertada: obj.marcaOfertada ? String(obj.marcaOfertada).trim().slice(0, 120) : undefined,
          observacao: obj.observacao ? String(obj.observacao).trim().slice(0, 240) : undefined,
        });
      }

      if (quotedItems.length === 0) {
        res.status(400).json({ error: "Informe preço unitário maior que zero em pelo menos um item." });
        return;
      }

      const attachmentValidation = validatePublicRfqAttachment({
        nome: body.anexoNome ? String(body.anexoNome) : undefined,
        mime: body.anexoMime ? String(body.anexoMime) : undefined,
        base64: body.anexoBase64 ? String(body.anexoBase64) : undefined,
      });
      if (!attachmentValidation.ok) {
        res.status(400).json({ error: attachmentValidation.error });
        return;
      }

      const submission: StoredPublicRfqSubmission = {
        id: `rfqsub-${crypto.randomUUID()}`,
        linkId: link.id,
        empresaId: link.empresaId,
        licitacaoId: link.licitacaoId,
        supplierId: link.supplierId,
        fornecedorNome,
        fornecedorCnpj,
        fornecedorContato,
        prazoEntrega,
        validadeDias,
        observacoes,
        itens: quotedItems,
        anexoNome: attachmentValidation.safeName,
        anexoMime: attachmentValidation.safeMime,
        anexoTamanhoBytes: attachmentValidation.sizeBytes,
        anexoBase64: attachmentValidation.cleanedBase64,
        lgpdConsentimento: true,
        createdAt: new Date().toISOString(),
      };

      memorySubmissions.unshift(submission);
      link.usadoCount += 1;
      memoryLinks.set(link.tokenHash, link);

      const admin = createAdminSupabaseClient();
      if (admin) {
        await admin.from("rfq_respostas_publicas").insert({
          id: submission.id,
          link_id: submission.linkId,
          empresa_id: submission.empresaId,
          licitacao_id: submission.licitacaoId,
          supplier_id: submission.supplierId,
          fornecedor_nome: submission.fornecedorNome,
          fornecedor_cnpj: submission.fornecedorCnpj,
          fornecedor_contato: submission.fornecedorContato,
          prazo_entrega: submission.prazoEntrega,
          validade_dias: submission.validadeDias,
          observacoes: submission.observacoes,
          itens: submission.itens,
          anexo_nome: submission.anexoNome || null,
          anexo_mime: submission.anexoMime || null,
          anexo_tamanho_bytes: submission.anexoTamanhoBytes || null,
          anexo_base64: submission.anexoBase64 || null,
          lgpd_consentimento: true,
          created_at: submission.createdAt,
        });

        await admin
          .from("rfq_links_publicos")
          .update({ usado_count: link.usadoCount })
          .eq("id", link.id);

        await admin.from("auditoria_logs").insert({
          id: `aud-rfq-${crypto.randomUUID().slice(0, 8)}`,
          empresa_id: link.empresaId,
          timestamp: submission.createdAt,
          usuario_nome: fornecedorNome,
          usuario_perfil: "sistema",
          processo: `Cotação Pública • ${link.numeroPregao}`,
          acao: `Fornecedor enviou proposta para ${quotedItems.length} item(ns) via portal público.`,
          modulo: "Fornecedores",
          operacao: "CREATE",
          registro_id: submission.id,
          origem: "api",
          resultado: "sucesso",
        });
      }

      res.status(201).json({
        ok: true,
        submissionId: submission.id,
        protocolo: submission.id.slice(0, 16).toUpperCase(),
        itensCotados: quotedItems.length,
        mensagem: "Cotação registrada com sucesso e encaminhada ao comprador.",
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Erro ao registrar cotação pública." });
    }
  });

  return router;
}
