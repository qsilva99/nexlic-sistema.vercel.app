import crypto from "crypto";
import { Router } from "express";
import { Type } from "@google/genai";
import { requireAuth, requireFinanceiroOrAdmin } from "../middleware/auth.ts";
import { aiRateLimit } from "../middleware/security.ts";
import {
  AiModelError,
  generateModelWithTimeoutAndFallback,
  getAiClient,
  getConfiguredGeminiModels,
  parseModelJson,
  validatePdfBase64Payload,
} from "../services/gemini.ts";
import {
  createOfferAnalysisJob,
  executeOfferAnalysisJob,
  getOfferAnalysisJobForUser,
} from "../services/offerAnalyzerJobs.ts";
import { extractPdfInfoAndText } from "../services/pdfExtractor.ts";
import { resolveAuthorizedEmpresaId } from "../services/tenant.ts";
import {
  buildAiLearnedPreferences,
  extractLearningTokens,
} from "../../src/lib/aiTriageLearningCore.ts";
import { todayLocalISO } from "../../src/lib/dates.ts";
import type { RadarTriageFeedbackEntry } from "../../src/types.ts";
import type { AuthenticatedRequest } from "../types.ts";

export function createAiRouter(): Router {
  const router = Router();

  // Analyze bid / edital (supports raw pasted text, PDF upload base64, or metadata)
  router.post("/analyze-bid", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const {
      editalText,
      organ,
      number,
      portal,
      sessionDate,
      pdfBase64,
      defaultImposto,
      defaultMargem,
    } = req.body ?? {};

    const hasText = typeof editalText === "string" && editalText.trim().length > 0;
    const hasPdf = typeof pdfBase64 === "string" && pdfBase64.length > 0;
    const hasMeta = Boolean(organ && number);

    if (!hasText && !hasPdf && !hasMeta) {
      res.status(400).json({
        error: "Cole o texto do edital ou anexe um arquivo PDF para análise.",
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no painel Settings > Secrets.",
      });
      return;
    }

    try {
      const promptText = `Você é um especialista sênior em licitações públicas brasileiras (Lei 14.133/2021).
Extraia os dados estruturados deste edital/aviso de licitação ou arquivo PDF anexado e gere um termoBusca limpo e curto (para pesquisa no Mercado Livre e Google Shopping) para cada item.

Contexto adicional informado:
- Portal selecionado: ${String(portal || "Compras.gov.br")}
${organ ? `- Órgão: ${String(organ)}` : ""}
${number ? `- Número: ${String(number)}` : ""}
${sessionDate ? `- Data da Sessão: ${String(sessionDate)}` : ""}

${hasText ? `TEXTO DO EDITAL / TERMO DE REFERÊNCIA:\n${String(editalText)}` : ""}`;

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [{ text: promptText }];

      if (hasPdf) {
        const cleanBase64 = validatePdfBase64Payload(pdfBase64, "PDF do edital");
        parts.unshift({
          inlineData: {
            mimeType: "application/pdf",
            data: cleanBase64,
          },
        });
      }

      const { text } = await generateModelWithTimeoutAndFallback(ai, {
        contents: { parts },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              orgao: { type: Type.STRING },
              numeroPregao: { type: Type.STRING },
              objeto: { type: Type.STRING },
              valorEstimado: { type: Type.NUMBER },
              criterioJulgamento: { type: Type.STRING },
              riscos: {
                type: Type.OBJECT,
                properties: {
                  qualificacaoTecnica: { type: Type.STRING },
                  amostras: { type: Type.STRING },
                  entregaGarantia: { type: Type.STRING },
                  alertasCriticos: { type: Type.STRING },
                },
                required: [
                  "qualificacaoTecnica",
                  "amostras",
                  "entregaGarantia",
                  "alertasCriticos",
                ],
              },
              itens: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    numero: { type: Type.NUMBER },
                    descricao: { type: Type.STRING },
                    unidade: { type: Type.STRING },
                    qtd: { type: Type.NUMBER },
                    valorRef: { type: Type.NUMBER },
                    termoBusca: { type: Type.STRING },
                  },
                  required: ["numero", "descricao", "unidade", "qtd", "valorRef", "termoBusca"],
                },
              },
            },
            required: [
              "orgao",
              "numeroPregao",
              "objeto",
              "valorEstimado",
              "criterioJulgamento",
              "riscos",
              "itens",
            ],
          },
        },
      });

      const parsed = parseModelJson(text);
      const imp = Number(defaultImposto) || 6;
      const marg = Number(defaultMargem) || 18;

      const itens = (Array.isArray(parsed.itens) ? parsed.itens : []).map(
        (it: Record<string, unknown>, idx: number) => ({
          id: `it-${Date.now()}-${idx}`,
          numero: Number(it.numero) || idx + 1,
          descricao: String(it.descricao || "Item do edital"),
          unidade: String(it.unidade || "UN"),
          qtd: Number(it.qtd) || 1,
          valorRef: Number(it.valorRef) || 0,
          termoBusca: String(it.termoBusca || String(it.descricao || "").slice(0, 40)),
          custoFornecedor: 0,
          frete: 0,
          impostoPerc: imp,
          margemPerc: marg,
          marcaModelo: "",
          concorrenteAtual: 0,
          meuLanceAtual: 0,
        })
      );

      res.json({
        orgao: String(parsed.orgao || organ || "Órgão Licitante"),
        numeroPregao: String(parsed.numeroPregao || number || "Dispensa / Pregão"),
        objeto: String(parsed.objeto || "Objeto extraído do edital"),
        valorEstimado: Number(parsed.valorEstimado) || 0,
        criterioJulgamento: String(parsed.criterioJulgamento || "Menor Preço por Item"),
        riscos: parsed.riscos || {
          qualificacaoTecnica:
            "Regularidade fiscal completa (Federal, Estadual, Municipal, FGTS e CNDT).",
          amostras: "Confirmar marca e modelo compatíveis na proposta.",
          entregaGarantia: "Conforme Termo de Referência do edital.",
          alertasCriticos: "Conferir prazo de envio de proposta readequada no portal.",
        },
        itens,
      });
    } catch (error) {
      console.error("Erro ao analisar edital com Gemini:", error);
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const message = error instanceof Error ? error.message : "Erro ao processar edital com IA.";
      res.status(status).json({ error: message });
    }
  });

  // Audit marketplace ad compatibility against edital specification
  router.post("/audit-ad", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const { itemDescription, adText } = req.body ?? {};
    if (!itemDescription || !adText) {
      res.status(400).json({ error: "Informe a especificação do edital e o texto do anúncio." });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no painel Settings > Secrets.",
      });
      return;
    }

    try {
      const { text } = await generateModelWithTimeoutAndFallback(ai, {
        contents: `Você é um pregoeiro técnico e analista de licitações especialista na Lei 14.133/2021.
Compare rigorosamente a especificação exigida pelo edital com o anúncio comercial fornecido pelo licitante.
Identifique compatibilidades, divergências de dimensões, voltagem, capacidade, certificação ou risco de desclassificação.

ESPECIFICAÇÃO DO EDITAL:
${String(itemDescription)}

ANÚNCIO DO MERCADO / FORNECEDOR:
${String(adText)}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verdict: {
                type: Type.STRING,
                enum: ["ATENDE 100%", "ATENDE COM RESSALVAS", "NÃO ATENDE"],
              },
              explanation: { type: Type.STRING },
            },
            required: ["verdict", "explanation"],
          },
        },
      });

      const parsed = parseModelJson(text);
      res.json(parsed);
    } catch (error) {
      console.error("Erro ao auditar anúncio com Gemini:", error);
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const message = error instanceof Error ? error.message : "Erro ao auditar compatibilidade.";
      res.status(status).json({ error: message });
    }
  });

  // Read compliance certificate/document with Gemini AI and extract expiration date
  router.post("/read-compliance-doc", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const { fileBase64, mimeType, fileName, docName } = req.body ?? {};
    const allowedMime = [
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp",
      "text/plain",
    ];
    const normalizedMime = String(mimeType || "").toLowerCase();

    if (typeof fileBase64 !== "string" || !fileBase64.length || !allowedMime.includes(normalizedMime)) {
      res.status(400).json({
        error: "Envie um documento válido em PDF, PNG, JPG, WEBP ou TXT.",
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no painel Settings > Secrets.",
      });
      return;
    }

    try {
      const cleanBase64 =
        normalizedMime === "application/pdf"
          ? validatePdfBase64Payload(fileBase64, "PDF da certidão/documento")
          : fileBase64.includes(",")
            ? fileBase64.split(",")[1]
            : fileBase64;
      const promptText = `Você é um analista jurídico e fiscal especialista em habilitação documental de licitações públicas (Lei 14.133/2021).
Leia o documento/certidão anexado e extraia com precisão:
- nome: nome oficial da certidão ou documento (ex: Certidão Negativa de Débitos Federais, CRF FGTS, CNDT, Contrato Social).
- orgaoEmissor: órgão ou instituição emissora.
- emissao: data de emissão no formato exato YYYY-MM-DD (se não constar, use a data atual).
- validade: data de validade/vencimento no formato exato YYYY-MM-DD. Se o documento for indeterminado (ex: Contrato Social ou Cartão CNPJ sem validade), retorne "2030-12-31" e explique em observacao.
- codigoAutenticacao: código de controle/autenticidade/chave se houver, senão "".
- observacao: resumo curto da situação encontrada (ex: "Certidão Negativa válida", "Positiva com efeitos de negativa", "Prazo indeterminado").

Contexto do arquivo:
- Arquivo: ${String(fileName || "documento")}
${docName ? `- Slot esperado: ${String(docName)}` : ""}`;

      const parts =
        normalizedMime === "text/plain"
          ? [{ text: `${promptText}\n\nCONTEÚDO:\n${Buffer.from(cleanBase64, "base64").toString("utf8")}` }]
          : [
              { inlineData: { mimeType: normalizedMime, data: cleanBase64 } },
              { text: promptText },
            ];

      const { text } = await generateModelWithTimeoutAndFallback(ai, {
        contents: { parts },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              nome: { type: Type.STRING },
              orgaoEmissor: { type: Type.STRING },
              emissao: { type: Type.STRING },
              validade: { type: Type.STRING },
              codigoAutenticacao: { type: Type.STRING },
              observacao: { type: Type.STRING },
            },
            required: ["nome", "orgaoEmissor", "emissao", "validade", "codigoAutenticacao", "observacao"],
          },
        },
      });

      const parsed = parseModelJson(text);
      const validIso = (val: unknown, fallback: string) => {
        const s = String(val || "").trim();
        return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : fallback;
      };
      const todayIso = todayLocalISO();

      res.json({
        nome: String(parsed.nome || docName || fileName || "Documento Anexado"),
        orgaoEmissor: String(parsed.orgaoEmissor || "Órgão Emissor"),
        emissao: validIso(parsed.emissao, todayIso),
        validade: validIso(parsed.validade, todayIso),
        codigoAutenticacao: String(parsed.codigoAutenticacao || ""),
        observacao: String(parsed.observacao || "Leitura concluída via IA."),
      });
    } catch (error) {
      console.error("Erro ao ler validade de documento com Gemini:", error);
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const message = error instanceof Error ? error.message : "Erro ao processar documento.";
      res.status(status).json({ error: message });
    }
  });

  // Extract habilitation & document requirements from edital text/PDF (Lei 14.133/2021)
  router.post("/tender/extract-requirements", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const { editalText, pdfBase64, objeto, orgao, numeroPregao } = req.body ?? {};
    const hasText = typeof editalText === "string" && editalText.trim().length > 0;
    const hasPdf = typeof pdfBase64 === "string" && pdfBase64.length > 0;

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
      });
      return;
    }

    if (!hasText && !hasPdf && !objeto) {
      res.status(400).json({ error: "Informe o texto do edital, PDF ou objeto da licitação." });
      return;
    }

    try {
      const promptText = `Você é um especialista jurídico em licitações públicas brasileiras (Lei 14.133/2021).
Extraia todas as exigências de habilitação e documentos obrigatórios/complementares solicitados pelo edital abaixo, classificando cada item exatamente em uma das 4 categorias:
- "Habilitação Jurídica"
- "Fiscal, Social e Trabalhista"
- "Qualificação Técnica"
- "Qualificação Econômico-Financeira"

Quando reconhecer algum dos 6 documentos padrão da empresa, informe em documentoSugeridoId o ID correspondente:
- "fixed-doc-contrato-cnpj" (Contrato Social / Cartão CNPJ / Ato constitutivo)
- "fixed-doc-federal" (Certidão Negativa Federal / PGFN / INSS)
- "fixed-doc-fgts" (CRF / FGTS)
- "fixed-doc-cndt" (CNDT / Trabalhista)
- "fixed-doc-estadual-ba" (Certidão Estadual / ICMS / SEFAZ)
- "fixed-doc-municipal" (Certidão Municipal / ISS / Mobiliária)
Para documentos adicionais (atestados, balanço, falência, declarações, registros), deixe documentoSugeridoId como "".

Contexto:
- Órgão: ${String(orgao || "")}
- Pregão/Edital: ${String(numeroPregao || "")}
- Objeto: ${String(objeto || "")}
${hasText ? `\nTEXTO DO EDITAL:\n${String(editalText)}` : ""}`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: promptText },
      ];
      if (hasPdf) {
        const cleanBase64 = validatePdfBase64Payload(pdfBase64, "PDF do edital");
        parts.unshift({
          inlineData: { mimeType: "application/pdf", data: cleanBase64 },
        });
      }

      const { text } = await generateModelWithTimeoutAndFallback(ai, {
        contents: { parts },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              exigencias: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    categoria: {
                      type: Type.STRING,
                      enum: [
                        "Habilitação Jurídica",
                        "Fiscal, Social e Trabalhista",
                        "Qualificação Técnica",
                        "Qualificação Econômico-Financeira",
                      ],
                    },
                    titulo: { type: Type.STRING },
                    descricao: { type: Type.STRING },
                    obrigatorio: { type: Type.BOOLEAN },
                    documentoSugeridoId: { type: Type.STRING },
                  },
                  required: ["categoria", "titulo", "descricao", "obrigatorio"],
                },
              },
            },
            required: ["exigencias"],
          },
        },
      });

      const parsed = parseModelJson(text) as {
        exigencias?: Array<Record<string, unknown>>;
      };
      const exigencias = (Array.isArray(parsed.exigencias) ? parsed.exigencias : []).map(
        (ex, idx) => ({
          id: `req-${Date.now()}-${idx}`,
          categoria: String(ex.categoria || "Fiscal, Social e Trabalhista"),
          titulo: String(ex.titulo || "Exigência de Habilitação"),
          descricao: String(ex.descricao || ""),
          obrigatorio: ex.obrigatorio !== false,
          documentoSugeridoId: ex.documentoSugeridoId ? String(ex.documentoSugeridoId) : undefined,
        })
      );
      res.json({ exigencias });
    } catch (error) {
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const msg = error instanceof Error ? error.message : "Erro ao extrair exigências do edital.";
      res.status(status).json({ error: msg });
    }
  });

  // Analyze an offer/edital thoroughly via async job queue (202 Accepted -> poll GET /api/ai/jobs/:jobId)
  router.post("/offer-analyzer/analyze", requireAuth, aiRateLimit, (req: AuthenticatedRequest, res) => {
    const {
      textContent,
      texto,
      pdfBase64,
      imageBase64,
      imageMimeType,
      pncpSummary,
      actionMode = "completa",
      companyContextSummary,
    } = req.body ?? {};
    const effectiveText =
      typeof textContent === "string" && textContent.trim().length > 0
        ? textContent
        : typeof texto === "string"
          ? texto
          : "";
    const hasText = effectiveText.trim().length > 0;
    const hasPdf = typeof pdfBase64 === "string" && pdfBase64.length > 0;
    const hasImage = typeof imageBase64 === "string" && imageBase64.length > 0;
    const hasPncp = Boolean(pncpSummary && typeof pncpSummary === "object");

    if (!hasText && !hasPdf && !hasImage && !hasPncp) {
      res.status(400).json({
        error: "Envie texto, PDF, imagem (PNG/JPG) ou dados do PNCP para analisar a oferta.",
      });
      return;
    }

    const mediaPayload = hasPdf ? pdfBase64 : hasImage ? imageBase64 : "";
    if (mediaPayload) {
      const cleanLen = (
        mediaPayload.includes(",") ? mediaPayload.split(",")[1] || "" : mediaPayload
      ).replace(/\s+/g, "").length;
      const estimatedBytes = Math.floor((cleanLen * 3) / 4);
      if (estimatedBytes > 10 * 1024 * 1024) {
        res.status(413).json({
          error:
            "O arquivo excede o limite de 10 MB. Envie um arquivo menor ou cole os trechos principais do edital.",
          errorCode: "FILE_TOO_LARGE",
        });
        return;
      }
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
        errorCode: "INVALID_API_KEY",
      });
      return;
    }

    const safeMode =
      actionMode === "resumo" || actionMode === "viabilidade" || actionMode === "checklist"
        ? actionMode
        : "completa";

    const job = createOfferAnalysisJob(
      req.authUser!.sub,
      req.authUser!.empresaId || "00000000-0000-0000-0000-000000000001"
    );
    void executeOfferAnalysisJob(job.jobId, ai, {
      effectiveText,
      pdfBase64: hasPdf ? pdfBase64 : undefined,
      imageBase64: hasImage ? imageBase64 : undefined,
      imageMimeType: typeof imageMimeType === "string" ? imageMimeType : undefined,
      pncpSummary: hasPncp ? (pncpSummary as Record<string, unknown>) : null,
      actionMode: safeMode,
      companyContextSummary,
    });

    res.status(202).json({
      jobId: job.jobId,
      status: job.status,
      stage: job.stage,
      progressPct: job.progressPct,
      detailMessage: job.detailMessage,
    });
  });

  // Poll status of async Offer Analyzer job (15 min TTL, scoped strictly to owner userId)
  router.get("/ai/jobs/:jobId", requireAuth, (req: AuthenticatedRequest, res) => {
    const jobId = String(req.params.jobId || "").trim();
    if (!jobId) {
      res.status(400).json({ error: "Identificador do job inválido." });
      return;
    }

    const lookup = getOfferAnalysisJobForUser(jobId, req.authUser!.sub);
    if (lookup.state === "not_found") {
      res.status(404).json({
        error: "Trabalho de análise não encontrado ou expirado. Envie o edital novamente.",
      });
      return;
    }
    if (lookup.state === "forbidden") {
      res.status(403).json({
        error: "Acesso negado: este trabalho de análise pertence a outro usuário.",
      });
      return;
    }

    const { job } = lookup;
    res.json({
      jobId: job.jobId,
      status: job.status,
      stage: job.stage,
      progressPct: job.progressPct,
      detailMessage: job.detailMessage,
      ...(job.status === "completed" && job.result ? job.result : {}),
      ...(job.status === "failed"
        ? {
            error: job.error || "Erro ao analisar oferta.",
            errorCode: job.errorCode || "AI_MODEL_ERROR",
            retryable: job.retryable ?? true,
          }
        : {}),
    });
  });

  // Explain NF-e SEFAZ rejection code/message in plain Portuguese (Financeiro / Admin)
  router.post(
    "/nfe/explain-rejection",
    requireAuth,
    requireFinanceiroOrAdmin,
    async (req: AuthenticatedRequest, res) => {
      const { codigoRejeicao, mensagemRejeicao, cfop, ncm, regimeTributario, ufDestinatario } =
        req.body ?? {};
      const msgText = String(mensagemRejeicao || "").trim();
      const codeText = String(codigoRejeicao || "").trim();
      if (!msgText && !codeText) {
        res.status(400).json({ error: "Informe o código ou a mensagem de rejeição da SEFAZ." });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: "Chave GEMINI_API_KEY não configurada no servidor.",
        });
        return;
      }

      try {
        const { text } = await generateModelWithTimeoutAndFallback(ai, {
          contents: `Você é um contador e especialista fiscal brasileiro em NF-e (modelo 55).
Explique em português claro e direto a rejeição da SEFAZ abaixo e liste os passos objetivos para corrigir os campos antes de retransmitir.

- Código Rejeição: ${codeText || "Não informado"}
- Mensagem SEFAZ: ${msgText || "Não informada"}
- CFOP informado: ${String(cfop || "Não informado")}
- NCM informado: ${String(ncm || "Não informado")}
- Regime Tributário do Emitente: ${String(regimeTributario || "Simples Nacional")}
- UF Destinatário: ${String(ufDestinatario || "Não informada")}`,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                causaProvavel: { type: Type.STRING },
                camposVerificar: { type: Type.ARRAY, items: { type: Type.STRING } },
                passosCorrecao: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ["causaProvavel", "camposVerificar", "passosCorrecao"],
            },
          },
        });
        const parsed = parseModelJson(text);
        res.json(parsed);
      } catch (error) {
        const status = error instanceof AiModelError ? error.statusCode : 500;
        const msg = error instanceof Error ? error.message : "Erro ao explicar rejeição NF-e.";
        res.status(status).json({ error: msg });
      }
    }
  );

  // NEXLIC Inteligência — Interactive RBAC-enforced operational & executive assistant
  router.post("/ai/assistant", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const role = req.authUser!.role;
    const { prompt, reportMode, messages, context } = req.body ?? {};
    const promptText = String(prompt || "").trim().slice(0, 3000);

    if (!promptText) {
      res.status(400).json({ error: "Informe uma pergunta ou solicitação para o assistente." });
      return;
    }

    const RESTRICTED_FINANCE_RE =
      /(lucro|margem|fluxo de caixa|dre|nf-?e|nota fiscal|conta banc[aá]ria|saldo banc|contas a pagar|contas a receber|faturamento|receb[ií]ve|despesa|tributo|imposto)/i;
    const isTecnico = role === "tecnico";
    if (isTecnico && RESTRICTED_FINANCE_RE.test(promptText)) {
      res.json({
        answer:
          "Seu perfil atual (Técnico) não tem autorização para acessar dados financeiros, bancários, fiscais (NF-e), margens ou lucros. Solicite essa consulta a um usuário Financeiro ou Administrador.\n\nPosso ajudar com análise de licitações, prazos de disputa, estoque, fornecedores ou certidões de habilitação.",
        reportTitle: reportMode ? "Acesso Restrito ao Perfil Financeiro/Admin" : undefined,
        highlights: [
          { label: "Perfil Autenticado", value: "TÉCNICO", severity: "atencao" },
          {
            label: "Módulos Autorizados",
            value: "Licitações, Editais, Estoque e Certidões",
            severity: "ok",
          },
        ],
        missingData: [
          "Dados financeiros, bancários e de NF-e omitidos pelo controle de acesso RBAC no servidor.",
        ],
        recommendedNavigations: [
          { label: "Abrir Licitações", tab: "analisador" },
          { label: "Abrir Cofre de Documentos", tab: "documentos" },
        ],
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
      });
      return;
    }

    const SECRET_KEY_RE =
      /(password|senha|token|secret|apikey|api_key|pfx|chaveprivada|privatekey|authorization|cookie|certificadobase64)/i;
    const TECNICO_STRIP_KEY_RE =
      /^(financeiro|financial|financialrecords|financeirolancamentos|issuednfes|nfes|nfesresumo|bankaccounts|contasbancarias|auditoriaresumo|auditlogs|customedio|custounitario|custos|lucro|lucroestimado|margem|margemalvo|imposto|impostoperc|defaultimpostoperc|defaultmargemperc|alertamargemminimaperc)$/i;

    const sanitizeAssistantContext = (val: unknown, depth = 0): unknown => {
      if (depth > 6 || val === null || val === undefined) return undefined;
      if (Array.isArray(val)) {
        return val
          .slice(0, 60)
          .map((item) => sanitizeAssistantContext(item, depth + 1))
          .filter((item) => item !== undefined);
      }
      if (typeof val === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          if (SECRET_KEY_RE.test(k)) continue;
          if (isTecnico && TECNICO_STRIP_KEY_RE.test(k)) continue;
          if (role !== "admin" && /^(auditoriaresumo|auditlogs)$/i.test(k)) continue;
          const cleaned = sanitizeAssistantContext(v, depth + 1);
          if (cleaned !== undefined) out[k] = cleaned;
        }
        return out;
      }
      if (typeof val === "string") return val.slice(0, 800);
      if (typeof val === "number" || typeof val === "boolean") return val;
      return undefined;
    };

    const sanitizedContext = sanitizeAssistantContext(context) || {};
    const recentHistory = Array.isArray(messages)
      ? messages
          .slice(-6)
          .map((m) => {
            const rec = (m as Record<string, unknown>) || {};
            const speaker = rec.role === "user" ? "Usuário" : "Assistente";
            const txt = String(rec.text || "").slice(0, 600);
            return txt ? `${speaker}: ${txt}` : "";
          })
          .filter(Boolean)
          .join("\n")
      : "";

    const ALLOWED_TABS = new Set([
      "dashboard",
      "esteira-integrada",
      "radar",
      "analisador",
      "analisador-oferta",
      "gestao-risco",
      "propostas-margem",
      "sala-lances",
      "recursos-impugnacoes",
      "inteligencia-competitiva",
      "crm-orgaos",
      "fornecedores",
      "catalogo-produtos",
      "estoque",
      "documentos",
      "documentos-internos",
      "atas",
      "logistica-entregas",
      "garantias-pos-venda",
      "compras-nfs",
      "faturamento-nfe",
      "painel-financeiro",
      "bi-executivo",
      "compliance-lgpd",
      "consolidado-grupo",
      "perfil-usuarios",
      "auditoria",
      "desempenho-equipe",
      "metas-estrategicas",
      "tarefas-notificacoes",
      "robo-automacoes",
      "inteligencia",
      "verificacao-sistema",
    ]);
    const FINANCE_ONLY_TABS = new Set(["painel-financeiro", "faturamento-nfe", "propostas-margem", "bi-executivo"]);
    const ADMIN_ONLY_TABS = new Set(["perfil-usuarios", "auditoria", "consolidado-grupo"]);

    try {
      const roleRules =
        role === "tecnico"
          ? "PERFIL DO USUÁRIO: TÉCNICO. Você ESTÁ PROIBIDO de informar valores de lucro, margem, contas a pagar, contas a receber, saldos bancários, NF-es ou logs de auditoria. Foque apenas em licitações, prazos, itens, estoque, fornecedores, ARPs e certidões."
          : role === "financeiro"
            ? "PERFIL DO USUÁRIO: FINANCEIRO. Pode analisar dados financeiros, margens, fluxo de caixa, contas a pagar/receber, NF-es, além de licitações, estoque e certidões. Não tem acesso a logs administrativos de usuário."
            : "PERFIL DO USUÁRIO: ADMIN (Acesso Integral). Pode analisar todos os módulos autorizados (licitações, finanças, NF-e, estoque, certidões e auditoria).";

      const systemPrompt = `Você é o NEXLIC Inteligência, consultor executivo e operacional especializado em licitações públicas brasileiras (Lei 14.133/2021) integrado ao sistema interno da empresa.
${roleRules}

REGRAS OBRIGATÓRIAS:
1. USE EXCLUSIVAMENTE os dados reais fornecidos no JSON de contexto abaixo. NUNCA invente números de pregões, valores em reais, CNPJs, datas, quantidades de estoque ou saldos.
2. Quando um dado solicitado não existir ou estiver vazio no contexto, informe explicitamente no texto e liste em "missingData".
3. Diferencie com clareza no texto o que é FATO CONFIRMADO nos registros, o que é ESTIMATIVA calculada e o que é SUGESTÃO operacional, citando origem (número do pregão, SKU, certidão ou módulo).
4. Responda em português brasileiro objetivo, executivo e bem estruturado${reportMode ? " no formato de RELATÓRIO EXECUTIVO completo com seções claras" : ""}.
5. Só preencha "proposedAction" se o usuário pedir explicitamente para preparar/executar uma ação no sistema (ex: aprovar cotação, enviar para aprovação financeira, atualizar resultado de pregão, reservar estoque ou abrir módulo). Quando preencher, defina requiresConfirmation=true e descreva o impacto para que o usuário confirme antes de qualquer alteração. Nunca proponha "approve_tender" para perfil técnico.

${recentHistory ? `HISTÓRICO RECENTE DA CONVERSA:\n${recentHistory}\n\n` : ""}CONTEXTO REAL AUTORIZADO DO SISTEMA (${role.toUpperCase()}):
${JSON.stringify(sanitizedContext).slice(0, 28000)}

SOLICITAÇÃO DO USUÁRIO:
${promptText}`;

      const { text } = await generateModelWithTimeoutAndFallback(ai, {
        contents: systemPrompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING },
              reportTitle: { type: Type.STRING },
              highlights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    value: { type: Type.STRING },
                    severity: { type: Type.STRING, enum: ["ok", "atencao", "critico"] },
                  },
                  required: ["label", "value", "severity"],
                },
              },
              missingData: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              recommendedNavigations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    tab: { type: Type.STRING },
                    tenderId: { type: Type.STRING },
                  },
                  required: ["label", "tab"],
                },
              },
              proposedAction: {
                type: Type.OBJECT,
                properties: {
                  type: {
                    type: Type.STRING,
                    enum: [
                      "navigate",
                      "approve_tender",
                      "request_approval",
                      "update_tender_result",
                      "reserve_stock",
                    ],
                  },
                  label: { type: Type.STRING },
                  description: { type: Type.STRING },
                  tenderId: { type: Type.STRING },
                  numeroPregao: { type: Type.STRING },
                  resultado: { type: Type.STRING },
                  inventoryItemId: { type: Type.STRING },
                  reserveQty: { type: Type.NUMBER },
                  targetTab: { type: Type.STRING },
                  requiresConfirmation: { type: Type.BOOLEAN },
                },
                required: ["type", "label", "description", "requiresConfirmation"],
              },
            },
            required: ["answer", "highlights", "missingData", "recommendedNavigations"],
          },
        },
      });

      const parsed = parseModelJson(text);
      const safeNavigations = (
        Array.isArray(parsed.recommendedNavigations) ? parsed.recommendedNavigations : []
      )
        .filter((nav): nav is Record<string, unknown> => Boolean(nav && typeof nav === "object"))
        .map((nav) => ({
          label: String(nav.label || "Abrir módulo"),
          tab: String(nav.tab || "dashboard"),
          tenderId: nav.tenderId ? String(nav.tenderId) : undefined,
        }))
        .filter((nav) => {
          if (!ALLOWED_TABS.has(nav.tab)) return false;
          if (isTecnico && FINANCE_ONLY_TABS.has(nav.tab)) return false;
          if (role !== "admin" && ADMIN_ONLY_TABS.has(nav.tab)) return false;
          return true;
        })
        .slice(0, 5);

      let safeAction: Record<string, unknown> | undefined;
      if (parsed.proposedAction && typeof parsed.proposedAction === "object") {
        const rawAct = parsed.proposedAction as Record<string, unknown>;
        const actType = String(rawAct.type || "");
        const allowedActionTypes = new Set([
          "navigate",
          "approve_tender",
          "request_approval",
          "update_tender_result",
          "reserve_stock",
        ]);
        const blockedForTecnico = isTecnico && actType === "approve_tender";
        if (allowedActionTypes.has(actType) && !blockedForTecnico) {
          const tTab = rawAct.targetTab ? String(rawAct.targetTab) : undefined;
          const validTargetTab =
            tTab &&
            ALLOWED_TABS.has(tTab) &&
            !(isTecnico && FINANCE_ONLY_TABS.has(tTab)) &&
            !(role !== "admin" && ADMIN_ONLY_TABS.has(tTab))
              ? tTab
              : undefined;
          safeAction = {
            type: actType,
            label: String(rawAct.label || "Confirmar operação sugerida"),
            description: String(rawAct.description || ""),
            tenderId: rawAct.tenderId ? String(rawAct.tenderId) : undefined,
            numeroPregao: rawAct.numeroPregao ? String(rawAct.numeroPregao) : undefined,
            resultado: rawAct.resultado ? String(rawAct.resultado) : undefined,
            inventoryItemId: rawAct.inventoryItemId ? String(rawAct.inventoryItemId) : undefined,
            reserveQty:
              rawAct.reserveQty !== undefined && Number.isFinite(Number(rawAct.reserveQty))
                ? Number(rawAct.reserveQty)
                : undefined,
            targetTab: validTargetTab,
            requiresConfirmation: true,
          };
        }
      }

      res.json({
        answer: String(parsed.answer || "Não foi possível gerar resposta analítica."),
        reportTitle: parsed.reportTitle ? String(parsed.reportTitle) : undefined,
        highlights: (Array.isArray(parsed.highlights) ? parsed.highlights : []).slice(0, 6),
        missingData: (Array.isArray(parsed.missingData) ? parsed.missingData : []).slice(0, 8),
        recommendedNavigations: safeNavigations,
        proposedAction: safeAction,
      });
    } catch (error) {
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const msg = error instanceof Error ? error.message : "Erro ao processar consulta no assistente.";
      res.status(status).json({ error: msg });
    }
  });

  // COMANDO 07 + Assistente Guiado Lei 14.133/2021 — Minuta assistida por IA para Recursos, Impugnações, Esclarecimentos e Reequilíbrio/Aditivo
  const handleLegalDraftRequest = async (req: AuthenticatedRequest, res: import("express").Response) => {
    const {
      tipo,
      numeroPregao,
      orgao,
      portal,
      objeto,
      fatos,
      argumentos,
      pedidos,
      prazoEspecificoEdital,
      guidedMotivo,
      clausulaAlvo,
      impactoEconomico,
      companyProfile,
    } = req.body ?? {};

    const allowedTypes = new Set([
      "pedido_esclarecimento",
      "impugnacao",
      "intencao_recurso",
      "recurso_administrativo",
      "contrarrazoes",
      "reequilibrio_aditivo",
    ]);
    const cleanType = allowedTypes.has(String(tipo)) ? String(tipo) : "pedido_esclarecimento";
    const cleanFatos = String(fatos || "").trim().slice(0, 4500);
    const cleanArgumentos = String(argumentos || "").trim().slice(0, 4500);

    if (!cleanFatos && !cleanArgumentos) {
      res.status(400).json({
        error: "Informe ao menos os fatos observados ou argumentos base para estruturar a minuta.",
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
      });
      return;
    }

    const typeLabels: Record<string, string> = {
      pedido_esclarecimento: "Pedido de Esclarecimento",
      impugnacao: "Impugnação ao Edital",
      intencao_recurso: "Manifestação de Intenção de Recurso",
      recurso_administrativo: "Razões de Recurso Administrativo",
      contrarrazoes: "Contrarrazões de Recurso Administrativo",
      reequilibrio_aditivo: "Pedido de Reequilíbrio Econômico-Financeiro / Aditivo Contratual",
    };

    const companyObj =
      companyProfile && typeof companyProfile === "object"
        ? (companyProfile as Record<string, unknown>)
        : null;
    const companySummary = companyObj
      ? [
          companyObj.razaoSocial ? `Razão Social: ${String(companyObj.razaoSocial)}` : "",
          companyObj.cnpj ? `CNPJ: ${String(companyObj.cnpj)}` : "",
          companyObj.endereco ? `Endereço: ${String(companyObj.endereco)}` : "",
          companyObj.representante ? `Representante Legal: ${String(companyObj.representante)}` : "",
          companyObj.cpfRepresentante ? `CPF Representante: ${String(companyObj.cpfRepresentante)}` : "",
          companyObj.email ? `E-mail: ${String(companyObj.email)}` : "",
          companyObj.telefone ? `Telefone: ${String(companyObj.telefone)}` : "",
        ]
          .filter(Boolean)
          .join(" | ")
      : "";

    try {
      const promptText = `Você é um redator técnico especializado em licitações públicas brasileiras e contratos administrativos (Lei nº 14.133/2021).
Elabore uma MINUTA FORMAL DE ${typeLabels[cleanType] || "PEÇA LICITATÓRIA"} estruturada e pronta para revisão humana obrigatória.

REGRAS ESTRITAS DE CONFORMIDADE (PROIBIDO VIOLAR):
1. NÃO INVENTE números de artigos, incisos, parágrafos, acórdãos do TCU, súmulas ou jurisprudência.
2. Só cite norma jurídica se você tiver certeza absoluta de sua existência no ordenamento brasileiro (ex.: Lei nº 14.133/2021 — art. 164 para impugnação/esclarecimento, art. 165 para recurso/contrarrazões, art. 124/art. 134/art. 135 para revisão/reequilíbrio/aditivos contratuais, CF/88 art. 37, XXI); em qualquer dúvida sobre número de acórdão ou dispositivo específico, NÃO chute — marque como "[VERIFICAR NORMA/JURISPRUDÊNCIA APLICÁVEL ANTES DO PROTOCOLO]".
3. Deixe explícito ao final que se trata de minuta gerada para revisão jurídica e protocolo MANUAL pelo usuário no portal oficial ou setor de contratos (nenhum protocolo automático existe).
4. Baseie-se exclusivamente nos fatos, cláusulas e dados da empresa/certame informados abaixo.

QUALIFICAÇÃO DA REQUERENTE / LICITANTE:
${companySummary || "[INSERIR QUALIFICAÇÃO COMPLETA DA EMPRESA]"}

DADOS DO CERTAME / CONTRATO:
- Tipo de peça: ${typeLabels[cleanType]}
- Pregão / Processo / Contrato: ${String(numeroPregao || "[INFORMAR]")}
- Órgão Público: ${String(orgao || "[INFORMAR]")}
- Portal: ${String(portal || "[INFORMAR]")}
- Objeto: ${String(objeto || "[INFORMAR OBJETO DO CERTAME]").slice(0, 900)}
- Prazo do Edital / Contrato: ${String(prazoEspecificoEdital || "Não informado")}
${guidedMotivo ? `- Enquadramento / Motivo Principal Selecionado: ${String(guidedMotivo).slice(0, 300)}` : ""}
${clausulaAlvo ? `- Item / Cláusula Alvo: ${String(clausulaAlvo).slice(0, 500)}` : ""}
${impactoEconomico ? `- Impacto Econômico / Planilha Base: ${String(impactoEconomico).slice(0, 1200)}` : ""}

FATOS INFORMADOS:
${cleanFatos || "Não detalhados pelo usuário."}

ARGUMENTOS / TESES INFORMADOS:
${cleanArgumentos || "Não detalhados pelo usuário."}

PEDIDOS INFORMADOS:
${String(pedidos || "A serem definidos na conclusão da minuta.").slice(0, 1800)}`;

      const { text } = await generateModelWithTimeoutAndFallback(ai, {
        contents: promptText,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              minutaTexto: { type: Type.STRING },
              fatosEstruturados: { type: Type.STRING },
              argumentosEstruturados: { type: Type.STRING },
              pedidosEstruturados: { type: Type.STRING },
              fundamentosSugeridos: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    diploma: { type: Type.STRING },
                    artigoOuSumula: { type: Type.STRING },
                    aplicabilidade: { type: Type.STRING },
                  },
                  required: ["diploma", "artigoOuSumula", "aplicabilidade"],
                },
              },
              avisosConferencia: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              "minutaTexto",
              "fatosEstruturados",
              "argumentosEstruturados",
              "pedidosEstruturados",
              "fundamentosSugeridos",
              "avisosConferencia",
            ],
          },
        },
      });

      const parsed = parseModelJson(text);
      res.json({
        minutaTexto: String(parsed.minutaTexto || ""),
        fatosEstruturados: String(parsed.fatosEstruturados || cleanFatos),
        argumentosEstruturados: String(parsed.argumentosEstruturados || cleanArgumentos),
        pedidosEstruturados: String(parsed.pedidosEstruturados || ""),
        fundamentosSugeridos: Array.isArray(parsed.fundamentosSugeridos)
          ? parsed.fundamentosSugeridos.slice(0, 10)
          : [],
        avisosConferencia: Array.isArray(parsed.avisosConferencia)
          ? parsed.avisosConferencia.slice(0, 10)
          : [
              "Conferir todas as citações legais, cláusulas do edital e documentos probatórios antes do protocolo manual.",
            ],
      });
    } catch (error) {
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const msg = error instanceof Error ? error.message : "Erro ao gerar minuta jurídica.";
      res.status(status).json({ error: msg });
    }
  };

  router.post("/ai/legal-draft", requireAuth, aiRateLimit, handleLegalDraftRequest);
  router.post("/legal/draft-piece", requireAuth, aiRateLimit, handleLegalDraftRequest);

  // COMANDO 10 — Correspondência técnica de catálogo com item de edital
  router.post("/ai/catalog-match", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const { editalItemDescription, candidates } = req.body ?? {};
    const desc = String(editalItemDescription || "").trim().slice(0, 4000);
    const list = Array.isArray(candidates) ? candidates.slice(0, 25) : [];

    if (!desc) {
      res.status(400).json({ error: "Informe a descrição técnica do item do edital para comparar." });
      return;
    }
    if (list.length === 0) {
      res.status(400).json({ error: "Selecione ou envie ao menos 1 produto do catálogo para comparação." });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({ error: "Chave GEMINI_API_KEY não configurada no servidor." });
      return;
    }

    const safeCandidates = list.map((c: Record<string, unknown>) => ({
      id: String(c.id || ""),
      codigoInterno: String(c.codigoInterno || ""),
      nome: String(c.nome || "").slice(0, 200),
      descricaoTecnica: String(c.descricaoTecnica || "").slice(0, 800),
      marca: String(c.marca || ""),
      modelo: String(c.modelo || ""),
      unidade: String(c.unidade || ""),
      ncm: String(c.ncm || ""),
      catmat: String(c.catmat || ""),
      catser: String(c.catser || ""),
    }));

    try {
      const promptText = `Você é um engenheiro de especificações técnicas para compras públicas (NEXLIC).
Compare RIGOROSAMENTE o item exigido pelo edital abaixo contra os produtos/serviços do catálogo.

REGRAS CRÍTICAS:
1. NUNCA considere dois produtos equivalentes apenas por nome parecido ou categoria genérica.
2. Compare especificações reais (capacidade, dimensões, potência, material, norma técnica, unidade, CATMAT/CATSER, requisitos obrigatórios).
3. Destaque explicitamente em "diferencasCriticas" toda divergência ou especificação exigida pelo edital que NÃO está comprovada na ficha do produto.
4. Só classifique como "Equivalente Técnico" se todas as especificações essenciais informadas forem compatíveis; caso contrário use "Compatível com Ressalvas" ou "Incompatível".

ITEM EXIGIDO NO EDITAL:
${desc}

PRODUTOS CANDIDATOS NO CATÁLOGO:
${JSON.stringify(safeCandidates)}`;

      const { text } = await generateModelWithTimeoutAndFallback(ai, {
        contents: promptText,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              analises: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    productId: { type: Type.STRING },
                    veredito: {
                      type: Type.STRING,
                      enum: ["Equivalente Técnico", "Compatível com Ressalvas", "Incompatível"],
                    },
                    especificacoesComparadas: { type: Type.STRING },
                    diferencasCriticas: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    justificativa: { type: Type.STRING },
                  },
                  required: [
                    "productId",
                    "veredito",
                    "especificacoesComparadas",
                    "diferencasCriticas",
                    "justificativa",
                  ],
                },
              },
            },
            required: ["analises"],
          },
        },
      });

      const parsed = parseModelJson(text);
      res.json({
        analises: Array.isArray(parsed.analises) ? parsed.analises : [],
      });
    } catch (error) {
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const msg = error instanceof Error ? error.message : "Erro ao comparar especificações técnicas.";
      res.status(status).json({ error: msg });
    }
  });

  // COMANDO 15 — Relatório estratégico fundamentado nos dados reais e metas
  router.post(
    "/ai/strategic-goals-report",
    requireAuth,
    aiRateLimit,
    async (req: AuthenticatedRequest, res) => {
      const role = req.authUser!.role;
      const isTecnico = role === "tecnico";
      const { overview, notes } = req.body ?? {};

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({ error: "Chave GEMINI_API_KEY não configurada no servidor." });
        return;
      }

      const SECRET_KEY_RE =
        /(password|senha|token|secret|apikey|api_key|pfx|chaveprivada|privatekey|authorization|cookie|certificadobase64)/i;
      const TECNICO_STRIP_KEY_RE =
        /^(financeiro|faturamento|lucro|despesas|recebidos|inadimplencia|metaFaturamento|metaLucro|projecaoFaturamento)/i;

      const sanitizePayload = (val: unknown, depth = 0): unknown => {
        if (depth > 5 || val === null || val === undefined) return undefined;
        if (Array.isArray(val)) {
          return val
            .slice(0, 50)
            .map((v) => sanitizePayload(v, depth + 1))
            .filter((v) => v !== undefined);
        }
        if (typeof val === "object") {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
            if (SECRET_KEY_RE.test(k)) continue;
            if (isTecnico && TECNICO_STRIP_KEY_RE.test(k)) continue;
            const cleaned = sanitizePayload(v, depth + 1);
            if (cleaned !== undefined) out[k] = cleaned;
          }
          return out;
        }
        if (typeof val === "string") return val.slice(0, 500);
        if (typeof val === "number" || typeof val === "boolean") return val;
        return undefined;
      };

      const safeOverview = sanitizePayload(overview) || {};

      try {
        const promptText = `Você é o analista estratégico sênior do Centro de Inteligência Empresarial NEXLIC.
Perfil do usuário autenticado: ${role.toUpperCase()}.${isTecnico ? " NÃO mencione valores de faturamento, lucro ou inadimplência." : ""}

REGRAS OBRIGATÓRIAS:
1. Toda conclusão, explicação de desvio e recomendação DEVE citar explicitamente os números e indicadores reais recebidos no JSON abaixo (sem inventar números ou projeções sem base).
2. Separe claramente o que é DADO REAL realizado, o que é META cadastrada e o que é PROJEÇÃO calculada.
3. Quando faltarem metas ou registros em determinada área, indique isso objetivamente.

INDICADORES E METAS REAIS DO NEXLIC:
${JSON.stringify(safeOverview).slice(0, 22000)}

OBSERVAÇÃO ADICIONAL DO GESTOR:
${String(notes || "Gerar panorama estratégico completo do período atual.").slice(0, 1000)}`;

        const { text } = await generateModelWithTimeoutAndFallback(ai, {
          contents: promptText,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                resumoExecutivo: { type: Type.STRING },
                analiseDesvios: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      indicador: { type: Type.STRING },
                      real: { type: Type.STRING },
                      meta: { type: Type.STRING },
                      desvio: { type: Type.STRING },
                      explicacaoBaseadaEmDados: { type: Type.STRING },
                    },
                    required: ["indicador", "real", "meta", "desvio", "explicacaoBaseadaEmDados"],
                  },
                },
                tendencias: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                recomendacoes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      acao: { type: Type.STRING },
                      dadosQueFundamentam: { type: Type.STRING },
                      impactoEsperado: { type: Type.STRING },
                      area: { type: Type.STRING },
                    },
                    required: ["acao", "dadosQueFundamentam", "impactoEsperado", "area"],
                  },
                },
              },
              required: ["resumoExecutivo", "analiseDesvios", "tendencias", "recomendacoes"],
            },
          },
        });

        const parsed = parseModelJson(text);
        res.json({
          geradoEm: new Date().toISOString(),
          resumoExecutivo: String(parsed.resumoExecutivo || ""),
          analiseDesvios: Array.isArray(parsed.analiseDesvios) ? parsed.analiseDesvios.slice(0, 10) : [],
          tendencias: Array.isArray(parsed.tendencias) ? parsed.tendencias.slice(0, 8) : [],
          recomendacoes: Array.isArray(parsed.recomendacoes) ? parsed.recomendacoes.slice(0, 8) : [],
        });
      } catch (error) {
        const status = error instanceof AiModelError ? error.statusCode : 500;
        const msg =
          error instanceof Error ? error.message : "Erro ao gerar relatório estratégico com IA.";
        res.status(status).json({ error: msg });
      }
    }
  );

  // M4 — Análise profunda de riscos em 4 pilares (Jurídico, Financeiro, Operacional, Documental)
  router.post("/ai/risk-analysis", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const role = req.authUser!.role;
    const isTecnico = role === "tecnico";
    const { tenderSummary, deterministicRisks, editalSummary } = req.body ?? {};

    if (!tenderSummary || typeof tenderSummary !== "object") {
      res.status(400).json({ error: "Envie os dados da licitação para análise de risco." });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({ error: "Chave GEMINI_API_KEY não configurada no servidor." });
      return;
    }

    try {
      const promptText = `Você é um auditor sênior de gestão de riscos em licitações públicas brasileiras (Lei 14.133/2021).
Avalie os riscos desta licitação em 4 pilares obrigatórios: Jurídico, Financeiro, Operacional e Documental.
${isTecnico ? "ATENÇÃO RBAC (TÉCNICO): NÃO informe valores de lucro líquido, margem percentual detalhada ou fluxo de caixa." : ""}

REGRAS ESTRITAS:
1. Diferencie FATO CONFIRMADO (dos dados enviados) de RISCO ESTIMADO / RECOMENDAÇÃO PREVENTIVA.
2. Nunca invente cláusulas ou multas não informadas no contexto; aponte quando faltar informação do edital.
3. Para cada pilar, retorne recomendações práticas de mitigação antes da sessão pública.

LICITAÇÃO & CAPACIDADE ATUAL:
${JSON.stringify(tenderSummary).slice(0, 12000)}

APONTAMENTOS DETERMINÍSTICOS PRÉVIOS:
${JSON.stringify(deterministicRisks || {}).slice(0, 6000)}

DADOS DO EDITAL ANALISADO (SE HOUVER):
${JSON.stringify(editalSummary || {}).slice(0, 8000)}`;

      const { text } = await generateModelWithTimeoutAndFallback(ai, {
        contents: promptText,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              resumoExecutivo: { type: Type.STRING },
              pilares: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    pilar: {
                      type: Type.STRING,
                      enum: ["Jurídico", "Financeiro", "Operacional", "Documental"],
                    },
                    nivel: {
                      type: Type.STRING,
                      enum: ["Baixo", "Médio", "Alto", "Crítico"],
                    },
                    fatoresConfirmados: { type: Type.ARRAY, items: { type: Type.STRING } },
                    riscosEstimados: { type: Type.ARRAY, items: { type: Type.STRING } },
                    recomendacoesPreventivas: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    "pilar",
                    "nivel",
                    "fatoresConfirmados",
                    "riscosEstimados",
                    "recomendacoesPreventivas",
                  ],
                },
              },
              clausulasAtencao: { type: Type.ARRAY, items: { type: Type.STRING } },
              faltamDados: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ["resumoExecutivo", "pilares", "clausulasAtencao", "faltamDados"],
          },
        },
      });

      const parsed = parseModelJson(text);
      res.json({
        geradoEm: new Date().toISOString(),
        resumoExecutivo: String(parsed.resumoExecutivo || ""),
        pilares: Array.isArray(parsed.pilares) ? parsed.pilares.slice(0, 4) : [],
        clausulasAtencao: Array.isArray(parsed.clausulasAtencao) ? parsed.clausulasAtencao.slice(0, 10) : [],
        faltamDados: Array.isArray(parsed.faltamDados) ? parsed.faltamDados.slice(0, 10) : [],
      });
    } catch (error) {
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const msg = error instanceof Error ? error.message : "Erro ao gerar análise de risco com IA.";
      res.status(status).json({ error: msg });
    }
  });

  // Copiloto Interativo "Pergunte ao Edital" — respostas estritamente ancoradas no texto/PDF/resumo PNCP
  const handleEditalAskRequest = async (req: AuthenticatedRequest, res: import("express").Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const cleanQuestion = String(body.question || body.pergunta || "").trim().slice(0, 1500);
    if (cleanQuestion.length < 3) {
      res.status(400).json({
        error: "Digite uma pergunta objetiva (mínimo de 3 caracteres) para consultar o edital.",
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({ error: "Chave GEMINI_API_KEY não configurada no servidor." });
      return;
    }

    const cleanEditalText = typeof body.editalText === "string" ? body.editalText.trim() : "";
    const hasPdf = typeof body.pdfBase64 === "string" && body.pdfBase64.trim().length > 0;

    let pdfExtractedText = "";
    let cleanPdfInlineBase64 = "";
    if (hasPdf) {
      try {
        const extracted = await extractPdfInfoAndText(body.pdfBase64, "PDF do edital");
        if (extracted.hasSelectableText && extracted.text) {
          pdfExtractedText = extracted.text.slice(0, 60000);
        } else {
          cleanPdfInlineBase64 = extracted.cleanBase64;
        }
      } catch (err) {
        if (err instanceof AiModelError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        try {
          cleanPdfInlineBase64 = validatePdfBase64Payload(body.pdfBase64, "PDF do edital");
        } catch (pdfErr) {
          const code = pdfErr instanceof AiModelError ? pdfErr.statusCode : 400;
          res.status(code).json({
            error: pdfErr instanceof Error ? pdfErr.message : "PDF do edital inválido.",
          });
          return;
        }
      }
    }

    const contextSections: string[] = [];
    if (cleanEditalText) {
      contextSections.push(`TEXTO INTEGRAL / COLADO DO EDITAL:\n${cleanEditalText.slice(0, 60000)}`);
    }
    if (pdfExtractedText) {
      contextSections.push(`CONTEÚDO EXTRAÍDO DO PDF DO EDITAL:\n${pdfExtractedText}`);
    }
    if (body.analysisRecord && typeof body.analysisRecord === "object") {
      contextSections.push(
        `ANÁLISE ESTRUTURADA DA OFERTA / EDITAL:\n${JSON.stringify(body.analysisRecord).slice(0, 18000)}`
      );
    }
    if (body.pncpSummary && typeof body.pncpSummary === "object") {
      contextSections.push(
        `RESUMO OFICIAL DO CERTAME NO PNCP:\n${JSON.stringify(body.pncpSummary).slice(0, 12000)}`
      );
    }
    if (Array.isArray(body.pncpItems) && body.pncpItems.length > 0) {
      contextSections.push(
        `ITENS OFICIAIS DO PNCP (${body.pncpItems.length} itens):\n${JSON.stringify(
          body.pncpItems.slice(0, 60)
        ).slice(0, 18000)}`
      );
    }
    if (Array.isArray(body.pncpFiles) && body.pncpFiles.length > 0) {
      contextSections.push(
        `DOCUMENTOS / ANEXOS PUBLICADOS NO PNCP:\n${JSON.stringify(
          body.pncpFiles.slice(0, 30)
        ).slice(0, 4000)}`
      );
    }
    if (body.tender && typeof body.tender === "object") {
      contextSections.push(
        `DADOS DA LICITAÇÃO IMPORTADA:\n${JSON.stringify(body.tender).slice(0, 10000)}`
      );
    }

    if (contextSections.length === 0 && !cleanPdfInlineBase64) {
      res.status(400).json({
        error:
          "Nenhum texto de edital, PDF, análise ou resumo PNCP disponível nesta licitação para responder à pergunta.",
      });
      return;
    }

    const historyArr = Array.isArray(body.history)
      ? body.history
          .slice(-6)
          .map((m) => {
            const rec = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
            const q = String(rec.pergunta || "").trim().slice(0, 300);
            const a = String(rec.resposta || "").trim().slice(0, 400);
            return q ? `Pergunta anterior: ${q}\nResposta anterior: ${a}` : "";
          })
          .filter(Boolean)
          .join("\n---\n")
      : "";

    try {
      const promptText = `Você é o Copiloto Jurídico-Comercial "Pergunte ao Edital" do sistema NEXLIC.
Sua função é responder perguntas sobre a licitação/edital ESTRITAMENTE com base nos documentos e dados fornecidos abaixo.

REGRAS ABSOLUTAS (PROIBIDO DESOBEDECER):
1. Responda APENAS com fatos explicitamente presentes nos documentos/dados anexados ou listados abaixo.
2. NÃO use conhecimento genérico externo e NÃO deduza nem invente prazos, multas, quantitativos, exigências técnicas ou cláusulas ausentes.
3. Para cada afirmação objetiva, preencha o array "citacoes" indicando o item/cláusula/seção/página exata (ex.: "[Página 4] Cláusula 8.2.1", "Item 3 do Termo de Referência", "Resumo PNCP — Objeto") e um trecho literal ou fiel de comprovação.
4. Se a informação solicitada NÃO estiver nos dados fornecidos (ou houver silêncio do edital/resumo sobre o tema), defina "naoConsta": true, retorne "citacoes": [] e escreva exatamente iniciando por "Não consta no edital." explicando objetivamente qual documento adicional (ex.: Termo de Referência completo em PDF) seria necessário anexar para confirmar.

${historyArr ? `HISTÓRICO RECENTE DA CONVERSA:\n${historyArr}\n\n` : ""}DOCUMENTOS E DADOS FORNECIDOS SOBRE O CERTAME:
${contextSections.join("\n\n====================================\n\n")}

PERGUNTA DO USUÁRIO:
${cleanQuestion}`;

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [{ text: promptText }];

      if (cleanPdfInlineBase64) {
        parts.unshift({
          inlineData: {
            mimeType: "application/pdf",
            data: cleanPdfInlineBase64,
          },
        });
      }

      const { text, modelUsed } = await generateModelWithTimeoutAndFallback(ai, {
        contents: { parts },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              resposta: { type: Type.STRING },
              naoConsta: { type: Type.BOOLEAN },
              citacoes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    clausulaOuPagina: { type: Type.STRING },
                    trecho: { type: Type.STRING },
                  },
                  required: ["clausulaOuPagina", "trecho"],
                },
              },
            },
            required: ["resposta", "naoConsta", "citacoes"],
          },
        },
      });

      const parsed = parseModelJson(text);
      const naoConsta = Boolean(parsed.naoConsta);
      const rawCitacoes = Array.isArray(parsed.citacoes) ? parsed.citacoes : [];
      const citacoes = rawCitacoes
        .slice(0, 8)
        .map((c) => {
          const row = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
          return {
            clausulaOuPagina: String(row.clausulaOuPagina || "Documento analisado").slice(0, 140),
            trecho: String(row.trecho || "").slice(0, 600),
          };
        })
        .filter((c) => c.trecho.length > 0);

      let resposta = String(parsed.resposta || "").trim();
      if (!resposta) {
        resposta = naoConsta
          ? "Não consta no edital."
          : "Não foi possível estruturar a resposta com base no trecho enviado.";
      }
      if (naoConsta && !/^n[aã]o consta no edital/i.test(resposta)) {
        resposta = `Não consta no edital. ${resposta}`;
      }

      const responsePayload = {
        pergunta: cleanQuestion,
        resposta,
        citacoes,
        naoConsta,
        modelUsed,
      };

      const contextKey = String(body.contextKey || body.licitacaoId || body.analiseId || "").trim();
      if (contextKey && req.supabaseClient && req.authUser?.empresaId) {
        try {
          await req.supabaseClient.from("edital_chat_mensagens").insert({
            id: `edchat-${crypto.randomUUID()}`,
            empresa_id: req.authUser.empresaId,
            context_key: contextKey.slice(0, 180),
            licitacao_id: body.licitacaoId ? String(body.licitacaoId).slice(0, 120) : null,
            analise_id: body.analiseId ? String(body.analiseId).slice(0, 120) : null,
            numero_pregao: body.numeroPregao ? String(body.numeroPregao).slice(0, 120) : null,
            pergunta: cleanQuestion,
            resposta,
            citacoes,
            nao_consta: naoConsta,
            model_used: modelUsed,
            criado_por: req.authUser.nome || "Usuário",
          });
        } catch {
          // Persistência no Supabase é best-effort caso a tabela/migration 011 ainda esteja pendente
        }
      }

      res.json(responsePayload);
    } catch (error) {
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const msg =
        error instanceof Error ? error.message : "Erro ao consultar o edital com o copiloto IA.";
      res.status(status).json({ error: msg });
    }
  };

  router.post("/edital/ask", requireAuth, aiRateLimit, handleEditalAskRequest);
  router.post("/ai/ask-edital", requireAuth, aiRateLimit, handleEditalAskRequest);

  // Comparador semântico Edital x Portal (nota 1 a 5 + Regra de Ouro)
  router.post("/ai/edital-portal-compare", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const editalItems = Array.isArray(req.body?.editalItems) ? req.body.editalItems : [];
    const portalItems = Array.isArray(req.body?.portalItems) ? req.body.portalItems : [];

    if (editalItems.length === 0 || portalItems.length === 0) {
      res.status(400).json({
        error: "Envie os itens extraídos do Edital e os itens publicados no Portal para comparar.",
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
        errorCode: "INVALID_API_KEY",
      });
      return;
    }

    try {
      const pairs = editalItems.slice(0, 25).map((ed: Record<string, unknown>, idx: number) => {
        const num = Number(ed.numero || ed.itemNumero) || idx + 1;
        const pt =
          portalItems.find(
            (p: Record<string, unknown>) => Number(p.numero || p.itemNumero) === num
          ) || portalItems[idx];
        return {
          itemNumero: num,
          descricaoEdital: String(ed.descricao || "").slice(0, 500),
          unidadeEdital: String(ed.unidade || ""),
          qtdEdital: Number(ed.qtd) || 0,
          descricaoPortal: pt ? String(pt.descricao || "").slice(0, 500) : "(Ausente no Portal)",
          unidadePortal: pt ? String(pt.unidade || "") : "",
          qtdPortal: pt ? Number(pt.qtd) || 0 : 0,
        };
      });

      const { text, modelUsed } = await generateModelWithTimeoutAndFallback(ai, {
        timeoutMs: 60_000,
        contents: `Compare item a item a descrição oficial do Edital/TR contra a descrição publicada no Portal (PNCP/Compras.gov).
Atribua "notaDivergencia" de 1 a 5:
- 1: Idênticas ou equivalentes sem risco
- 2: Pequena diferença de redação sem alterar o produto/unidade
- 3: Divergência relevante (especificação técnica, unidade ou potência diferente)
- 4: Alta divergência ou item truncado com risco de erro na cotação
- 5: Produto/escopo diferente ou item ausente

Quando notaDivergencia >= 3, marque alertaRegraOuro: true e oriente "Regra de ouro: cote pela descrição do Edital".

PARES PARA COMPARAÇÃO:
${JSON.stringify(pairs)}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rows: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    itemNumero: { type: Type.NUMBER },
                    descricaoEdital: { type: Type.STRING },
                    descricaoPortal: { type: Type.STRING },
                    notaDivergencia: { type: Type.NUMBER },
                    alertaRegraOuro: { type: Type.BOOLEAN },
                    diferencas: { type: Type.ARRAY, items: { type: Type.STRING } },
                    recomendacao: { type: Type.STRING },
                  },
                  required: [
                    "itemNumero",
                    "descricaoEdital",
                    "descricaoPortal",
                    "notaDivergencia",
                    "alertaRegraOuro",
                    "diferencas",
                    "recomendacao",
                  ],
                },
              },
            },
            required: ["rows"],
          },
        },
      });

      const parsed = parseModelJson(text);
      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const rows = rawRows.map((r) => {
        const rec = (r as Record<string, unknown>) || {};
        const rawNote = Math.round(Number(rec.notaDivergencia) || 1);
        const nota = Math.max(1, Math.min(5, rawNote)) as 1 | 2 | 3 | 4 | 5;
        return {
          itemNumero: Number(rec.itemNumero) || 1,
          descricaoEdital: String(rec.descricaoEdital || ""),
          descricaoPortal: String(rec.descricaoPortal || ""),
          notaDivergencia: nota,
          alertaRegraOuro: nota >= 3 || Boolean(rec.alertaRegraOuro),
          diferencas: Array.isArray(rec.diferencas) ? rec.diferencas.map(String) : [],
          recomendacao: String(
            rec.recomendacao ||
              (nota >= 3
                ? "Regra de ouro: cote pela descrição do Edital."
                : "Descrições compatíveis.")
          ),
        };
      });

      res.json({ rows, modelUsed });
    } catch (error) {
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const msg =
        error instanceof Error ? error.message : "Erro ao comparar descrições Edital × Portal.";
      res.status(status).json({ error: msg });
    }
  });

  // Aprendizado por Clique no Radar ("IA que aprende com cada clique")
  const mapClickLearningRows = (rows: unknown[]): RadarTriageFeedbackEntry[] =>
    rows.map((row) => {
      const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
      return {
        id: String(r.id || ""),
        opportunityKey: String(r.opportunity_key || ""),
        decision: r.decisao === "reject" ? "reject" : "approve",
        reason: r.motivo_rejeicao ? String(r.motivo_rejeicao) : undefined,
        objeto: String(r.objeto || ""),
        orgao: String(r.orgao || ""),
        uf: String(r.uf || ""),
        valorEstimado: Number(r.valor_estimado) || 0,
        tokens: Array.isArray(r.tokens) ? r.tokens.map(String) : [],
        createdBy: String(r.autor_nome || "Equipe"),
        createdAt: String(r.criado_em || new Date().toISOString()),
      };
    });

  router.get("/ai/click-learning", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const tenant = await resolveAuthorizedEmpresaId(req, req.query.empresaId);
      if (!tenant.ok) {
        res.status(tenant.status).json({ error: tenant.error });
        return;
      }
      if (!req.supabaseClient) {
        res.status(503).json({ error: "Cliente Supabase autenticado indisponível." });
        return;
      }

      const limit = Math.min(250, Math.max(1, Number(req.query.limit) || 200));
      const { data, error } = await req.supabaseClient
        .from("radar_triage_feedback")
        .select("*")
        .eq("empresa_id", tenant.empresaId)
        .order("criado_em", { ascending: false })
        .limit(limit);

      if (error) {
        res.status(503).json({
          error: `Falha ao consultar aprendizado do Radar no Supabase: ${error.message}`,
        });
        return;
      }

      const entries = mapClickLearningRows(Array.isArray(data) ? data : []);
      const learned = buildAiLearnedPreferences(entries);

      res.json({
        ok: true,
        empresaId: tenant.empresaId,
        entries,
        learned,
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : "Erro interno ao consultar aprendizado de triagem da IA.",
      });
    }
  });

  router.post("/ai/click-learning", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const tenant = await resolveAuthorizedEmpresaId(req, body.empresaId ?? req.query.empresaId);
      if (!tenant.ok) {
        res.status(tenant.status).json({ error: tenant.error });
        return;
      }
      if (!req.supabaseClient) {
        res.status(503).json({ error: "Cliente Supabase autenticado indisponível." });
        return;
      }

      const opportunityKey = String(body.opportunityKey || body.opportunity_key || "")
        .trim()
        .slice(0, 220);
      const rawDecision = String(body.decision || body.decisao || "")
        .trim()
        .toLowerCase();

      if (!opportunityKey) {
        res.status(400).json({ error: "Informe opportunityKey para registrar a decisão de triagem." });
        return;
      }
      if (rawDecision !== "approve" && rawDecision !== "reject") {
        res.status(400).json({ error: "Informe decision válido: 'approve' ou 'reject'." });
        return;
      }

      const objeto = String(body.objeto || "").trim().slice(0, 600);
      const orgao = String(body.orgao || "").trim().slice(0, 300);
      const uf = String(body.uf || "").trim().toUpperCase().slice(0, 2);
      const valorEstimado = Math.max(0, Number(body.valorEstimado ?? body.valor_estimado ?? 0) || 0);
      const motivoRejeicao =
        rawDecision === "reject"
          ? String(body.reason || body.motivoRejeicao || body.motivo_rejeicao || "Fora do ramo")
              .trim()
              .slice(0, 120)
          : "";
      const rawTokens = Array.isArray(body.tokens)
        ? body.tokens.map((t) => String(t).trim().toLowerCase()).filter((t) => t.length >= 3).slice(0, 20)
        : [];
      const tokens =
        rawTokens.length > 0
          ? rawTokens
          : extractLearningTokens(`${objeto} ${String(body.informacaoComplementar || "")} ${orgao}`);

      const { data: existingRow } = await req.supabaseClient
        .from("radar_triage_feedback")
        .select("id")
        .eq("empresa_id", tenant.empresaId)
        .eq("opportunity_key", opportunityKey)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      const recordId =
        existingRow && typeof existingRow.id === "string" && existingRow.id
          ? existingRow.id
          : typeof body.id === "string" && body.id.trim()
            ? body.id.trim().slice(0, 120)
            : crypto.randomUUID();

      const { data: savedRow, error: saveErr } = await req.supabaseClient
        .from("radar_triage_feedback")
        .upsert({
          id: recordId,
          empresa_id: tenant.empresaId,
          opportunity_key: opportunityKey,
          decisao: rawDecision,
          motivo_rejeicao: motivoRejeicao,
          objeto,
          orgao,
          uf,
          valor_estimado: valorEstimado,
          tokens,
          autor_id: req.authUser?.sub || "",
          autor_nome: req.authUser?.nome || "Equipe",
          criado_em: nowIso,
          atualizado_em: nowIso,
        })
        .select("*")
        .single();

      if (saveErr) {
        res.status(503).json({
          error: `Falha ao persistir feedback de triagem no Supabase: ${saveErr.message}`,
        });
        return;
      }

      const { data: allRows } = await req.supabaseClient
        .from("radar_triage_feedback")
        .select("*")
        .eq("empresa_id", tenant.empresaId)
        .order("criado_em", { ascending: false })
        .limit(200);

      const entries = mapClickLearningRows(Array.isArray(allRows) ? allRows : savedRow ? [savedRow] : []);
      const learned = buildAiLearnedPreferences(entries);

      res.status(existingRow ? 200 : 201).json({
        ok: true,
        empresaId: tenant.empresaId,
        entry: mapClickLearningRows(savedRow ? [savedRow] : [])[0],
        entries,
        learned,
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : "Erro interno ao salvar aprendizado de triagem da IA.",
      });
    }
  });

  router.delete("/ai/click-learning", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const tenant = await resolveAuthorizedEmpresaId(req, req.query.empresaId ?? body.empresaId);
      if (!tenant.ok) {
        res.status(tenant.status).json({ error: tenant.error });
        return;
      }
      if (!req.supabaseClient) {
        res.status(503).json({ error: "Cliente Supabase autenticado indisponível." });
        return;
      }

      const opportunityKey = String(req.query.opportunityKey || body.opportunityKey || "").trim();
      const entryId = String(req.query.id || body.id || "").trim();

      let delQuery = req.supabaseClient
        .from("radar_triage_feedback")
        .delete()
        .eq("empresa_id", tenant.empresaId);

      if (entryId) {
        delQuery = delQuery.eq("id", entryId);
      } else if (opportunityKey) {
        delQuery = delQuery.eq("opportunity_key", opportunityKey);
      }

      const { error: delErr } = await delQuery;
      if (delErr) {
        res.status(503).json({
          error: `Falha ao remover feedback de triagem: ${delErr.message}`,
        });
        return;
      }

      const { data: remainingRows } = await req.supabaseClient
        .from("radar_triage_feedback")
        .select("*")
        .eq("empresa_id", tenant.empresaId)
        .order("criado_em", { ascending: false })
        .limit(200);

      const entries = mapClickLearningRows(Array.isArray(remainingRows) ? remainingRows : []);
      const learned = buildAiLearnedPreferences(entries);

      res.json({
        ok: true,
        empresaId: tenant.empresaId,
        entries,
        learned,
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : "Erro interno ao limpar aprendizado de triagem da IA.",
      });
    }
  });

  return router;
}
