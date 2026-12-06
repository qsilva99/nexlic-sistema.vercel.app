export type ActiveRole = "admin" | "tecnico" | "financeiro";

export type TabId =
  | "dashboard"
  | "radar"
  | "analisador"
  | "analisador-oferta"
  | "sala-lances"
  | "recursos-impugnacoes"
  | "inteligencia-competitiva"
  | "crm-orgaos"
  | "fornecedores"
  | "catalogo-produtos"
  | "estoque"
  | "documentos"
  | "documentos-internos"
  | "atas"
  | "logistica-entregas"
  | "garantias-pos-venda"
  | "compras-nfs"
  | "faturamento-nfe"
  | "painel-financeiro"
  | "perfil-usuarios"
  | "auditoria"
  | "desempenho-equipe"
  | "metas-estrategicas"
  | "tarefas-notificacoes"
  | "robo-automacoes"
  | "inteligencia"
  | "verificacao-sistema";

export type AnalysisSubTab =
  | "cotacao"
  | "exigencias"
  | "empenho"
  | "riscos"
  | "pecas-recursos"
  | "equipe-arquivos";

export type TenderStatus =
  | "Em Cotação"
  | "Aguardando Aprovação Financeira"
  | "Aprovado para Disputa"
  | "Ajuste Solicitado";

export type PortalFeeType = "isento" | "percentual" | "fixo";

export interface PortalFee {
  id: string;
  portal: string;
  tipo: PortalFeeType;
  valor: number;
  observacao: string;
}

export interface PortalFeeConfig {
  tipo: PortalFeeType;
  valor: number;
  label: string;
}

export interface LegalRepresentative {
  id: string;
  nome: string;
  cpf: string;
  rg?: string;
  cargo: string;
  principal?: boolean;
  assinaturaDataUrl?: string;
}

export interface CompanyProfile {
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  ie: string;
  im: string;
  endereco: string;
  telefone: string;
  whatsapp: string;
  email: string;
  regimeTributario: string;
  enquadramento: string;
  banco: string;
  agencia: string;
  conta: string;
  pix: string;
  representante: string;
  cpfRepresentante: string;
  cargoRepresentante: string;
  logoUrl?: string;
  custoFixoPerc?: number;
  sociosRepresentantes?: LegalRepresentative[];
}

export interface RbacUser {
  id: string;
  nome: string;
  email: string;
  whatsapp: string;
  cargo: string;
  role: ActiveRole;
  isDefaultApprover: boolean;
  ativo?: boolean;
  ultimoAcesso?: string;
  createdAt?: string;
}

export type ComplianceDocCategory =
  | "Certidões Negativas"
  | "Documentos Fixos"
  | "Atestados de Capacidade Técnica";

export interface ComplianceDoc {
  id: string;
  nome: string;
  categoria?: ComplianceDocCategory;
  emissao: string;
  validade: string;
  orgaoEmissor: string;
  arquivoNome?: string;
  arquivoPath?: string;
  arquivoDataUrl?: string;
  codigoAutenticacao?: string;
  observacaoLeitura?: string;
  obrigatorioFixo?: boolean;
}

export interface DigitalCertificateInfo {
  id: string;
  fileName: string;
  titular: string;
  cnpjTitular: string;
  emissor: string;
  serialNumber: string;
  validadeInicio: string;
  validadeFim: string;
  valido: boolean;
  diasRestantes: number;
  icpBrasil: boolean;
  uploadedAt: string;
}

export interface ReceitaCnpjData {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  situacaoCadastral: string;
  dataAbertura: string;
  cnaePrincipal: string;
  naturezaJuridica: string;
  porte: string;
  simplesNacional: boolean | null;
  mei: boolean | null;
  logradouro: string;
  numero: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  telefone: string;
  email: string;
  fonte: string;
  consultadoEm?: string;
  socios?: Array<{ nome: string; qualificacao?: string }>;
}

export interface NfeItemDraft {
  id: string;
  inventoryItemId?: string;
  nfEntradaIdRef?: string;
  nfEntradaNumeroRef?: string;
  custoCompraUnitario?: number;
  fornecedorOrigem?: string;
  codigo: string;
  descricao: string;
  ncm: string;
  cfop: string;
  cstCsosn: string;
  unidade: string;
  qtd: number;
  valorUnitario: number;
  desconto: number;
  aliqIcms: number;
  aliqIpi: number;
  aliqPis: number;
  aliqCofins: number;
}

export interface IssuedNfe {
  id: string;
  numero: string;
  serie: string;
  modelo: "55" | "NFS-e";
  ambiente: "Homologação" | "Produção";
  finalidade: "1 - Normal" | "2 - Complementar" | "3 - Ajuste" | "4 - Devolução";
  naturezaOperacao: string;
  cfopPrincipal: string;
  dataEmissao: string;
  autorizadaEm?: string;
  chaveAcesso: string;
  protocolo: string;
  status:
    | "Autorizada"
    | "Faturada"
    | "Rejeitada"
    | "Cancelada"
    | "Pendente"
    | "Autorizada (Homologação)"
    | "Emitida (Pronta p/ SEFAZ)";
  statusManual?: boolean;
  codigoRejeicao?: string;
  mensagemRejeicao?: string;
  correcaoIa?: string;
  motivoCancelamento?: string;
  canceladaEm?: string;
  canceladaPor?: string;
  atualizadoPor?: string;
  atualizadoEm?: string;
  nfEntradaIdRef?: string;
  chaveEntradaRef?: string;
  licitacaoId: string;
  numeroPregao: string;
  numeroEmpenho: string;
  destinatarioNome: string;
  destinatarioCnpj: string;
  destinatarioIe: string;
  destinatarioEndereco: string;
  destinatarioMunicipio: string;
  destinatarioUf: string;
  destinatarioCep: string;
  modalidadeFrete: string;
  transportadoraNome: string;
  transportadoraCnpj: string;
  volumes: number;
  pesoBrutoKg: number;
  formaPagamento: string;
  valorProdutos: number;
  valorFrete: number;
  valorDesconto: number;
  valorImpostosEstimados: number;
  valorTotal: number;
  informacoesComplementares: string;
  itens: NfeItemDraft[];
  xmlContent: string;
  cartaCorrecao?: string;
}

export interface SupplierProduct {
  id: string;
  nome: string;
  sku?: string;
  unidade?: string;
  categoria?: string;
  prazoEntrega?: string;
  preco: number;
  dataCotacao: string;
  link?: string;
}

export interface SupplierIncident {
  id: string;
  tipo: string;
  data: string;
  edital: string;
  observacao: string;
}

export interface Supplier {
  id: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  categoria: string;
  whatsapp: string;
  cidadeUf: string;
  prazoEntrega: string;
  avaliacao: number;
  produtos: SupplierProduct[];
  ocorrencias: SupplierIncident[];
}

export interface RadarSuggestedItem {
  numero: number;
  descricao: string;
  unidade: string;
  qtd: number;
  valorRef: number;
  termoBusca: string;
  custoFornecedor: number;
  frete: number;
  impostoPerc: number;
  margemPerc: number;
  marcaModelo: string;
}

