import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { formatCurrency, valorPorExtenso } from "../data/seed";
import { calculateItemPricing } from "./pricingEngine";
import type {
  CompanyProfile,
  FeasibilityMemorySummary,
  GlobalParams,
  LegalProcedure,
  PortalFeeConfig,
  Tender,
  TenderRiskAssessment,
} from "../types";

export interface ProposalDocxOptions {
  tender: Tender;
  company: CompanyProfile;
  globalParams: GlobalParams;
  activePortalFee: PortalFeeConfig;
  validadeDias: number;
  templateId?: "padrao-14133" | "srp-detalhada" | "servicos-tecnicos";
  prazoEntregaTexto?: string;
  condicoesPagamentoTexto?: string;
  observacoesComplementares?: string;
  incluirDeclaracoesUnificadas?: boolean;
}

export async function exportProposalAsDocxBlob(
  options: ProposalDocxOptions
): Promise<Blob> {
  const {
    tender,
    company,
    globalParams,
    activePortalFee,
    validadeDias,
    templateId = "padrao-14133",
    prazoEntregaTexto,
    condicoesPagamentoTexto,
    observacoesComplementares,
    incluirDeclaracoesUnificadas = true,
  } = options;

  const principalRep =
    company.sociosRepresentantes?.find((r) => r.principal) ||
    company.sociosRepresentantes?.[0];
  const repName = principalRep?.nome || company.representante || "Representante Legal";
  const repCpf = principalRep?.cpf || company.cpfRepresentante || "Não informado";
  const repCargo = principalRep?.cargo || company.cargoRepresentante || "Sócio-Administrador";

  const rowsCalc = (tender.itens || []).map((item) => {
    const calc = calculateItemPricing(
      item,
      globalParams.defaultImposto,
      globalParams.defaultMargem,
      "financeiro",
      activePortalFee,
      tender.itens.length
    );
    return { item, calc };
  });

  const totalGlobal = rowsCalc.reduce((acc, r) => acc + r.calc.precoMinimoTotal, 0);

  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    left: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    right: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
  };

  const makeCell = (text: string, bold = false, align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT) =>
    new TableCell({
      borders: cellBorder,
      children: [
        new Paragraph({
          alignment: align,
          children: [new TextRun({ text, bold, size: 18 })],
        }),
      ],
    });

  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      makeCell("Item", true, AlignmentType.CENTER),
      makeCell("Descrição", true),
      makeCell("Marca / Modelo", true),
      makeCell("Unid.", true, AlignmentType.CENTER),
      makeCell("Qtd", true, AlignmentType.CENTER),
      makeCell("V. Unitário", true, AlignmentType.RIGHT),
      makeCell("V. Total", true, AlignmentType.RIGHT),
    ],
  });

  const bodyRows = rowsCalc.map(({ item, calc }) =>
    new TableRow({
      children: [
        makeCell(String(item.numero), true, AlignmentType.CENTER),
        makeCell(item.descricao || "-"),
        makeCell(item.marcaModelo || "A definir / conforme edital"),
        makeCell(item.unidade || "UN", false, AlignmentType.CENTER),
        makeCell(String(item.qtd || 1), false, AlignmentType.CENTER),
        makeCell(formatCurrency(calc.precoMinimoUnitario), false, AlignmentType.RIGHT),
        makeCell(formatCurrency(calc.precoMinimoTotal), true, AlignmentType.RIGHT),
      ],
    })
  );

  const itemsTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });

  const templateTitle =
    templateId === "srp-detalhada"
      ? "PROPOSTA COMERCIAL — SISTEMA DE REGISTRO DE PREÇOS (SRP)"
      : templateId === "servicos-tecnicos"
        ? "PROPOSTA TÉCNICA E COMERCIAL DE PRESTAÇÃO DE SERVIÇOS"
        : "PROPOSTA COMERCIAL OFICIAL (LEI Nº 14.133/2021)";

  const todayLong = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: company.razaoSocial || "EMPRESA LICITANTE", bold: true })],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `CNPJ: ${company.cnpj || "Não informado"}  |  IE: ${company.ie || "Isento"}  |  Enquadramento: ${company.enquadramento || "-"}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `${company.endereco || ""}  |  Tel/WhatsApp: ${company.telefone || company.whatsapp || "-"}  |  E-mail: ${company.email || "-"}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: templateTitle, bold: true })],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `À(O): ${tender.orgao}`, bold: true, size: 22 }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Processo / Pregão: ${tender.numeroPregao}  |  Portal: ${tender.portal}  |  Critério: ${tender.criterioJulgamento}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `Objeto: ${tender.objeto}`, size: 20 }),
      ],
    }),
    new Paragraph({ text: "" }),
    itemsTable,
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `VALOR GLOBAL DA PROPOSTA: ${formatCurrency(totalGlobal)} (${valorPorExtenso(totalGlobal)}).`,
          bold: true,
          size: 22,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `1. Validade da Proposta: ${validadeDias} dias corridos contados da data da sessão pública.`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `2. Prazo de Entrega e Garantia: ${prazoEntregaTexto || tender.riscos?.entregaGarantia || "Conforme especificações do Termo de Referência e Edital."}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `3. Condições de Pagamento: ${condicoesPagamentoTexto || "Conforme cláusulas financeiras previstas em Edital/Contrato mediante atesto e nota fiscal."}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: "4. Integralidade dos Custos: Nos preços ofertados estão inclusos todos os custos diretos e indiretos, materiais, mão de obra, tributos, frete CIF e encargos legais nos termos da Lei nº 14.133/2021.",
          size: 20,
        }),
      ],
    }),
    ...(observacoesComplementares
      ? [
          new Paragraph({
            children: [
              new TextRun({ text: `5. Observações: ${observacoesComplementares}`, size: 20 }),
            ],
          }),
        ]
      : []),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Dados Bancários: Banco ${company.banco || "-"} | Ag. ${company.agencia || "-"} | CC ${company.conta || "-"} | PIX ${company.pix || "-"}`,
          bold: true,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: todayLong, size: 20 })],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: "______________________________________________", size: 20 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: repName.toUpperCase(), bold: true, size: 20 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: `${repCargo} • CPF: ${repCpf}`, size: 18 })],
    }),
  ];

  if (incluirDeclaracoesUnificadas) {
    children.push(
      new Paragraph({ text: "", pageBreakBefore: true }),
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        children: [
          new TextRun({
            text: "DECLARAÇÕES UNIFICADAS DE HABILITAÇÃO (LEI Nº 14.133/2021)",
            bold: true,
          }),
        ],
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: `A empresa ${company.razaoSocial}, inscrita no CNPJ nº ${company.cnpj || "______________"}, sediada em ${company.endereco || "sede cadastral"}, por seu representante legal ${repName}, ${repCargo}, CPF ${repCpf}, DECLARA sob as penas da Lei, para fins do processo ${tender.numeroPregao} (${tender.orgao}):`,
            size: 20,
          }),
        ],
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: "I. Atende aos requisitos de habilitação jurídica, fiscal, social, trabalhista e econômico-financeira do Edital (Art. 63, I, Lei 14.133/2021).",
            size: 20,
          }),
        ],
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: "II. Não emprega menor de 18 anos em trabalho noturno, perigoso ou insalubre nem menor de 16 anos, salvo aprendiz a partir de 14 anos (Art. 7º, XXXIII, CF/88).",
            size: 20,
          }),
        ],
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: "III. Inexistem fatos impeditivos para habilitação e contratação junto à Administração Pública (Arts. 14 e 156, Lei 14.133/2021).",
            size: 20,
          }),
        ],
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: "IV. Cumpre a reserva de cargos para PCD e reabilitados e a proposta compreende integralidade dos custos trabalhistas (Art. 63, IV e § 1º).",
            size: 20,
          }),
        ],
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: `V. Enquadramento: ${company.enquadramento || "Empresa participante"} nos termos da legislação vigente.`,
            size: 20,
          }),
        ],
      }),
      new Paragraph({ text: "" }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: `${repName.toUpperCase()} — CPF ${repCpf}`, bold: true, size: 20 })],
      })
    );
  }

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });
  return Packer.toBlob(doc);
}

export async function exportLegalProcedureAsDocxBlob(
  proc: LegalProcedure,
  company: CompanyProfile
): Promise<Blob> {
  const principalRep =
    company.sociosRepresentantes?.find((r) => r.principal) ||
    company.sociosRepresentantes?.[0];
  const repName = principalRep?.nome || company.representante || "Representante Legal";
  const repCpf = principalRep?.cpf || company.cpfRepresentante || "Não informado";
  const repCargo = principalRep?.cargo || company.cargoRepresentante || "Sócio-Administrador";

  const typeLabelMap: Record<string, string> = {
    pedido_esclarecimento: "PEDIDO DE ESCLARECIMENTO",
    impugnacao: "IMPUGNAÇÃO AO EDITAL",
    intencao_recurso: "MANIFESTAÇÃO DE INTENÇÃO DE RECURSO",
    recurso_administrativo: "RAZÕES DE RECURSO ADMINISTRATIVO",
    contrarrazoes: "CONTRARRAZÕES DE RECURSO ADMINISTRATIVO",
    reequilibrio_aditivo: "PEDIDO DE REEQUILÍBRIO ECONÔMICO-FINANCEIRO / ADITIVO CONTRATUAL",
  };

  const checkedCitations = (proc.fundamentosSugeridos || []).filter((c) => c.conferidoPorHumano);
  const lines = String(proc.minutaTexto || "").split(/\r?\n/);

  const children: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [
        new TextRun({
          text: `${typeLabelMap[proc.tipo] || "PEÇA ADMINISTRATIVA"} — ${proc.numeroPregao}`,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Órgão Público: ${proc.orgao}  |  Portal: ${proc.portal}  |  Prazo limite: ${proc.dataLimite || "-"}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Requerente: ${company.razaoSocial}  |  CNPJ: ${company.cnpj || "-"}  |  End.: ${company.endereco || "-"}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Representante Legal: ${repName} (${repCargo})  |  CPF: ${repCpf}  |  Status Interno: ${proc.status}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    ...(lines.length > 0 && proc.minutaTexto.trim().length > 0
      ? lines.map(
          (line) =>
            new Paragraph({
              children: [new TextRun({ text: line || " ", size: 22 })],
            })
        )
      : [
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            children: [new TextRun({ text: "I. DOS FATOS", bold: true })],
          }),
          new Paragraph({ children: [new TextRun({ text: proc.fatos || "-", size: 22 })] }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            children: [new TextRun({ text: "II. DAS RAZÕES E ARGUMENTOS", bold: true })],
          }),
          new Paragraph({ children: [new TextRun({ text: proc.argumentos || "-", size: 22 })] }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            children: [new TextRun({ text: "III. DOS PEDIDOS", bold: true })],
          }),
          new Paragraph({ children: [new TextRun({ text: proc.pedidos || "-", size: 22 })] }),
        ]),
    ...(checkedCitations.length > 0
      ? [
          new Paragraph({ text: "" }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            children: [
              new TextRun({
                text: "REFERÊNCIAS NORMATIVAS CONFERIDAS PELA EQUIPE",
                bold: true,
              }),
            ],
          }),
          ...checkedCitations.map(
            (c) =>
              new Paragraph({
                children: [
                  new TextRun({
                    text: `• ${c.diploma} (${c.artigoOuSumula}): ${c.aplicabilidade}`,
                    size: 20,
                  }),
                ],
              })
          ),
        ]
      : []),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: `${repName.toUpperCase()} — CPF ${repCpf} (Documento preparado no NEXLIC para conferência e protocolo oficial manual)`,
          size: 18,
          italics: true,
        }),
      ],
    }),
  ];

  const doc = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBlob(doc);
}

export interface ContractReadjustmentDocxOptions {
  company: CompanyProfile;
  numeroContratoOuAta: string;
  numeroPregao?: string;
  orgao: string;
  cnpjOrgao?: string;
  objeto: string;
  indice: string;
  dataBase: string;
  dataReferencia: string;
  mesesConsiderados: number;
  percentualAcumulado: number;
  valorAnterior: number;
  valorReajustado: number;
  fonteDados: string;
  observacaoAdicional?: string;
}

export async function exportContractReadjustmentAsDocxBlob(
  options: ContractReadjustmentDocxOptions
): Promise<Blob> {
  const {
    company,
    numeroContratoOuAta,
    numeroPregao,
    orgao,
    cnpjOrgao,
    objeto,
    indice,
    dataBase,
    dataReferencia,
    mesesConsiderados,
    percentualAcumulado,
    valorAnterior,
    valorReajustado,
    fonteDados,
    observacaoAdicional,
  } = options;

  const principalRep =
    company.sociosRepresentantes?.find((r) => r.principal) ||
    company.sociosRepresentantes?.[0];
  const repName = principalRep?.nome || company.representante || "Representante Legal";
  const repCpf = principalRep?.cpf || company.cpfRepresentante || "Não informado";
  const repCargo = principalRep?.cargo || company.cargoRepresentante || "Sócio-Administrador";

  const diferenca = valorReajustado - valorAnterior;
  const todayLong = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const children: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      heading: HeadingLevel.HEADING_1,
      children: [
        new TextRun({
          text: "PEDIDO DE REAJUSTE CONTRATUAL / APOSTILAMENTO EM SENTIDO ESTRITO",
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: "MINUTA OPERACIONAL — VALIDAR COM O JURÍDICO ANTES DO PROTOCOLO",
          bold: true,
          italics: true,
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `À(O): ${orgao}${cnpjOrgao ? ` (CNPJ: ${cnpjOrgao})` : ""}`,
          bold: true,
          size: 22,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Instrumento: ${numeroContratoOuAta}${numeroPregao ? `  |  Pregão/Edital: ${numeroPregao}` : ""}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Contratada: ${company.razaoSocial}  |  CNPJ: ${company.cnpj || "-"}  |  E-mail: ${company.email || "-"}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: "1. DO OBJETO E FUNDAMENTAÇÃO", bold: true })],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Objeto contratado: ${objeto || "Conforme instrumento contratual vigente."}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Nos termos do Art. 25, § 7º, Art. 92, § 3º, e Art. 136 da Lei nº 14.133/2021 e da cláusula de reajuste prevista no contrato/ata em epígrafe, requeremos a aplicação do índice oficial ${indice} após transcorrida a periodicidade legal contada da data-base ${dataBase}.`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: "2. MEMÓRIA DE CÁLCULO", bold: true })],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Índice aplicado: ${indice} (Fonte: ${fonteDados})`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Período apurado: Data-base ${dataBase} até referência ${dataReferencia} (${mesesConsiderados} competência(s) mensal(is))`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Variação acumulada no período: ${percentualAcumulado.toFixed(4)}%`,
          bold: true,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Valor Contratual Anterior: ${formatCurrency(valorAnterior)}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Diferença Apurada: ${formatCurrency(diferenca)}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Novo Valor Reajustado: ${formatCurrency(valorReajustado)} (${valorPorExtenso(valorReajustado)}).`,
          bold: true,
          size: 22,
        }),
      ],
    }),
    ...(observacaoAdicional
      ? [
          new Paragraph({ text: "" }),
          new Paragraph({
            children: [
              new TextRun({
                text: `3. Observações e Documentos Juntados: ${observacaoAdicional}`,
                size: 20,
              }),
            ],
          }),
        ]
      : []),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: "AVISO: Simulação/memória gerada para conferência técnica. Validar cláusulas contratuais, preclusão lógica (eventual renovação anterior) e limites legais com o departamento jurídico antes do protocolo oficial.",
          italics: true,
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: todayLong, size: 20 })],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: `${repName.toUpperCase()} — ${repCargo} (CPF: ${repCpf})`,
          bold: true,
          size: 18,
        }),
      ],
    }),
  ];

  const doc = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBlob(doc);
}


