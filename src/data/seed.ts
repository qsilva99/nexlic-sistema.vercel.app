import type {
  ActiveRole,
  AuditLog,
  CompanyProfile,
  ComplianceDoc,
  FinancialRecord,
  HomologatedAta,
  PortalFee,
  PortalFeeConfig,
  PricingCalculation,
  RadarOpportunity,
  RbacUser,
  Supplier,
  Tender,
  TenderItem,
} from "../types";

export const PORTAL_LINKS = [
  { name: "PNCP", url: "https://pncp.gov.br/app/editais", color: "bg-slate-800 text-white" },
  { name: "Compras.gov.br", url: "https://www.gov.br/compras/pt-br", color: "bg-blue-50 text-blue-700 border border-blue-200" },
  { name: "BLL Compras", url: "https://bllcompras.com", color: "bg-amber-50 text-amber-800 border border-amber-200" },
  { name: "Portal de Compras Públicas", url: "https://www.portaldecompraspublicas.com.br", color: "bg-emerald-50 text-emerald-800 border border-emerald-200" },
  { name: "Licitanet", url: "https://licitanet.com.br", color: "bg-purple-50 text-purple-800 border border-purple-200" },
  { name: "Licitações-e (BB)", url: "https://www.licitacoes-e.com.br", color: "bg-yellow-50 text-yellow-800 border border-yellow-200" },
  { name: "BNC", url: "https://bnc.org.br", color: "bg-rose-50 text-rose-800 border border-rose-200" },
  { name: "ComprasNet BA", url: "https://www.comprasnet.ba.gov.br", color: "bg-cyan-50 text-cyan-800 border border-cyan-200" },
];

export const INITIAL_PORTAL_FEES: PortalFee[] = [
  { id: "pf-1", portal: "Compras.gov.br", tipo: "isento", valor: 0, observacao: "Portal Federal gratuito (SICAF)" },
  { id: "pf-2", portal: "ComprasNet BA", tipo: "isento", valor: 0, observacao: "Portal Estadual da Bahia gratuito" },
  { id: "pf-3", portal: "Licitações-e (BB)", tipo: "isento", valor: 0, observacao: "Isento para fornecedor cadastrado" },
  { id: "pf-4", portal: "BLL Compras", tipo: "percentual", valor: 1.5, observacao: "Taxa variável sobre lote adjudicado (até teto)" },
  { id: "pf-5", portal: "Portal de Compras Públicas", tipo: "percentual", valor: 1.2, observacao: "Taxa operacional / plano de adesão" },
  { id: "pf-6", portal: "Licitanet", tipo: "fixo", valor: 45.0, observacao: "Rateio médio de plano por disputa" },
  { id: "pf-7", portal: "BNC", tipo: "percentual", valor: 1.5, observacao: "Taxa de utilização sobre valor vencido" },
];

export const INITIAL_COMPANY: CompanyProfile = {
  razaoSocial: "LicitPro Comércio e Suprimentos Corporativos Ltda",
  nomeFantasia: "LicitPro Suprimentos",
  cnpj: "48.912.345/0001-88",
  ie: "198.452.110",
  im: "445.890-2",
  endereco: "Av. Getúlio Vargas, 1420, Sala 304 - Centro, Feira de Santana - BA, CEP 44001-320",
  telefone: "(75) 3221-8890",
  whatsapp: "5575999998888",
  email: "licitacoes@licitpro.com.br",
  regimeTributario: "Simples Nacional (Anexo I - Comércio)",
  enquadramento: "EPP - Empresa de Pequeno Porte (LC 123/2006)",
  banco: "Banco do Brasil (001)",
  agencia: "3452-1",
  conta: "88412-0",
  pix: "48.912.345/0001-88",
  representante: "Marcleidson Silva",
  cpfRepresentante: "045.889.112-00",
  cargoRepresentante: "Sócio-Administrador",
};

export const INITIAL_USERS: RbacUser[] = [
  { id: "u1", nome: "Marcleidson Silva", email: "admin@licitpro.com.br", whatsapp: "5575999998888", cargo: "Diretor / Administrador", role: "admin", isDefaultApprover: false },
  { id: "u2", nome: "Carlos Mendes", email: "tecnico@licitpro.com.br", whatsapp: "5575988112233", cargo: "Analista de Licitações", role: "tecnico", isDefaultApprover: false },
  { id: "u3", nome: "Fernanda Costa", email: "financeiro@licitpro.com.br", whatsapp: "5575999114455", cargo: "Gestora Financeira", role: "financeiro", isDefaultApprover: true },
];

