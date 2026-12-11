import { parseDateSafe } from "./dates";
import type {
  ActiveRole,
  ArpContract,
  FinancialRecord,
  GeoBrazilUfMetric,
  IssuedNfe,
  Tender,
} from "../types";

export interface BrazilUfGeometry {
  uf: string;
  nome: string;
  regiao: GeoBrazilUfMetric["regiao"];
  path: string;
  labelX: number;
  labelY: number;
}

// Polígonos simplificados georreferenciados (viewBox 0 0 600 600) — sem tiles externos
export const BRAZIL_UF_GEOMETRIES: BrazilUfGeometry[] = [
  { uf: "RR", nome: "Roraima", regiao: "Norte", path: "M172,28 L224,24 L240,78 L188,92 L166,64 Z", labelX: 204, labelY: 58 },
  { uf: "AP", nome: "Amapá", regiao: "Norte", path: "M304,36 L342,40 L348,88 L306,94 L294,66 Z", labelX: 322, labelY: 66 },
  { uf: "AM", nome: "Amazonas", regiao: "Norte", path: "M42,102 L166,72 L242,92 L236,198 L128,204 L42,174 Z", labelX: 142, labelY: 145 },
  { uf: "PA", nome: "Pará", regiao: "Norte", path: "M242,88 L354,90 L374,174 L320,214 L238,200 Z", labelX: 302, labelY: 148 },
  { uf: "AC", nome: "Acre", regiao: "Norte", path: "M28,184 L106,184 L104,226 L36,218 Z", labelX: 66, labelY: 204 },
  { uf: "RO", nome: "Rondônia", regiao: "Norte", path: "M108,196 L186,204 L182,262 L116,254 Z", labelX: 148, labelY: 230 },
  { uf: "TO", nome: "Tocantins", regiao: "Norte", path: "M328,198 L374,186 L380,282 L330,286 Z", labelX: 354, labelY: 238 },

  { uf: "MA", nome: "Maranhão", regiao: "Nordeste", path: "M366,112 L426,118 L420,198 L374,186 Z", labelX: 396, labelY: 156 },
  { uf: "PI", nome: "Piauí", regiao: "Nordeste", path: "M424,132 L456,136 L444,228 L404,218 Z", labelX: 432, labelY: 184 },
  { uf: "CE", nome: "Ceará", regiao: "Nordeste", path: "M458,128 L502,138 L494,186 L456,180 Z", labelX: 478, labelY: 158 },
  { uf: "RN", nome: "Rio Grande do Norte", regiao: "Nordeste", path: "M504,142 L544,148 L540,174 L500,172 Z", labelX: 522, labelY: 160 },
  { uf: "PB", nome: "Paraíba", regiao: "Nordeste", path: "M500,174 L548,176 L544,196 L496,194 Z", labelX: 522, labelY: 186 },
  { uf: "PE", nome: "Pernambuco", regiao: "Nordeste", path: "M454,194 L548,198 L544,218 L452,216 Z", labelX: 498, labelY: 207 },
  { uf: "AL", nome: "Alagoas", regiao: "Nordeste", path: "M506,220 L542,220 L536,238 L502,236 Z", labelX: 520, labelY: 230 },
  { uf: "SE", nome: "Sergipe", regiao: "Nordeste", path: "M492,238 L530,240 L522,258 L488,254 Z", labelX: 506, labelY: 248 },
  { uf: "BA", nome: "Bahia", regiao: "Nordeste", path: "M390,218 L492,224 L486,326 L388,318 Z", labelX: 440, labelY: 274 },

  { uf: "MT", nome: "Mato Grosso", regiao: "Centro-Oeste", path: "M188,210 L324,208 L326,312 L202,312 Z", labelX: 258, labelY: 262 },
  { uf: "GO", nome: "Goiás", regiao: "Centro-Oeste", path: "M326,282 L386,286 L378,360 L318,354 Z", labelX: 350, labelY: 324 },
  { uf: "DF", nome: "Distrito Federal", regiao: "Centro-Oeste", path: "M358,310 L376,310 L376,326 L358,326 Z", labelX: 367, labelY: 318 },
  { uf: "MS", nome: "Mato Grosso do Sul", regiao: "Centro-Oeste", path: "M222,316 L316,322 L308,408 L224,398 Z", labelX: 268, labelY: 362 },

  { uf: "MG", nome: "Minas Gerais", regiao: "Sudeste", path: "M378,320 L468,324 L452,404 L366,396 Z", labelX: 416, labelY: 364 },
  { uf: "ES", nome: "Espírito Santo", regiao: "Sudeste", path: "M466,346 L496,350 L488,392 L458,388 Z", labelX: 477, labelY: 370 },
  { uf: "RJ", nome: "Rio de Janeiro", regiao: "Sudeste", path: "M426,398 L474,394 L466,422 L420,418 Z", labelX: 448, labelY: 409 },
  { uf: "SP", nome: "São Paulo", regiao: "Sudeste", path: "M308,384 L416,392 L398,444 L302,434 Z", labelX: 356, labelY: 414 },

  { uf: "PR", nome: "Paraná", regiao: "Sul", path: "M272,424 L354,432 L342,474 L264,466 Z", labelX: 308, labelY: 450 },
  { uf: "SC", nome: "Santa Catarina", regiao: "Sul", path: "M276,470 L342,476 L332,508 L268,498 Z", labelX: 304, labelY: 490 },
  { uf: "RS", nome: "Rio Grande do Sul", regiao: "Sul", path: "M232,498 L324,512 L292,576 L214,548 Z", labelX: 268, labelY: 538 },
];

