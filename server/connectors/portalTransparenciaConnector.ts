import type {
  ConnectorSanctionCheckResult,
  ExternalConnector,
  ExternalConnectorDescriptor,
} from "./types.ts";

const CGU_BASE_URL = "https://api.portaldatransparencia.gov.br/api-de-dados";

function getPortalTransparenciaKey(): string {
  return String(process.env.PORTAL_TRANSPARENCIA_API_KEY || "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
}

export class PortalTransparenciaConnector implements ExternalConnector {
  describe(): ExternalConnectorDescriptor {
    const hasKey = Boolean(getPortalTransparenciaKey());
    return {
      id: "cgu-portal-transparencia",
      nome: "CGU — Portal da Transparência (CEIS / CNEP)",
      categoria: "Compliance & Sanções",
      tipoIntegracao: "api_oficial_com_chave",
      status: hasKey ? "connected" : "needs_credentials",
      requerCredencial: true,
      envVarName: "PORTAL_TRANSPARENCIA_API_KEY",
      documentacaoUrl: "https://api.portaldatransparencia.gov.br/swagger-ui.html",
      descricao: hasKey
        ? "Credencial configurada no servidor para consulta oficial de sanções administrativas (CEIS e CNEP)."
        : "Requer cadastro gratuito e configuração da variável PORTAL_TRANSPARENCIA_API_KEY nos Secrets do servidor. Sem chave, nenhuma sanção é simulada.",
      capacidades: [
        "Consulta real de impedimentos no CEIS (Empresas Inidôneas e Suspensas)",
        "Consulta real de punições no CNEP (Lei Anticorrupção)",
      ],
    };
  }

  async checkCompanySanctions(rawCnpj: string): Promise<ConnectorSanctionCheckResult> {
    const cnpj = String(rawCnpj || "").replace(/\D/g, "");
    const nowIso = new Date().toISOString();

    if (cnpj.length !== 14) {
      return {
        cnpj,
        consultadoEm: nowIso,
        fonte: "CGU Portal da Transparência",
        status: "error",
        impedimentoEncontrado: null,
        registrosCeis: [],
        registrosCnep: [],
        mensagem: "Informe um CNPJ válido com 14 dígitos para consultar CEIS/CNEP.",
      };
    }

    const apiKey = getPortalTransparenciaKey();
    if (!apiKey) {
      return {
        cnpj,
        consultadoEm: nowIso,
        fonte: "CGU Portal da Transparência (CEIS / CNEP)",
        status: "needs_credentials",
        impedimentoEncontrado: null,
        registrosCeis: [],
        registrosCnep: [],
        mensagem:
          "Chave PORTAL_TRANSPARENCIA_API_KEY não configurada no servidor. Configure nos Secrets do servidor para consultar CEIS/CNEP automaticamente ou realize a conferência manual no portaldatransparencia.gov.br.",
      };
    }

    const fetchEndpoint = async (endpoint: "ceis" | "cnep") => {
      const url = `${CGU_BASE_URL}/${endpoint}?cnpjSancionado=${encodeURIComponent(cnpj)}&pagina=1`;
      const resp = await fetch(url, {
        headers: {
          "chave-api-dados": apiKey,
          Accept: "application/json",
          "User-Agent": "NEXLIC-Compliance/1.0",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        throw new Error(`HTTP ${resp.status} em /${endpoint}: ${txt.slice(0, 120)}`);
      }
      const data = await resp.json();
      return Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    };

    try {
      const [ceis, cnep] = await Promise.all([
        fetchEndpoint("ceis"),
        fetchEndpoint("cnep"),
      ]);
      const hasSanction = ceis.length > 0 || cnep.length > 0;
      return {
        cnpj,
        consultadoEm: nowIso,
        fonte: "API Oficial CGU Portal da Transparência (CEIS / CNEP)",
        status: "ok",
        impedimentoEncontrado: hasSanction,
        registrosCeis: ceis.slice(0, 20),
        registrosCnep: cnep.slice(0, 20),
        mensagem: hasSanction
          ? `Atenção: foram encontrados ${ceis.length} registro(s) no CEIS e ${cnep.length} registro(s) no CNEP para este CNPJ.`
          : "Consulta oficial concluída: nenhum apontamento ativo encontrado no CEIS ou CNEP para este CNPJ.",
      };
    } catch (err) {
      return {
        cnpj,
        consultadoEm: nowIso,
        fonte: "CGU Portal da Transparência (CEIS / CNEP)",
        status: "error",
        impedimentoEncontrado: null,
        registrosCeis: [],
        registrosCnep: [],
        mensagem:
          err instanceof Error
            ? `Falha na consulta oficial ao Portal da Transparência: ${err.message}`
            : "Erro ao consultar Portal da Transparência.",
      };
    }
  }
}
