export type ActiveRole = "admin" | "tecnico" | "financeiro";

export type TabId =
  | "dashboard"
  | "radar"
  | "analisador"
  | "analisador-oferta"
  | "sala-lances"
  | "fornecedores"
  | "estoque"
  | "documentos"
  | "atas"
  | "compras-nfs"
  | "faturamento-nfe"
  | "painel-financeiro"
  | "perfil-usuarios"
  | "auditoria"
  | "inteligencia";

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
  minVal: string;
  maxVal: string;
  pubStart?: string;
  pubEnd?: string;
  deadlineFilter?: string;
  criadoEm: string;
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
export type FinanceiroLancamentoStatus = "Pendente" | "Liquidado" | "Cancelado";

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


