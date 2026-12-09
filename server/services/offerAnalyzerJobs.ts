import crypto from "crypto";
import { Type, type GoogleGenAI } from "@google/genai";
import {
  AiModelError,
  generateModelWithTimeoutAndFallback,
  getConfiguredGeminiModels,
  parseModelJson,
} from "./gemini.ts";
import { extractPdfInfoAndText, splitTextIntoBlocks } from "./pdfExtractor.ts";

export type OfferJobStatus = "queued" | "running" | "completed" | "failed";
export type OfferJobStage = "lendo PDF" | "analisando" | "validando" | "concluido" | "erro";

export interface OfferAnalyzerJob {
  jobId: string;
  userId: string;
  empresaId: string;
  status: OfferJobStatus;
  stage: OfferJobStage;
  progressPct: number;
  detailMessage?: string;
  result?: Record<string, unknown>;
  error?: string;
  errorCode?: string;
  retryable?: boolean;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

export const OFFER_JOB_TTL_MS = 15 * 60 * 1000;
const INLINE_PDF_MAX_BYTES = 3 * 1024 * 1024;
const INLINE_PDF_MAX_PAGES = 15;

const offerAnalyzerJobs = new Map<string, OfferAnalyzerJob>();

function purgeExpiredJobs(): void {
  const now = Date.now();
  for (const [id, job] of offerAnalyzerJobs.entries()) {
    if (job.expiresAt <= now) {
      offerAnalyzerJobs.delete(id);
    }
  }
}

export function resetOfferAnalyzerJobsForTest(): void {
  offerAnalyzerJobs.clear();
}

export function createOfferAnalysisJob(userId: string, empresaId: string): OfferAnalyzerJob {
  purgeExpiredJobs();
  const now = Date.now();
  const job: OfferAnalyzerJob = {
    jobId: crypto.randomUUID(),
    userId,
    empresaId,
    status: "queued",
    stage: "lendo PDF",
    progressPct: 10,
    detailMessage: "Preparando leitura do edital...",
    createdAt: now,
    updatedAt: now,
    expiresAt: now + OFFER_JOB_TTL_MS,
  };
  offerAnalyzerJobs.set(job.jobId, job);
  return job;
}

export function getOfferAnalysisJobForUser(
  jobId: string,
  userId: string
): { state: "ok"; job: OfferAnalyzerJob } | { state: "not_found" } | { state: "forbidden" } {
  purgeExpiredJobs();
  const job = offerAnalyzerJobs.get(jobId);
  if (!job) return { state: "not_found" };
  if (job.userId !== userId) return { state: "forbidden" };
  return { state: "ok", job };
}

function updateJob(jobId: string, patch: Partial<OfferAnalyzerJob>): void {
  const current = offerAnalyzerJobs.get(jobId);
  if (!current) return;
  const now = Date.now();
  offerAnalyzerJobs.set(jobId, {
    ...current,
    ...patch,
    updatedAt: now,
    expiresAt: now + OFFER_JOB_TTL_MS,
  });
}

function classifyJobError(err: unknown): {
  message: string;
  errorCode: string;
  retryable: boolean;
} {
  const rawMsg = err instanceof Error ? err.message : String(err || "Erro ao analisar edital.");
  const lower = rawMsg.toLowerCase();
  const status = err instanceof AiModelError ? err.statusCode : 500;

  if (lower.includes("protegido por senha") || lower.includes("password")) {
    return { message: rawMsg, errorCode: "PDF_PROTECTED", retryable: false };
  }
  if (lower.includes("escaneado") || lower.includes("sem texto selecionável")) {
    return { message: rawMsg, errorCode: "PDF_SCANNED_NO_TEXT", retryable: false };
  }
  if (status === 413 || lower.includes("excede o limite") || lower.includes("muito grande")) {
    return { message: rawMsg, errorCode: "FILE_TOO_LARGE", retryable: false };
  }
  if (status === 401 || status === 403 || lower.includes("gemini_api_key")) {
    return { message: rawMsg, errorCode: "INVALID_API_KEY", retryable: false };
  }
  if (status === 429 || lower.includes("cota")) {
    return { message: rawMsg, errorCode: "QUOTA_EXCEEDED", retryable: true };
  }
  if (status === 504 || lower.includes("tempo limite") || lower.includes("ia lenta")) {
    return { message: rawMsg, errorCode: "AI_TIMEOUT", retryable: true };
  }
  return { message: rawMsg, errorCode: "AI_MODEL_ERROR", retryable: true };
}

export interface RunOfferJobInput {
  effectiveText: string;
  pdfBase64?: string;
  imageBase64?: string;
  imageMimeType?: string;
  pncpSummary?: Record<string, unknown> | null;
  actionMode: "completa" | "resumo" | "viabilidade" | "checklist";
  companyContextSummary?: unknown;
}

export async function executeOfferAnalysisJob(
  jobId: string,
  ai: GoogleGenAI,
  input: RunOfferJobInput
): Promise<void> {
  const {
    effectiveText,
    pdfBase64,
    imageBase64,
    imageMimeType,
    pncpSummary,
    actionMode,
    companyContextSummary,
  } = input;
  const hasTextInput = effectiveText.trim().length > 0;
  const hasPdf = typeof pdfBase64 === "string" && pdfBase64.length > 0;
  const hasImage = typeof imageBase64 === "string" && imageBase64.length > 0;
  const hasPncp = Boolean(pncpSummary && typeof pncpSummary === "object");

  try {
    updateJob(jobId, {
      status: "running",
      stage: "lendo PDF",
      progressPct: 18,
      detailMessage: hasPdf ? "Extraindo estrutura e páginas do PDF..." : "Preparando conteúdo do edital...",
    });

    let useInlinePdfData: string | null = null;
    let useInlineImageData: { mimeType: string; data: string } | null = null;
    let ocrApplied = false;
    let combinedText = effectiveText.trim();
    let pdfMetaInfo: {
      numPages?: number;
      decodedBytes?: number;
      extractionMode?: string;
      ocrApplied?: boolean;
    } = {};

    if (hasImage && imageBase64) {
      const cleanImg = (imageBase64.includes(",") ? imageBase64.split(",")[1] || "" : imageBase64).replace(
        /\s+/g,
        ""
      );
      const safeMime =
        imageMimeType && /^image\/(png|jpeg|jpg|webp)$/i.test(imageMimeType)
          ? imageMimeType === "image/jpg"
            ? "image/jpeg"
            : imageMimeType.toLowerCase()
          : "image/png";
      useInlineImageData = { mimeType: safeMime, data: cleanImg };
      ocrApplied = true;
      pdfMetaInfo = {
        extractionMode: "multimodal_ocr_image",
        ocrApplied: true,
      };
      updateJob(jobId, {
        stage: "lendo PDF",
        progressPct: 30,
        detailMessage: "Aplicando OCR multimodal na imagem do edital/print...",
      });
    } else if (hasPdf) {
      const pdfInfo = await extractPdfInfoAndText(pdfBase64, "PDF da oferta/edital");
      const isLargeOrLongPdf =
        pdfInfo.decodedBytes > INLINE_PDF_MAX_BYTES || pdfInfo.numPages > INLINE_PDF_MAX_PAGES;

      if (!pdfInfo.hasSelectableText) {
        // PDF escaneado/imagem: aciona leitura visual multimodal nativa sem rejeitar o arquivo
        useInlinePdfData = pdfInfo.cleanBase64;
        ocrApplied = true;
        pdfMetaInfo = {
          numPages: pdfInfo.numPages,
          decodedBytes: pdfInfo.decodedBytes,
          extractionMode: "multimodal_ocr_pdf",
          ocrApplied: true,
        };
        updateJob(jobId, {
          stage: "lendo PDF",
          progressPct: 32,
          detailMessage: `PDF escaneado detectado (${pdfInfo.numPages} pág.) — executando OCR visual multimodal...`,
        });
      } else if (isLargeOrLongPdf) {
        pdfMetaInfo = {
          numPages: pdfInfo.numPages,
          decodedBytes: pdfInfo.decodedBytes,
          extractionMode: "server_text_blocks",
          ocrApplied: false,
        };

        const blocks = splitTextIntoBlocks(pdfInfo.text, 22_000, 5);
        if (blocks.length > 1) {
          updateJob(jobId, {
            stage: "analisando",
            progressPct: 35,
            detailMessage: `PDF extenso (${pdfInfo.numPages} pág.) — extraindo blocos 1/${blocks.length}...`,
          });

          const blockSummaries: string[] = [];
          for (let i = 0; i < blocks.length; i += 1) {
            updateJob(jobId, {
              stage: "analisando",
              progressPct: 35 + Math.round(((i + 1) / blocks.length) * 25),
              detailMessage: `Lendo bloco ${i + 1} de ${blocks.length} do edital (${pdfInfo.numPages} páginas)...`,
            });
            const blockRes = await generateModelWithTimeoutAndFallback(ai, {
              timeoutMs: 90_000,
              contents: `Extraia de forma fiel e objetiva TODOS os dados relevantes presentes apenas neste bloco ${
                i + 1
              }/${blocks.length} do edital (números, prazos, local/prazo de entrega, pagamento, vigência, multas, cláusulas restritivas, itens com quantidades/valores e documentos de habilitação com indicação de página/cláusula):\n\n${
                blocks[i]
              }`,
            });
            blockSummaries.push(`=== RESUMO BLOCO ${i + 1}/${blocks.length} ===\n${blockRes.text}`);
          }
          combinedText = [combinedText, ...blockSummaries].filter(Boolean).join("\n\n");
        } else {
          combinedText = [combinedText, blocks[0] || pdfInfo.text].filter(Boolean).join("\n\n");
        }
      } else {
        pdfMetaInfo = {
          numPages: pdfInfo.numPages,
          decodedBytes: pdfInfo.decodedBytes,
          extractionMode: "inline_pdf",
          ocrApplied: false,
        };
        useInlinePdfData = pdfInfo.cleanBase64;
        if (pdfInfo.hasSelectableText && !combinedText) {
          combinedText = pdfInfo.text.slice(0, 12_000);
        }
      }
    }

    updateJob(jobId, {
      stage: "analisando",
      progressPct: 68,
      detailMessage: "Analisando cláusulas, itens, habilitação e viabilidade...",
    });

    const modeDirective =
      actionMode === "resumo"
        ? "FOCO PRINCIPAL (RESUMIR EDITAL): produza um resumoExecutivo claro em tópicos práticos cobrindo objeto, prazos críticos, portal, condições de entrega/pagamento, vigência, penalidades e todos os 18 campos estruturados."
        : actionMode === "viabilidade"
          ? "FOCO PRINCIPAL (ANALISAR VIABILIDADE DE PARTICIPAÇÃO): avalie detalhadamente se vale participar cruzando o objeto, itens, local de entrega, prazos e habilitação técnica/econômica com o perfil operacional da empresa informado abaixo, justificando o veredito com precisão."
          : actionMode === "checklist"
            ? "FOCO PRINCIPAL (GERAR CHECKLIST DE HABILITAÇÃO): extraia exaustivamente TODOS os documentos de habilitação jurídica, regularidade fiscal/social/trabalhista, qualificação técnica (atestados, registros, alvarás) e econômico-financeira, indicando cláusula/página de origem e sugerindo o ID padrão do cofre quando aplicável."
            : "FOCO PRINCIPAL (ANÁLISE COMPLETA): extraia todos os 18 campos estruturados, itens, exigências de habilitação, riscos, resumo executivo, citações e veredito.";

    const promptText = `Você é um consultor jurídico e analista sênior em licitações públicas brasileiras (Lei 14.133/2021).
REGRAS RÍGIDAS DE FIDELIDADE AO DOCUMENTO:
1. NUNCA invente números, datas, CNPJs, valores, exigências ou cláusulas que não estejam explícitos no documento/texto/PNCP enviado.
2. Quando uma informação não constar no material fornecido, preencha o campo string como "" (ou 0 para número) e inclua o nome legível desse campo no array "dadosAusentes" (ex.: "Prazo de impugnação não localizado no trecho enviado").
3. Em "citacoesFonte", inclua de 3 a 8 citações literais curtas (trecho + página ou cláusula/seção) comprovando prazos, objeto, entrega, habilitação ou riscos extraídos.
4. Em "clausulasRestritivas", liste apenas cláusulas do documento que possam restringir a competitividade (ex.: exigência de marca sem justificativa, atestado desproporcional, certificado específico). Em "multasPenalidades", liste percentuais/sanções descritos. Em "camposIncertos", liste trechos ambíguos ou conflitantes que exijam conferência humana obrigatória.
5. Classifique cada exigência exatamente entre: "Habilitação Jurídica", "Fiscal, Social e Trabalhista", "Qualificação Técnica", "Qualificação Econômico-Financeira".
6. Quando reconhecer documento padrão do cofre em uma exigência, preencha "documentoSugeridoId" com:
   - "fixed-doc-contrato-cnpj" (Contrato Social / Cartão CNPJ)
   - "fixed-doc-federal" (CND Federal / PGFN / INSS)
   - "fixed-doc-fgts" (CRF / FGTS)
   - "fixed-doc-cndt" (CNDT Trabalhista)
   - "fixed-doc-estadual-ba" (CND Estadual / SEFAZ)
   - "fixed-doc-municipal" (CND Municipal / ISS)
   Caso contrário, deixe "".

${modeDirective}

${
  companyContextSummary
    ? `CAPACIDADE OPERACIONAL REAL DA EMPRESA (para análise de viabilidade):\n${JSON.stringify(
        companyContextSummary
      ).slice(0, 8000)}\n`
    : ""
}
${hasPncp ? `DADOS OFICIAIS PNCP:\n${JSON.stringify(pncpSummary).slice(0, 12000)}\n` : ""}
${combinedText ? `TEXTO DO EDITAL / BLOCOS EXTRAÍDOS:\n${combinedText.slice(0, 38000)}` : hasTextInput ? `TEXTO DO EDITAL:\n${effectiveText.slice(0, 28000)}` : ""}`;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      { text: `${promptText}\n7. Classifique lotes ou grupos em "lotesRanqueados" ordenados do mais aderente ao menos aderente para a empresa (prioridade Alta/Média/Baixa, aderenciaPerc 0-100, motivo objetivo). Defina também "vereditoTriage" como "SIM" se houver viabilidade prática de triagem ampla ou "NÃO" se estiver fora do escopo/inviável.` },
    ];
    if (useInlinePdfData) {
      parts.unshift({
        inlineData: { mimeType: "application/pdf", data: useInlinePdfData },
      });
    } else if (useInlineImageData) {
      parts.unshift({
        inlineData: useInlineImageData,
      });
    }

    const requestConfig = {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          numeroPregao: { type: Type.STRING },
          numeroProcesso: { type: Type.STRING },
          portalDisputa: { type: Type.STRING },
          orgao: { type: Type.STRING },
          uf: { type: Type.STRING },
          municipio: { type: Type.STRING },
          objeto: { type: Type.STRING },
          modalidade: { type: Type.STRING },
          criterioJulgamento: { type: Type.STRING },
          valorEstimado: { type: Type.NUMBER },
          dataAberturaProposta: { type: Type.STRING },
          dataSessao: { type: Type.STRING },
          prazoImpugnacao: { type: Type.STRING },
          localEntrega: { type: Type.STRING },
          prazoEntrega: { type: Type.STRING },
          condicoesPagamento: { type: Type.STRING },
          vigenciaContrato: { type: Type.STRING },
          penalidades: { type: Type.STRING },
          garantiasAmostrasMarcas: { type: Type.STRING },
          exclusividadeMeEpp: { type: Type.STRING },
          resumoExecutivo: { type: Type.STRING },
          veredito: {
            type: Type.STRING,
            enum: ["SIM", "AVALIAR COM CAUTELA", "NÃO RECOMENDADO"],
          },
          justificativaVeredito: { type: Type.STRING },
          riscos: { type: Type.ARRAY, items: { type: Type.STRING } },
          clausulasRestritivas: { type: Type.ARRAY, items: { type: Type.STRING } },
          multasPenalidades: { type: Type.ARRAY, items: { type: Type.STRING } },
          camposIncertos: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                campo: { type: Type.STRING },
                motivo: { type: Type.STRING },
                trecho: { type: Type.STRING },
              },
              required: ["campo", "motivo"],
            },
          },
          dadosAusentes: { type: Type.ARRAY, items: { type: Type.STRING } },
          citacoesFonte: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                campo: { type: Type.STRING },
                trecho: { type: Type.STRING },
                paginaOuClausula: { type: Type.STRING },
              },
              required: ["campo", "trecho"],
            },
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
                valorUnitarioEstimado: { type: Type.NUMBER },
                valorTotalEstimado: { type: Type.NUMBER },
                marcaReferencia: { type: Type.STRING },
              },
              required: ["numero", "descricao", "unidade", "qtd", "valorUnitarioEstimado"],
            },
          },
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
                clausulaOuPagina: { type: Type.STRING },
                documentoSugeridoId: { type: Type.STRING },
              },
              required: ["categoria", "titulo", "descricao", "obrigatorio"],
            },
          },
          vereditoTriage: { type: Type.STRING, enum: ["SIM", "NÃO"] },
          lotesRanqueados: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                loteNumero: { type: Type.STRING },
                titulo: { type: Type.STRING },
                itensCount: { type: Type.NUMBER },
                valorEstimado: { type: Type.NUMBER },
                aderenciaPerc: { type: Type.NUMBER },
                prioridade: { type: Type.STRING, enum: ["Alta", "Média", "Baixa"] },
                motivo: { type: Type.STRING },
              },
              required: ["loteNumero", "titulo", "aderenciaPerc", "prioridade", "motivo"],
            },
          },
        },
        required: [
          "orgao",
          "objeto",
          "modalidade",
          "criterioJulgamento",
          "valorEstimado",
          "resumoExecutivo",
          "veredito",
          "justificativaVeredito",
          "riscos",
          "dadosAusentes",
          "citacoesFonte",
          "itens",
          "exigencias",
        ],
      },
    };

    const { text, modelUsed, usedFallback } = await generateModelWithTimeoutAndFallback(ai, {
      contents: { parts },
      config: requestConfig,
      timeoutMs: 90_000,
    });

    updateJob(jobId, {
      stage: "validando",
      progressPct: 88,
      detailMessage: "Validando estrutura JSON, itens e citações de origem...",
    });

    let parsed: Record<string, unknown>;
    try {
      parsed = parseModelJson(text);
    } catch (parseErr) {
      const { fallback } = getConfiguredGeminiModels();
      if (!usedFallback && fallback && fallback !== modelUsed) {
        const fbRes = await generateModelWithTimeoutAndFallback(ai, {
          contents: { parts },
          config: requestConfig,
          forceModel: fallback,
          timeoutMs: 90_000,
        });
        parsed = parseModelJson(fbRes.text);
      } else {
        throw parseErr;
      }
    }

    const pncpRec = hasPncp ? (pncpSummary as Record<string, unknown>) : null;
    const rawVerdict = String(parsed.veredito || "").trim().toUpperCase();
    const normalizedVerdict =
      rawVerdict === "SIM" || rawVerdict === "NÃO RECOMENDADO"
        ? rawVerdict
        : "AVALIAR COM CAUTELA";

    const allowedReqCategories = new Set([
      "Habilitação Jurídica",
      "Fiscal, Social e Trabalhista",
      "Qualificação Técnica",
      "Qualificação Econômico-Financeira",
    ]);

    const normalizedAnalysis: Record<string, unknown> = {
      numeroPregao: String(parsed.numeroPregao || pncpRec?.numeroControlePNCP || ""),
      numeroProcesso: String(parsed.numeroProcesso || ""),
      portalDisputa: String(parsed.portalDisputa || ""),
      orgao: String(parsed.orgao || pncpRec?.orgao || "Órgão Público"),
      uf: String(parsed.uf || pncpRec?.uf || ""),
      municipio: String(parsed.municipio || pncpRec?.municipio || ""),
      objeto: String(parsed.objeto || pncpRec?.objeto || ""),
      modalidade: String(parsed.modalidade || pncpRec?.modalidade || "Pregão / Dispensa"),
      criterioJulgamento: String(parsed.criterioJulgamento || "Menor Preço por Item"),
      valorEstimado: Number(parsed.valorEstimado) || Number(pncpRec?.valorEstimado) || 0,
      dataAberturaProposta: String(parsed.dataAberturaProposta || ""),
      dataSessao: String(parsed.dataSessao || pncpRec?.dataSessao || ""),
      prazoImpugnacao: String(parsed.prazoImpugnacao || ""),
      localEntrega: String(parsed.localEntrega || ""),
      prazoEntrega: String(parsed.prazoEntrega || ""),
      condicoesPagamento: String(parsed.condicoesPagamento || ""),
      vigenciaContrato: String(parsed.vigenciaContrato || ""),
      penalidades: String(parsed.penalidades || ""),
      garantiasAmostrasMarcas: String(parsed.garantiasAmostrasMarcas || ""),
      exclusividadeMeEpp: String(parsed.exclusividadeMeEpp || ""),
      resumoExecutivo: String(
        parsed.resumoExecutivo || parsed.objeto || pncpRec?.objeto || ""
      ),
      veredito: normalizedVerdict,
      justificativaVeredito: String(parsed.justificativaVeredito || ""),
      riscos: Array.isArray(parsed.riscos) ? parsed.riscos.map(String) : [],
      clausulasRestritivas: Array.isArray(parsed.clausulasRestritivas)
        ? parsed.clausulasRestritivas.map(String)
        : [],
      multasPenalidades: Array.isArray(parsed.multasPenalidades)
        ? parsed.multasPenalidades.map(String)
        : [],
      camposIncertos: Array.isArray(parsed.camposIncertos) ? parsed.camposIncertos : [],
      dadosAusentes: Array.isArray(parsed.dadosAusentes)
        ? parsed.dadosAusentes.map(String)
        : [],
      citacoesFonte: Array.isArray(parsed.citacoesFonte) ? parsed.citacoesFonte : [],
      itens: Array.isArray(parsed.itens)
        ? parsed.itens.map((it, idx) => {
            const rec = (it as Record<string, unknown>) || {};
            const qtd = Math.max(0, Number(rec.qtd) || 1);
            const unit = Math.max(0, Number(rec.valorUnitarioEstimado) || 0);
            const total = Math.max(0, Number(rec.valorTotalEstimado) || unit * qtd);
            return {
              numero: Number(rec.numero) || idx + 1,
              descricao: String(rec.descricao || `Item ${idx + 1}`),
              unidade: String(rec.unidade || "UN"),
              qtd,
              valorUnitarioEstimado: unit,
              valorTotalEstimado: total,
              marcaReferencia: rec.marcaReferencia ? String(rec.marcaReferencia) : "",
            };
          })
        : [],
      exigencias: Array.isArray(parsed.exigencias)
        ? parsed.exigencias.map((ex) => {
            const rec = (ex as Record<string, unknown>) || {};
            const cat = String(rec.categoria || "");
            return {
              categoria: allowedReqCategories.has(cat)
                ? cat
                : "Fiscal, Social e Trabalhista",
              titulo: String(rec.titulo || "Exigência de Habilitação"),
              descricao: String(rec.descricao || ""),
              obrigatorio: rec.obrigatorio !== false,
              clausulaOuPagina: rec.clausulaOuPagina ? String(rec.clausulaOuPagina) : "",
              documentoSugeridoId: rec.documentoSugeridoId
                ? String(rec.documentoSugeridoId)
                : "",
            };
          })
        : [],
      vereditoTriage:
        String(parsed.vereditoTriage || "").trim().toUpperCase() === "NÃO"
          ? "NÃO"
          : normalizedVerdict === "NÃO RECOMENDADO"
            ? "NÃO"
            : "SIM",
      ocrApplied,
      lotesRanqueados: Array.isArray(parsed.lotesRanqueados)
        ? parsed.lotesRanqueados
            .map((lot, idx) => {
              const rec = (lot as Record<string, unknown>) || {};
              const prio = String(rec.prioridade || "Média");
              return {
                loteNumero: String(rec.loteNumero || `${idx + 1}`),
                titulo: String(rec.titulo || `Lote / Grupo ${idx + 1}`),
                itensCount: Math.max(1, Number(rec.itensCount) || 1),
                valorEstimado: Math.max(0, Number(rec.valorEstimado) || 0),
                aderenciaPerc: Math.max(0, Math.min(100, Number(rec.aderenciaPerc) || 0)),
                prioridade:
                  prio === "Alta" || prio === "Baixa" ? prio : ("Média" as const),
                motivo: String(rec.motivo || ""),
              };
            })
            .sort((a, b) => b.aderenciaPerc - a.aderenciaPerc)
        : [],
    };

    updateJob(jobId, {
      status: "completed",
      stage: "concluido",
      progressPct: 100,
      detailMessage: "Análise concluída.",
      result: {
        ...normalizedAnalysis,
        actionMode,
        analysis: normalizedAnalysis,
        meta: pdfMetaInfo,
      },
    });
  } catch (err) {
    const classified = classifyJobError(err);
    updateJob(jobId, {
      status: "failed",
      stage: "erro",
      error: classified.message,
      errorCode: classified.errorCode,
      retryable: classified.retryable,
      detailMessage: classified.message,
    });
  }
}