export const INITIAL_COMPLIANCE_DOCS: ComplianceDoc[] = [
  { id: "doc-1", nome: "Certidão Negativa de Débitos Federais (Receita / PGFN)", emissao: "2026-09-10", validade: "2027-03-09", orgaoEmissor: "Receita Federal" },
  { id: "doc-2", nome: "CRF - Certificado de Regularidade do FGTS", emissao: "2026-11-12", validade: "2026-12-11", orgaoEmissor: "Caixa Econômica Federal" },
  { id: "doc-3", nome: "CNDT - Certidão Negativa de Débitos Trabalhistas", emissao: "2026-08-01", validade: "2027-01-28", orgaoEmissor: "TST" },
  { id: "doc-4", nome: "Certidão Negativa Estadual (SEFAZ-BA)", emissao: "2026-10-05", validade: "2026-12-04", orgaoEmissor: "SEFAZ Estadual" },
  { id: "doc-5", nome: "Certidão Negativa Municipal / Mobiliária", emissao: "2026-09-15", validade: "2026-11-15", orgaoEmissor: "Prefeitura Municipal" },
  { id: "doc-6", nome: "Contrato Social Consolidado & Cartão CNPJ", emissao: "2025-02-10", validade: "2030-12-31", orgaoEmissor: "Junta Comercial" },
];

export const INITIAL_SUPPLIERS: Supplier[] = [
  {
    id: "sup1",
    razaoSocial: "Kalunga Comércio e Indústria Gráfica S.A.",
    nomeFantasia: "Kalunga Atacado B2B",
    cnpj: "43.283.811/0001-50",
    categoria: "Material de Escritório",
    whatsapp: "5511988881111",
    cidadeUf: "São Paulo/SP",
    prazoEntrega: "3 dias úteis",
    avaliacao: 5,
    produtos: [
      { id: "p1", nome: "Papel Sulfite A4 75g Caixa c/ 10 Resmas (5000 fls)", sku: "PAP-A4-CX10", preco: 248.9, dataCotacao: "2026-11-20", link: "https://lista.mercadolivre.com.br/caixa-papel-sulfite-a4-10-resmas" },
      { id: "p2", nome: "Caneta Esferográfica Azul Caixa c/ 50 Unidades", sku: "CAN-AZ-50", preco: 36.5, dataCotacao: "2026-11-22", link: "https://lista.mercadolivre.com.br/caixa-caneta-esferografica-azul-50" },
    ],
    ocorrencias: [],
  },
  {
    id: "sup2",
    razaoSocial: "Distribuidora Bahia Clean Produtos de Higiene Ltda",
    nomeFantasia: "Bahia Clean Atacado",
    cnpj: "29.441.220/0001-12",
    categoria: "Material de Limpeza",
    whatsapp: "5575991234567",
    cidadeUf: "Feira de Santana/BA",
    prazoEntrega: "1 dia útil",
    avaliacao: 5,
    produtos: [
      { id: "p3", nome: "Água Sanitária 5 Litros Galão Concentrado", sku: "LMP-AS5L", preco: 13.8, dataCotacao: "2026-11-25", link: "https://lista.mercadolivre.com.br/agua-sanitaria-5-litros-galao" },
      { id: "p4", nome: "Detergente Líquido Neutro 500ml Caixa c/ 24 un", sku: "LMP-DET24", preco: 44.9, dataCotacao: "2026-11-25", link: "https://lista.mercadolivre.com.br/caixa-detergente-neutro-24-unidades" },
    ],
    ocorrencias: [],
  },
  {
    id: "sup3",
    razaoSocial: "TechDistribuidora Informática Ltda",
    nomeFantasia: "TechDistri B2B",
    cnpj: "05.570.714/0001-59",
    categoria: "Eletrônicos / Informática",
    whatsapp: "5519992223344",
    cidadeUf: "Campinas/SP",
    prazoEntrega: "4 dias úteis",
    avaliacao: 4,
    produtos: [
      { id: "p5", nome: "SSD 480GB SATA III Leitura 500MB/s", sku: "INF-SSD480", preco: 189.0, dataCotacao: "2026-11-18", link: "https://lista.mercadolivre.com.br/ssd-480gb-sata" },
      { id: "p6", nome: "Kit Teclado e Mouse Sem Fio ABNT2 USB", sku: "INF-KITSM", preco: 84.9, dataCotacao: "2026-11-21", link: "https://lista.mercadolivre.com.br/kit-teclado-mouse-sem-fio-abnt2" },
    ],
    ocorrencias: [
      { id: "oc-1", tipo: "Atraso na entrega", data: "2026-10-14", edital: "Dispensa 019/2026", observacao: "Atrasou 2 dias úteis na transportadora, mas entregou sem avarias." },
    ],
  },
];

