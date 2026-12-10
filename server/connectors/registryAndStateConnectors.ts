import type { ExternalConnector, ExternalConnectorDescriptor } from "./types.ts";

export class ReceitaConnector implements ExternalConnector {
  describe(): ExternalConnectorDescriptor {
    return {
      id: "receita-brasilapi",
      nome: "Receita Federal / CNPJ Público (BrasilAPI + MinhaReceita + CNPJ.ws + ReceitaWS)",
      categoria: "Receita & Cadastro",
      tipoIntegracao: "api_oficial_publica",
      status: "connected",
      requerCredencial: false,
      documentacaoUrl: "https://brasilapi.com.br/docs#tag/CNPJ",
      descricao:
        "Consulta pública de situação cadastral, CNAE principal, porte, endereço e quadro societário via /api/receita/cnpj/:cnpj.",
      capacidades: [
        "Preenchimento automático da empresa e fornecedores",
        "Auditoria de divergências cadastrais CNPJ vs NEXLIC",
      ],
    };
  }
}

export class StatePortalsConnector implements ExternalConnector {
  describe(): ExternalConnectorDescriptor {
    return {
      id: "portais-estaduais-municipais",
      nome: "Portais Estaduais & Plataformas Terceiras (BLL, BNC, Licitações-e, Bolsa Eletrônica)",
      categoria: "Portais Estaduais / Terceiros",
      tipoIntegracao: "portal_oficial_assistido",
      status: "manual_portal_only",
      requerCredencial: false,
      documentacaoUrl: "https://www.gov.br/pncp/pt-br",
      descricao:
        "Integração passiva via links oficiais, taxas configuráveis e captura assistida de editais. Lances e protocolos nesses portais exigem autenticação humana no portal oficial (sem automação não autorizada).",
      capacidades: [
        "Links diretos e cálculo automático de taxas de portal",
        "Monitoramento assistido por link/arquivo no Robô NEXLIC",
      ],
    };
  }
}
