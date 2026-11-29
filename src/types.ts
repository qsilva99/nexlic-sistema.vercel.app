export type ActiveRole = "admin" | "tecnico" | "financeiro";

export type TabId =
  | "dashboard"
  | "radar"
  | "analisador"
  | "sala-lances"
  | "fornecedores"
  | "estoque"
  | "documentos"
  | "atas"
  | "compras-nfs"
  | "faturamento-nfe"
  | "painel-financeiro"
  | "perfil-usuarios"
  | "auditoria";

export type AnalysisSubTab = "cotacao" | "empenho" | "riscos";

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
}

export interface ComplianceDoc {
  id: string;
  nome: string;
  emissao: string;
  validade: string;
  orgaoEmissor: string;
  arquivoNome?: string;
  arquivoPath?: string;
  arquivoDataUrl?: string;
  codigoAutenticacao?: string;
  observacaoLeitura?: string;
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
}

export interface NfeItemDraft {
  id: string;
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
  chaveAcesso: string;
  protocolo: string;
  status: "Autorizada (Homologação)" | "Emitida (Pronta p/ SEFAZ)" | "Cancelada";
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

export interface RadarOpportunity {
  id: string;
  numeroControlePNCP: string;
  cnpjOrgao: string;
  anoCompra: number;
  sequencialCompra: number;
  orgao: string;
  uf: string;
  municipio: string;
  portal: string;
  modalidade: string;
  objeto: string;
  categoria: string;
  valorEstimado: number;
  dataEncerramento: string;
  linkPncp: string;
  itensSugeridos: RadarSuggestedItem[];
}

export interface TenderEmpenho {
  numero: string;
  dataRecebimento: string;
  prazoEntregaDias: number;
  qtdConferida: string;
  valorConferido: number;
  statusExecucao: string;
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
  impostoPerc: number;
  margemPerc: number;
  marcaModelo: string;
  concorrenteAtual: number;
  meuLanceAtual: number;
}

export interface Tender {
  id: string;
  orgao: string;
  numeroPregao: string;
  portal: string;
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
}

export interface FinancialRecord {
  id: string;
  licitacaoId: string;
  numeroPregao: string;
  orgao: string;
  fornecedor: string;
  itensCobertos: string;
  garantiaMeses: number;
  numeroNfCompra: string;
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
  dataEntregaAtesto?: string;
  prazoPagamentoDias?: number;
  categoria?: string;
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

export interface AuditLog {
  id: string;
  timestamp: string;
  user: string;
  role: ActiveRole;
  process: string;
  action: string;
}

export interface GlobalParams {
  defaultImposto: number;
  defaultMargem: number;
}

export interface ToastState {
  message: string;
  type: "success" | "error" | "info";
}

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
  nome: string;
  categoria: string;
  unidade: string;
  localizacao: string;
  quantidadeAtual: number;
  estoqueMinimo: number;
  custoMedioUnitario: number;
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
  conciliadoBancario: boolean;
  dataConciliacao?: string;
  extratoRef?: string;
  observacao?: string;
  atualizadoEm?: string;
}