export const INITIAL_RADAR_OPPORTUNITIES: RadarOpportunity[] = [
  {
    id: "pncp-1",
    numeroControlePNCP: "14043574000151-1-000142/2026",
    cnpjOrgao: "14043574000151",
    anoCompra: 2026,
    sequencialCompra: 142,
    orgao: "Prefeitura Municipal de Feira de Santana - Sec. de Administração",
    uf: "BA",
    municipio: "Feira de Santana",
    portal: "Compras.gov.br",
    modalidade: "Dispensa Eletrônica (Art. 75, II)",
    objeto: "Aquisição de material de expediente e papelaria (papel sulfite A4, pastas, canetas e grampeadores) para atendimento das unidades administrativas.",
    categoria: "Material de Escritório",
    valorEstimado: 4850.0,
    dataEncerramento: new Date(Date.now() + 20 * 3600 * 1000).toISOString(),
    linkPncp: "https://pncp.gov.br/app/editais",
    itensSugeridos: [
      { numero: 1, descricao: "Papel Sulfite A4, gramatura 75g/m², branco, caixa com 10 resmas de 500 folhas, certificação FSC/CERFLOR.", unidade: "CX", qtd: 12, valorRef: 295.0, termoBusca: "caixa papel sulfite a4 10 resmas 75g", custoFornecedor: 248.9, frete: 12.0, impostoPerc: 6, margemPerc: 18, marcaModelo: "Chamex Office A4" },
      { numero: 2, descricao: "Caneta esferográfica escrita média 1.0mm, corpo sextavado transparente, tinta azul, caixa com 50 unidades.", unidade: "CX", qtd: 15, valorRef: 48.0, termoBusca: "caixa caneta esferografica azul 50 unidades", custoFornecedor: 36.5, frete: 2.0, impostoPerc: 6, margemPerc: 18, marcaModelo: "BIC Cristal Azul" },
      { numero: 3, descricao: "Grampeador de mesa metálico, capacidade mínima para 25 folhas, compatível com grampos 26/6.", unidade: "UN", qtd: 20, valorRef: 29.5, termoBusca: "grampeador mesa metalico 25 folhas 26 6", custoFornecedor: 19.9, frete: 1.5, impostoPerc: 6, margemPerc: 18, marcaModelo: "Jocar Office Metálico" },
    ],
  },
  {
    id: "pncp-2",
    numeroControlePNCP: "00394502000144-1-000891/2026",
    cnpjOrgao: "00394502000144",
    anoCompra: 2026,
    sequencialCompra: 891,
    orgao: "Comando da Aeronáutica - Base Aérea de Salvador",
    uf: "BA",
    municipio: "Salvador",
    portal: "Compras.gov.br",
    modalidade: "Dispensa Eletrônica (Art. 75, II)",
    objeto: "Aquisição imediata de suprimentos de informática e periféricos (SSDs SATA, kits teclado/mouse sem fio e webcams Full HD) para manutenção de estações.",
    categoria: "Eletrônicos / Informática",
    valorEstimado: 5620.0,
    dataEncerramento: new Date(Date.now() + 42 * 3600 * 1000).toISOString(),
    linkPncp: "https://pncp.gov.br/app/editais",
    itensSugeridos: [
      { numero: 1, descricao: "Unidade de armazenamento SSD 480GB, interface SATA III 6Gb/s, formato 2.5 polegadas, leitura mínima 500MB/s.", unidade: "UN", qtd: 15, valorRef: 245.0, termoBusca: "ssd 480gb sata 2.5 500mb", custoFornecedor: 189.0, frete: 8.0, impostoPerc: 6, margemPerc: 20, marcaModelo: "Kingston A400 480GB" },
      { numero: 2, descricao: "Combo teclado padrão ABNT2 com tecla Ç e mouse óptico sem fio 2.4GHz com receptor nano USB.", unidade: "KIT", qtd: 14, valorRef: 138.9, termoBusca: "kit teclado mouse sem fio abnt2 usb", custoFornecedor: 84.9, frete: 6.0, impostoPerc: 6, margemPerc: 20, marcaModelo: "Logitech MK235" },
    ],
  },
  {
    id: "pncp-3",
    numeroControlePNCP: "13927801000149-1-000315/2026",
    cnpjOrgao: "13927801000149",
    anoCompra: 2026,
    sequencialCompra: 315,
    orgao: "Câmara Municipal de Lauro de Freitas",
    uf: "BA",
    municipio: "Lauro de Freitas",
    portal: "BLL Compras",
    modalidade: "Dispensa Eletrônica (Art. 75, II)",
    objeto: "Fornecimento de materiais de limpeza e higienização (água sanitária 5L, detergente neutro, papel toalha interfolha e álcool 70%).",
    categoria: "Material de Limpeza",
    valorEstimado: 3940.0,
    dataEncerramento: new Date(Date.now() + 96 * 3600 * 1000).toISOString(),
    linkPncp: "https://bllcompras.com",
    itensSugeridos: [
      { numero: 1, descricao: "Água sanitária, teor de cloro ativo 2,0% a 2,5% p/p, embalagem galão plástico resistente de 5 litros com registro ANVISA.", unidade: "GL", qtd: 80, valorRef: 19.5, termoBusca: "agua sanitaria 5 litros galao", custoFornecedor: 13.8, frete: 1.2, impostoPerc: 6, margemPerc: 18, marcaModelo: "Brilux 5L" },
      { numero: 2, descricao: "Detergente líquido neutro biodegradável, frasco 500ml, caixa fechada com 24 unidades.", unidade: "CX", qtd: 35, valorRef: 68.0, termoBusca: "caixa detergente liquido neutro 500ml 24 unidades", custoFornecedor: 44.9, frete: 3.5, impostoPerc: 6, margemPerc: 18, marcaModelo: "Ypê Neutro" },
    ],
  },
  {
    id: "pncp-4",
    numeroControlePNCP: "13937065000100-1-000088/2026",
    cnpjOrgao: "13937065000100",
    anoCompra: 2026,
    sequencialCompra: 88,
    orgao: "Secretaria da Educação do Estado da Bahia (NTE-19)",
    uf: "BA",
    municipio: "Feira de Santana",
    portal: "ComprasNet BA",
    modalidade: "Dispensa Eletrônica Estadual",
    objeto: "Aquisição de periféricos e webcams Full HD 1080p para salas de videoconferência administrativa.",
    categoria: "Eletrônicos / Informática",
    valorEstimado: 4290.0,
    dataEncerramento: new Date(Date.now() + 65 * 3600 * 1000).toISOString(),
    linkPncp: "https://www.comprasnet.ba.gov.br",
    itensSugeridos: [
      { numero: 1, descricao: "Webcam Full HD 1080p 30fps, microfone embutido com redução de ruído, conexão USB Plug and Play.", unidade: "UN", qtd: 18, valorRef: 238.33, termoBusca: "webcam full hd 1080p microfone usb", custoFornecedor: 158.0, frete: 6.5, impostoPerc: 6, margemPerc: 20, marcaModelo: "Logitech C920s" },
    ],
  },
];

