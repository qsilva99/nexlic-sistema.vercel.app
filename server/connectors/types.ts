export type ConnectorHealthState =
  | "connected"
  | "needs_credentials"
  | "degraded"
  | "manual_portal_only";

export interface ExternalConnectorDescriptor {
  id: string;
  nome: string;
  categoria:
    | "Portal Público Nacional"
    | "Receita & Cadastro"
    | "Compliance & Sanções"
    | "Portais Estaduais / Terceiros";
  tipoIntegracao: "api_oficial_publica" | "api_oficial_com_chave" | "portal_oficial_assistido";
  status: ConnectorHealthState;
  requerCredencial: boolean;
  envVarName?: string;
  documentacaoUrl: string;
  descricao: string;
  capacidades: string[];
}

export interface ConnectorSanctionCheckResult {
  cnpj: string;
  consultadoEm: string;
  fonte: string;
  status: "ok" | "needs_credentials" | "error";
  impedimentoEncontrado: boolean | null;
  registrosCeis: Array<Record<string, unknown>>;
  registrosCnep: Array<Record<string, unknown>>;
  registrosCepim?: Array<Record<string, unknown>>;
  registrosCeaf?: Array<Record<string, unknown>>;
  cadastros?: Array<{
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
  }>;
  certidoesOficiais?: Array<{
    id: string;
    orgao: string;
    certidao: string;
    status: "Nada consta" | "Verificar" | "Impedimento" | "Aguardando consulta";
    detalhe: string;
    urlEmissao: string;
    consultadoEm?: string;
  }>;
  mensagem: string;
}

export interface ExternalConnector {
  describe(): ExternalConnectorDescriptor;
}