export interface PncpItemDetail {
  numeroItem: number;
  descricao: string;
  materialOuServicoNome?: string;
  quantidade: number;
  unidadeMedida: string;
  valorUnitarioEstimado: number;
  valorTotal: number;
  situacaoCompraItemNome?: string;
  criterioJulgamentoNome?: string;
  ncm?: string;
}

export interface PncpFileDetail {
  sequencialDocumento: number;
  titulo: string;
  tipoDocumentoNome: string;
  dataPublicacaoPncp?: string;
  downloadUrl: string;
}

export interface RadarKeyword {
  id: string;
  termo: string;
  categoria?: string;
  ativo: boolean;
  criadoEm: string;
}

export interface RadarWatchlist {
  id: string;
  nome: string;
  uf: string;
  modalidade: string;
  portal: string;
  niche: string;
  keyword: string;
  orgao: string;
  uasg?: string;
  minVal: string;
  maxVal: string;
  pubStart?: string;
  pubEnd?: string;
  deadlineFilter?: string;
  criadoEm: string;
}

export interface UasgInfo {
  codigo: string;
  nome: string;
  orgaoNome: string;
  cnpj: string;
  municipio: string;
  uf: string;
  ativo: boolean;
  cached?: boolean;
}

export interface RadarOpportunity {
  id: string;
  numeroControlePNCP: string;
  cnpjOrgao: string;
  anoCompra: number;
  sequencialCompra: number;
  orgao: string;
  uf: string;
  municipio: string;
  unidadeCodigo?: string;
  unidadeNome?: string;
  portal: string;
  modalidade: string;
  amparoLegal?: string;
  tipoInstrumento?: string;
  modoDisputa?: string;
  srp?: boolean;
  fonteOrcamentaria?: string;
  situacaoCompra?: string;
  sistemaOrigemNome?: string;
  objeto: string;
  informacaoComplementar?: string;
  categoria: string;
  valorEstimado: number;
  valorHomologado?: number;
  dataPublicacaoPncp?: string;
  dataAberturaProposta?: string;
  dataEncerramento: string;
  linkPncp: string;
  linkSistemaOrigem?: string;
  itensSugeridos: RadarSuggestedItem[];
}

export interface TenderEmpenho {
  numero: string;
  dataRecebimento: string;
  prazoEntregaDias: number;
  qtdConferida: string;
  valorConferido: number;
  statusExecucao: string;
  codigoRastreio?: string;
  transportadora?: string;
  garantiaRegistrada?: boolean;
}

export interface DossieItem {
  id: string;
  nome: string;
  status: "Pendente" | "Anexado" | "Enviado no Portal" | string;
  arquivoNome?: string;
  arquivoPath?: string;
}

export interface BidHistoryEntry {
  id: string;
  itemNumero: number;
  valor: number;
  horario: string;
  status: string;
}

export interface TenderRisks {
  qualificacaoTecnica: string;
  amostras: string;
  entregaGarantia: string;
  alertasCriticos: string;
}

export interface SupplierQuoteOption {
  id: string;
  fornecedor: string;
  whatsapp?: string;
  precoUnitario: number;
  frete: number;
  prazoEntrega: string;
}

export interface PricingHistoryEntry {
  id: string;
  timestamp: string;
  usuario: string;
  custoBaseUnitario: number;
  impostoPerc: number;
  margemPerc: number;
  despesaOperacionalPerc?: number;
  precoMinimoUnitario: number;
  motivo?: string;
}

export interface TenderItem {
  id: string;
  numero: number;
  descricao: string;
  unidade: string;
  qtd: number;
  valorRef: number;
  termoBusca: string;
  custoFornecedor: number;
  frete: number;
  seguroUnitario?: number;
  custoEntregaAdicional?: number;
  despesaOperacionalPerc?: number;
  impostoPerc: number;
  margemPerc: number;
  marcaModelo: string;
  concorrenteAtual: number;
  meuLanceAtual: number;
  cotacoes?: SupplierQuoteOption[];
  historicoPrecificacao?: PricingHistoryEntry[];
}

export type TenderRequirementCategory =
  | "Habilitação Jurídica"
  | "Fiscal, Social e Trabalhista"
  | "Qualificação Técnica"
  | "Qualificação Econômico-Financeira";

export interface TenderRequirement {
  id: string;
  categoria: TenderRequirementCategory;
  titulo: string;
  descricao: string;
  obrigatorio: boolean;
  documentoSugeridoId?: string;
}

export interface Tender {
  id: string;
  orgao: string;
  numeroPregao: string;
  portal: string;
  linkDisputa?: string;
  objeto: string;
  dataSessao: string;
  prazoImpugnacao: string;
  valorEstimado: number;
  categoria?: string;
  criterioJulgamento: string;
  status: TenderStatus;
  resultado: string;
  valorFinalVencedor: number;
  observacaoFinanceiro: string;
  aprovadoPor: string;
  dataAprovacao: string;
  empenho: TenderEmpenho;
  dossieDisputa: DossieItem[];
  historicoLances: BidHistoryEntry[];
  riscos: TenderRisks;
  itens: TenderItem[];
  exigenciasEdital?: TenderRequirement[];
  responsavel_id?: string;
  responsavel_nome?: string;
  responsavel_cargo?: string;
  quoteRequests?: SupplierQuoteRequest[];
  tasks?: TenderTask[];
  comments?: TenderComment[];
  attachments?: TenderAttachment[];
  timelineEvents?: TenderTimelineEvent[];
  decisionAssessment?: DecisionAssessment;
}

export interface InvoiceLineItem {
  id: string;
  inventoryItemId?: string;
  sku?: string;
  ncm?: string;
  cfop?: string;
  descricao: string;
  unidade: string;
  qtd: number;
  valorUnitario: number;
  valorTotal: number;
}

export interface FinancialRecord {
  id: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  fornecedor: string;
  fornecedorCnpj?: string;
  itensCobertos: string;
  garantiaMeses: number;
  numeroNfCompra: string;
  serieNf?: string;
  chaveAcessoNf?: string;
  nfCompraNome: string;
  nfCompraPath?: string;
  numeroNfVenda: string;
  nfVendaNome: string;
  nfVendaPath?: string;
  numeroEmpenho: string;
  valorVenda: number;
  valorCompra: number;
  freteTotal: number;
  custoParticipacao: number;
  impostosValor: number;
  statusRecebimento: string;
  dataRegistro: string;
  dataEmissao?: string;
  dataEntregaAtesto?: string;
  prazoPagamentoDias?: number;
  categoria?: string;
  tipoRegistro?: "entrada" | "saida" | "completo";
  itensEntrada?: InvoiceLineItem[];
  itensSaida?: InvoiceLineItem[];
  duplicatas?: Array<{ numero: string; vencimento: string; valor: number }>;
  formaPagamentoCompra?: string;
  linhaDigitavelOuPix?: string;
  dataVencimentoCompra?: string;
  boletoNome?: string;
  boletoPath?: string;
}

