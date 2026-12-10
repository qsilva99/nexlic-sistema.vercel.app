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

function mapSanctionRecords(rawList: Array<Record<string, unknown>>) {
  return rawList.slice(0, 20).map((row) => {
    const orgaoObj = (row.orgaoSancionador as Record<string, unknown>) || {};
    const tipoObj = (row.tipoSancao as Record<string, unknown>) || {};
    return {
      orgaoSancionador: String(
        orgaoObj.nome || row.nomeOrgaoSancionador || row.orgaoSancionadorNome || "Órgão Sancionador"
      ),
      tipoSancionador: String(tipoObj.descricaoResumida || row.tipoSancao || "Sanção Administrativa"),
      tipoSancao: String(
        tipoObj.descricaoResumida ||
          tipoObj.descricaoPortal ||
          row.tipoSancao ||
          row.motivo ||
          "Sanção Administrativa"
      ),
      fundamentacao: String(row.fundamentacaoLegal || row.fundamentacao || "").slice(0, 200),
      dataInicio: String(row.dataInicioSancao || row.dataPublicacaoSancao || "").slice(0, 10),
      dataFim: String(row.dataFimSancao || "").slice(0, 10),
      valorMulta: Number(row.valorMulta || 0) || undefined,
    };
  });
}

function buildOfficialCertidoes(params: {
  cnpj: string;
  consultadoEm: string;
  apiOk: boolean;
  hasKey: boolean;
  ceisCount: number;
  cnepCount: number;
}): NonNullable<ConnectorSanctionCheckResult["certidoesOficiais"]> {
  const { cnpj, consultadoEm, apiOk, hasKey, ceisCount, cnepCount } = params;
  return [
    {
      id: "tcu-inidoneos",
      orgao: "TCU · Inidôneos",
      certidao: "Licitantes Inidôneos (Tribunal de Contas da União)",
      status: "Verificar",
      detalhe:
        "O TCU exige emissão direta pelo portal oficial (consulta consolidada PJ / Captcha oficial).",
      urlEmissao: `https://certidoes-apf.apps.tcu.gov.br/`,
      consultadoEm,
    },
    {
      id: "cnj-cnia",
      orgao: "CNJ · CNIA",
      certidao: "Cadastro Nacional de Condenações Cíveis por Ato de Improbidade Administrativa",
      status: "Verificar",
      detalhe:
        "Consulta de improbidade administrativa disponível na Certidão Consolidada TCU/CNJ ou portal CNJ.",
      urlEmissao: `https://www.cnj.jus.br/improbidade_adm/consultar_requerido.php`,
      consultadoEm,
    },
    {
      id: "cgu-ceis",
      orgao: "Portal da Transparência · CEIS",
      certidao: "Cadastro Nacional de Empresas Inidôneas e Suspensas",
      status: !hasKey
        ? "Verificar"
        : !apiOk
          ? "Aguardando consulta"
          : ceisCount > 0
            ? "Impedimento"
            : "Nada consta",
      detalhe: !hasKey
        ? "Chave PORTAL_TRANSPARENCIA_API_KEY ausente no servidor. Emita diretamente no portal da CGU."
        : !apiOk
          ? "Falha temporária na API CGU. Tente consultar novamente."
          : ceisCount > 0
            ? `${ceisCount} apontamento(s) ativo(s) encontrado(s) no CEIS.`
            : "Consulta oficial CGU realizada: nenhum impedimento encontrado no CEIS.",
      urlEmissao: `https://portaldatransparencia.gov.br/sancoes/consulta?cadastro=1&ordenarPor=nomeSancionado&direcao=asc&cpfCnpj=${cnpj}`,
      consultadoEm,
    },
    {
      id: "cgu-cnep",
      orgao: "Portal da Transparência · CNEP",
      certidao: "Cadastro Nacional de Empresas Punidas (Lei Anticorrupção)",
      status: !hasKey
        ? "Verificar"
        : !apiOk
          ? "Aguardando consulta"
          : cnepCount > 0
            ? "Impedimento"
            : "Nada consta",
      detalhe: !hasKey
        ? "Chave PORTAL_TRANSPARENCIA_API_KEY ausente no servidor. Emita diretamente no portal da CGU."
        : !apiOk
          ? "Falha temporária na API CGU. Tente consultar novamente."
          : cnepCount > 0
            ? `${cnepCount} punição(ões) registrada(s) no CNEP.`
            : "Consulta oficial CGU realizada: nenhum registro encontrado no CNEP.",
      urlEmissao: `https://portaldatransparencia.gov.br/sancoes/consulta?cadastro=2&ordenarPor=nomeSancionado&direcao=asc&cpfCnpj=${cnpj}`,
      consultadoEm,
    },
  ];
}

