export type ActiveRole = "admin" | "tecnico" | "financeiro";

export type TabId =
  | "dashboard"
  | "radar"
  | "analisador"
  | "sala-lances"
  | "fornecedores"
  | "documentos"
  | "atas"
  | "compras-nfs"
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
}

export interface RbacUser {
  id: string;
  nome: string;
  email: string;
  whatsapp: string;
  cargo: string;
  role: ActiveRole;
  isDefaultApprover: boolean;
}

export interface ComplianceDoc {
  id: string;
  nome: string;
  emissao: string;
  validade: string;
  orgaoEmissor: string;
}

export interface SupplierProduct {
  id: string;
  nome: string;
  sku?: string;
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
  numeroNfVenda: string;
  nfVendaNome: string;
  numeroEmpenho: string;
  valorVenda: number;
  valorCompra: number;
  freteTotal: number;
  custoParticipacao: number;
  impostosValor: number;
  statusRecebimento: string;
  dataRegistro: string;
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
