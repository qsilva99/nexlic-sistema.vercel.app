import { Router } from "express";
import { requireAuth } from "../middleware/auth.ts";
import {
  mapUpstreamErrorToProxyResponse,
  parseRetryAfterHeader,
  UpstreamHttpError,
} from "./pncp.ts";
import type { AuthenticatedRequest } from "../types.ts";

export interface ReceitaCnpjPayload {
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
  capitalSocial: number;
  cnaesSecundarios: Array<{ codigo: string; descricao: string }>;
  socios: Array<{ nome: string; qualificacao?: string }>;
  consultadoEm: string;
  fonte: string;
}

export async function fetchReceitaCnpjData(rawCnpj: string): Promise<ReceitaCnpjPayload> {
  const cnpj = String(rawCnpj || "")
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase();
  if (!/^[0-9A-Z]{14}$/.test(cnpj)) {
    throw new UpstreamHttpError("Informe um CNPJ válido com 14 caracteres.", 400);
  }

  const formatCnpj = (v: string) =>
    v.replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9A-Z]{2})$/, "$1.$2.$3/$4-$5");

  const nowDate = new Date();
  const consultadoEm = nowDate.toISOString();
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const timestampLabel = `${pad2(nowDate.getDate())}/${pad2(nowDate.getMonth() + 1)} ${pad2(
    nowDate.getHours()
  )}:${pad2(nowDate.getMinutes())}`;

  const mapSocios = (rawQsa: unknown): Array<{ nome: string; qualificacao?: string }> => {
    if (!Array.isArray(rawQsa)) return [];
    return rawQsa
      .map((item): { nome: string; qualificacao?: string } | null => {
        const rec = (item as Record<string, unknown>) || {};
        const nome = String(rec.nome_socio || rec.nome || "").trim();
        const qual = String(rec.qualificacao_socio || rec.qual || "").trim();
        return nome ? { nome, qualificacao: qual || undefined } : null;
      })
      .filter((x): x is { nome: string; qualificacao?: string } => x !== null);
  };

  const mapCnaesSecundarios = (rawCnaes: unknown): Array<{ codigo: string; descricao: string }> => {
    if (!Array.isArray(rawCnaes)) return [];
    return rawCnaes
      .map((c) => {
        const rec = (c as Record<string, unknown>) || {};
        const codigo = String(rec.codigo ?? rec.code ?? "").trim();
        const descricao = String(rec.descricao ?? rec.text ?? "").trim();
        return codigo || descricao ? { codigo, descricao } : null;
      })
      .filter((x): x is { codigo: string; descricao: string } => x !== null)
      .slice(0, 25);
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  let lastUpstreamFailure: UpstreamHttpError | null = null;

  const recordUpstreamFailure = (upstream: Response | null, label: string) => {
    if (!upstream) return;
    if (upstream.status !== 404) {
      lastUpstreamFailure = new UpstreamHttpError(
        `${label} retornou status ${upstream.status}`,
        upstream.status,
        { retryAfterSeconds: parseRetryAfterHeader(upstream.headers.get("retry-after"), 5) }
      );
    }
  };

  try {
    const brasilApiRes = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
      headers: { Accept: "application/json", "User-Agent": "NEXLIC-SaaS/1.0" },
      signal: controller.signal,
    }).catch(() => null);

    if (brasilApiRes && brasilApiRes.ok) {
      const d = (await brasilApiRes.json()) as Record<string, unknown>;
      return {
        cnpj: formatCnpj(cnpj),
        razaoSocial: String(d.razao_social || ""),
        nomeFantasia: String(d.nome_fantasia || d.razao_social || ""),
        situacaoCadastral: String(d.descricao_situacao_cadastral || "DESCONHECIDA"),
        dataAbertura: String(d.data_inicio_atividade || ""),
        cnaePrincipal: `${String(d.cnae_fiscal || "")} - ${String(d.cnae_fiscal_descricao || "")}`.trim(),
        naturezaJuridica: String(d.natureza_juridica || ""),
        porte: String(d.porte || ""),
        simplesNacional: typeof d.opcao_pelo_simples === "boolean" ? d.opcao_pelo_simples : null,
        mei: typeof d.opcao_pelo_mei === "boolean" ? d.opcao_pelo_mei : null,
        logradouro: String(d.logradouro || ""),
        numero: String(d.numero || ""),
        bairro: String(d.bairro || ""),
        municipio: String(d.municipio || ""),
        uf: String(d.uf || ""),
        cep: String(d.cep || ""),
        telefone: String(d.ddd_telefone_1 || ""),
        email: String(d.email || ""),
        capitalSocial: Number(d.capital_social || 0) || 0,
        cnaesSecundarios: mapCnaesSecundarios(d.cnaes_secundarios),
        socios: mapSocios(d.qsa),
        consultadoEm,
        fonte: `Receita Federal (via BrasilAPI) — consultado em ${timestampLabel}`,
      };
    }
    recordUpstreamFailure(brasilApiRes, "BrasilAPI");

    const minhaReceitaRes = await fetch(`https://minhareceita.org/${cnpj}`, {
      headers: { Accept: "application/json", "User-Agent": "NEXLIC-SaaS/1.0" },
      signal: controller.signal,
    }).catch(() => null);

    if (minhaReceitaRes && minhaReceitaRes.ok) {
      const d = (await minhaReceitaRes.json()) as Record<string, unknown>;
      return {
        cnpj: formatCnpj(cnpj),
        razaoSocial: String(d.razao_social || ""),
        nomeFantasia: String(d.nome_fantasia || d.razao_social || ""),
        situacaoCadastral: String(d.descricao_situacao_cadastral || "DESCONHECIDA"),
        dataAbertura: String(d.data_inicio_atividade || ""),
        cnaePrincipal: `${String(d.cnae_fiscal || "")} - ${String(d.cnae_fiscal_descricao || "")}`.trim(),
        naturezaJuridica: String(d.natureza_juridica || ""),
        porte: String(d.porte || ""),
        simplesNacional: typeof d.opcao_pelo_simples === "boolean" ? d.opcao_pelo_simples : null,
        mei: typeof d.opcao_pelo_mei === "boolean" ? d.opcao_pelo_mei : null,
        logradouro: String(d.logradouro || ""),
        numero: String(d.numero || ""),
        bairro: String(d.bairro || ""),
        municipio: String(d.municipio || ""),
        uf: String(d.uf || ""),
        cep: String(d.cep || ""),
        telefone: String(d.ddd_telefone_1 || ""),
        email: String(d.email || ""),
        capitalSocial: Number(d.capital_social || 0) || 0,
        cnaesSecundarios: mapCnaesSecundarios(d.cnaes_secundarios),
        socios: mapSocios(d.qsa),
        consultadoEm,
        fonte: `Receita Federal (via MinhaReceita) — consultado em ${timestampLabel}`,
      };
    }
    recordUpstreamFailure(minhaReceitaRes, "MinhaReceita");

    const receitaWsRes = await fetch(`https://receitaws.com.br/v1/cnpj/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    }).catch(() => null);

    if (!receitaWsRes || !receitaWsRes.ok) {
      if (receitaWsRes && receitaWsRes.status !== 404) {
        recordUpstreamFailure(receitaWsRes, "ReceitaWS");
      }
      if (lastUpstreamFailure) {
        throw lastUpstreamFailure;
      }
      throw new UpstreamHttpError(
        "CNPJ não encontrado na base pública da Receita Federal.",
        404
      );
    }

    const rw = (await receitaWsRes.json()) as Record<string, unknown>;
    if (rw.status === "ERROR") {
      throw new UpstreamHttpError(
        String(rw.message || "CNPJ não localizado na Receita Federal."),
        404
      );
    }

    const atividades = Array.isArray(rw.atividade_principal)
      ? (rw.atividade_principal[0] as Record<string, unknown>)
      : undefined;
    const simples = rw.simples as Record<string, unknown> | undefined;
    const simei = rw.simei as Record<string, unknown> | undefined;

    return {
      cnpj: String(rw.cnpj || formatCnpj(cnpj)),
      razaoSocial: String(rw.nome || ""),
      nomeFantasia: String(rw.fantasia || rw.nome || ""),
      situacaoCadastral: String(rw.situacao || "ATIVA"),
      dataAbertura: String(rw.abertura || ""),
      cnaePrincipal: atividades
        ? `${String(atividades.code || "")} - ${String(atividades.text || "")}`
        : "",
      naturezaJuridica: String(rw.natureza_juridica || ""),
      porte: String(rw.porte || ""),
      simplesNacional: typeof simples?.optante === "boolean" ? simples.optante : null,
      mei: typeof simei?.optante === "boolean" ? simei.optante : null,
      logradouro: String(rw.logradouro || ""),
      numero: String(rw.numero || ""),
      bairro: String(rw.bairro || ""),
      municipio: String(rw.municipio || ""),
      uf: String(rw.uf || ""),
      cep: String(rw.cep || ""),
      telefone: String(rw.telefone || ""),
      email: String(rw.email || ""),
      capitalSocial:
        Number(String(rw.capital_social || "0").replace(/[^\d.,]/g, "").replace(",", ".")) || 0,
      cnaesSecundarios: mapCnaesSecundarios(rw.atividades_secundarias),
      socios: mapSocios(rw.qsa),
      consultadoEm,
      fonte: `Receita Federal (via ReceitaWS) — consultado em ${timestampLabel}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function createReceitaRouter(): Router {
  const router = Router();

  router.get("/receita/cnpj/:cnpj", requireAuth, async (req: AuthenticatedRequest, res) => {
    const cnpj = String(req.params.cnpj || "")
      .replace(/[^0-9A-Za-z]/g, "")
      .toUpperCase();
    if (!/^[0-9A-Z]{14}$/.test(cnpj)) {
      res.status(400).json({ error: "Informe um CNPJ válido com 14 caracteres." });
      return;
    }

    try {
      const data = await fetchReceitaCnpjData(cnpj);
      res.json(data);
    } catch (error) {
      const mapped = mapUpstreamErrorToProxyResponse(error, "Receita Federal");
      if (mapped.status === 429 && mapped.retryAfterSeconds) {
        res.setHeader("Retry-After", String(mapped.retryAfterSeconds));
      }
      res.status(mapped.status).json({
        error: mapped.error,
        ...(mapped.code ? { code: mapped.code } : {}),
      });
    }
  });

  return router;
}