const UF_CODE_SET = new Set(BRAZIL_UF_GEOMETRIES.map((g) => g.uf));

export function extractUfAndMunicipio(orgaoRaw: string): { uf: string; municipio: string } {
  const clean = String(orgaoRaw || "").trim();
  if (!clean) return { uf: "NA", municipio: "Não identificado" };

  // Padrões comuns: "Prefeitura de Salvador/BA", "Prefeitura de Feira de Santana - BA", "UF: SP"
  const slashOrDash = clean.match(/(?:\/|\s-\s|,)\s*([A-Z]{2})\b/i);
  const endUf = clean.match(/\b([A-Z]{2})\s*$/i);
  const rawUf = (slashOrDash?.[1] || endUf?.[1] || "").toUpperCase();
  const uf = UF_CODE_SET.has(rawUf) ? rawUf : "NA";

  let municipio = "Sede / Órgão";
  const prefMatch = clean.match(/prefeitura\s+(?:municipal\s+)?(?:de|da|do)\s+([^/-]+)/i);
  const camMatch = clean.match(/c[âa]mara\s+(?:municipal\s+)?(?:de|da|do)\s+([^/-]+)/i);
  const tailCityMatch = clean.match(/([^-/]+)\s*(?:\/|-)\s*[A-Z]{2}\b/i);
  if (prefMatch?.[1]) {
    municipio = prefMatch[1].trim();
  } else if (camMatch?.[1]) {
    municipio = camMatch[1].trim();
  } else if (tailCityMatch?.[1] && tailCityMatch[1].trim().length <= 45) {
    municipio = tailCityMatch[1].trim();
  } else {
    municipio = clean.slice(0, 36);
  }
  return { uf, municipio };
}

export interface GeoMapFilterOptions {
  period?: "30d" | "90d" | "365d" | "tudo";
  modalidade?: string;
  produtoQuery?: string;
  activeRole?: ActiveRole;
  now?: Date;
}

