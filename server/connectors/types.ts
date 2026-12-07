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
  mensagem: string;
}

export interface ExternalConnector {
  describe(): ExternalConnectorDescriptor;
}