export const INITIAL_TENDERS: Tender[] = [
  {
    id: "lic-101",
    orgao: "Prefeitura Municipal de Feira de Santana - Sec. de Administração",
    numeroPregao: "Dispensa Eletrônica nº 042/2026",
    portal: "Compras.gov.br",
    objeto: "Aquisição de material de expediente e papelaria (papel sulfite A4, pastas, canetas e grampeadores).",
    dataSessao: new Date(Date.now() + 20 * 3600 * 1000).toISOString(),
    prazoImpugnacao: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
    valorEstimado: 4850.0,
    criterioJulgamento: "Menor Preço por Item",
    status: "Aprovado para Disputa",
    resultado: "Em Andamento",
    valorFinalVencedor: 0,
    observacaoFinanceiro: "Margem validada. Pode disputar até o preço mínimo calculado.",
    aprovadoPor: "Fernanda Costa",
    dataAprovacao: "2026-11-26T16:20:00",
    empenho: {
      numero: "NE-2026/001489",
      dataRecebimento: "2026-11-27",
      prazoEntregaDias: 10,
      qtdConferida: "12 CX / 15 CX / 20 UN (Conferido 100%)",
      valorConferido: 4680.0,
      statusExecucao: "Empenhado / Comprando",
    },
    dossieDisputa: [
      { id: "dd-1", nome: "Proposta Comercial Assinada (Gov.br)", status: "Anexado" },
      { id: "dd-2", nome: "Certidões Fiscais (Federal, FGTS, CNDT, Estadual, Municipal)", status: "Anexado" },
      { id: "dd-3", nome: "Declarações Unificadas Lei 14.133/2021 & ME/EPP", status: "Anexado" },
      { id: "dd-4", nome: "Comprovante de Lances / Ata da Sessão", status: "Pendente" },
    ],
    historicoLances: [
      { id: "hl-1", itemNumero: 1, valor: 3580.0, horario: "10:14:22", status: "Lance Seguro" },
    ],
    riscos: {
      qualificacaoTecnica: "Atestado de capacidade técnica simplificado (dispensável até 1/4 do limite conforme art. 70, III da Lei 14.133/2021).",
      amostras: "Não exige amostra prévia; exige marca/modelo na proposta final.",
      entregaGarantia: "Entrega em até 10 dias corridos no Almoxarifado Central de Feira de Santana/BA. Garantia legal de 90 dias.",
      alertasCriticos: "Emitir NF-e com descrição idêntica ao empenho. Frete CIF.",
    },
    itens: [
      { id: "it-1", numero: 1, descricao: "Papel Sulfite A4, gramatura 75g/m², branco, caixa com 10 resmas de 500 folhas, certificação FSC/CERFLOR.", unidade: "CX", qtd: 12, valorRef: 295.0, termoBusca: "caixa papel sulfite a4 10 resmas 75g", custoFornecedor: 248.9, frete: 12.0, impostoPerc: 6, margemPerc: 18, marcaModelo: "Chamex Office A4", concorrenteAtual: 342.0, meuLanceAtual: 341.5 },
      { id: "it-2", numero: 2, descricao: "Caneta esferográfica escrita média 1.0mm, corpo sextavado transparente, tinta azul, caixa com 50 unidades.", unidade: "CX", qtd: 15, valorRef: 48.0, termoBusca: "caixa caneta esferografica azul 50 unidades", custoFornecedor: 36.5, frete: 2.0, impostoPerc: 6, margemPerc: 18, marcaModelo: "BIC Cristal Azul", concorrenteAtual: 52.0, meuLanceAtual: 51.5 },
      { id: "it-3", numero: 3, descricao: "Grampeador de mesa metálico, capacidade mínima para 25 folhas, compatível com grampos 26/6.", unidade: "UN", qtd: 20, valorRef: 29.5, termoBusca: "grampeador mesa metalico 25 folhas 26 6", custoFornecedor: 19.9, frete: 1.5, impostoPerc: 6, margemPerc: 18, marcaModelo: "Jocar Office Metálico", concorrenteAtual: 29.0, meuLanceAtual: 28.5 },
    ],
  },
  {
    id: "lic-102",
    orgao: "Câmara Municipal de Lauro de Freitas",
    numeroPregao: "Dispensa Eletrônica nº 019/2026",
    portal: "BLL Compras",
    objeto: "Fornecimento de materiais de limpeza e higienização (água sanitária 5L e detergente neutro).",
    dataSessao: new Date(Date.now() + 40 * 3600 * 1000).toISOString(),
    prazoImpugnacao: new Date(Date.now() + 16 * 3600 * 1000).toISOString(),
    valorEstimado: 3940.0,
    criterioJulgamento: "Menor Preço por Item",
    status: "Aguardando Aprovação Financeira",
    resultado: "Em Andamento",
    valorFinalVencedor: 0,
    observacaoFinanceiro: "",
    aprovadoPor: "",
    dataAprovacao: "",
    empenho: { numero: "", dataRecebimento: "", prazoEntregaDias: 7, qtdConferida: "", valorConferido: 0, statusExecucao: "Aguardando Empenho" },
    dossieDisputa: [
      { id: "dd-21", nome: "Proposta Comercial Assinada", status: "Pendente" },
      { id: "dd-22", nome: "Certidões Fiscais & SICAF", status: "Anexado" },
      { id: "dd-23", nome: "Declarações Lei 14.133/2021", status: "Anexado" },
    ],
    historicoLances: [],
    riscos: {
      qualificacaoTecnica: "Regularidade fiscal completa e registro ANVISA para saneantes.",
      amostras: "Informar marca e registro ANVISA na proposta.",
      entregaGarantia: "Entrega em até 7 dias úteis em Lauro de Freitas/BA.",
      alertasCriticos: "Portal BLL possui taxa operacional de 1,5% sobre o valor adjudicado.",
    },
    itens: [
      { id: "it-201", numero: 1, descricao: "Água sanitária, teor de cloro ativo 2,0% a 2,5% p/p, embalagem galão plástico resistente de 5 litros com registro ANVISA.", unidade: "GL", qtd: 80, valorRef: 19.5, termoBusca: "agua sanitaria 5 litros galao", custoFornecedor: 13.8, frete: 1.2, impostoPerc: 6, margemPerc: 18, marcaModelo: "Brilux 5L", concorrenteAtual: 0, meuLanceAtual: 0 },
      { id: "it-202", numero: 2, descricao: "Detergente líquido neutro biodegradável, frasco 500ml, caixa fechada com 24 unidades.", unidade: "CX", qtd: 35, valorRef: 68.0, termoBusca: "caixa detergente liquido neutro 500ml 24 unidades", custoFornecedor: 44.9, frete: 3.5, impostoPerc: 6, margemPerc: 18, marcaModelo: "Ypê Neutro", concorrenteAtual: 0, meuLanceAtual: 0 },
    ],
  },
];