export function computeBrazilGeoStats(
  tenders: Tender[],
  arpContracts: ArpContract[],
  financialRecords: FinancialRecord[],
  issuedNfes: IssuedNfe[],
  filters: GeoMapFilterOptions = {}
): {
  ufs: GeoBrazilUfMetric[];
  modalidadesDisponiveis: string[];
  totais: {
    oportunidades: number;
    vitorias: number;
    faturado: number;
    margemMediaPerc: number | null;
    ufsAtivas: number;
  };
} {
  const nowMs = (filters.now || new Date()).getTime();
  const maxDays =
    filters.period === "30d"
      ? 30
      : filters.period === "90d"
        ? 90
        : filters.period === "365d"
          ? 365
          : null;
  const prodTerm = String(filters.produtoQuery || "").trim().toLowerCase();
  const modFilter = String(filters.modalidade || "TODAS").trim();
  const hideFinancials = filters.activeRole === "tecnico";

  const modsSet = new Set<string>();
  for (const t of tenders) {
    const mod = (t.criterioJulgamento || t.portal || "Pregão Eletrônico").trim();
    if (mod) modsSet.add(mod);
  }

  const filteredTenders = tenders.filter((t) => {
    if (maxDays !== null) {
      const dt = parseDateSafe(t.dataSessao)?.getTime() ?? NaN;
      if (Number.isFinite(dt)) {
        const diffDays = (nowMs - dt) / 86_400_000;
        if (diffDays > maxDays || diffDays < -maxDays) return false;
      }
    }
    const mod = (t.criterioJulgamento || t.portal || "Pregão Eletrônico").trim();
    if (modFilter !== "TODAS" && mod !== modFilter) return false;
    if (prodTerm) {
      const hay = [
        t.objeto,
        t.categoria || "",
        ...t.itens.map((i) => `${i.descricao} ${i.marcaModelo || ""}`),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(prodTerm)) return false;
    }
    return true;
  });

  // Index financial records & NFes by licitacaoId and orgao for accurate revenue/margin attribution
  const revenueByTender = new Map<string, number>();
  const profitByTender = new Map<string, number>();

  for (const nfe of issuedNfes) {
    if (nfe.status !== "Autorizada" && nfe.status !== "Faturada") continue;
    const tid = nfe.licitacaoId || nfe.destinatarioNome;
    revenueByTender.set(tid, (revenueByTender.get(tid) || 0) + (Number(nfe.valorTotal) || 0));
  }
  for (const rec of financialRecords) {
    const tid = rec.licitacaoId || rec.orgao;
    const venda = Number(rec.valorVenda) || 0;
    const lucro =
      venda -
      (Number(rec.valorCompra) || 0) -
      (Number(rec.freteTotal) || 0) -
      (Number(rec.custoParticipacao) || 0) -
      (Number(rec.impostosValor) || 0);
    if (!revenueByTender.has(tid) && venda > 0) {
      revenueByTender.set(tid, venda);
    }
    profitByTender.set(tid, (profitByTender.get(tid) || 0) + lucro);
  }

  const mapByUf = new Map<
    string,
    {
      uf: string;
      nomeUf: string;
      regiao: GeoBrazilUfMetric["regiao"];
      oportunidades: number;
      vitorias: number;
      perdidas: number;
      faturado: number;
      lucro: number;
      municipios: Map<
        string,
        { municipio: string; oportunidades: number; vitorias: number; faturado: number; lucro: number }
      >;
    }
  >();

  for (const geom of BRAZIL_UF_GEOMETRIES) {
    mapByUf.set(geom.uf, {
      uf: geom.uf,
      nomeUf: geom.nome,
      regiao: geom.regiao,
      oportunidades: 0,
      vitorias: 0,
      perdidas: 0,
      faturado: 0,
      lucro: 0,
      municipios: new Map(),
    });
  }

  const visitedTenders = new Set<string>();
  for (const t of filteredTenders) {
    const { uf, municipio } = extractUfAndMunicipio(t.orgao);
    const bucket = mapByUf.get(uf);
    if (!bucket) continue;

    visitedTenders.add(t.id);
    bucket.oportunidades += 1;
    if (t.resultado === "Vencida") bucket.vitorias += 1;
    if (t.resultado === "Perdida") bucket.perdidas += 1;

    const tenderRev =
      revenueByTender.get(t.id) ??
      revenueByTender.get(t.orgao) ??
      (t.resultado === "Vencida" ? Number(t.valorFinalVencedor || t.valorEstimado) || 0 : 0);
    const tenderProfit = profitByTender.get(t.id) ?? profitByTender.get(t.orgao) ?? 0;

    bucket.faturado += tenderRev;
    bucket.lucro += tenderProfit;

    const mun = bucket.municipios.get(municipio) || {
      municipio,
      oportunidades: 0,
      vitorias: 0,
      faturado: 0,
      lucro: 0,
    };
    mun.oportunidades += 1;
    if (t.resultado === "Vencida") mun.vitorias += 1;
    mun.faturado += tenderRev;
    mun.lucro += tenderProfit;
    bucket.municipios.set(municipio, mun);
  }

  // Also include NF-es or ARPs whose organ wasn't tied to an already counted tender (when no modality/product filter hides them)
  if (modFilter === "TODAS" && !prodTerm) {
    for (const nfe of issuedNfes) {
      if (nfe.status !== "Autorizada" && nfe.status !== "Faturada") continue;
      if (nfe.licitacaoId && visitedTenders.has(nfe.licitacaoId)) continue;
      const uf = UF_CODE_SET.has((nfe.destinatarioUf || "").toUpperCase())
        ? nfe.destinatarioUf.toUpperCase()
        : extractUfAndMunicipio(nfe.destinatarioNome).uf;
      const bucket = mapByUf.get(uf);
      if (!bucket) continue;
      const val = Number(nfe.valorTotal) || 0;
      bucket.faturado += val;
      const city = nfe.destinatarioMunicipio || extractUfAndMunicipio(nfe.destinatarioNome).municipio;
      const mun = bucket.municipios.get(city) || {
        municipio: city,
        oportunidades: 0,
        vitorias: 0,
        faturado: 0,
        lucro: 0,
      };
      mun.faturado += val;
      bucket.municipios.set(city, mun);
    }

    for (const arp of arpContracts) {
      if (arp.licitacaoId && visitedTenders.has(arp.licitacaoId)) continue;
      const { uf, municipio } = extractUfAndMunicipio(arp.orgao);
      const bucket = mapByUf.get(uf);
      if (!bucket) continue;
      bucket.vitorias += 1;
      bucket.oportunidades += 1;
      const val = Number(arp.valorAtualContrato || arp.valorInicialContrato) || 0;
      bucket.faturado += val;
      const mun = bucket.municipios.get(municipio) || {
        municipio,
        oportunidades: 0,
        vitorias: 0,
        faturado: 0,
        lucro: 0,
      };
      mun.vitorias += 1;
      mun.oportunidades += 1;
      mun.faturado += val;
      bucket.municipios.set(municipio, mun);
    }
  }

  let totalOps = 0;
  let totalWins = 0;
  let totalRev = 0;
  let totalProfit = 0;
  let activeUfs = 0;

  const ufs: GeoBrazilUfMetric[] = Array.from(mapByUf.values()).map((b) => {
    totalOps += b.oportunidades;
    totalWins += b.vitorias;
    totalRev += b.faturado;
    totalProfit += b.lucro;
    if (b.oportunidades > 0 || b.faturado > 0) activeUfs += 1;

    const taxaVitoriaPerc = b.oportunidades > 0 ? (b.vitorias / b.oportunidades) * 100 : 0;
    const margemMediaPerc =
      hideFinancials || b.faturado <= 0 ? null : Number(((b.lucro / b.faturado) * 100).toFixed(2));

    const municipios = Array.from(b.municipios.values())
      .map((m) => ({
        municipio: m.municipio,
        oportunidades: m.oportunidades,
        vitorias: m.vitorias,
        faturado: hideFinancials ? 0 : m.faturado,
        margemMediaPerc:
          hideFinancials || m.faturado <= 0 ? null : Number(((m.lucro / m.faturado) * 100).toFixed(2)),
      }))
      .sort((a, b2) => b2.oportunidades - a.oportunidades || b2.faturado - a.faturado);

    return {
      uf: b.uf,
      nomeUf: b.nomeUf,
      regiao: b.regiao,
      oportunidades: b.oportunidades,
      vitorias: b.vitorias,
      perdidas: b.perdidas,
      taxaVitoriaPerc: Number(taxaVitoriaPerc.toFixed(1)),
      faturado: hideFinancials ? 0 : Number(b.faturado.toFixed(2)),
      margemMediaPerc,
      municipios,
    };
  });

  return {
    ufs,
    modalidadesDisponiveis: Array.from(modsSet).sort(),
    totais: {
      oportunidades: totalOps,
      vitorias: totalWins,
      faturado: hideFinancials ? 0 : Number(totalRev.toFixed(2)),
      margemMediaPerc:
        hideFinancials || totalRev <= 0 ? null : Number(((totalProfit / totalRev) * 100).toFixed(2)),
      ufsAtivas: activeUfs,
    },
  };
}

