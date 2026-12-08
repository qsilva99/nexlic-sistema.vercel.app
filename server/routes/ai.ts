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
import { todayLocalISO } from "../../src/lib/dates.ts";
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

  // Analyze an offer/edital thoroughly and provide go/no-go verdict (Analisador de Oferta Avançado)
  router.post("/offer-analyzer/analyze", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
    const {
      textContent,
      texto,
      pdfBase64,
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
    const hasPncp = Boolean(pncpSummary && typeof pncpSummary === "object");

    if (!hasText && !hasPdf && !hasPncp) {
      res.status(400).json({ error: "Envie texto, PDF ou dados do PNCP para analisar a oferta." });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "Chave GEMINI_API_KEY não configurada no servidor.",
      });
      return;
    }

    const safeMode =
      actionMode === "resumo" || actionMode === "viabilidade" || actionMode === "checklist"
        ? actionMode
        : "completa";

    const modeDirective =
      safeMode === "resumo"
        ? "FOCO PRINCIPAL (RESUMIR EDITAL): produza um resumoExecutivo claro em tópicos práticos cobrindo objeto, prazos críticos, portal, condições de entrega/pagamento, vigência, penalidades e todos os 18 campos estruturados."
        : safeMode === "viabilidade"
          ? "FOCO PRINCIPAL (ANALISAR VIABILIDADE DE PARTICIPAÇÃO): avalie detalhadamente se vale participar cruzando o objeto, itens, local de entrega, prazos e habilitação técnica/econômica com o perfil operacional da empresa informado abaixo, justificando o veredito com precisão."
          : safeMode === "checklist"
            ? "FOCO PRINCIPAL (GERAR CHECKLIST DE HABILITAÇÃO): extraia exaustivamente TODOS os documentos de habilitação jurídica, regularidade fiscal/social/trabalhista, qualificação técnica (atestados, registros, alvarás) e econômico-financeira, indicando cláusula/página de origem e sugerindo o ID padrão do cofre quando aplicável."
            : "FOCO PRINCIPAL (ANÁLISE COMPLETA): extraia todos os 18 campos estruturados, itens, exigências de habilitação, riscos, resumo executivo, citações e veredito.";

    try {
      const promptText = `Você é um consultor jurídico e analista sênior em licitações públicas brasileiras (Lei 14.133/2021).
REGRAS RÍGIDAS DE FIDELIDADE AO DOCUMENTO:
1. NUNCA invente números, datas, CNPJs, valores, exigências ou cláusulas que não estejam explícitos no documento/texto/PNCP enviado.
2. Quando uma informação não constar no material fornecido, preencha o campo string como "" (ou 0 para número) e inclua o nome legível desse campo no array "dadosAusentes" (ex.: "Prazo de impugnação não localizado no trecho enviado").
3. Em "citacoesFonte", inclua de 3 a 8 citações literais curtas (trecho + página ou cláusula/seção) comprovando prazos, objeto, entrega, habilitação ou riscos extraídos.
4. Em "clausulasRestritivas", liste apenas cláusulas do documento que possam restringir a competitividade (ex.: exigência de marca sem justificativa, atestado desproporcional, certificado específico). Em "multasPenalidades", liste percentuais/sanções descritos. Em "camposIncertos", liste trechos ambíguos ou conflitantes que exijam conferência humana obrigatória.
5. Classifique cada exigência exatamente entre: "Habilitação Jurídica", "Fiscal, Social e Trabalhista", "Qualificação Técnica", "Qualificação Econômico-Financeira".
5. Quando reconhecer documento padrão do cofre em uma exigência, preencha "documentoSugeridoId" com:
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
${hasText ? `TEXTO DO EDITAL / AVISO:\n${effectiveText.slice(0, 28000)}` : ""}`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: promptText },
      ];
      if (hasPdf) {
        const cleanBase64 = validatePdfBase64Payload(pdfBase64, "PDF da oferta/edital");
        parts.unshift({
          inlineData: { mimeType: "application/pdf", data: cleanBase64 },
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
            riscos: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            clausulasRestritivas: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            multasPenalidades: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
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
            dadosAusentes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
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
      });

      let parsed: Record<string, unknown>;
      try {
        parsed = parseModelJson(text);
      } catch (parseErr) {
        const { fallback } = getConfiguredGeminiModels();
        if (!usedFallback && fallback && fallback !== modelUsed) {
          console.warn(
            `[NEXLIC OfferAnalyzer] Saída JSON inválida de "${modelUsed}". Repetindo análise no modelo fallback "${fallback}".`
          );
          const fbRes = await generateModelWithTimeoutAndFallback(ai, {
            contents: { parts },
            config: requestConfig,
            forceModel: fallback,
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
      };

      res.json({ ...normalizedAnalysis, actionMode: safeMode, analysis: normalizedAnalysis });
    } catch (error) {
      const status = error instanceof AiModelError ? error.statusCode : 500;
      const msg = error instanceof Error ? error.message : "Erro ao processar análise da oferta.";
      console.error("[NEXLIC OfferAnalyzer] Falha na análise:", {
        status,
        hasPdf,
        hasText,
        hasPncp,
        actionMode: safeMode,
        error: msg,
      });
      res.status(status).json({ error: msg });
    }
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

  // COMANDO 07 — Minuta assistida por IA para Recursos, Impugnações e Esclarecimentos
  router.post("/ai/legal-draft", requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res) => {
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
    } = req.body ?? {};

    const allowedTypes = new Set([
      "pedido_esclarecimento",
      "impugnacao",
      "intencao_recurso",
      "recurso_administrativo",
      "contrarrazoes",
    ]);
    const cleanType = allowedTypes.has(String(tipo)) ? String(tipo) : "pedido_esclarecimento";
    const cleanFatos = String(fatos || "").trim().slice(0, 4000);
    const cleanArgumentos = String(argumentos || "").trim().slice(0, 4000);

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
    };

    try {
      const promptText = `Você é um redator técnico especializado em licitações públicas brasileiras (Lei nº 14.133/2021).
Elabore uma MINUTA PRELIMINAR DE ${typeLabels[cleanType] || "PEÇA LICITATÓRIA"} para revisão humana obrigatória.

REGRAS ESTRITAS DE CONFORMIDADE (PROIBIDO VIOLAR):
1. NÃO INVENTE números de artigos, incisos, parágrafos, acórdãos do TCU, súmulas ou jurisprudência.
2. Só cite norma jurídica se você tiver certeza absoluta de sua existência no ordenamento brasileiro (ex.: princípios explícitos da Lei nº 14.133/2021 ou CF/88 art. 37, XXI); em qualquer dúvida sobre número de acórdão ou dispositivo infralegal específico, NÃO chute — marque como "[VERIFICAR NORMA/JURISPRUDÊNCIA APLICÁVEL ANTES DO PROTOCOLO]".
3. Deixe explícito no texto que se trata de minuta para revisão e protocolo MANUAL pelo usuário no portal oficial (nenhum protocolo automático existe).
4. Baseie-se exclusivamente nos fatos informados abaixo, sem inventar cláusulas de edital não fornecidas.

DADOS DO CERTAME:
- Tipo de peça: ${typeLabels[cleanType]}
- Pregão / Processo: ${String(numeroPregao || "[INFORMAR]")}
- Órgão Público: ${String(orgao || "[INFORMAR]")}
- Portal: ${String(portal || "[INFORMAR]")}
- Objeto: ${String(objeto || "[INFORMAR OBJETO DO CERTAME]").slice(0, 800)}
- Prazo do Edital: ${String(prazoEspecificoEdital || "Não informado")}

FATOS INFORMADOS:
${cleanFatos || "Não detalhados pelo usuário."}

ARGUMENTOS / TESES INFORMADOS:
${cleanArgumentos || "Não detalhados pelo usuário."}

PEDIDOS INFORMADOS:
${String(pedidos || "A serem definidos na conclusão da minuta.").slice(0, 1500)}`;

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
  });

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

  return router;
}