export const INITIAL_FINANCIAL_RECORDS: FinancialRecord[] = [
  {
    id: "fin-1",
    licitacaoId: "lic-101",
    numeroPregao: "Dispensa Eletrônica nº 042/2026",
    orgao: "Prefeitura Municipal de Feira de Santana",
    fornecedor: "Kalunga Atacado B2B",
    itensCobertos: "Papel Sulfite A4 (12 CX), Caneta Azul (15 CX), Grampeadores (20 UN)",
    garantiaMeses: 12,
    numeroNfCompra: "004891",
    nfCompraNome: "NFe_Entrada_004891_Kalunga.pdf",
    numeroNfVenda: "000104",
    nfVendaNome: "NFe_Saida_000104_PMFS.pdf",
    numeroEmpenho: "NE-2026/001489",
    valorVenda: 4680.0,
    valorCompra: 3932.3,
    freteTotal: 204.0,
    custoParticipacao: 45.0,
    impostosValor: 280.8,
    statusRecebimento: "NF Emitida",
    dataRegistro: "2026-11-26",
  },
];

export const INITIAL_HOMOLOGATED_ATAS: HomologatedAta[] = [
  { id: "ata-1", orgao: "IFBA - Campus Feira de Santana", uf: "BA", item: "Papel Sulfite A4 75g Caixa c/ 10 Resmas", qtd: 25, valorRef: 298.0, valorHomologado: 279.9, data: "2026-11-18" },
  { id: "ata-2", orgao: "Prefeitura Municipal de Camaçari", uf: "BA", item: "SSD 480GB SATA III 2.5 Leitura 500MB/s", qtd: 20, valorRef: 250.0, valorHomologado: 229.0, data: "2026-11-21" },
  { id: "ata-3", orgao: "Tribunal Regional do Trabalho - 5ª Região", uf: "BA", item: "Água Sanitária 5 Litros Galão Registro ANVISA", qtd: 100, valorRef: 19.9, valorHomologado: 17.4, data: "2026-11-24" },
];

