import type { ExternalConnector, ExternalConnectorDescriptor } from "./types.ts";

export class PncpConnector implements ExternalConnector {
  describe(): ExternalConnectorDescriptor {
    return {
      id: "pncp",
      nome: "PNCP — Portal Nacional de Contratações Públicas",
      categoria: "Portal Público Nacional",
      tipoIntegracao: "api_oficial_publica",
      status: "connected",
      requerCredencial: false,
      documentacaoUrl: "https://pncp.gov.br/api/consulta/swagger-ui/index.html",
      descricao:
        "Consulta oficial de avisos de contratação, editais, itens, atas, contratos homologados e arquivos públicos via proxy /api/pncp/*.",
      capacidades: [
        "Busca de licitações por UF, modalidade e data",
        "Extração de itens e arquivos do edital",
        "Banco de Preços Homologados e Atas",
      ],
    };
  }
}

export class ComprasGovConnector implements ExternalConnector {
  describe(): ExternalConnectorDescriptor {
    return {
      id: "comprasgov",
      nome: "Compras.gov.br / Dados Abertos UASG",
      categoria: "Portal Público Nacional",
      tipoIntegracao: "api_oficial_publica",
      status: "connected",
      requerCredencial: false,
      documentacaoUrl: "https://dadosabertos.compras.gov.br/swagger-ui/index.html",
      descricao:
        "Consulta cadastral oficial de Unidades Administrativas de Serviços Gerais (UASG) e parâmetros públicos via /api/pncp/uasg/:codigo.",
      capacidades: [
        "Resolução de código UASG para órgão e CNPJ",
        "Enriquecimento automático no Radar e CRM",
      ],
    };
  }
}
