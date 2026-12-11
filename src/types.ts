export type ActiveRole = "admin" | "tecnico" | "financeiro";

export type TabId =
  | "dashboard"
  | "esteira-integrada"
  | "agenda"
  | "radar"
  | "analise-cnpj"
  | "analisador"
  | "analisador-oferta"
  | "gestao-risco"
  | "propostas-margem"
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
  | "bi-executivo"
  | "compliance-lgpd"
  | "consolidado-grupo"
  | "perfil-usuarios"
  | "auditoria"
  | "desempenho-equipe"
  | "metas-estrategicas"
  | "tarefas-notificacoes"
  | "robo-automacoes"
  | "inteligencia"
  | "verificacao-sistema"
  | "atualizacoes"
  | "ajuda";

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
  cnaePrincipal?: string;
  cnaesSecundarios?: string[];
  sociosRepresentantes?: LegalRepresentative[];
  ufOrigem?: string;
  taxConfig?: CompanyTaxConfig;
  portalConnections?: CompanyPortalConnection[];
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
  empresasPermitidas?: string[];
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
  boletimDiarioAtivo?: boolean;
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
  biddingStrategy?: ItemBiddingStrategy;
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
  executedPortalBids?: ExecutedPortalBidLog[];
  pregoeiroChat?: PregoeiroChatMessage[];
  kanbanStage?: KanbanStageId;
  motivoPerda?: string;
  kanbanAtualizadoEm?: string;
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

export interface ContractSupplyOrder {
  id: string;
  numeroOf: string;
  dataEmissao: string;
  prazoEntrega: string;
  valorTotal: number;
  status: "Emitida" | "Em Atendimento" | "Entregue" | "Atrasada";
  observacao?: string;
}

export interface ContractAmendment {
  id: string;
  numeroTermo: string;
  tipo: "Prazo" | "Valor (+25%)" | "Supressão (-25%)" | "Escopo / Apostilamento";
  dataAssinatura: string;
  novaVigenciaFim?: string;
  valorAjuste: number;
  justificativa: string;
}

export interface ContractReadjustment {
  id: string;
  indice: "IPCA" | "IGP-M" | "INPC" | "Outro";
  percentual: number;
  dataBase: string;
  valorAnterior: number;
  valorReajustado: number;
  observacao?: string;
}

export interface ContractObligation {
  id: string;
  titulo: string;
  prazo?: string;
  responsavel?: string;
  concluida: boolean;
}