export const INITIAL_AUDIT_LOGS: AuditLog[] = [
  { id: "log-1", timestamp: "2026-11-26T15:10:00", user: "Carlos Mendes", role: "tecnico", process: "Dispensa nº 042/2026", action: "Importou edital do PNCP e lançou custos de fornecedor." },
  { id: "log-2", timestamp: "2026-11-26T15:15:00", user: "Carlos Mendes", role: "tecnico", process: "Dispensa nº 042/2026", action: "Solicitou aprovação de preço ao Financeiro." },
  { id: "log-3", timestamp: "2026-11-26T16:20:00", user: "Fernanda Costa", role: "financeiro", process: "Dispensa nº 042/2026", action: "Aprovou cotação para disputa com margem de 18%." },
  { id: "log-4", timestamp: "2026-11-27T09:40:00", user: "Fernanda Costa", role: "financeiro", process: "Dispensa nº 042/2026", action: "Anexou NF de Compra #004891 e NF de Venda #000104." },
];

export const SAMPLE_EDITAL_TEXT = `AVISO DE CONTRATAÇÃO DIRETA - DISPENSA ELETRÔNICA Nº 089/2026
ÓRGÃO: Universidade Estadual de Feira de Santana (UEFS)
PORTAL: Compras.gov.br (UASG 926115)
DATA DA SESSÃO PÚBLICA: 08/12/2026 às 09:00h (Horário de Brasília)
CRITÉRIO DE JULGAMENTO: Menor Preço por Item

1. DO OBJETO
Aquisição de materiais de limpeza e copa para atendimento aos pavilhões de aula da UEFS, conforme condições e exigências estabelecidas neste Termo de Referência.

2. DA HABILITAÇÃO E ENTREGA
2.1. Regularidade fiscal perante Fazenda Federal, Estadual, Municipal, FGTS e CNDT.
2.2. Prazo de entrega: até 07 (sete) dias úteis após recebimento da Nota de Empenho, no Almoxarifado Central da UEFS, Av. Transnordestina, s/n, Feira de Santana/BA.
2.3. Todos os produtos saneantes devem possuir registro ou notificação ativa na ANVISA e validade mínima de 12 meses na data da entrega.

3. ESPECIFICAÇÃO DOS ITENS (TERMO DE REFERÊNCIA)
Item 01: Papel toalha interfolhado branco, 2 dobras, 100% celulose virgem, pacote com 1.000 folhas (20x21cm). Quantidade: 120 pacotes. Valor Unitário Estimado: R$ 18,90.
Item 02: Sabonete líquido cremoso erva-doce, galão de 5 litros, pH neutro, com registro ANVISA. Quantidade: 30 galões. Valor Unitário Estimado: R$ 28,50.
Item 03: Saco para lixo reforçado 100 litros, cor preta, espessura mínima 0,08 micras, pacote com 100 unidades. Quantidade: 40 pacotes. Valor Unitário Estimado: R$ 42,00.`;