export interface ArpContractItem {
  id: string;
  numero: number;
  descricao: string;
  unidade: string;
  qtdRegistrada: number;
  qtdEmpenhada: number;
  valorUnitario: number;
  custoFornecedor?: number;
  fornecedorNome?: string;
}

export interface ArpPartialEmpenho {
  id: string;
  numeroEmpenho: string;
  dataEmpenho: string;
  itens: Array<{
    itemId: string;
    itemNumero: number;
    descricao: string;
    unidade: string;
    qtd: number;
    valorUnitario: number;
  }>;
  valorTotal: number;
  baixadoEstoque: boolean;
  observacao?: string;
}

export interface ArpContract {
  id: string;
  licitacaoId?: string;
  numeroAta: string;
  numeroPregao: string;
  orgao: string;
  cnpjOrgao?: string;
  objeto: string;
  categoria?: string;
  dataAssinatura: string;
  dataVigenciaFim: string;
  status: "Vigente" | "Encerrada" | "Renovada";
  itens: ArpContractItem[];
  empenhosParciais: ArpPartialEmpenho[];
}

export interface HomologatedAta {
  id: string;
  orgao: string;
  uf: string;
  item: string;
  qtd: number;
  valorRef: number;
  valorHomologado: number;
  data: string;
}

export type AuditModule =
  | "Autenticação"
  | "Licitações"
  | "Disputa"
  | "Fornecedores"
  | "Estoque"
  | "Documentação"
  | "Contratos"
  | "Financeiro"
  | "NF-e"
  | "Empresa & Usuários"
  | "CRM Órgãos"
  | "Recursos Jurídicos"
  | "Logística"
  | "Garantias & Pós-Venda"
  | "Catálogo de Produtos"
  | "Documentos Internos"
  | "Desempenho"
  | "Inteligência Competitiva"
  | "Metas & Estratégia"
  | "Sistema";

export type AuditOperation =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "APPROVE"
  | "REJECT"
  | "CANCEL"
  | "LOGIN"
  | "LOGOUT"
  | "EXPORT"
  | "STATUS"
  | "SYSTEM";

export interface AuditLog {
  id: string;
  timestamp: string;
  user: string;
  role: ActiveRole;
  process: string;
  action: string;
  modulo?: AuditModule;
  operacao?: AuditOperation;
  registro_id?: string;
  antes?: Record<string, unknown> | null;
  depois?: Record<string, unknown> | null;
  origem?: "web" | "api" | "realtime" | "sistema";
  resultado?: "sucesso" | "bloqueado" | "erro";
}

export interface GlobalParams {
  defaultImposto: number;
  defaultMargem: number;
  regimeTributario?: string;
  custoFixoPerc?: number;
  nfeCancelamentoPrazoHoras?: number;
  alertaMargemMinimaPerc?: number;
  alertaDesvioMaximoRefPerc?: number;
  decisionWeights?: DecisionWeights;
}

export interface ToastState {
  message: string;
  type: "success" | "error" | "info";
}

export type ViabilitySemaphore = "verde" | "amarelo" | "vermelho";

export interface PricingCalculation {
  custoBaseUnitario: number;
  precoMinimoUnitario: number;
  precoMinimoTotal: number;
  lucroUnitario: number;
  lucroTotal: number;
  impostoPerc: number;
  margemPerc: number;
  portalPerc: number;
  acimaDoEdital: boolean;
  riscoInexequibilidade: boolean;
  seguroUnitario?: number;
  custoEntregaAdicional?: number;
  despesaOperacionalPerc?: number;
  impostoValorUnitario?: number;
  portalValorUnitario?: number;
  despesaOperacionalValorUnitario?: number;
  breakEvenUnitario?: number;
  viabilitySemaphore?: ViabilitySemaphore;
  viabilityReason?: string;
}

export type InventoryMovementType = "entrada" | "saida" | "reserva" | "liberacao";

export interface InventoryReservation {
  id: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  qtd: number;
  dataReserva: string;
  observacao?: string;
}

export interface InventoryMovement {
  id: string;
  tipo: InventoryMovementType;
  motivo: string;
  qtd: number;
  custoUnitario?: number;
  licitacaoId?: string;
  numeroPregao?: string;
  nfCompra?: string;
  usuario: string;
  data: string;
  observacao?: string;
}

export interface InventoryItem {
  id: string;
  sku: string;
  ncm?: string;
  nome: string;
  categoria: string;
  unidade: string;
  localizacao: string;
  quantidadeAtual: number;
  estoqueMinimo: number;
  custoMedioUnitario: number;
  precoBaseVenda?: number;
  linkCompra?: string;
  licitacaoId?: string;
  numeroPregao?: string;
  nfCompra?: string;
  fornecedorNome?: string;
  ultimaAtualizacao: string;
  reservas: InventoryReservation[];
  movimentacoes: InventoryMovement[];
}

export type FinanceiroLancamentoTipo = "pagar" | "receber";
export type FinanceiroLancamentoStatus =
  | "Pendente"
  | "Pendente de conciliação"
  | "Liquidado"
  | "Cancelado";

export interface FinanceDeletionApproval {
  userId: string;
  nome: string;
  email?: string;
  aprovadoEm: string;
}

export interface FinanceiroLancamento {
  id: string;
  tipo: FinanceiroLancamentoTipo;
  descricao: string;
  categoria: string;
  contraparte: string;
  documentoRef: string;
  licitacaoId?: string;
  numeroPregao?: string;
  dataVencimento: string;
  dataLiquidacao?: string;
  valor: number;
  status: FinanceiroLancamentoStatus;
  contaBancaria: string;
  formaPagamento: string;
  linhaDigitavelOuPix?: string;
  boletoNome?: string;
  boletoPath?: string;
  conciliadoBancario: boolean;
  dataConciliacao?: string;
  extratoRef?: string;
  observacao?: string;
  atualizadoEm?: string;
  exclusao_solicitada?: boolean;
  motivo_exclusao?: string;
  solicitado_por?: string;
  solicitado_por_id?: string;
  solicitado_em?: string;
  aprovacoes_exclusao?: FinanceDeletionApproval[];
}

export interface BankAccountPJ {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  chavePix: string;
  saldoInicial: number;
  ativo: boolean;
}

export interface BankStatementItem {
  id: string;
  data: string;
  descricao: string;
  valor: number;
  tipo: "credito" | "debito";
  fitId?: string;
  matchedLancamentoId?: string;
  conciliado: boolean;
}

export interface BankWebhookConfig {
  banco: string;
  ambiente: "sandbox" | "producao";
  clientId: string;
  webhookUrl: string;
  eventos: {
    pixRecebido: boolean;
    boletoLiquidado: boolean;
    extratoAutomatico: boolean;
  };
  ativo: boolean;
  toleranciaValor?: number;
}

export type WarrantyUnit = "Dias" | "Meses";