export interface ArpContract {
  id: string;
  licitacaoId?: string;
  tipoInstrumento?: "ARP" | "Contrato Administrativo";
  numeroAta: string;
  numeroPregao: string;
  orgao: string;
  cnpjOrgao?: string;
  objeto: string;
  categoria?: string;
  dataAssinatura: string;
  dataVigenciaFim: string;
  vigenciaOriginalFim?: string;
  valorInicialContrato?: number;
  valorAtualContrato?: number;
  fiscalContrato?: string;
  status: "Vigente" | "Encerrada" | "Renovada";
  itens: ArpContractItem[];
  empenhosParciais: ArpPartialEmpenho[];
  ordensFornecimento?: ContractSupplyOrder[];
  aditivos?: ContractAmendment[];
  reajustes?: ContractReadjustment[];
  obrigacoes?: ContractObligation[];
  prazoPagamentoDias?: number;
  empenhosFluxo?: ContractEmpenhoRecord[];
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
  | "Garantias Financeiras"
  | "Financeiro"
  | "NF-e"
  | "Empresa & Usuários"
  | "CRM Órgãos"
  | "Recursos Jurídicos"
  | "Penalidades e Defesas"
  | "Logística"
  | "Garantias & Pós-Venda"
  | "Catálogo de Produtos"
  | "Documentos Internos"
  | "Desempenho"
  | "Inteligência Competitiva"
  | "Metas & Estratégia"
  | "Gestão de Riscos"
  | "Propostas & Margem"
  | "BI Executivo"
  | "Compliance & LGPD"
  | "Multiempresa"
  | "Agenda"
  | "Alçadas"
  | "Playbooks"
  | "API & Webhooks"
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
  taxConfig?: CompanyTaxConfig;
  radarAdherenceAlertThreshold?: number;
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
  taxBreakdown?: ItemTaxBreakdown;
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
  sourceType: "texto" | "pdf" | "pncp" | "imagem";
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
  clausulasRestritivas?: string[];
  multasPenalidades?: string[];
  camposIncertos?: Array<{
    campo: string;
    motivo: string;
    trecho?: string;
  }>;
  citacoesFonte?: OfferAnalysisCitation[];
  dadosAusentes?: string[];
  veredito: OfferAnalysisVerdict;
  justificativaVeredito: string;
  vereditoTriage?: "SIM" | "NÃO";
  ocrApplied?: boolean;
  lotesRanqueados?: RankedEditalLot[];
  comparacaoPortal?: EditalPortalDivergenceRow[];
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
  numeroAta?: string;
  vigenciaInicio?: string;
  vigenciaFim?: string;
  situacao?: string;
  unidadeCodigo?: string;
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

export type CrmFunnelStage =
  | "Prospecção"
  | "Qualificação"
  | "Edital Mapeado"
  | "Proposta / Disputa"
  | "Contratação / Ata"
  | "Pós-Venda / Recorrente";

export interface CrmScheduledActivity {
  id: string;
  titulo: string;
  tipo: "Follow-up" | "Reunião" | "Ligação" | "E-mail" | "Entrega / Cobrança";
  dataAgendada: string;
  responsavel: string;
  concluida: boolean;
  observacao?: string;
}

export interface PublicOrgProfile {
  id: string;
  dedupKey: string;
  razaoSocial: string;
  nomeFantasia?: string;
  cnpj: string;
  esfera: PublicOrgEsfera;
  tipoCliente?: "Órgão Público" | "Empresa Privada" | "Parceiro Comercial";
  funilEstagio?: CrmFunnelStage;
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
  atividadesAgendadas?: CrmScheduledActivity[];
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
  | "contrarrazoes"
  | "reequilibrio_aditivo";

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

// ============================================================================
// EVOLUÇÃO ECOSSISTEMA NEXLIC (M1, M4, M5, M6, M12)
// ============================================================================

export type RiskSeverityLevel = "Baixo" | "Médio" | "Alto" | "Crítico";
export type RiskPillarName = "Jurídico" | "Financeiro" | "Operacional" | "Documental";

export interface RiskPillarAssessment {
  pilar: RiskPillarName;
  score: number; // 0..100 (maior = maior risco)
  nivel: RiskSeverityLevel;
  fatoresDetectados: string[];
  recomendacoesPreventivas: string[];
  exigeConferenciaHumana: boolean;
}

export interface TenderRiskAssessment {
  id: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  scoreGlobal: number;
  nivelGeral: RiskSeverityLevel;
  pilares: RiskPillarAssessment[];
  resumoExecutivo: string;
  iaObservacoes?: string;
  iaClausulasAtencao?: string[];
  iaFaltamDados?: string[];
  calculadoEm: string;
  atualizadoPor: string;
}

export interface MarginSimulationRecord {
  id: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  cenarioNome: string;
  impostoPerc: number;
  margemAlvoPerc: number;
  despesaOperacionalPerc: number;
  portalFeePerc: number;
  receitaTotal: number;
  custoTotal: number;
  margemContribuicaoValor: number;
  margemContribuicaoPerc: number;
  lucroLiquidoEstimado: number;
  alertaDeficit: boolean;
  itensDeficitariosCount: number;
  criadoPor: string;
  criadoEm: string;
}

export interface CommercialProposalVersion {
  id: string;
  versao: number;
  criadoPor: string;
  criadoEm: string;
  valorGlobal: number;
  validadeDias: number;
  observacao?: string;
}

export interface CommercialProposalRecord {
  id: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  titulo: string;
  templateId: "padrao-14133" | "srp-detalhada" | "servicos-tecnicos";
  validadeDias: number;
  prazoEntregaTexto: string;
  condicoesPagamentoTexto: string;
  observacoesComplementares: string;
  status: "Rascunho" | "Validada" | "Emitida";
  versaoAtual: number;
  versoes: CommercialProposalVersion[];
  valorGlobal: number;
  pendenciasPreFlight: string[];
  atualizadoPor: string;
  atualizadoEm: string;
}

export interface RadarSearchHistoryEntry {
  id: string;
  executadoEm: string;
  fonte: string;
  uf: string;
  modalidade: string;
  termoBusca: string;
  cnaeFiltro?: string;
  totalEncontrado: number;
  topOportunidades: Array<{
    numeroControlePNCP: string;
    orgao: string;
    uf: string;
    objeto: string;
    valorEstimado: number;
    dataEncerramento: string;
  }>;
}

export interface ComplianceSanctionCheckRecord {
  id: string;
  cnpj: string;
  razaoSocial: string;
  consultadoEm: string;
  fonte: string;
  status: "ok" | "needs_credentials" | "error";
  impedimentoEncontrado: boolean | null;
  ceisCount: number;
  cnepCount: number;
  mensagem: string;
}

export interface LgpdGovernanceConfig {
  encarregadoDpo: string;
  emailDpo: string;
  retencaoDiasLogs: number;
  retencaoDiasPropostas: number;
  anonimizarDadosPessoaisExport: boolean;
  ultimoChecklistEm?: string;
  observacoesPolitica?: string;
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
  riskAssessments?: TenderRiskAssessment[];
  marginSimulations?: MarginSimulationRecord[];
  commercialProposals?: CommercialProposalRecord[];
  radarHistory?: RadarSearchHistoryEntry[];
  sanctionsChecks?: ComplianceSanctionCheckRecord[];
  lgpdConfig?: LgpdGovernanceConfig;
  updatedAt: string;
}

// ============================================================================
// ETAPA 1 — MOTOR TRIBUTÁRIO & MARGEM LÍQUIDA REAL
// ============================================================================

export type TaxRegimeType = "Simples Nacional" | "Lucro Presumido" | "Lucro Real";
export type SimplesAnexo = "Anexo I" | "Anexo II" | "Anexo III" | "Anexo IV" | "Anexo V";
export type SimplesFaixa = 1 | 2 | 3 | 4 | 5 | 6;
export type TaxOperationType = "mercadoria" | "servico";

export interface TaxRateConfigTable {
  simplesNacional: Record<SimplesAnexo, Record<SimplesFaixa, number>>;
  lucroPresumido: {
    pisPerc: number;
    cofinsPerc: number;
    irpjEfetivoPerc: number;
    csllEfetivoPerc: number;
  };
  lucroReal: {
    pisPerc: number;
    cofinsPerc: number;
    creditoPisCofinsComprasPerc: number;
    irpjCsllEfetivoPerc: number;
  };
  icmsInternoPorUf: Record<string, number>;
  icmsInterestadualPadraoSulSudesteNorteNordeste: number;
  icmsInterestadualPadraoGeral: number;
  mvaPadraoIcmsStPerc: number;
  issPadraoPerc: number;
  comissaoPadraoPerc: number;
  notaValidacaoContador: string;
}

export interface CompanyTaxConfig {
  regime: TaxRegimeType;
  simplesAnexo: SimplesAnexo;
  simplesFaixa: SimplesFaixa;
  ufOrigem: string;
  tabelaAliquotas: TaxRateConfigTable;
  atualizadoEm?: string;
}

export interface ItemTaxSimulationParams {
  custoUnitario: number;
  freteUnitario?: number;
  seguroUnitario?: number;
  custoEntregaAdicional?: number;
  qtd?: number;
  tipoOperacao?: TaxOperationType;
  ufDestino?: string;
  possuiIcmsSt?: boolean;
  mvaStPerc?: number;
  issPercOverride?: number;
  icmsInternoDestinoOverride?: number;
  impostoFixoOverridePerc?: number;
  margemLiquidaAlvoPerc: number;
  despesaOperacionalPerc?: number;
  comissaoPerc?: number;
  portalFeeConfig?: PortalFeeConfig;
  totalItemsCount?: number;
  lanceUnitario?: number;
  taxConfig: CompanyTaxConfig;
}

export interface ItemTaxBreakdown {
  regime: TaxRegimeType;
  ufOrigem: string;
  ufDestino: string;
  operacaoInterestadual: boolean;
  tipoOperacao: TaxOperationType;
  aliquotaSimplesOuFederalPerc: number;
  icmsProprioPerc: number;
  difalPerc: number;
  icmsStPerc: number;
  pisCofinsPerc: number;
  issPerc: number;
  irpjCsllPerc: number;
  cargaTributariaEfetivaPerc: number;
  cargaTributariaUnitario: number;
  taxaPortalUnitario: number;
  comissaoUnitario: number;
  despesaOperacionalUnitario: number;
  freteESeguroUnitario: number;
  custoDiretoTotalUnitario: number;
  precoZeroAZeroUnitario: number;
  precoMinimoMargemAlvoUnitario: number;
  lanceAvaliadoUnitario: number;
  lucroLiquidoUnitario: number;
  lucroLiquidoTotal: number;
  margemLiquidaRealPerc: number;
  isPrejuizo: boolean;
  alertaTexto: string | null;
  notaValidacaoContador: string;
}

// ============================================================================
// ETAPA 2 — SCORE DE ADERÊNCIA NO RADAR & HUB DE NOTIFICAÇÕES
// ============================================================================

export interface RadarAdherenceBreakdown {
  catalogCoverageScore: number;
  catalogMatchedItems: string[];
  usedAiCatalogMatch: boolean;
  netMarginScore: number;
  estimatedNetMarginPerc: number | null;
  complianceDocsScore: number;
  missingOrExpiredDocs: string[];
  deadlineScore: number;
  daysUntilSession: number | null;
  motivos: string[];
}

export interface RadarAdherenceScore {
  opportunityKey: string;
  score: number;
  cacheHash: string;
  calculadoEm: string;
  breakdown: RadarAdherenceBreakdown;
}

export type NotificationSeverity = "info" | "warning" | "critical";
export type NotificationChannel = "in_app" | "email" | "whatsapp";

export interface NotificationHubItem {
  id: string;
  dedupKey: string;
  modulo: string;
  severidade: NotificationSeverity;
  canal: NotificationChannel;
  titulo: string;
  mensagem: string;
  lida: boolean;
  lidaEm?: string;
  criadoEm: string;
  dados?: Record<string, unknown>;
}

// ============================================================================
// ETAPA 3 — FLUXO DE EMPENHO & PREVISÃO DE RECEBIMENTO POR ÓRGÃO
// ============================================================================

export type EmpenhoStageKey =
  | "nota_empenho"
  | "ordem_fornecimento"
  | "entrega"
  | "atesto"
  | "pagamento";

export interface EmpenhoFlowStageEvent {
  id: string;
  etapa: EmpenhoStageKey;
  dataEvento: string;
  responsavelNome: string;
  observacao?: string;
  registradoEm: string;
}

export interface ContractEmpenhoRecord {
  id: string;
  contratoId: string;
  licitacaoId?: string;
  numeroEmpenho: string;
  orgao: string;
  cnpjOrgao?: string;
  valorEmpenhado: number;
  prazoPagamentoContratoDias: number;
  etapaAtual: EmpenhoStageKey;
  eventos: EmpenhoFlowStageEvent[];
  diasAtrasoReal?: number | null;
  criadoEm: string;
  atualizadoEm: string;
}

export interface OrganPaymentDelayStats {
  orgaoKey: string;
  orgaoNome: string;
  amostrasCount: number;
  medianaDiasAposAtesto: number;
  mediaDiasAposAtesto: number;
  minDias: number;
  maxDias: number;
}

export interface EmpenhoAlertItem {
  id: string;
  dedupKey: string;
  empenhoId: string;
  numeroEmpenho: string;
  orgao: string;
  tipo: "empenho_sem_of" | "entrega_sem_atesto" | "pagamento_acima_historico";
  severidade: NotificationSeverity;
  titulo: string;
  mensagem: string;
  diasEmAberto: number;
}

export interface EmpenhoCashflowForecastRow {
  empenhoId: string;
  contratoId: string;
  numeroEmpenho: string;
  orgao: string;
  valorEmpenhado: number;
  etapaAtual: EmpenhoStageKey;
  dataBaseAtestoOuPrevisao: string;
  previsaoContratoData: string;
  previsaoHistoricoData: string;
  prazoContratoDias: number;
  medianaOrgaoDias: number | null;
  diferencaDias: number;
  atrasadoPeloHistorico: boolean;
  atrasadoPeloContrato: boolean;
}

// ============================================================================
// ETAPA 2 (PARTE A) — GARANTIAS FINANCEIRAS, PENALIDADES, PÓS-MORTEM & BUSCA GLOBAL
// ============================================================================

export type FinancialGuaranteeType =
  | "garantia de proposta"
  | "seguro-garantia"
  | "caução"
  | "retenção";

export type FinancialGuaranteeStatus =
  | "ativa"
  | "a renovar"
  | "liberada"
  | "executada";

export interface FinancialGuarantee {
  id: string;
  empresaId?: string;
  tipo: FinancialGuaranteeType;
  licitacaoId?: string;
  contratoId?: string;
  ataId?: string;
  numeroPregao: string;
  orgao: string;
  valor: number;
  custo: number;
  emissor: string;
  apolice: string;
  dataInicio: string;
  dataVencimento: string;
  status: FinancialGuaranteeStatus;
  documentoNome?: string;
  documentoPath?: string;
  observacoes: string;
  criadoEm: string;
  atualizadoEm: string;
}

export type PenaltyType =
  | "advertência"
  | "multa"
  | "impedimento"
  | "declaração de inidoneidade";

export type PenaltyStatus = "em prazo" | "defesa apresentada" | "decidida";

export interface PenaltyRecord {
  id: string;
  empresaId?: string;
  tipo: PenaltyType;
  orgao: string;
  cnpjOrgao: string;
  contratoRef: string;
  licitacaoId?: string;
  dataNotificacao: string;
  prazoDefesaDiasUteis: number;
  dataLimiteDefesa: string;
  status: PenaltyStatus;
  valorMulta: number;
  resumo: string;
  resultado?: string;
  tarefaId?: string;
  procedimentoJuridicoId?: string;
  criadoPor?: string;
  criadoEm: string;
  atualizadoEm: string;
}

export interface DisputePostMortemRecord {
  id: string;
  empresaId?: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  categoria: string;
  resultado: string;
  motivoPerda: string;
  vencedorNome: string;
  vencedorCnpj: string;
  precoVencedor: number;
  meuMenorLance: number;
  diferencaPercentual: number;
  margemFinalPerc: number;
  licoesAprendidas: string;
  registradoEm: string;
}

export interface GlobalSearchApiItem {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  tab: TabId;
  tenderId?: string;
  source: "server" | "local";
}

export interface EditalChatCitation {
  clausulaOuPagina: string;
  trecho: string;
}

export interface EditalChatMessage {
  id: string;
  contextKey: string;
  licitacaoId?: string;
  analiseId?: string;
  numeroPregao?: string;
  pergunta: string;
  resposta: string;
  citacoes: EditalChatCitation[];
  naoConsta: boolean;
  modelUsed?: string;
  criadoPor: string;
  criadoEm: string;
}

export interface CostCompositionRow {
  itemId: string;
  numero: number;
  descricao: string;
  unidade: string;
  qtd: number;
  custoUnitarioAquisicao: number;
  freteUnitario: number;
  seguroUnitario: number;
  entregaAdicionalUnitario: number;
  impostoPerc: number;
  impostoUnitario: number;
  taxaPortalUnitario: number;
  despesaOperacionalPerc: number;
  despesaOperacionalUnitario: number;
  garantiaRateadaUnitario: number;
  custoTotalUnitario: number;
  breakEvenUnitario: number;
  precoOfertadoUnitario: number;
  valorRefUnitario: number;
  descontoSobreEditalPerc: number | null;
  lucroLiquidoUnitario: number;
  lucroLiquidoTotal: number;
  margemLiquidaPerc: number;
  statusExequibilidade: "Exequível" | "Atenção / Diligência (<50% Ref.)" | "Inexequível / Deficitário";
  alertaDetalhe?: string;
}

export interface FeasibilityMemorySummary {
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  regimeTributario: string;
  receitaGlobal: number;
  custoAquisicaoGlobal: number;
  freteSeguroGlobal: number;
  impostosGlobal: number;
  taxaPortalGlobal: number;
  despesasOperacionaisGlobal: number;
  custoGarantiasGlobal: number;
  custoTotalGlobal: number;
  lucroLiquidoGlobal: number;
  margemLiquidaGlobalPerc: number;
  breakEvenGlobal: number;
  itensExequiveis: number;
  itensDiligencia: number;
  itensInexequiveis: number;
  rows: CostCompositionRow[];
}

export type PortalAuthType =
  | "certificado_a1"
  | "certificado_a3"
  | "govbr_senha"
  | "acesso_portal";

export interface CompanyPortalConnection {
  id: string;
  portal: string;
  ativo: boolean;
  tipoAutenticacao: PortalAuthType;
  operadorNome: string;
  cpfOperador?: string;
  validadeCertificado?: string;
  urlPortal?: string;
  decrementoPadrao?: number;
  margemSegurancaPerc?: number;
  observacoes?: string;
}

export type BiddingStrategyMode =
  | "cobrir_primeiro"
  | "manter_top3"
  | "agressivo_piso"
  | "manual_assistido";

export interface ItemBiddingStrategy {
  modo: BiddingStrategyMode;
  decrementoTipo: "fixo" | "percentual";
  decrementoValor: number;
  intervaloSegundos: number;
  lanceInicialAlvo?: number;
  travaPisoAtiva: boolean;
  ativo?: boolean;
  ultimaAcao?: string;
}

export interface ExecutedPortalBidLog {
  id: string;
  itemId: string;
  itemNumero: number;
  valorExecutado: number;
  colocacaoAtual: string;
  portal: string;
  horario: string;
  operador: string;
  observacao?: string;
  travaRespeitada: boolean;
}

export type PregoeiroChatTemplateType =
  | "envio_anexo"
  | "negociacao_lance"
  | "esclarecimento_item"
  | "intencao_recurso"
  | "envio_amostra_doc";

export interface PregoeiroChatMessage {
  id: string;
  tenderId: string;
  templateTipo: PregoeiroChatTemplateType;
  portal: string;
  mensagemEnviada: string;
  enviadoPor: string;
  enviadoEm: string;
  retornoPregoeiro?: string;
  retornoRegistradoEm?: string;
}

export interface EditalPortalDivergenceRow {
  itemNumero: number;
  descricaoEdital: string;
  descricaoPortal: string;
  notaDivergencia: 1 | 2 | 3 | 4 | 5;
  alertaRegraOuro: boolean;
  diferencas: string[];
  recomendacao: string;
}

export interface RankedEditalLot {
  loteNumero: string;
  titulo: string;
  itensCount: number;
  valorEstimado: number;
  aderenciaPerc: number;
  prioridade: "Alta" | "Média" | "Baixa";
  motivo: string;
}

export type RadarTriageDecisionType = "approve" | "reject";

export type RadarTriageRejectReason =
  | "Fora do ramo"
  | "Serviço/Locação"
  | "Prazo curto"
  | "Margem baixa"
  | "Região distante";

export interface RadarTriageFeedbackEntry {
  id: string;
  opportunityKey: string;
  decision: RadarTriageDecisionType;
  reason?: RadarTriageRejectReason | string;
  objeto: string;
  orgao: string;
  uf: string;
  valorEstimado: number;
  tokens: string[];
  createdBy: string;
  createdAt: string;
}

export interface AiLearnedPreferences {
  totalDecisions: number;
  approvedCount: number;
  rejectedCount: number;
  positiveTokenWeights: Record<string, number>;
  negativeTokenWeights: Record<string, number>;
  rejectReasonCounts: Record<string, number>;
  preferredUfs: Record<string, number>;
  avoidedUfs: Record<string, number>;
  updatedAt: string;
}

export interface CnpjSanctionRegistryResult {
  cadastro: "CEIS" | "CNEP" | "CEPIM" | "CEAF";
  titulo: string;
  descricao: string;
  status: "nada_consta" | "sancao_encontrada" | "indisponivel" | "sem_credencial";
  totalRegistros: number;
  registros: Array<{
    orgaoSancionador: string;
    tipoSancao: string;
    fundamentacao?: string;
    dataInicio?: string;
    dataFim?: string;
    valorMulta?: number;
  }>;
  observacao?: string;
}

export interface CnpjCertificationLink {
  id: string;
  orgao: string;
  certidao: string;
  status: "Nada consta" | "Verificar" | "Impedimento" | "Aguardando consulta";
  detalhe: string;
  urlEmissao: string;
  consultadoEm?: string;
}

export interface CnpjConsultHistoryItem {
  id: string;
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  uf: string;
  situacao: string;
  aptidaoStatus: "apta" | "atencao" | "impedida" | "pendente";
  contratosPncp: number;
  itensGanhos5Anos: number;
  favorito: boolean;
  isMeuCnpj?: boolean;
  consultadoEm: string;
}

export interface CnpjAnalysisDossier {
  cnpj: string;
  consultadoEm: string;
  cadastro: {
    razaoSocial: string;
    nomeFantasia: string;
    situacao: string;
    dataSituacao?: string;
    dataAbertura?: string;
    porte?: string;
    naturezaJuridica?: string;
    capitalSocial?: number;
    simplesNacional?: boolean | null;
    mei?: boolean | null;
    cnaePrincipalCodigo?: string;
    cnaePrincipalDescricao?: string;
    cnaesSecundarios: Array<{ codigo: string; descricao: string }>;
    endereco: string;
    municipio?: string;
    uf?: string;
    cep?: string;
    telefone?: string;
    email?: string;
    qsa: Array<{ nome: string; qualificacao: string; faixaEtaria?: string }>;
    fonte?: string;
  };
  sancoes: {
    statusApi: "ok" | "partial" | "needs_credentials" | "unavailable";
    mensagemApi: string;
    cadastros: CnpjSanctionRegistryResult[];
    certidoes: CnpjCertificationLink[];
    aptidaoStatus: "apta" | "atencao" | "impedida" | "pendente";
    aptidaoLabel: string;
  };
  pncp: {
    contratosCount: number;
    valorTotalContratos: number;
    itensGanhos5AnosCount: number;
    sessoesPublicasCount: number;
    partialData: boolean;
    aviso?: string;
    contratos: Array<{
      id: string;
      numeroContrato: string;
      orgao: string;
      cnpjOrgao: string;
      uf: string;
      objeto: string;
      valorGlobal: number;
      dataAssinatura: string;
      vigenciaInicio: string;
      vigenciaFim: string;
      linkPncp: string;
    }>;
    itensGanhos: Array<{
      id: string;
      contratoNumero: string;
      orgao: string;
      uf: string;
      objeto: string;
      valorHomologado: number;
      dataReferencia: string;
    }>;
    sessoesPublicas: Array<{
      id: string;
      processo: string;
      orgao: string;
      uf: string;
      modalidade: string;
      dataSessao: string;
      valorHomologado: number;
      linkPncp: string;
    }>;
  };
}

// ============================================================================
// ETAPA 1 — AGENDA UNIFICADA, COMENTÁRIOS, KANBAN, ALÇADAS E PLAYBOOKS
// ============================================================================

export type KanbanStageId =
  | "prospeccao"
  | "analise_cotacao"
  | "aguardando_aprovacao"
  | "aprovado_disputa"
  | "em_disputa"
  | "vencida"
  | "perdida";

export type AgendaEventType =
  | "licitacao"
  | "certidao"
  | "ata_contrato"
  | "entrega_empenho"
  | "financeiro"
  | "tarefa"
  | "defesa_penalidade"
  | "garantia";

export interface AgendaEvent {
  id: string;
  tipo: AgendaEventType;
  tipoLabel: string;
  titulo: string;
  subtitulo: string;
  dataIso: string; // YYYY-MM-DD
  hora?: string;
  responsavel?: string;
  status?: string;
  urgente?: boolean;
  targetTab: TabId;
  entidadeId: string;
  valor?: number;
  origemDetalhe?: string;
}

export interface AgendaIcsTokenSummary {
  id: string;
  userId: string;
  userNome: string;
  userRole: ActiveRole;
  createdAt: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
}

export type CommentEntityType =
  | "licitacao"
  | "tarefa"
  | "documento"
  | "ata"
  | "proposta";

export interface EntityComment {
  id: string;
  empresaId: string;
  entidadeTipo: CommentEntityType;
  entidadeId: string;
  entidadeLabel?: string;
  autorId: string;
  autorNome: string;
  autorPerfil: ActiveRole;
  texto: string;
  mencionados: string[]; // user IDs or names
  lidoPor: string[]; // user IDs
  criadoEm: string;
  atualizadoEm?: string;
}

export interface ProposalApprovalRule {
  id: string;
  empresaId: string;
  nome: string;
  margemLiquidaMinimaPerc: number;
  valorTotalMaximo: number;
  descontoMaximoPerc: number;
  perfilAprovador: "admin" | "financeiro";
  ativa: boolean;
  atualizadoPor: string;
  atualizadoEm: string;
}

export type ProposalApprovalStatus = "pendente" | "aprovado" | "rejeitado";

export interface ProposalApprovalRecord {
  id: string;
  empresaId: string;
  propostaId: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  regraId: string;
  regraNome: string;
  motivosViolacao: string[];
  valorTotal: number;
  margemLiquidaPerc: number;
  descontoSobreEditalPerc: number;
  perfilAprovador: "admin" | "financeiro";
  status: ProposalApprovalStatus;
  solicitadoPorId: string;
  solicitadoPorNome: string;
  decididoPorId?: string;
  decididoPorNome?: string;
  justificativa: string;
  criadoEm: string;
  decididoEm?: string;
}

export type PlaybookTriggerKey =
  | "licitacao_ganha"
  | "ata_assinada"
  | "empenho_recebido"
  | "entrega_atrasada"
  | "penalidade_recebida";

export interface PlaybookChecklistItem {
  id: string;
  titulo: string;
  categoria: string;
  prioridade: "baixa" | "media" | "alta" | "critica";
  responsavelPadrao: string;
  prazoDiasUteis: number;
  descricao?: string;
}

export interface PlaybookTemplate {
  id: string;
  empresaId: string;
  gatilho: PlaybookTriggerKey;
  nome: string;
  descricao: string;
  ativo: boolean;
  itens: PlaybookChecklistItem[];
  atualizadoPor: string;
  atualizadoEm: string;
}

export interface PlaybookExecutionRecord {
  id: string;
  empresaId: string;
  gatilho: PlaybookTriggerKey;
  chaveIdempotencia: string;
  entidadeId: string;
  playbookId: string;
  tarefasGeradas: number;
  executadoPor: string;
  criadoEm: string;
}

// ============================================================================
// ETAPA 2 — DIÁRIOS OFICIAIS, ESTIMADOR DE LANCE, CONTRATOS, PCA E CARONA
// ============================================================================

export type GazetteSourceId = "querido_diario" | "dou_plugavel";

export interface GazetteSearchMatch {
  id: string;
  empresaId?: string;
  fonte: GazetteSourceId;
  fonteNome: string;
  dedupKey: string;
  termoBusca: string;
  titulo: string;
  trecho: string;
  municipio: string;
  uf: string;
  codigoIbge?: string;
  dataPublicacao: string; // YYYY-MM-DD
  edicao?: string;
  isExtraEdition?: boolean;
  urlOficial: string;
  lido: boolean;
  lidoEm?: string;
  lidoPor?: string;
  criadoEm: string;
}

export interface DouConnectorStatus {
  configured: boolean;
  mode: "open_data_xml" | "pluggable_notice";
  portalManualUrl: string;
  documentationUrl: string;
  message: string;
}

export type BidEstimatorTrend = "queda" | "estavel" | "alta" | "insuficiente";
export type BidEstimatorQualitativeChance = "Baixa" | "Média" | "Alta";

export interface BidEstimatorSamplePoint {
  id: string;
  precoUnitario: number;
  quantidade?: number;
  dataReferencia: string;
  orgao: string;
  uf: string;
  fonte: "precos_observados" | "pncp_contrato" | "pncp_ata";
  descricao: string;
}

export interface BidEstimatorResult {
  cacheKey: string;
  itemDescricao: string;
  orgao?: string;
  uf?: string;
  sampleSize: number;
  smallSampleWarning: boolean;
  smallSampleMessage?: string;
  median: number;
  p25: number;
  p75: number;
  min: number;
  max: number;
  trend: BidEstimatorTrend;
  trendLabel: string;
  suggestedBid: number;
  suggestedRangeMin: number;
  suggestedRangeMax: number;
  qualitativeChance: BidEstimatorQualitativeChance;
  qualitativeExplanation: string;
  disclaimer: string;
  consultedAt: string;
  cached: boolean;
  sourceBreakdown: {
    bancoPrecos: number;
    pncpHomologado: number;
  };
  samples: BidEstimatorSamplePoint[];
}

export type ExpiringContractAlertWindow =
  | "VENCIDO"
  | "D-90"
  | "D-120"
  | "D-180"
  | "VIGENTE";

export interface ExpiringThirdPartyContract {
  id: string;
  numeroControlePNCP: string;
  numeroContrato: string;
  orgao: string;
  cnpjOrgao: string;
  uasg?: string;
  uf: string;
  municipio?: string;
  fornecedorNome: string;
  fornecedorCnpj: string;
  objeto: string;
  valorGlobal: number;
  dataAssinatura: string;
  dataVigenciaInicio: string;
  dataVigenciaFim: string;
  diasRestantes: number | null;
  alertWindow: ExpiringContractAlertWindow;
  linkPncp: string;
  oportunidadeCriadaId?: string;
}

export interface PcaPlannedItem {
  id: string;
  anoPca: number;
  numeroControlePca: string;
  orgao: string;
  cnpjOrgao: string;
  uasg: string;
  nomeUnidade: string;
  uf: string;
  municipio: string;
  descricao: string;
  categoria: string;
  valorEstimado: number;
  quantidade: number;
  dataDesejada: string;
  periodoPrevisto: string;
  linkPncp: string;
  seguindoNoCrm?: boolean;
}

export interface CaronaLimitRule {
  id: string;
  empresaId?: string;
  esfera: "Federal" | "Estadual" | "Municipal" | "Geral";
  nomeRegra: string;
  limiteIndividualPerc: number;
  limiteGlobalPerc: number;
  prazoMinimoVigenciaDias: number;
  exigeJustificativaVantajosidade: boolean;
  observacao: string;
  atualizadoPor?: string;
  atualizadoEm?: string;
}

export interface AtaCaronaItemBalance {
  numero: number;
  descricao: string;
  unidade: string;
  quantidadeRegistrada: number;
  quantidadeEmpenhada?: number;
  saldoEstimado: number;
  valorUnitarioHomologado: number;
}

export interface AtaCaronaDetail {
  numeroControlePNCP: string;
  numeroAta: string;
  saldoDisponivelEstimado: number | null;
  saldoTexto: string;
  unidadeMedida?: string;
  vigenciaFim?: string;
  diasRestantes?: number | null;
  contatoGerenciador: {
    orgao: string;
    cnpjOrgao: string;
    uasg?: string;
    unidadeNome?: string;
    email?: string;
    telefone?: string;
    municipioUf?: string;
  };
  itensResumo: AtaCaronaItemBalance[];
  sourceNote: string;
}

// ============================================================================
// ETAPA 3 — MAPA GEOGRÁFICO, PORTAL PÚBLICO RFQ, SCORECARD, REAJUSTE, RELATÓRIOS
// ============================================================================

export interface GeoBrazilUfMetric {
  uf: string;
  nomeUf: string;
  regiao: "Norte" | "Nordeste" | "Centro-Oeste" | "Sudeste" | "Sul";
  oportunidades: number;
  vitorias: number;
  perdidas: number;
  taxaVitoriaPerc: number;
  faturado: number;
  margemMediaPerc: number | null;
  municipios: Array<{
    municipio: string;
    oportunidades: number;
    vitorias: number;
    faturado: number;
    margemMediaPerc: number | null;
  }>;
}

export interface PublicRfqItemPrompt {
  itemId: string;
  numero: number;
  descricao: string;
  unidade: string;
  qtd: number;
  marcaReferencia?: string;
}

export interface PublicRfqLinkRecord {
  id: string;
  empresaId: string;
  tokenPrefix: string;
  publicUrl?: string;
  licitacaoId: string;
  numeroPregao: string;
  orgaoNome: string;
  supplierId: string;
  supplierNome: string;
  prazoEntregaLocal: string;
  itens: PublicRfqItemPrompt[];
  expiresAt: string;
  revogado: boolean;
  maxRespostas: number;
  usadoCount: number;
  createdBy: string;
  createdAt: string;
}

export interface PublicRfqSubmissionItem {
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
}

export interface PublicRfqSubmissionRecord {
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
  itens: PublicRfqSubmissionItem[];
  anexoNome?: string;
  anexoMime?: string;
  anexoTamanhoBytes?: number;
  anexoBase64?: string;
  lgpdConsentimento: boolean;
  importadoEm?: string;
  createdAt: string;
}

export interface SupplierScorecardWeights {
  pesoPreco: number;
  pesoPrazo: number;
  pesoQualidade: number;
  pesoResposta: number;
  notaMinimaAlerta: number;
  alertaQuedaPts: number;
}

export interface SupplierScorecardEntry {
  supplierId: string;
  supplierName: string;
  cnpj: string;
  categoria: string;
  scoreTotal: number;
  scorePreco: number;
  scorePrazo: number;
  scoreQualidade: number;
  scoreResposta: number;
  classificacao: "A (Preferencial)" | "B (Regular)" | "C (Atenção)" | "D (Crítico)";
  deltaAnterior: number | null;
  alertaQueda: boolean;
  motivoAlerta?: string;
  metricas: {
    itensCotados: number;
    economiaMediaVsMercadoPerc: number | null;
    pedidosAnalisados: number;
    taxaPrazoCumpridoPerc: number | null;
    chamadosQualidadeDevolucoes: number;
    ocorrenciasCount: number;
    rfqsEnviadas: number;
    rfqsRespondidas: number;
    taxaRespostaPerc: number | null;
  };
  historicoPedidos: Array<{
    id: string;
    data: string;
    referencia: string;
    tipo: "Compra/NF" | "Entrega" | "Garantia/Devolução" | "Cotação RFQ" | "Ocorrência";
    resumo: string;
    status: string;
  }>;
}

export type ReajusteIndexCode = "IPCA" | "IGP-M" | "INPC";

export interface ReajusteSeriesPoint {
  indice: ReajusteIndexCode;
  mesAno: string; // YYYY-MM
  valorMensalPerc: number;
  fonte: string;
}

export interface ReajusteCalculationResult {
  indice: ReajusteIndexCode;
  dataBase: string;
  dataReferencia: string;
  mesesConsiderados: number;
  fatorAcumulado: number;
  percentualAcumulado: number;
  valorAnterior: number;
  valorReajustado: number;
  diferencaValor: number;
  fonteDados: "BCB SGS" | "CSV Importado" | "Misto (BCB + CSV)" | "Sem série no período";
  seriesFaltantes: string[];
  avisoJuridico: string;
}

export interface ContractAditivoRecord {
  id: string;
  ataContractId: string;
  numeroAta: string;
  tipo: "Reajuste Contratual" | "Reequilíbrio Econômico-Financeiro" | "Aditivo de Valor" | "Aditivo de Prazo" | "Supressão";
  indice: ReajusteIndexCode;
  dataBase: string;
  percentualAplicado: number;
  valorAnterior: number;
  valorNovo: number;
  limiteConfiguradoPerc: number;
  avisoJuridicoConfirmado: boolean;
  observacao: string;
  createdBy: string;
  createdAt: string;
}

export type ScheduledReportType =
  | "dre_contrato"
  | "carteira_atas"
  | "inadimplencia_orgao"
  | "fluxo_caixa_90d"
  | "desempenho_radar"
  | "pos_mortem_disputas";

export type ScheduledReportFormat = "pdf" | "xlsx";
export type ScheduledReportFrequency = "diario" | "semanal" | "mensal";

export interface ScheduledReportConfig {
  id: string;
  empresaId: string;
  userId: string;
  userNome: string;
  nome: string;
  tipoRelatorio: ScheduledReportType;
  formato: ScheduledReportFormat;
  frequencia: ScheduledReportFrequency;
  diaSemana?: number;
  diaMes?: number;
  horaUtc: string;
  destinatariosEmail: string[];
  ativo: boolean;
  ultimoDisparoEm?: string;
  criadoEm: string;
}

export interface ScheduledReportExecution {
  id: string;
  agendamentoId?: string;
  empresaId: string;
  tipoRelatorio: ScheduledReportType;
  formato: ScheduledReportFormat;
  execucaoChave: string;
  status: "gerado" | "enviado" | "falhou";
  destinatariosCount: number;
  tamanhoBytes: number;
  erroDetalhe?: string;
  executadoEm: string;
}

// ============================================================================
// ETAPA 4 — CAPITAL DE GIRO, MFA, PWA/PUSH, ONBOARDING/AJUDA, API & WEBHOOKS
// ============================================================================

export interface WorkingCapitalSimulationInput {
  contratoId: string;
  numeroContrato: string;
  orgao: string;
  valorContratoOuPedido: number;
  custoAquisicaoTotal: number;
  impostosDespesasPerc: number;
  prazoCompraFornecedorDias: number;
  prazoEntregaAtestoDias: number;
  prazoPagamentoOrgaoDias: number;
  custoCapitalMensalPerc: number;
  taxaAntecipacaoMensalPerc: number;
  anteciparRecebivel: boolean;
  diasAntecipados?: number;
  saldoCaixaDisponivel: number;
}

export interface WorkingCapitalSimulationResult {
  valorBruto: number;
  custoDireto: number;
  impostosDespesasValor: number;
  margemBaseValor: number;
  margemBasePerc: number;
  prazoMedioRecebimentoDias: number;
  prazoHistoricoOrgaoDias: number | null;
  janelaDesencaixeDias: number;
  necessidadeCapitalGiro: number;
  custoFinanceiroCapital: number;
  custoAntecipacao: number;
  margemPosCapitalValor: number;
  margemPosCapitalPerc: number;
  alertaEstouroCaixa: boolean;
  excessoSobreCaixa: number;
  avisoSimulacao: string;
}

export interface CompanySecurityPolicy {
  empresaId: string;
  mfaObrigatorioAdmin: boolean;
  mfaObrigatorioFinanceiro: boolean;
  mfaObrigatorioTecnico: boolean;
  simulacaoTaxaJurosMes: number;
  simulacaoTaxaAntecipacaoMes: number;
  saldoCaixaReferencia: number;
  updatedBy?: string;
  updatedAt?: string;
}

export interface OnboardingChecklistStep {
  id: string;
  titulo: string;
  descricao: string;
  categoria: "Empresa" | "Integrações" | "Operação" | "Equipe";
  targetTab: TabId;
  completed: boolean;
  autoDetected: boolean;
  optional?: boolean;
}

export interface HelpCenterArticle {
  id: string;
  slug: string;
  titulo: string;
  categoria: string;
  resumo: string;
  tempoLeituraMin: number;
  tags: string[];
  targetTab?: TabId;
  conteudoMarkdown: string;
}

export interface PublicApiKeySummary {
  id: string;
  empresaId: string;
  nome: string;
  keyPrefix: string;
  escopos: string[];
  rateLimitRpm: number;
  expiresAt?: string | null;
  revokedAt?: string | null;
  lastUsedAt?: string | null;
  createdBy: string;
  createdAt: string;
}

export type OutboundWebhookEventType =
  | "licitacao.ganha"
  | "ata.assinada"
  | "alerta.critico"
  | "pagamento.liquidado";

export interface OutboundWebhookConfig {
  id: string;
  empresaId: string;
  nome: string;
  urlHttps: string;
  eventos: OutboundWebhookEventType[];
  hmacSecretPrefix: string;
  ativo: boolean;
  maxTentativas: number;
  createdBy: string;
  createdAt: string;
}

export interface OutboundWebhookDelivery {
  id: string;
  webhookId: string;
  evento: string;
  tentativa: number;
  statusHttp?: number | null;
  sucesso: boolean;
  erroDetalhe?: string | null;
  deliveredAt: string;
}