export async function exportRiskReportAsDocxBlob(
  assessment: TenderRiskAssessment,
  company: CompanyProfile
): Promise<Blob> {
  const children: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [
        new TextRun({
          text: `RELATÓRIO DE GESTÃO DE RISCO — ${assessment.numeroPregao}`,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Empresa: ${company.razaoSocial} (${company.cnpj || "-"}) | Órgão: ${assessment.orgao}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Nível Geral: ${assessment.nivelGeral.toUpperCase()} (${assessment.scoreGlobal}/100) | Calculado em: ${new Date(assessment.calculadoEm).toLocaleString("pt-BR")}`,
          bold: true,
          size: 22,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [new TextRun({ text: assessment.resumoExecutivo, size: 22 })],
    }),
    ...assessment.pilares.flatMap((p) => [
      new Paragraph({ text: "" }),
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        children: [
          new TextRun({
            text: `Pilar ${p.pilar}: ${p.nivel} (${p.score}/100)`,
            bold: true,
          }),
        ],
      }),
      ...p.fatoresDetectados.map(
        (f) => new Paragraph({ children: [new TextRun({ text: `• Fator: ${f}`, size: 20 })] })
      ),
      ...p.recomendacoesPreventivas.map(
        (r) => new Paragraph({ children: [new TextRun({ text: `→ Mitigação: ${r}`, size: 20 })] })
      ),
    ]),
  ];

  const doc = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBlob(doc);
}

export async function exportUnifiedDeclarationAsDocxBlob(
  tender: Tender,
  company: CompanyProfile
): Promise<Blob> {
  const principalRep =
    company.sociosRepresentantes?.find((r) => r.principal) ||
    company.sociosRepresentantes?.[0];
  const repName = principalRep?.nome || company.representante || "Representante Legal";
  const repCpf = principalRep?.cpf || company.cpfRepresentante || "Não informado";
  const repCargo = principalRep?.cargo || company.cargoRepresentante || "Sócio-Administrador";

  const todayLong = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const children: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      heading: HeadingLevel.HEADING_1,
      children: [
        new TextRun({
          text: "DECLARAÇÕES UNIFICADAS DE HABILITAÇÃO",
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: "Lei Federal nº 14.133/2021 e Lei Complementar nº 123/2006",
          italics: true,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `À ${tender.orgao || "Comissão de Contratação / Pregoeiro"}`,
          bold: true,
          size: 22,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Referência: ${tender.numeroPregao} | Portal: ${tender.portal || "PNCP"}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Objeto: ${tender.objeto}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `A empresa ${company.razaoSocial}, inscrita no CNPJ nº ${company.cnpj || "______________"}, sediada em ${company.endereco || "sede cadastral"}, por intermédio de seu representante legal ${repName}, ${repCargo}, inscrito no CPF sob o nº ${repCpf}, DECLARA, sob as penas da Lei e para os devidos fins de participação e habilitação no certame em epígrafe, que:`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: "I. REQUISITOS DE HABILITAÇÃO (Art. 63, I, Lei nº 14.133/2021): Atende plenamente a todas as exigências de habilitação jurídica, fiscal, social, trabalhista, técnica e econômico-financeira previstas no Edital e seus anexos.",
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: "II. PROIBIÇÃO DE TRABALHO INFANTIL (Art. 68, VI, Lei nº 14.133/2021 e Art. 7º, XXXIII, CF/88): Não emprega menor de 18 (dezoito) anos em trabalho noturno, perigoso ou insalubre e não emprega menor de 16 (dezesseis) anos, salvo menor, a partir de 14 (quatorze) anos, na condição de aprendiz.",
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: "III. INEXISTÊNCIA DE FATOS IMPEDITIVOS (Arts. 14 e 156, Lei nº 14.133/2021): Até a presente data inexistem fatos impeditivos para sua habilitação e contratação junto à Administração Pública (CEIS/CNEP/SICAF), comprometendo-se a comunicar eventual ocorrência superveniente.",
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: "IV. RESERVA DE CARGOS E INTEGRALIDADE DA PROPOSTA (Art. 63, IV e § 1º, Lei nº 14.133/2021): Cumpre as exigências de reserva de cargos prevista em lei para pessoa com deficiência e para reabilitado da Previdência Social, bem como declara que suas propostas econômicas compreendem a integralidade dos custos para atendimento dos direitos trabalhistas assegurados na Constituição Federal e normas vigentes.",
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: "V. ELABORAÇÃO INDEPENDENTE DE PROPOSTA: A proposta apresentada foi elaborada de maneira independente, sem qualquer conluio, combinação ou ajuste prévio com outros licitantes.",
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `VI. ENQUADRAMENTO EMPRESARIAL (LC nº 123/2006): Declara possuir o enquadramento "${company.enquadramento || "Empresa participante"}", atendendo aos limites legais de receita bruta e não incidindo nas vedações do Art. 3º, § 4º, da Lei Complementar nº 123/2006 (quando aplicável ao tratamento diferenciado ME/EPP).`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: todayLong, size: 20 })],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: "______________________________________________", size: 20 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: repName.toUpperCase(), bold: true, size: 20 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: `${repCargo} • CPF: ${repCpf}`, size: 18 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: `${company.razaoSocial} • CNPJ: ${company.cnpj || "-"}`, size: 18 })],
    }),
  ];

  const doc = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBlob(doc);
}

export async function exportFeasibilityMemoryAsDocxBlob(
  memory: FeasibilityMemorySummary,
  tender: Tender,
  company: CompanyProfile,
  opts?: { cenarioNome?: string; impostoPerc?: number }
): Promise<Blob> {
  const principalRep =
    company.sociosRepresentantes?.find((r) => r.principal) ||
    company.sociosRepresentantes?.[0];
  const repName = principalRep?.nome || company.representante || "Representante Legal";
  const repCpf = principalRep?.cpf || company.cpfRepresentante || "Não informado";
  const repCargo = principalRep?.cargo || company.cargoRepresentante || "Sócio-Administrador";

  const todayLong = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    left: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    right: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
  };

  const makeCell = (
    text: string,
    bold = false,
    align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT
  ) =>
    new TableCell({
      borders: cellBorder,
      children: [
        new Paragraph({
          alignment: align,
          children: [new TextRun({ text, bold, size: 16 })],
        }),
      ],
    });

  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      makeCell("Item", true, AlignmentType.CENTER),
      makeCell("Descrição / Qtd", true),
      makeCell("Aquisição (Un)", true, AlignmentType.RIGHT),
      makeCell("Frete/Seg (Un)", true, AlignmentType.RIGHT),
      makeCell("Tributos+Portal (Un)", true, AlignmentType.RIGHT),
      makeCell("Desp.Op+Gar (Un)", true, AlignmentType.RIGHT),
      makeCell("Break-Even (Un)", true, AlignmentType.RIGHT),
      makeCell("Ofertado (Un)", true, AlignmentType.RIGHT),
      makeCell("Lucro Líq. Total", true, AlignmentType.RIGHT),
      makeCell("Margem %", true, AlignmentType.RIGHT),
      makeCell("Exequibilidade", true),
    ],
  });

  const itemRows = memory.rows.map((row) => {
    const logUnit =
      row.freteUnitario + row.seguroUnitario + row.entregaAdicionalUnitario;
    const tribPortalUnit = row.impostoUnitario + row.taxaPortalUnitario;
    const despGarUnit = row.despesaOperacionalUnitario + row.garantiaRateadaUnitario;
    return new TableRow({
      children: [
        makeCell(String(row.numero), false, AlignmentType.CENTER),
        makeCell(`${row.descricao} (${row.qtd} ${row.unidade})`),
        makeCell(formatCurrency(row.custoUnitarioAquisicao), false, AlignmentType.RIGHT),
        makeCell(formatCurrency(logUnit), false, AlignmentType.RIGHT),
        makeCell(formatCurrency(tribPortalUnit), false, AlignmentType.RIGHT),
        makeCell(formatCurrency(despGarUnit), false, AlignmentType.RIGHT),
        makeCell(formatCurrency(row.breakEvenUnitario), false, AlignmentType.RIGHT),
        makeCell(formatCurrency(row.precoOfertadoUnitario), true, AlignmentType.RIGHT),
        makeCell(formatCurrency(row.lucroLiquidoTotal), false, AlignmentType.RIGHT),
        makeCell(`${row.margemLiquidaPerc.toFixed(1)}%`, false, AlignmentType.RIGHT),
        makeCell(row.statusExequibilidade),
      ],
    });
  });

  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...itemRows],
  });

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      heading: HeadingLevel.HEADING_1,
      children: [
        new TextRun({
          text: company.razaoSocial.toUpperCase(),
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: `CNPJ: ${company.cnpj || "-"}  |  ${company.endereco || "-"}  |  ${company.email || "-"}`,
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [
        new TextRun({
          text: `PLANILHA DE COMPOSIÇÃO DE CUSTOS E MEMÓRIA DE EXEQUIBILIDADE — ${tender.numeroPregao}`,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Órgão Licitante: ${tender.orgao}  |  Cenário: ${opts?.cenarioNome || "Proposta / Disputa"}  |  Regime Tributário: ${memory.regimeTributario}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Objeto: ${tender.objeto || "Conforme Edital e Termo de Referência."}`,
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    table,
    new Paragraph({ text: "" }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: "CONSOLIDAÇÃO ECONÔMICO-FINANCEIRA GLOBAL", bold: true })],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Receita Bruta Ofertada: ${formatCurrency(memory.receitaGlobal)} (${valorPorExtenso(memory.receitaGlobal)})`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Aquisição de Mercadorias / Insumos: ${formatCurrency(memory.custoAquisicaoGlobal)}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Logística (Frete, Seguro e Entrega Adicional): ${formatCurrency(memory.freteSeguroGlobal)}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Carga Tributária Efetiva + Taxas de Portal: ${formatCurrency(memory.impostosGlobal + memory.taxaPortalGlobal)} (Impostos: ${formatCurrency(memory.impostosGlobal)} | Portal: ${formatCurrency(memory.taxaPortalGlobal)})`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Despesas Operacionais Fixas + Rateio de Garantias: ${formatCurrency(memory.despesasOperacionaisGlobal + memory.custoGarantiasGlobal)} (Operacional: ${formatCurrency(memory.despesasOperacionaisGlobal)} | Garantias: ${formatCurrency(memory.custoGarantiasGlobal)})`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Custo Total Consolidado (Ponto de Equilíbrio): ${formatCurrency(memory.custoTotalGlobal)}  |  Break-Even Estimado Global: ${formatCurrency(memory.breakEvenGlobal)}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `• Lucro Líquido Projetado: ${formatCurrency(memory.lucroLiquidoGlobal)} (${memory.margemLiquidaGlobalPerc.toFixed(2)}% sobre a receita)`,
          bold: true,
          size: 22,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `DEMONSTRAÇÃO DE EXEQUIBILIDADE (Art. 59, § 4º, e Art. 11 da Lei nº 14.133/2021): A presente planilha comprova a integral cobertura dos custos diretos de aquisição, encargos logísticos, tributação aplicável, taxas de plataforma, despesas operacionais e garantias financeiras vinculadas ao certame. Itens exequíveis sem ressalvas: ${memory.itensExequiveis}; itens com desconto >50% ou pendentes de comprovação documental complementar: ${memory.itensDiligencia}; itens deficitários/acima do teto: ${memory.itensInexequiveis}.`,
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: todayLong, size: 18 })],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: `${repName.toUpperCase()} — ${repCargo} (CPF: ${repCpf})`,
          bold: true,
          size: 18,
        }),
      ],
    }),
  ];

  const doc = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBlob(doc);
}

export interface AdhesionCaronaDocxOptions {
  company: CompanyProfile;
  numeroAta: string;
  numeroControlePNCP: string;
  orgaoGerenciador: string;
  cnpjOrgaoGerenciador?: string;
  contatoGerenciador: string;
  orgaoAderente: string;
  cnpjOrgaoAderente?: string;
  objeto: string;
  vigenciaFim?: string;
  fornecedorBeneficiario: string;
  cnpjFornecedor?: string;
  regraLimiteAplicada: string;
  limiteIndividualPerc: number;
  limiteGlobalPerc: number;
  itens: Array<{
    numero: number;
    descricao: string;
    unidade: string;
    quantidadeRegistrada: number;
    saldoDisponivel: number;
    quantidadeSolicitada: number;
    valorUnitario: number;
  }>;
  justificativaVantajosidade?: string;
}

export async function exportAdhesionCaronaAsDocxBlob(
  options: AdhesionCaronaDocxOptions
): Promise<Blob> {
  const {
    company,
    numeroAta,
    numeroControlePNCP,
    orgaoGerenciador,
    cnpjOrgaoGerenciador,
    contatoGerenciador,
    orgaoAderente,
    cnpjOrgaoAderente,
    objeto,
    vigenciaFim,
    fornecedorBeneficiario,
    cnpjFornecedor,
    regraLimiteAplicada,
    limiteIndividualPerc,
    limiteGlobalPerc,
    itens,
    justificativaVantajosidade,
  } = options;

  const principalRep =
    company.sociosRepresentantes?.find((r) => r.principal) ||
    company.sociosRepresentantes?.[0];
  const repName = principalRep?.nome || company.representante || "Representante Legal";
  const repCpf = principalRep?.cpf || company.cpfRepresentante || "Não informado";
  const repCargo = principalRep?.cargo || company.cargoRepresentante || "Sócio-Administrador";

  const todayLong = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    left: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
    right: { style: BorderStyle.SINGLE, size: 4, color: "94A3B8" },
  };

  const makeCell = (
    text: string,
    bold = false,
    align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT
  ) =>
    new TableCell({
      borders: cellBorder,
      children: [
        new Paragraph({
          alignment: align,
          children: [new TextRun({ text, bold, size: 18 })],
        }),
      ],
    });

  const safeItens = itens.length > 0
    ? itens
    : [
        {
          numero: 1,
          descricao: objeto || "Objeto conforme Ata de Registro de Preços",
          unidade: "UN",
          quantidadeRegistrada: 1,
          saldoDisponivel: 1,
          quantidadeSolicitada: 1,
          valorUnitario: 0,
        },
      ];

  const valorTotalSolicitado = safeItens.reduce(
    (acc, it) => acc + (Number(it.quantidadeSolicitada) || 0) * (Number(it.valorUnitario) || 0),
    0
  );

  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          makeCell("Item", true, AlignmentType.CENTER),
          makeCell("Descrição", true),
          makeCell("Unid.", true, AlignmentType.CENTER),
          makeCell("Saldo Est.", true, AlignmentType.RIGHT),
          makeCell("Qtd Solicitada", true, AlignmentType.RIGHT),
          makeCell("V. Unitário", true, AlignmentType.RIGHT),
          makeCell("Subtotal", true, AlignmentType.RIGHT),
        ],
      }),
      ...safeItens.map((it) => {
        const sub = (Number(it.quantidadeSolicitada) || 0) * (Number(it.valorUnitario) || 0);
        return new TableRow({
          children: [
            makeCell(String(it.numero), true, AlignmentType.CENTER),
            makeCell(it.descricao || "-"),
            makeCell(it.unidade || "UN", false, AlignmentType.CENTER),
            makeCell(String(it.saldoDisponivel || "-"), false, AlignmentType.RIGHT),
            makeCell(String(it.quantidadeSolicitada), true, AlignmentType.RIGHT),
            makeCell(formatCurrency(Number(it.valorUnitario) || 0), false, AlignmentType.RIGHT),
            makeCell(formatCurrency(sub), true, AlignmentType.RIGHT),
          ],
        });
      }),
    ],
  });

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      heading: HeadingLevel.HEADING_1,
      children: [
        new TextRun({
          text: "SOLICITAÇÃO FORMAL DE ADESÃO À ATA DE REGISTRO DE PREÇOS (CARONA)",
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: "MINUTA OPERACIONAL — VALIDAR PREVIAMENTE COM O JURÍDICO ANTES DO PROTOCOLO OFICIAL",
          bold: true,
          italics: true,
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `AO ÓRGÃO GERENCIADOR: ${orgaoGerenciador || "Órgão Gerenciador da Ata"}${cnpjOrgaoGerenciador ? ` (CNPJ: ${cnpjOrgaoGerenciador})` : ""}`,
          bold: true,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Contato / Unidade Gerenciadora: ${contatoGerenciador || "Setor de Licitações e Atas"}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Ata de Referência: ${numeroAta || "ARP PNCP"}  |  Controle PNCP: ${numeroControlePNCP || "-"}  |  Vigência até: ${vigenciaFim || "Verificar no edital/ata"}`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `ÓRGÃO ADERENTE INTERESSADO: ${orgaoAderente || "[Preencher Órgão Público Aderente]"}${cnpjOrgaoAderente ? ` (CNPJ: ${cnpjOrgaoAderente})` : ""}`,
          bold: true,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `FORNECEDOR BENEFICIÁRIO DA ATA: ${fornecedorBeneficiario || company.razaoSocial} (CNPJ: ${cnpjFornecedor || company.cnpj || "-"})`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `INTERMEDIADORA / LICITANTE VENCEDORA CADASTRADA: ${company.razaoSocial} (CNPJ: ${company.cnpj || "-"})`,
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: "1. OBJETO E ITENS PRETENDIDOS PARA ADESÃO", bold: true })],
    }),
    new Paragraph({
      children: [new TextRun({ text: `Objeto da Ata: ${objeto || "-"}`, size: 20 })],
    }),
    new Paragraph({ text: "" }),
    table,
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: `VALOR TOTAL ESTIMADO DA ADESÃO: ${formatCurrency(valorTotalSolicitado)} (${valorPorExtenso(valorTotalSolicitado)}).`,
          bold: true,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [
        new TextRun({
          text: "2. PARÂMETROS DE LIMITE CONFIGURADOS E JUSTIFICATIVA DE VANTAJOSIDADE",
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Regra de referência adotada no sistema: ${regraLimiteAplicada} — Limite individual de ${limiteIndividualPerc}% por órgão não participante e teto global de ${limiteGlobalPerc}% dos quantitativos registrados.`,
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text:
            justificativaVantajosidade?.trim() ||
            "Justificativa da vantajosidade econômica: a adesão à Ata vigente apresenta compatibilidade técnica com a necessidade administrativa e preços inferiores/compatíveis com a pesquisa de mercado vigente, devendo ser instruída com ETP/mapa comparativo e parecer jurídico do órgão aderente.",
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      children: [
        new TextRun({
          text: "AVISO DE CONFORMIDADE: Este documento é uma minuta de apoio operacional. A viabilidade jurídica da carona, limites aplicáveis (federais, estaduais ou municipais), anuência expressa do órgão gerenciador, aceite formal do fornecedor e vigência da ata devem ser validados com o setor jurídico antes da assinatura ou protocolo.",
          bold: true,
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: todayLong, size: 20 })],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: "______________________________________________", size: 20 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: `${repName.toUpperCase()} — ${repCargo} (CPF: ${repCpf})`,
          bold: true,
          size: 18,
        }),
      ],
    }),
  ];

  const doc = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBlob(doc);
}