export interface SupplierWarranty {
  id: string;
  itemDescricao: string;
  fornecedor: string;
  numeroNf?: string;
  orgao?: string;
  numeroPregao?: string;
  origemTipo: "compra" | "estoque" | "nfe" | "empenho";
  origemId?: string;
  dataInicio: string;
  prazoValor: number;
  prazoUnidade: WarrantyUnit;
  dataFim: string;
  observacao?: string;
  criadoEm?: string;
}

export type OfferAnalysisVerdict = "SIM" | "AVALIAR COM CAUTELA" | "NÃO RECOMENDADO";

export interface OfferAnalysisItem {
  numero: number;
  descricao: string;
  unidade: string;
  qtd: number;
  valorUnitarioEstimado: number;
  valorTotalEstimado: number;
  marcaReferencia?: string;
}

export interface OfferAnalysisCitation {
  campo: string;
  trecho: string;
  paginaOuClausula?: string;
}

export interface OfferAnalysisRecord {
  id: string;
  createdAt: string;
  createdBy: string;
  sourceType: "texto" | "pdf" | "pncp";
  actionMode?: "completa" | "resumo" | "viabilidade" | "checklist";
  pncpControl?: string;
  pncpUrl?: string;
  numeroPregao?: string;
  numeroProcesso?: string;
  portalDisputa?: string;
  orgao: string;
  uf?: string;
  municipio?: string;
  objeto: string;
  modalidade: string;
  criterioJulgamento: string;
  valorEstimado: number;
  dataAberturaProposta?: string;
  dataSessao?: string;
  prazoImpugnacao?: string;
  localEntrega?: string;
  prazoEntrega?: string;
  condicoesPagamento?: string;
  vigenciaContrato?: string;
  penalidades?: string;
  resumoExecutivo?: string;
  itens: OfferAnalysisItem[];
  exigencias: Array<{
    categoria: TenderRequirementCategory;
    titulo: string;
    descricao: string;
    obrigatorio: boolean;
    clausulaOuPagina?: string;
    documentoSugeridoId?: string;
  }>;
  garantiasAmostrasMarcas?: string;
  exclusividadeMeEpp?: string;
  riscos: string[];
  citacoesFonte?: OfferAnalysisCitation[];
  dadosAusentes?: string[];
  veredito: OfferAnalysisVerdict;
  justificativaVeredito: string;
  importedTenderId?: string;
}

export type SupplierRfqStatus = "Aguardando" | "Respondido" | "Sem resposta";

export interface SupplierRfqItemResponse {
  precoUnitario: number;
  frete: number;
  prazoEntrega: string;
  observacao?: string;
  atualizadoEm?: string;
}

export interface SupplierQuoteRequest {
  id: string;
  tenderId: string;
  supplierId: string;
  supplierName: string;
  whatsapp?: string;
  email?: string;
  itemIds: string[];
  itemNumeros: number[];
  mensagem: string;
  canal: "whatsapp" | "email" | "manual";
  prazoResposta: string;
  localEntrega: string;
  enviadoEm: string;
  enviadoPor?: string;
  status: SupplierRfqStatus;
  respostas?: Record<string, SupplierRfqItemResponse>;
}

export interface SupplierColumnMapping {
  descricao?: string;
  sku?: string;
  unidade?: string;
  preco?: string;
  prazo?: string;
}

export interface PncpHomologatedRecord {
  id: string;
  tipo: "contrato" | "ata";
  numeroControlePNCP: string;
  cnpjVencedor: string;
  razaoSocialVencedor: string;
  orgao: string;
  uf: string;
  municipio: string;
  objeto: string;
  dataPublicacao: string;
  valorEstimado: number;
  valorHomologado: number;
  descontoPerc: number;
  linkPncp: string;
}

export interface PncpHomologatedSummary {
  totalRecords: number;
  minPrice: number;
  medianPrice: number;
  maxPrice: number;
  avgDiscountPerc: number;
  topSuppliers: Array<{
    cnpj: string;
    razaoSocial: string;
    winsCount: number;
    totalValorHomologado: number;
    avgDiscountPerc: number;
  }>;
}

export interface SavedCompetitor {
  id: string;
  cnpj: string;
  razaoSocial: string;
  nomeFantasia?: string;
  uf?: string;
  municipio?: string;
  situacaoCadastral?: string;
  historicoVitorias: Array<{
    numeroControlePNCP?: string;
    orgao: string;
    objeto: string;
    valorHomologado: number;
    descontoPerc: number;
    data: string;
  }>;
  observacoes: string;
  salvoEm: string;
}

export type TenderTaskStatus = "a fazer" | "fazendo" | "feito";

export interface TenderTask {
  id: string;
  titulo: string;
  responsavelId?: string;
  responsavelNome: string;
  prazo: string;
  status: TenderTaskStatus;
  criadoPor: string;
  criadoEm: string;
  concluidoEm?: string;
}

export interface TenderComment {
  id: string;
  autorId: string;
  autorNome: string;
  autorPerfil: ActiveRole;
  texto: string;
  mencoes?: string[];
  criadoEm: string;
}

export type TenderAttachmentCategory =
  | "Edital"
  | "Proposta"
  | "Atas"
  | "Comprovantes"
  | "Outros";

export interface TenderAttachment {
  id: string;
  nome: string;
  categoria: TenderAttachmentCategory;
  mimeType: string;
  tamanhoBytes: number;
  storagePath: string;
  enviadoPor: string;
  enviadoEm: string;
}

export type TenderTimelineEventType =
  | "status"
  | "aprovacao"
  | "lance"
  | "tarefa"
  | "comentario"
  | "anexo"
  | "cotacao";

export interface TenderTimelineEvent {
  id: string;
  tipo: TenderTimelineEventType;
  titulo: string;
  detalhe?: string;
  usuario: string;
  perfil?: ActiveRole;
  criadoEm: string;
}

export interface TeamMentionNotification {
  id: string;
  tenderId: string;
  numeroPregao: string;
  commentId: string;
  autorNome: string;
  mencionadoUserId?: string;
  mencionadoNome: string;
  trecho: string;
  criadoEm: string;
  lida: boolean;
}

export type PriceSourceType =
  | "cotado"
  | "estimado"
  | "homologado"
  | "comprado"
  | "contratado";

export interface PriceBankProduct {
  id: string;
  nome: string;
  descricaoDetalhada: string;
  categoria: string;
  marca: string;
  modelo: string;
  unidade: string;
  sku: string;
  ean: string;
  especificacoesTecnicas: string;
  needsHumanValidation: boolean;
  validationReason?: string;
  validatedBy?: string;
  validatedAt?: string;
  criadoEm: string;
}

export interface PriceBankRecord {
  id: string;
  productId: string;
  productName: string;
  sourceType: PriceSourceType;
  fornecedorOuOrgao: string;
  cnpjParte?: string;
  precoUnitario: number;
  quantidade: number;
  unidade: string;
  dataColeta: string;
  uf: string;
  municipio: string;
  origemReferencia: string;
  origemLink?: string;
  condicoesPagamento: string;
  prazoEntrega: string;
  freteUnitario: number;
  impostoPerc: number;
  custosExtras: number;
  status: string;
  observacao?: string;
  manualEntry?: boolean;
  editedBy?: string;
  editedAt?: string;
  isOutlier?: boolean;
  outlierReason?: string;
}

