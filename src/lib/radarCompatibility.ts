import type {
  InventoryItem,
  PortalFee,
  RadarKeyword,
  RadarOpportunity,
  Supplier,
} from "../types";
import { getPortalFeeConfig } from "../data/seed";
import { parseDateSafe, parseLocalDateEndOfDay } from "./dates";

export type CompatibilityLevel = "Alto" | "Médio" | "Baixo";

export interface OpportunityDeadlineInfo {
  isExpired: boolean;
  hoursLeft: number | null;
  label: string;
  urgency: "expired" | "critical" | "soon" | "ok" | "unknown";
}

export interface OpportunityCompatibilityResult {
  level: CompatibilityLevel;
  score: number;
  matchedInventory: string[];
  matchedSuppliers: string[];
  matchedKeywords: string[];
  requirements: string[];
  risks: string[];
  deadline: OpportunityDeadlineInfo;
}

const STOP_WORDS = new Set([
  "para",
  "com",
  "sem",
  "dos",
  "das",
  "nos",
  "nas",
  "pelo",
  "pela",
  "como",
  "tipo",
  "item",
  "itens",
  "aquisicao",
  "contratacao",
  "fornecimento",
  "material",
  "materiais",
  "servico",
  "servicos",
  "empresa",
  "especializada",
  "registro",
  "preco",
  "precos",
  "eventual",
  "futura",
  "sistema",
  "unidade",
  "unidades",
  "geral",
  "outros",
  "municipais",
  "municipal",
  "prefeitura",
  "secretaria",
]);