export function formatCurrency(value: number): string {
  const num = Number(value) || 0;
  return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatDate(dateStr?: string): string {
  if (!dateStr) return "Não informado";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateStr;
  }
}

export function formatShortDate(dateStr?: string): string {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("pt-BR");
  } catch {
    return dateStr;
  }
}

export function getDeadlineBadge(dateStr?: string) {
  if (!dateStr) return null;
  const target = new Date(dateStr).getTime();
  if (isNaN(target)) return null;
  const diffHours = (target - Date.now()) / (1000 * 60 * 60);

  if (diffHours < 0) {
    return { label: "Encerrado", color: "bg-slate-200 text-slate-700", urgent: false };
  }
  if (diffHours <= 24) {
    return {
      label: `Encerra hoje (${Math.max(1, Math.round(diffHours))}h)`,
      color: "bg-rose-100 text-rose-800 border border-rose-300",
      urgent: true,
    };
  }
  if (diffHours <= 48) {
    return {
      label: `Urgente (${Math.round(diffHours)}h)`,
      color: "bg-amber-100 text-amber-900 border border-amber-300",
      urgent: true,
    };
  }
  const days = Math.ceil(diffHours / 24);
  return {
    label: `Em ${days} dias`,
    color: "bg-sky-50 text-sky-800 border border-sky-200",
    urgent: false,
  };
}