export interface PriceBankAuditEntry {
  id: string;
  timestamp: string;
  autor: string;
  autorRole: ActiveRole;
  acao: "create" | "edit" | "validate" | "delete" | "import";
  recordId?: string;
  productId?: string;
  detalhe: string;
  antes?: Record<string, unknown> | null;
  depois?: Record<string, unknown> | null;
}

export interface PriceBankState {
  customRecords: PriceBankRecord[];
  productOverrides: Record<string, Partial<PriceBankProduct>>;
  validatedProductIds: string[];
  auditTrail: PriceBankAuditEntry[];
}

export type DecisionVerdict =
  | "PARTICIPAÇÃO FAVORÁVEL"
  | "PARTICIPAÇÃO FAVORÁVEL COM PENDÊNCIAS"
  | "PARTICIPAÇÃO DE ALTO RISCO"
  | "PARTICIPAÇÃO NÃO RECOMENDADA";

export interface DecisionWeights {
  tecnica: number;
  financeira: number;
  documentacao: number;
  fornecimento: number;
  prazoLogistica: number;
  riscos: number;
}

export interface DecisionDimensionScore {
  key: keyof DecisionWeights;
  label: string;
  peso: number;
  scoreObtido: number;
  maxPontos: number;
  dadosDisponiveis: boolean;
  evidencias: string[];
  lacunas: string[];
  impedimentoLegal?: boolean;
}

export interface DecisionRiskRow {
  id: string;
  risco: string;
  categoria: string;
  descricao: string;
  severidade: "baixa" | "media" | "alta" | "critica";
  probabilidade: "baixa" | "media" | "alta";
  impacto: "baixo" | "medio" | "alto";
  evidencia: string;
  planoAcao: string;
  responsavel: string;
  prazo: string;
}

export interface DecisionChecklistRow {
  id: string;
  titulo: string;
  categoria: string;
  obrigatorio: boolean;
  concluido: boolean;
  pendencia: string;
  responsavel: string;
  prazo: string;
  anexos: string[];
  observacoes: string;
}

export interface DecisionScenarioBreakdown {
  id: "conservador" | "competitivo" | "agressivo";
  label: string;
  precoUnitario: number;
  margemPerc: number;
  lucroTotal: number;
  acimaDoEdital: boolean;
}

export interface DecisionItemFinancialRow {
  itemId: string;
  numero: number;
  descricao: string;
  unidade: string;
  qtd: number;
  valorRef: number;
  custoAquisicaoUnitario: number;
  freteUnitario: number;
  impostoPerc: number;
  impostoEstimado: boolean;
  despesasExtrasUnitario: number;
  custoOperacionalPerc: number;
  precoVendaEstimado: number;
  lanceMinimoAceitavel: number;
  cenarios: DecisionScenarioBreakdown[];
  possuiDadosFinanceiros: boolean;
  inviavel: boolean;
}

export type DecisionHumanChoice =
  | "Participar"
  | "Não participar"
  | "Aguardar resolução de pendências";

export interface DecisionHumanHistoryEntry {
  id: string;
  decisao: DecisionHumanChoice;
  usuario: string;
  role: ActiveRole;
  dataHora: string;
  justificativa: string;
  vereditoCalculado: DecisionVerdict;
  scoreCalculado: number;
  confiancaPerc: number;
}

export interface DecisionAssessment {
  tenderId: string;
  calculadoEm: string;
  veredito: DecisionVerdict;
  scoreTotal: number;
  confiancaPerc: number;
  impedimentosLegais: string[];
  dimensoes: DecisionDimensionScore[];
  itensFinanceiros: DecisionItemFinancialRow[];
  matrizRiscos: DecisionRiskRow[];
  checklist: DecisionChecklistRow[];
  resumoEvidencias: string[];
  lacunasGerais: string[];
  decisaoHumanaAtual?: DecisionHumanHistoryEntry;
  historicoDecisoesHumanas: DecisionHumanHistoryEntry[];
}

// ============================================================================
// CORE ERP CENTRAL (eventos, tarefas, notificacoes, aprovacoes, jobs)
// ROBÔ DE ACOMPANHAMENTO & AUTOMAÇÃO EMPRESARIAL NEXLIC
// ============================================================================

export type EventSeverity = "CRÍTICO" | "IMPORTANTE" | "INFORMATIVO";
export type EventSeverityDb = "CRITICO" | "IMPORTANTE" | "INFORMATIVO";

export type CoreEventOrigin = "robo" | "workflow" | "manual" | "sistema" | "licitacao";

export interface RobotChangeDiff {
  campo: string;
  antes: string;
  depois: string;
  trechoAlterado?: string;
}

export interface CoreEvent {
  id: string;
  licitacaoId?: string;
  numeroPregao?: string;
  origem: CoreEventOrigin;
  tipoEvento: string;
  gravidade: EventSeverityDb;
  titulo: string;
  detalhe?: string;
  hashVersao?: string;
  diffPayload?: RobotChangeDiff[];
  metadados?: Record<string, unknown>;
  usuarioNome: string;
  usuarioPerfil: ActiveRole | "sistema" | "robo";
  visivelTecnico: boolean;
  criadoEm: string;
}

export type CoreTaskPriority = "baixa" | "media" | "alta" | "critica";
export type CoreTaskStatus = TenderTaskStatus | "bloqueado";

export interface CoreTaskHistoryEntry {
  id: string;
  dataHora: string;
  usuario: string;
  acao: string;
}

export interface CoreTask {
  id: string;
  licitacaoId?: string;
  numeroPregao?: string;
  titulo: string;
  descricao?: string;
  categoria: string;
  prioridade: CoreTaskPriority;
  status: CoreTaskStatus;
  responsavelId?: string;
  responsavelNome: string;
  prazo: string;
  criadoPor: string;
  origem: "manual" | "template" | "workflow" | "robo" | "legado";
  workflowExecucaoId?: string;
  comentarios: TenderComment[];
  anexos: TenderAttachment[];
  historico: CoreTaskHistoryEntry[];
  visivelTecnico: boolean;
  criadoEm: string;
  atualizadoEm?: string;
  concluidoEm?: string;
}

export interface CoreNotification {
  id: string;
  usuarioId?: string;
  usuarioNome?: string;
  perfilDestino?: ActiveRole | "todos";
  licitacaoId?: string;
  numeroPregao?: string;
  eventoId?: string;
  gravidade: EventSeverityDb;
  categoria: string;
  titulo: string;
  mensagem: string;
  responsavelNome?: string;
  prazo?: string;
  lida: boolean;
  resolvida: boolean;
  resolvidaPor?: string;
  resolvidaEm?: string;
  resolucaoNota?: string;
  canaisEnvio?: {
    inApp: boolean;
    emailOficial?: boolean;
    whatsappOficial?: boolean;
    destinoEmail?: string;
    destinoWhatsapp?: string;
    statusDespacho?: "pendente" | "preparado_provedor" | "desabilitado";
  };
  visivelTecnico: boolean;
  criadoEm: string;
}