export class PortalTransparenciaConnector implements ExternalConnector {
  describe(): ExternalConnectorDescriptor {
    const hasKey = Boolean(getPortalTransparenciaKey());
    return {
      id: "cgu-portal-transparencia",
      nome: "CGU — Portal da Transparência (CEIS / CNEP / CEPIM / CEAF)",
      categoria: "Compliance & Sanções",
      tipoIntegracao: "api_oficial_com_chave",
      status: hasKey ? "connected" : "needs_credentials",
      requerCredencial: true,
      envVarName: "PORTAL_TRANSPARENCIA_API_KEY",
      documentacaoUrl: "https://api.portaldatransparencia.gov.br/swagger-ui.html",
      descricao: hasKey
        ? "Credencial configurada no servidor para consulta oficial nos cadastros CEIS, CNEP, CEPIM e CEAF."
        : "Requer cadastro gratuito e configuração da variável PORTAL_TRANSPARENCIA_API_KEY nos Secrets do servidor. Sem chave, nenhuma sanção é simulada.",
      capacidades: [
        "Consulta real de impedimentos no CEIS (Empresas Inidôneas e Suspensas)",
        "Consulta real de punições no CNEP (Lei Anticorrupção)",
        "Consulta real no CEPIM (Entidades Privadas Sem Fins Lucrativos Impedidas)",
        "Verificação no CEAF (Cadastro de Expulsões da Administração Federal)",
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
        registrosCepim: [],
        registrosCeaf: [],
        cadastros: [],
        certidoesOficiais: [],
        mensagem: "Informe um CNPJ válido com 14 dígitos para consultar CEIS/CNEP/CEPIM/CEAF.",
      };
    }

    const apiKey = getPortalTransparenciaKey();
    if (!apiKey) {
      return {
        cnpj,
        consultadoEm: nowIso,
        fonte: "CGU Portal da Transparência (CEIS / CNEP / CEPIM / CEAF)",
        status: "needs_credentials",
        impedimentoEncontrado: null,
        registrosCeis: [],
        registrosCnep: [],
        registrosCepim: [],
        registrosCeaf: [],
        cadastros: [
          {
            cadastro: "CEIS",
            titulo: "CEIS · Empresas Inidôneas e Suspensas",
            descricao: "Inidoneidade, suspensão e impedimento de licitar.",
            status: "sem_credencial",
            totalRegistros: 0,
            registros: [],
            observacao: "Configure PORTAL_TRANSPARENCIA_API_KEY ou consulte no portal oficial.",
          },
          {
            cadastro: "CNEP",
            titulo: "CNEP · Empresas Punidas (Lei 12.846)",
            descricao: "Acordos de leniência e punições da Lei Anticorrupção.",
            status: "sem_credencial",
            totalRegistros: 0,
            registros: [],
            observacao: "Configure PORTAL_TRANSPARENCIA_API_KEY ou consulte no portal oficial.",
          },
          {
            cadastro: "CEPIM",
            titulo: "CEPIM · Entidades Impedidas",
            descricao: "Entidades privadas sem fins lucrativos impedidas de convênios.",
            status: "sem_credencial",
            totalRegistros: 0,
            registros: [],
            observacao: "Configure PORTAL_TRANSPARENCIA_API_KEY ou consulte no portal oficial.",
          },
          {
            cadastro: "CEAF",
            titulo: "CEAF · Expulsões Federais",
            descricao: "Cadastro de Expulsões da Administração Federal.",
            status: "sem_credencial",
            totalRegistros: 0,
            registros: [],
            observacao: "Aplica-se principalmente a CPF; consulta oficial via portal CGU.",
          },
        ],
        certidoesOficiais: buildOfficialCertidoes({
          cnpj,
          consultadoEm: nowIso,
          apiOk: false,
          hasKey: false,
          ceisCount: 0,
          cnepCount: 0,
        }),
        mensagem:
          "Chave PORTAL_TRANSPARENCIA_API_KEY não configurada no servidor. Configure nos Secrets do servidor para consultar automaticamente ou utilize os links oficiais de emissão abaixo.",
      };
    }

    const fetchEndpoint = async (
      endpoint: "ceis" | "cnep" | "cepim" | "ceaf",
      queryParam: string
    ) => {
      const url = `${CGU_BASE_URL}/${endpoint}?${queryParam}=${encodeURIComponent(cnpj)}&pagina=1`;
      const resp = await fetch(url, {
        headers: {
          "chave-api-dados": apiKey,
          Accept: "application/json",
          "User-Agent": "NEXLIC-Compliance/1.0",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (resp.status === 404) return [];
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        throw new Error(`HTTP ${resp.status} em /${endpoint}: ${txt.slice(0, 120)}`);
      }
      const rawText = await resp.text();
      if (!rawText || !rawText.trim()) return [];
      let data: unknown;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(`Portal da Transparência retornou resposta não-JSON em /${endpoint}.`);
      }
      return Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    };

    try {
      const [ceisRes, cnepRes, cepimRes, ceafRes] = await Promise.allSettled([
        fetchEndpoint("ceis", "cnpjSancionado"),
        fetchEndpoint("cnep", "cnpjSancionado"),
        fetchEndpoint("cepim", "cnpjSancionado"),
        fetchEndpoint("ceaf", "cpfSancionado"),
      ]);

      const ceisOk = ceisRes.status === "fulfilled";
      const cnepOk = cnepRes.status === "fulfilled";
      if (!ceisOk && !cnepOk) {
        const reason = ceisRes.status === "rejected" ? ceisRes.reason : "Falha na API CGU";
        throw reason instanceof Error ? reason : new Error(String(reason));
      }

      const ceis = ceisOk ? ceisRes.value : [];
      const cnep = cnepOk ? cnepRes.value : [];
      const cepimOk = cepimRes.status === "fulfilled";
      const cepim = cepimOk ? cepimRes.value : [];
      const ceafOk = ceafRes.status === "fulfilled";
      const ceaf = ceafOk ? ceafRes.value : [];

      const hasSanction = ceis.length > 0 || cnep.length > 0 || cepim.length > 0 || ceaf.length > 0;

      const cadastros: NonNullable<ConnectorSanctionCheckResult["cadastros"]> = [
        {
          cadastro: "CEIS",
          titulo: "CEIS · Empresas Inidôneas e Suspensas",
          descricao: "Inidoneidade, suspensão e impedimento de licitar.",
          status: !ceisOk
            ? "indisponivel"
            : ceis.length > 0
              ? "sancao_encontrada"
              : "nada_consta",
          totalRegistros: ceis.length,
          registros: mapSanctionRecords(ceis),
        },
        {
          cadastro: "CNEP",
          titulo: "CNEP · Empresas Punidas (Lei 12.846)",
          descricao: "Punições e acordos da Lei Anticorrupção.",
          status: !cnepOk
            ? "indisponivel"
            : cnep.length > 0
              ? "sancao_encontrada"
              : "nada_consta",
          totalRegistros: cnep.length,
          registros: mapSanctionRecords(cnep),
        },
        {
          cadastro: "CEPIM",
          titulo: "CEPIM · Entidades Impedidas",
          descricao: "Entidades privadas impedidas de celebrar convênios.",
          status: !cepimOk
            ? "indisponivel"
            : cepim.length > 0
              ? "sancao_encontrada"
              : "nada_consta",
          totalRegistros: cepim.length,
          registros: mapSanctionRecords(cepim),
          observacao: !cepimOk ? "Endpoint CEPIM indisponível momentaneamente." : undefined,
        },
        {
          cadastro: "CEAF",
          titulo: "CEAF · Expulsões Federais",
          descricao: "Cadastro de Expulsões da Administração Federal.",
          status: !ceafOk
            ? "indisponivel"
            : ceaf.length > 0
              ? "sancao_encontrada"
              : "nada_consta",
          totalRegistros: ceaf.length,
          registros: mapSanctionRecords(ceaf),
          observacao: !ceafOk
            ? "Cadastro voltado a CPF de servidores; sem retorno direto por CNPJ."
            : undefined,
        },
      ];

      return {
        cnpj,
        consultadoEm: nowIso,
        fonte: "API Oficial CGU Portal da Transparência (CEIS / CNEP / CEPIM / CEAF)",
        status: "ok",
        impedimentoEncontrado: hasSanction,
        registrosCeis: ceis.slice(0, 20),
        registrosCnep: cnep.slice(0, 20),
        registrosCepim: cepim.slice(0, 20),
        registrosCeaf: ceaf.slice(0, 20),
        cadastros,
        certidoesOficiais: buildOfficialCertidoes({
          cnpj,
          consultadoEm: nowIso,
          apiOk: ceisOk || cnepOk,
          hasKey: true,
          ceisCount: ceis.length,
          cnepCount: cnep.length,
        }),
        mensagem: hasSanction
          ? `Atenção: encontrados registros ativos (${ceis.length} CEIS, ${cnep.length} CNEP, ${cepim.length} CEPIM, ${ceaf.length} CEAF).`
          : "Consulta oficial concluída: nenhum apontamento ativo encontrado no CEIS, CNEP ou CEPIM para este CNPJ.",
      };
    } catch (err) {
      return {
        cnpj,
        consultadoEm: nowIso,
        fonte: "CGU Portal da Transparência (CEIS / CNEP / CEPIM / CEAF)",
        status: "error",
        impedimentoEncontrado: null,
        registrosCeis: [],
        registrosCnep: [],
        registrosCepim: [],
        registrosCeaf: [],
        cadastros: [],
        certidoesOficiais: buildOfficialCertidoes({
          cnpj,
          consultadoEm: nowIso,
          apiOk: false,
          hasKey: true,
          ceisCount: 0,
          cnepCount: 0,
        }),
        mensagem:
          err instanceof Error
            ? `Falha na consulta oficial ao Portal da Transparência: ${err.message}`
            : "Erro ao consultar Portal da Transparência.",
      };
    }
  }
}