export function slugifyML(text: string): string {
  return (text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

export function slugifyGoogle(text: string): string {
  return encodeURIComponent((text || "").trim()).replace(/%20/g, "+");
}

export function valorPorExtenso(valor: number): string {
  const num = Number(valor) || 0;
  if (num === 0) return "zero reais";

  const unidades = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove"];
  const dezADezenove = [
    "dez", "onze", "doze", "treze", "quatorze",
    "quinze", "dezesseis", "dezessete", "dezoito", "dezenove",
  ];
  const dezenas = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
  const centenas = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

  function converterGrupo(n: number): string {
    if (n === 0) return "";
    if (n === 100) return "cem";
    const partes: string[] = [];
    const c = Math.floor(n / 100);
    const d = Math.floor((n % 100) / 10);
    const u = n % 10;

    if (c > 0) partes.push(centenas[c]);
    if (d === 1) {
      partes.push(dezADezenove[u]);
    } else {
      if (d > 1) partes.push(dezenas[d]);
      if (u > 0) partes.push(unidades[u]);
    }
    return partes.join(" e ");
  }

  const inteiro = Math.floor(num);
  const centavos = Math.round((num - inteiro) * 100);
  const resultado: string[] = [];

  if (inteiro > 0) {
    const milhares = Math.floor(inteiro / 1000);
    const resto = inteiro % 1000;
    const partesInteiro: string[] = [];

    if (milhares > 0) {
      partesInteiro.push(milhares === 1 ? "mil" : `${converterGrupo(milhares)} mil`);
    }
    if (resto > 0) {
      partesInteiro.push(converterGrupo(resto));
    }
    const textoInteiro = partesInteiro.join(resto < 100 && milhares > 0 ? " e " : " ");
    resultado.push(`${textoInteiro} ${inteiro === 1 ? "real" : "reais"}`);
  }

  if (centavos > 0) {
    resultado.push(`${converterGrupo(centavos)} ${centavos === 1 ? "centavo" : "centavos"}`);
  }

  return resultado.join(" e ");
}

export function getPortalFeeConfig(portalName: string | undefined, portalFees: PortalFee[]): PortalFeeConfig {
  if (!portalName) return { tipo: "isento", valor: 0, label: "Isento" };
  const found = portalFees.find((p) =>
    portalName.toLowerCase().includes(p.portal.toLowerCase().split(" ")[0])
  );
  if (!found || found.tipo === "isento" || Number(found.valor) === 0) {
    return { tipo: "isento", valor: 0, label: "Plataforma sem taxa de adesão/participação" };
  }
  if (found.tipo === "percentual") {
    return {
      tipo: "percentual",
      valor: Number(found.valor),
      label: `Taxa operacional de ${found.valor}% sobre o valor vencido`,
    };
  }
  return {
    tipo: "fixo",
    valor: Number(found.valor),
    label: `Custo fixo estimado de ${formatCurrency(found.valor)} por disputa`,
  };
}

export function calcularPrecificacaoItem(
  item: TenderItem,
  defaultImposto: number,
  defaultMargem: number,
  role: ActiveRole,
  portalFeeConfig: PortalFeeConfig,
  totalItemsCount = 1
): PricingCalculation {
  const custo = Number(item.custoFornecedor) || 0;
  const frete = Number(item.frete) || 0;
  const qtd = Number(item.qtd) || 1;
  const valorRef = Number(item.valorRef) || 0;

  const impostoPerc = role === "tecnico" ? Number(defaultImposto) : Number(item.impostoPerc ?? defaultImposto);
  const margemPerc = role === "tecnico" ? Number(defaultMargem) : Number(item.margemPerc ?? defaultMargem);
  const portalPerc = portalFeeConfig?.tipo === "percentual" ? Number(portalFeeConfig.valor) : 0;
  const portalFixoUnit =
    portalFeeConfig?.tipo === "fixo"
      ? Number(portalFeeConfig.valor) / Math.max(1, totalItemsCount) / qtd
      : 0;

  const custoBaseUnitario = custo + frete + portalFixoUnit;
  const divisor = 1 - (impostoPerc + margemPerc + portalPerc) / 100;
  const precoMinimoUnitario = divisor > 0.05 ? custoBaseUnitario / divisor : custoBaseUnitario * 1.35;
  const precoMinimoTotal = precoMinimoUnitario * qtd;

  const impostoValorUnitario = precoMinimoUnitario * (impostoPerc / 100);
  const portalValorUnitario = precoMinimoUnitario * (portalPerc / 100) + portalFixoUnit;
  const lucroUnitario = precoMinimoUnitario - (custo + frete) - impostoValorUnitario - portalValorUnitario;
  const lucroTotal = lucroUnitario * qtd;
  const acimaDoEdital = valorRef > 0 && precoMinimoUnitario > valorRef;
  const riscoInexequibilidade = valorRef > 0 && precoMinimoUnitario < valorRef * 0.5;

  return {
    custoBaseUnitario,
    precoMinimoUnitario,
    precoMinimoTotal,
    lucroUnitario,
    lucroTotal,
    impostoPerc,
    margemPerc,
    portalPerc,
    acimaDoEdital,
    riscoInexequibilidade,
  };
}

export const ROLE_LABELS: Record<ActiveRole, { title: string; color: string }> = {
  admin: { title: "Administrador (Acesso Total)", color: "bg-indigo-600 text-white" },
  tecnico: { title: "Gestor Técnico / Operacional", color: "bg-sky-600 text-white" },
  financeiro: { title: "Gestor Financeiro", color: "bg-emerald-600 text-white" },
};