export interface NotificationChannelPrefs {
  usuarioId?: string;
  receberCritico: boolean;
  receberImportante: boolean;
  receberInformativo: boolean;
  canais: {
    inApp: boolean;
    emailOficial: boolean;
    whatsappOficial: boolean;
    emailProvedor?: "Resend" | "SendGrid" | "SMTP Corporativo";
    whatsappProvedor?: "WhatsApp Business Cloud API (Meta)" | "Gupshup Oficial";
    emailDestino?: string;
    whatsappDestino?: string;
  };
  categoriasSilenciadas: string[];
  licitacoesSilenciadas: string[];
}

export type CoreApprovalType =
  | "participacao"
  | "financeiro"
  | "cotacao"
  | "compra"
  | "faturamento"
  | "exclusao_financeira"
  | "contrato"
  | "lance"
  | "proposta"
  | "permissao";

export type CoreApprovalStatus = "pendente" | "aprovado" | "rejeitado" | "cancelado";

export interface CoreApproval {
  id: string;
  tipo: CoreApprovalType;
  licitacaoId?: string;
  numeroPregao?: string;
  titulo: string;
  descricao?: string;
  status: CoreApprovalStatus;
  perfisPermitidos: ActiveRole[];
  exigeAutorizacaoHumana: boolean;
  solicitadoPorId?: string;
  solicitadoPorNome: string;
  decididoPorId?: string;
  decididoPorNome?: string;
  decididoEm?: string;
  justificativa?: string;
  valorReferencia?: number;
  payload?: Record<string, unknown>;
  workflowExecucaoId?: string;
  criadoEm: string;
  atualizadoEm?: string;
}

export type CoreJobType =
  | "robo_acompanhamento"
  | "workflow_execucao"
  | "notificacao_dispatch"
  | "migracao";

export type CoreJobStatus = "pendente" | "executando" | "concluido" | "falhou" | "pausado";

export interface CoreJob {
  id: string;
  tipoJob: CoreJobType;
  chaveIdempotencia: string;
  licitacaoId?: string;
  status: CoreJobStatus;
  tentativas: number;
  maxTentativas: number;
  agendadoPara: string;
  iniciadoEm?: string;
  finalizadoEm?: string;
  duracaoMs?: number;
  payload?: Record<string, unknown>;
  resultado?: Record<string, unknown>;
  erroDetalhe?: string;
  criadoPor: string;
  criadoEm: string;
  atualizadoEm?: string;
}

export type RobotMonitoredStage =
  | "Favorita"
  | "Em Análise"
  | "Aprovada para Participar"
  | "Proposta Enviada"
  | "Em Disputa"
  | "Aguardando Resultado"
  | "Homologada"
  | "Contrato / Ata Vinculada";

export interface RobotSnapshot {
  situacaoNome: string;
  situacaoEdital: string;
  dataSessao?: string;
  dataAberturaProposta?: string;
  dataEncerramentoProposta?: string;
  valorEstimado?: number;
  arquivosAssinatura?: string;
  arquivosCount?: number;
  resultadoHomologado?: string;
  ataOuContratoRef?: string;
  objetoResumo?: string;
  observacaoManual?: string;
  verificadoEm: string;
}

export interface RobotMonitoredTender {
  id: string;
  licitacaoId?: string;
  numeroControlePncp?: string;
  numeroPregao: string;
  orgao: string;
  portal: string;
  estagioMonitorado: RobotMonitoredStage;
  modoColeta: "api_pncp" | "manual_link_doc";
  urlManual?: string;
  ultimoHash?: string;
  snapshotAtual?: RobotSnapshot;
  ativo: boolean;
  ultimaExecucao?: string;
  proximaExecucao?: string;
  ultimoErro?: string;
}

export type AutomationStageKey =
  | "selecao_oportunidade"
  | "aprovacao_participacao"
  | "vitoria_homologacao"
  | "contratacao_empenho"
  | "compras_estoque"
  | "entrega_faturamento";

export interface AutomationRule {
  id: string;
  codigo: string;
  nome: string;
  estagio: AutomationStageKey;
  gatilho: string;
  condicao: string;
  acoes: string[];
  responsavelPadrao: string;
  prazoDias: number;
  requerAprovacao: boolean;
  perfilAprovador: ActiveRole;
  ativa: boolean;
  execucoesCount: number;
  falhasCount: number;
  tempoEconomizadoMin: number;
  atualizadoPor?: string;
  atualizadoEm?: string;
}

export interface AutomationStepResult {
  step: string;
  status: "sucesso" | "ignorado" | "bloqueado_aprovacao" | "falhou";
  detalhe: string;
}

export interface AutomationWorkflowExecution {
  id: string;
  ruleId: string;
  ruleCodigo: string;
  ruleNome: string;
  estagio: AutomationStageKey;
  chaveIdempotencia: string;
  licitacaoId?: string;
  numeroPregao?: string;
  executadoPor: string;
  status: "concluido" | "aguardando_aprovacao" | "parcial_com_falha" | "duplicidade_evitada";
  passos: AutomationStepResult[];
  tarefasGeradas: number;
  aprovacoesGeradas: number;
  notificacoesGeradas: number;
  tempoEconomizadoMin: number;
  criadoEm: string;
}

export interface EmpresaOption {
  id: string;
  nome: string;
  razaoSocial?: string;
  cnpj?: string;
  ativo: boolean;
  criadoEm?: string;
}

// ============================================================================
// COMANDO 06 — CRM DE ÓRGÃOS PÚBLICOS
// ============================================================================

export type PublicOrgEsfera = "Federal" | "Estadual" | "Municipal" | "Autarquia / Fundação" | "Não informada";
export type PublicOrgRelevance = "Estratégico (A)" | "Recorrente (B)" | "Ocasional (C)" | "Prospecção";

export interface PublicOrgContact {
  id: string;
  nome: string;
  cargoSetor: string;
  email?: string;
  telefone?: string;
  origemRegistro: string;
  registradoEm: string;
}

export interface PublicOrgInteraction {
  id: string;
  tipo: "Contato" | "Reunião" | "Comunicação" | "Ocorrência" | "Consulta Externa";
  dataHora: string;
  titulo: string;
  descricao: string;
  responsavel: string;
  canal?: string;
  origemDado?: string;
}

export interface PublicOrgFutureOpportunity {
  id: string;
  titulo: string;
  categoria?: string;
  valorEstimado?: number;
  previsaoData?: string;
  interesse: "Alto" | "Médio" | "Baixo";
  observacao?: string;
  criadoPor: string;
  criadoEm: string;
}