export function normalizeRadarText(raw?: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTokens(raw?: string): string[] {
  return normalizeRadarText(raw)
    .split(/[\s/-]+/)
    .filter((tok) => tok.length >= 4 && !STOP_WORDS.has(tok));
}

export function deduplicateOpportunities(
  list: RadarOpportunity[]
): RadarOpportunity[] {
  const seen = new Set<string>();
  const out: RadarOpportunity[] = [];
  for (const op of list) {
    if (!op) continue;
    const key = String(op.numeroControlePNCP || op.id || "")
      .trim()
      .toUpperCase();
    if (!key) {
      out.push(op);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(op);
  }
  return out;
}

export function computeOpportunityDeadline(
  dataEncerramento?: string
): OpportunityDeadlineInfo {
  if (!dataEncerramento) {
    return {
      isExpired: false,
      hoursLeft: null,
      label: "Prazo não informado",
      urgency: "unknown",
    };
  }
  const trimmed = String(dataEncerramento).trim();
  const dt = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? parseLocalDateEndOfDay(trimmed)
    : parseDateSafe(trimmed);
  if (!dt) {
    return {
      isExpired: false,
      hoursLeft: null,
      label: "Prazo não informado",
      urgency: "unknown",
    };
  }
  const diffMs = dt.getTime() - Date.now();
  const hoursLeft = Math.round(diffMs / 3600000);
  if (diffMs <= 0) {
    const daysAgo = Math.abs(Math.floor(hoursLeft / 24));
    return {
      isExpired: true,
      hoursLeft,
      label: daysAgo > 0 ? `Encerrado há ${daysAgo}d` : "Prazo encerrado",
      urgency: "expired",
    };
  }
  if (hoursLeft < 48) {
    return {
      isExpired: false,
      hoursLeft,
      label: hoursLeft <= 1 ? "Menos de 1h restante" : `${hoursLeft}h restantes`,
      urgency: "critical",
    };
  }
  const days = Math.floor(hoursLeft / 24);
  const remH = hoursLeft % 24;
  return {
    isExpired: false,
    hoursLeft,
    label: remH > 0 ? `${days}d ${remH}h restantes` : `${days} dia(s) restantes`,
    urgency: days <= 7 ? "soon" : "ok",
  };
}

export const PROCUREMENT_SYNONYMS_GROUPS: string[][] = [
  [
    "material de expediente",
    "papelaria",
    "suprimentos de escritorio",
    "papel a4",
    "caneta",
    "grampeador",
    "pasta arquivo",
    "envelope",
    "caderno",
  ],
  [
    "material de limpeza",
    "higiene e limpeza",
    "saneantes",
    "detergente",
    "desinfetante",
    "agua sanitaria",
    "sabao",
    "alcool 70",
    "papel higienico",
    "papel toalha",
  ],
  [
    "informatica",
    "tecnologia da informacao",
    "hardware",
    "computador",
    "notebook",
    "desktop",
    "impressora",
    "toner",
    "cartucho",
    "ssd",
    "monitor",
    "perifericos",
  ],
  [
    "mobiliario",
    "moveis de escritorio",
    "moveis escolares",
    "cadeira giratoria",
    "mesa escritorio",
    "armario aco",
    "estante",
    "longarina",
  ],
  [
    "alimentacao",
    "generos alimenticios",
    "merenda escolar",
    "cesta basica",
    "coffee break",
    "kit lanche",
    "panificacao",
  ],
  [
    "epi",
    "equipamento de protecao individual",
    "seguranca do trabalho",
    "luva",
    "capacete",
    "bota seguranca",
    "oculos protecao",
    "mascara",
  ],
  [
    "medico hospitalar",
    "material hospitalar",
    "insumos hospitalares",
    "enfermagem",
    "medicamentos",
    "seringa",
    "luva procedimento",
    "curativo",
    "reagente",
  ],
  [
    "manutencao predial",
    "servicos de engenharia",
    "reforma",
    "pintura",
    "eletrica",
    "hidraulica",
    "ar condicionado",
    "climatizacao",
  ],
  [
    "veiculos",
    "pecas automotivas",
    "pneus",
    "lubrificantes",
    "manutencao veicular",
    "frota",
  ],
  [
    "uniformes",
    "vestuario",
    "confeccao",
    "camiseta",
    "jaleco",
    "fardamento",
  ],
];

export function expandSingleTermSynonyms(rawTerm: string): string[] {
  const norm = normalizeRadarText(rawTerm);
  if (!norm) return [];
  const results = new Set<string>([norm]);
  for (const group of PROCUREMENT_SYNONYMS_GROUPS) {
    const matchedGroup = group.some(
      (entry) =>
        entry === norm ||
        (norm.length >= 4 && entry.includes(norm)) ||
        (entry.length >= 4 && norm.includes(entry))
    );
    if (matchedGroup) {
      for (const entry of group) {
        results.add(entry);
      }
    }
  }
  return Array.from(results);
}

export function expandRadarKeywordsWithSynonyms(
  terms: string[]
): Array<{ original: string; expandedTerms: string[] }> {
  return terms
    .map((t) => String(t || "").trim())
    .filter(Boolean)
    .map((original) => {
      const norm = normalizeRadarText(original);
      const expanded = expandSingleTermSynonyms(original).filter((e) => e !== norm);
      return { original, expandedTerms: expanded };
    });
}

export function evaluateOpportunityCompatibility(
  op: RadarOpportunity,
  inventory: InventoryItem[] = [],
  suppliers: Supplier[] = [],
  activeKeywords: RadarKeyword[] = [],
  portalFees: PortalFee[] = [],
  detectedPortal?: string,
  options?: { expandSynonyms?: boolean }
): OpportunityCompatibilityResult {
  const expandSynonyms = Boolean(options?.expandSynonyms);
  const haystack = normalizeRadarText(
    `${op.objeto} ${op.informacaoComplementar || ""} ${op.categoria} ${op.orgao}`
  );
  const deadline = computeOpportunityDeadline(op.dataEncerramento);

  const matchedInventory: string[] = [];
  let hasAvailableLocalStock = false;

  for (const item of inventory) {
    const itemNameNorm = normalizeRadarText(item.nome);
    const skuNorm = normalizeRadarText(item.sku);
    const tokens = extractTokens(item.nome);
    const hitByPhrase = itemNameNorm.length >= 5 && haystack.includes(itemNameNorm);
    const hitBySku = skuNorm.length >= 4 && haystack.includes(skuNorm);
    const tokenHits = tokens.filter((t) => haystack.includes(t));

    if (hitByPhrase || hitBySku || tokenHits.length >= 2 || (tokens.length === 1 && tokenHits.length === 1 && tokens[0].length >= 5)) {
      const reserved = (item.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
      const disponivel = Math.max(0, (Number(item.quantidadeAtual) || 0) - reserved);
      if (disponivel > 0) hasAvailableLocalStock = true;
      matchedInventory.push(`${item.nome} (Disp: ${disponivel} ${item.unidade})`);
    }
  }

  const matchedSuppliers: string[] = [];
  for (const sup of suppliers) {
    for (const prod of sup.produtos || []) {
      const prodNorm = normalizeRadarText(prod.nome);
      const tokens = extractTokens(prod.nome);
      const hitPhrase = prodNorm.length >= 5 && haystack.includes(prodNorm);
      const tokenHits = tokens.filter((t) => haystack.includes(t));
      if (hitPhrase || tokenHits.length >= 2 || (tokens.length === 1 && tokenHits.length === 1 && tokens[0].length >= 5)) {
        const label = `${prod.nome} (${sup.nomeFantasia || sup.razaoSocial})`;
        if (!matchedSuppliers.includes(label)) matchedSuppliers.push(label);
      }
    }
  }

  const matchedKeywords: string[] = [];
  for (const kw of activeKeywords) {
    if (!kw.ativo) continue;
    const needle = normalizeRadarText(kw.termo);
    if (!needle) continue;
    if (haystack.includes(needle)) {
      matchedKeywords.push(kw.termo);
      continue;
    }
    if (expandSynonyms) {
      const synHit = expandSingleTermSynonyms(kw.termo).find(
        (syn) => syn !== needle && haystack.includes(syn)
      );
      if (synHit) {
        matchedKeywords.push(`${kw.termo} (~${synHit})`);
      }
    }
  }

  const categoryMatchesSupplierOrStock =
    op.categoria !== "Geral / Suprimentos" &&
    (inventory.some((i) => normalizeRadarText(i.categoria) === normalizeRadarText(op.categoria)) ||
      suppliers.some((s) => normalizeRadarText(s.categoria) === normalizeRadarText(op.categoria)));

  let score = 0;
  score += Math.min(3, matchedInventory.length) * 35;
  score += Math.min(2, matchedSuppliers.length) * 25;
  score += Math.min(3, matchedKeywords.length) * 20;
  if (categoryMatchesSupplierOrStock) score += 15;

  const level: CompatibilityLevel =
    matchedInventory.length > 0 || score >= 45
      ? "Alto"
      : matchedSuppliers.length > 0 || matchedKeywords.length > 0 || score >= 15
        ? "Médio"
        : "Baixo";

  // Requirements detected strictly from real opportunity metadata/object
  const requirements: string[] = [];
  if (op.srp) requirements.push("Registro de Preços (SRP)");
  if (op.modoDisputa) requirements.push(`Disputa: ${op.modoDisputa}`);
  if (/(me\/epp|microempresa|exclusiv)/.test(haystack)) {
    requirements.push("Benefício / Exclusividade ME/EPP");
  }
  if (/(amostra|laudo|catalogo)/.test(haystack)) {
    requirements.push("Possível exigência de amostra / catálogo");
  }
  if (/(atestado|capacidade tecnica|qualificacao tecnica)/.test(haystack)) {
    requirements.push("Atestado de Capacidade Técnica");
  }
  if (/(garantia|assistencia tecnica)/.test(haystack)) {
    requirements.push("Garantia contratual / assistência");
  }
  if (requirements.length === 0) {
    requirements.push(op.modalidade || "Edital padrão Lei 14.133/2021");
  }

  // Real operational risks
  const risks: string[] = [];
  if (deadline.isExpired) {
    risks.push("Prazo de propostas encerrado no PNCP");
  } else if (deadline.urgency === "critical") {
    risks.push(`Janela curta (${deadline.label}) para cotação e lance`);
  }
  if ((Number(op.valorEstimado) || 0) <= 0) {
    risks.push("Valor estimado sigiloso ou não informado na API");
  }
  if (/(amostra|laudo)/.test(haystack)) {
    risks.push("Risco operacional: edital menciona amostra ou laudo");
  }
  const portalName = detectedPortal || op.portal;
  const feeInfo = getPortalFeeConfig(portalName, portalFees);
  if (feeInfo.tipo !== "isento") {
    risks.push(`Custo do portal (${portalName}): ${feeInfo.label}`);
  }
  if (matchedInventory.length > 0 && !hasAvailableLocalStock) {
    risks.push("Item no catálogo, porém sem saldo livre imediato no estoque");
  }

  return {
    level,
    score,
    matchedInventory: matchedInventory.slice(0, 4),
    matchedSuppliers: matchedSuppliers.slice(0, 4),
    matchedKeywords,
    requirements: requirements.slice(0, 4),
    risks: risks.slice(0, 4),
    deadline,
  };
}

export function matchesCnaeFilter(
  op: RadarOpportunity,
  cnaeInput?: string,
  companyCnaes: string[] = []
): { matched: boolean; matchedTerms: string[] } {
  const rawTerms = [
    ...(cnaeInput ? [cnaeInput] : []),
    ...companyCnaes,
  ]
    .map((s) => String(s || "").trim())
    .filter(Boolean);

  if (rawTerms.length === 0) return { matched: false, matchedTerms: [] };

  const haystack = normalizeRadarText(
    `${op.objeto} ${op.informacaoComplementar || ""} ${op.categoria}`
  );
  const matchedTerms: string[] = [];

  for (const term of rawTerms) {
    const norm = normalizeRadarText(term);
    if (!norm) continue;
    const digits = norm.replace(/\D/g, "");
    const words = norm
      .split(/[\s/-]+/)
      .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
    const hasWordHit = words.some((w) => haystack.includes(w));
    const hasCodeHit = digits.length >= 4 && haystack.includes(digits);
    if (hasWordHit || hasCodeHit || haystack.includes(norm)) {
      if (!matchedTerms.includes(term)) matchedTerms.push(term);
    }
  }

  return { matched: matchedTerms.length > 0, matchedTerms };
}