export function exportGeoStatsToCsv(ufs: GeoBrazilUfMetric[], hideFinancials = false): string {
  const header = hideFinancials
    ? ["UF", "Estado", "Região", "Oportunidades", "Vitórias", "Taxa Vitória (%)", "Municípios"]
    : [
        "UF",
        "Estado",
        "Região",
        "Oportunidades",
        "Vitórias",
        "Taxa Vitória (%)",
        "Faturado/Contratado (R$)",
        "Margem Média (%)",
        "Municípios",
      ];

  const rows = ufs
    .filter((u) => u.oportunidades > 0 || u.faturado > 0)
    .sort((a, b) => b.oportunidades - a.oportunidades)
    .map((u) => {
      const topCities = u.municipios.slice(0, 4).map((m) => m.municipio).join(" | ");
      if (hideFinancials) {
        return [u.uf, u.nomeUf, u.regiao, u.oportunidades, u.vitorias, u.taxaVitoriaPerc, topCities];
      }
      return [
        u.uf,
        u.nomeUf,
        u.regiao,
        u.oportunidades,
        u.vitorias,
        u.taxaVitoriaPerc,
        u.faturado.toFixed(2),
        u.margemMediaPerc !== null ? u.margemMediaPerc.toFixed(2) : "n/d",
        topCities,
      ];
    });

  return [header, ...rows]
    .map((cols) => cols.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";"))
    .join("\n");
}