export interface PublicOrgProfile {
  id: string;
  dedupKey: string;
  razaoSocial: string;
  nomeFantasia?: string;
  cnpj: string;
  esfera: PublicOrgEsfera;
  endereco: string;
  municipio: string;
  uf: string;
  cep?: string;
  telefoneInstitucional?: string;
  emailInstitucional?: string;
  uasgCodigo?: string;
  relevancia: PublicOrgRelevance;
  fonteExterna?: string;
  consultadoExternaEm?: string;
  contatos: PublicOrgContact[];
  interacoes: PublicOrgInteraction[];
  oportunidadesFuturas: PublicOrgFutureOpportunity[];
  observacoes?: string;
  criadoEm: string;
  atualizadoEm: string;
}

// ============================================================================
// COMANDO 07 — CENTRAL DE RECURSOS, IMPUGNAÇÕES E ESCLARECIMENTOS
// ============================================================================

export type LegalProcedureType =
  | "pedido_esclarecimento"
  | "impugnacao"
  | "intencao_recurso"
  | "recurso_administrativo"
  | "contrarrazoes";

export type LegalProcedureStatus =
  | "Rascunho"
  | "Em Revisão"
  | "Pronto para Protocolo Manual"
  | "Protocolado"
  | "Em Análise pelo Órgão"
  | "Acolhido / Deferido"
  | "Parcialmente Acolhido"
  | "Rejeitado / Indeferido"
  | "Encerrado";

export interface LegalProcedureCitation {
  id: string;
  diploma: string;
  artigoOuSumula: string;
  aplicabilidade: string;
  conferidoPorHumano: boolean;
  conferidoPor?: string;
  conferidoEm?: string;
}

export interface LegalProcedureAttachment {
  id: string;
  nome: string;
  categoria: "Edital" | "Documento Probatório" | "Decisão do Órgão" | "Comprovante de Protocolo";
  storagePath?: string;
  mimeType?: string;
  tamanhoBytes?: number;
  enviadoPor: string;
  enviadoEm: string;
}

export interface LegalProcedureVersion {
  id: string;
  versao: number;
  titulo: string;
  texto: string;
  alteradoPor: string;
  alteradoEm: string;
  observacao?: string;
}

export interface LegalProcedure {
  id: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  portal: string;
  tipo: LegalProcedureType;
  status: LegalProcedureStatus;
  titulo: string;
  prazoLegalBase: string;
  prazoEspecificoEdital: string;
  dataLimite: string;
  alertaAntecipadoDias: number;
  fatos: string;
  argumentos: string;
  fundamentacao: string;
  pedidos: string;
  minutaTexto: string;
  fundamentosSugeridos: LegalProcedureCitation[];
  versoes: LegalProcedureVersion[];
  anexos: LegalProcedureAttachment[];
  numeroProtocolo?: string;
  protocoloDataHora?: string;
  protocoloComprovanteNome?: string;
  protocoladoPor?: string;
  decisaoOrgao?: string;
  efeitosLicitacao?: string;
  resultadoData?: string;
  responsavelNome: string;
  criadoPor: string;
  criadoEm: string;
  atualizadoEm: string;
}

// ============================================================================
// COMANDO 08 — LOGÍSTICA E CONTROLE DE ENTREGAS
// ============================================================================

export type LogisticsWorkflowStep =
  | "separacao"
  | "conferencia"
  | "embalagem"
  | "transporte"
  | "entrega";

export type LogisticsDeliveryStatus =
  | "Planejada"
  | "Em Separação"
  | "Em Conferência"
  | "Embalada"
  | "Em Transporte"
  | "Entrega Parcial"
  | "Concluída"
  | "Atrasada"
  | "Devolvida / Recusada";

export interface LogisticsDeliveryItem {
  id: string;
  inventoryItemId?: string;
  sku?: string;
  descricao: string;
  unidade: string;
  qtdContratada: number;
  qtdEnviada: number;
  qtdEntregue: number;
  qtdDevolvidaRecusada: number;
  motivoOcorrencia?: string;
}

export interface LogisticsProofAttachment {
  id: string;
  tipo: "Canhoto" | "Foto" | "Recibo" | "Comprovante";
  nome: string;
  storagePath?: string;
  observacao?: string;
  enviadoPor: string;
  enviadoEm: string;
}

export interface LogisticsHistoryEntry {
  id: string;
  dataHora: string;
  usuario: string;
  acao: string;
  detalhe?: string;
}

export interface LogisticsDelivery {
  id: string;
  origemTipo: "contrato_ata" | "empenho" | "pedido_nfe";
  licitacaoId?: string;
  numeroPregao?: string;
  arpContractId?: string;
  numeroAta?: string;
  numeroEmpenho?: string;
  nfeId?: string;
  numeroNfe?: string;
  orgao: string;
  cnpjOrgao?: string;
  enderecoEntrega: string;
  municipioUf?: string;
  responsavelRecebimento: string;
  contatoRecebimento: string;
  prazoContratual: string;
  prazoPrevistoEntrega: string;
  dataEfetivaEntrega?: string;
  etapaAtual: LogisticsWorkflowStep;
  status: LogisticsDeliveryStatus;
  itens: LogisticsDeliveryItem[];
  transportadora: string;
  motoristaNome?: string;
  motoristaDocumentoOuPlaca?: string;
  codigoRastreamento?: string;
  fretePrevisto: number;
  freteRealizado: number;
  comprovantes: LogisticsProofAttachment[];
  justificativaConclusaoManual?: string;
  ocorrenciaDevolucao?: string;
  historico: LogisticsHistoryEntry[];
  criadoPor: string;
  criadoEm: string;
  atualizadoEm: string;
}

// ============================================================================
// COMANDO 09 — GARANTIAS E PÓS-VENDA (EXTENSÃO RASTREÁVEL)
// ============================================================================

export type WarrantyTicketType = "Assistência Técnica" | "Defeito" | "Troca" | "Devolução" | "Reparo";
export type WarrantyTicketStatus =
  | "Aberta"
  | "Em Análise"
  | "Aguardando Fornecedor"
  | "Em Reparo / Substituição"
  | "Resolvida"
  | "Encerrada Sem Procedência";

export interface WarrantyServiceTicket {
  id: string;
  warrantyId: string;
  itemDescricao: string;
  numeroSerie?: string;
  lote?: string;
  marca?: string;
  modelo?: string;
  fornecedor: string;
  orgao: string;
  numeroNf?: string;
  numeroEmpenho?: string;
  numeroPregao?: string;
  contratoOuAtaRef?: string;
  deliveryId?: string;
  comprovanteEntregaRef?: string;
  inventoryItemId?: string;
  tipo: WarrantyTicketType;
  status: WarrantyTicketStatus;
  descricaoOcorrencia: string;
  responsavelInterno: string;
  contatoFornecedorSolucao?: string;
  custoManutencao: number;
  custoSubstituicao: number;
  solucaoAplicada?: string;
  dataAbertura: string;
  dataPrevisaoSolucao?: string;
  dataConclusao?: string;
  historico: Array<{ id: string; dataHora: string; usuario: string; acao: string }>;
}

// ============================================================================
// COMANDO 10 — CATÁLOGO INTELIGENTE DE PRODUTOS E SERVIÇOS
// ============================================================================

export type CatalogProductStatus = "Disponível" | "Descontinuado" | "Sob Encomenda";

export interface CatalogProductAttachment {
  id: string;
  tipo: "Imagem" | "Ficha Técnica" | "Manual" | "Certificado" | "Catálogo PDF";
  nome: string;
  storagePath?: string;
  urlExterna?: string;
  enviadoPor: string;
  enviadoEm: string;
}

export interface CatalogProductSupplierLink {
  id: string;
  supplierId?: string;
  fornecedorNome: string;
  cnpj?: string;
  custoAquisicao: number;
  prazoEntrega: string;
  dataCotacao: string;
  observacao?: string;
}

export interface CatalogEquivalentSpec {
  id: string;
  equivalentProductId?: string;
  nomeEquivalente: string;
  marcaModelo: string;
  especificacoesComparadas: string;
  diferencasDestacadas: string;
  validadoPorHumano: boolean;
  validadoPor?: string;
  validadoEm?: string;
}

export interface CatalogProduct {
  id: string;
  tipoItem: "Produto" | "Serviço";
  codigoInterno: string;
  sku: string;
  nome: string;
  descricaoTecnica: string;
  marca: string;
  modelo: string;
  fabricante: string;
  unidade: string;
  categoria: string;
  ncm?: string;
  catmat?: string;
  catser?: string;
  palavrasChave: string[];
  status: CatalogProductStatus;
  inventoryItemId?: string;
  priceBankProductId?: string;
  custoAquisicaoReferencia: number;
  precoVendaSugerido: number;
  fornecedoresVinculados: CatalogProductSupplierLink[];
  historicoCustosVendas: Array<{
    id: string;
    data: string;
    tipo: "Compra" | "Venda" | "Cotação";
    valorUnitario: number;
    referencia: string;
  }>;
  anexos: CatalogProductAttachment[];
  equivalentes: CatalogEquivalentSpec[];
  observacoes?: string;
  criadoEm: string;
  atualizadoEm: string;
}

// ============================================================================
// COMANDO 11 — CENTRAL DE DOCUMENTOS E APROVAÇÕES INTERNAS
// ============================================================================

export type CorporateDocCategory =
  | "Contratos"
  | "Propostas"
  | "Declarações"
  | "Procurações"
  | "Certidões"
  | "Documentos Societários"
  | "Documentos Operacionais";

export type CorporateDocApprovalStatus =
  | "Rascunho"
  | "Em Revisão"
  | "Aprovado Internamente"
  | "Rejeitado na Revisão"
  | "Arquivado";

export interface CorporateDocVersion {
  id: string;
  versao: number;
  titulo: string;
  conteudoTexto: string;
  arquivoNome?: string;
  storagePath?: string;
  alteradoPor: string;
  alteradoEm: string;
  resumoAlteracao: string;
}

export interface CorporateDocument {
  id: string;
  pasta: string;
  categoria: CorporateDocCategory;
  titulo: string;
  modeloPadraoId?: string;
  conteudoTexto: string;
  validade?: string;
  semValidade?: boolean;
  versaoAtual: number;
  versoes: CorporateDocVersion[];
  perfisPermitidos: ActiveRole[];
  usuariosPermitidosIds?: string[];
  statusAprovacao: CorporateDocApprovalStatus;
  elaboradoPor: string;
  elaboradoEm: string;
  revisadoPor?: string;
  revisadoEm?: string;
  aprovadoInternamentePor?: string;
  aprovadoInternamenteEm?: string;
  observacaoRevisao?: string;
  licitacaoId?: string;
  numeroPregao?: string;
  supplierId?: string;
  fornecedorNome?: string;
  arpContractId?: string;
  complianceDocIdRef?: string;
  arquivoNome?: string;
  storagePath?: string;
  atualizadoEm: string;
}

// ============================================================================
// COMANDO 14 — INTELIGÊNCIA COMPETITIVA
// ============================================================================

export type CompetitionLossReason =
  | "Preço"
  | "Documentação / Habilitação"
  | "Especificação Técnica / Marca"
  | "Prazo / Logística"
  | "Recurso / Decisão Administrativa"
  | "Outro";

export interface CompetitiveBidOutcome {
  id: string;
  licitacaoId?: string;
  numeroPregao: string;
  orgao: string;
  uf: string;
  modalidade: string;
  categoria: string;
  dataDisputa: string;
  competitorCnpj?: string;
  competitorNome: string;
  nossoPreco: number;
  precoVencedorHomologado: number;
  venceuEmpresa: boolean;
  motivoPerda?: CompetitionLossReason;
  observacao?: string;
  fonteDado: "Registro Interno NEXLIC" | "PNCP Homologado" | "Ata / Resultado de Pregão";
  confirmado: boolean;
  registradoEm: string;
}

// ============================================================================
// COMANDO 15 — CENTRO DE INTELIGÊNCIA E METAS EMPRESARIAIS
// ============================================================================

export type StrategicGoalPeriod = "Mensal" | "Trimestral" | "Anual";
export type StrategicGoalMetricKey =
  | "faturamento"
  | "lucro"
  | "vendas_qtd"
  | "participacao_licitacoes"
  | "contratos_conquistados"
  | "entregas_no_prazo_perc";

export interface StrategicGoal {
  id: string;
  titulo: string;
  periodo: StrategicGoalPeriod;
  competencia: string; // Ex: "2026-12", "2026-Q4", "2026"
  metrica: StrategicGoalMetricKey;
  area: "Estratégico" | "Financeiro" | "Comercial / Licitações" | "Operações & Logística";
  valorMeta: number;
  unidade: "BRL" | "QTD" | "PERC";
  observacao?: string;
  criadoPor: string;
  criadoEm: string;
  atualizadoEm: string;
}

export interface StrategicAiAnalysisResult {
  geradoEm: string;
  resumoExecutivo: string;
  analiseDesvios: Array<{
    indicador: string;
    real: string;
    meta: string;
    desvio: string;
    explicacaoBaseadaEmDados: string;
  }>;
  tendencias: string[];
  recomendacoes: Array<{
    acao: string;
    dadosQueFundamentam: string;
    impactoEsperado: string;
    area: string;
  }>;
}

export interface EnterpriseSuiteState {
  publicOrgs: PublicOrgProfile[];
  legalProcedures: LegalProcedure[];
  logisticsDeliveries: LogisticsDelivery[];
  warrantyTickets: WarrantyServiceTicket[];
  warrantySerialMeta: Record<
    string,
    {
      numeroSerie?: string;
      lote?: string;
      marca?: string;
      modelo?: string;
      numeroEmpenho?: string;
      contratoOuAtaRef?: string;
      deliveryId?: string;
      comprovanteEntregaRef?: string;
    }
  >;
  catalogProducts: CatalogProduct[];
  corporateDocs: CorporateDocument[];
  competitiveOutcomes: CompetitiveBidOutcome[];
  strategicGoals: StrategicGoal[];
  updatedAt: string;
}






