import { calculateItemPricing } from "../lib/pricingEngine";
import type {
  ActiveRole,
  ArpContract,
  AuditLog,
  BankAccountPJ,
  BankWebhookConfig,
  CompanyProfile,
  ComplianceDoc,
  FinanceiroLancamento,
  FinancialRecord,
  HomologatedAta,
  InventoryItem,
  PortalFee,
  PortalFeeConfig,
  PricingCalculation,
  RadarOpportunity,
  RbacUser,
  Supplier,
  TabId,
  Tender,
  TenderItem,
  TenderRequirement,
  WarrantyUnit,
} from "../types";
import {
  addLocalDays,
  diffLocalDays,
  formatLocalDateBR,
  formatLocalDateTimeBR,
  formatShortDateBR,
  parseDateSafe,
  parseLocalDate,
  parseLocalDateEndOfDay,
  todayLocalISO,
  toLocalISO,
} from "../lib/dates";

export const DEFAULT_BRAND_LOGO =
  "/assets/aistudio/Logo_corporativo_NEXLIC_em_azul_tecnol_gico_05a10c02.png";

export const TAB_TITLES: Record<TabId, { title: string; group: string }> = {
  dashboard: { title: "Dashboard Executivo", group: "1. Visão Geral" },
  "esteira-integrada": { title: "Esteira 360° da Licitação", group: "1. Visão Geral" },
  agenda: { title: "Agenda Unificada", group: "1. Visão Geral" },
  radar: { title: "Radar de Oportunidades", group: "2. Licitações" },
  "analise-cnpj": { title: "Análise de CNPJ", group: "2. Licitações" },
  analisador: { title: "Analisador de Editais", group: "2. Licitações" },
  "analisador-oferta": { title: "Analisador de Ofertas", group: "2. Licitações" },
  "gestao-risco": { title: "Gestão de Riscos (4 Pilares)", group: "2. Licitações" },
  "propostas-margem": { title: "Propostas & Simulador de Margem", group: "2. Licitações" },
  "sala-lances": { title: "Sala de Disputa", group: "2. Licitações" },
  fornecedores: { title: "Fornecedores", group: "3. Operações" },
  "compras-nfs": { title: "Compras & NFs de Entrada", group: "3. Operações" },
  estoque: { title: "Estoque & Reservas", group: "3. Operações" },
  documentos: { title: "Documentos & Habilitação", group: "3. Operações" },
  atas: { title: "Atas e Contratos", group: "3. Operações" },
  "painel-financeiro": { title: "Painel Financeiro & DRE", group: "4. Financeiro" },
  "faturamento-nfe": { title: "Faturamento e NF-e", group: "4. Financeiro" },
  "bi-executivo": { title: "BI Executivo & Performance", group: "4. Financeiro" },
  "compliance-lgpd": { title: "Compliance, Sanções & LGPD", group: "5. Administração" },
  "consolidado-grupo": { title: "Consolidado Multiempresa", group: "5. Administração" },
  "perfil-usuarios": { title: "Empresa & Usuários", group: "5. Administração" },
  auditoria: { title: "Auditoria & Governança", group: "5. Administração" },
  "tarefas-notificacoes": { title: "Central de Tarefas & Alertas", group: "3. Operações" },
  "crm-orgaos": { title: "CRM de Órgãos Públicos", group: "2. Licitações" },
  "recursos-impugnacoes": { title: "Recursos & Impugnações", group: "2. Licitações" },
  "inteligencia-competitiva": { title: "Inteligência Competitiva", group: "2. Licitações" },
  "catalogo-produtos": { title: "Catálogo de Produtos & Serviços", group: "3. Operações" },
  "logistica-entregas": { title: "Logística & Entregas", group: "3. Operações" },
  "garantias-pos-venda": { title: "Garantias & Pós-Venda", group: "3. Operações" },
  "documentos-internos": { title: "Documentos & Aprovações Internas", group: "3. Operações" },
  "desempenho-equipe": { title: "Desempenho da Equipe", group: "5. Administração" },
  "metas-estrategicas": { title: "Metas & Inteligência Estratégica", group: "Inteligência" },
  "robo-automacoes": { title: "Robô & Automações NEXLIC", group: "Inteligência" },
  inteligencia: { title: "NEXLIC Inteligência", group: "Inteligência" },
  "verificacao-sistema": { title: "Verificação do Sistema", group: "5. Administração" },
  atualizacoes: { title: "Atualizações do Sistema", group: "1. Visão Geral" },
  ajuda: { title: "Central de Ajuda & Onboarding", group: "1. Visão Geral" },
};

export interface PortalTheme {
  badgeClass: string;
  topBorderClass: string;
  buttonClass: string;
}

export const PORTAL_THEME_MAP: Record<string, PortalTheme> = {
  "Compras.gov.br": {
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    topBorderClass: "border-t-4 border-t-blue-500",
    buttonClass: "bg-blue-50 text-blue-700 border border-blue-200",
  },
  "Licitações-e (BB)": {
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    topBorderClass: "border-t-4 border-t-amber-500",
    buttonClass: "bg-amber-50 text-amber-800 border border-amber-200",
  },
  "BLL Compras": {
    badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
    topBorderClass: "border-t-4 border-t-orange-500",
    buttonClass: "bg-orange-50 text-orange-700 border border-orange-200",
  },
  "Portal de Compras Públicas": {
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    topBorderClass: "border-t-4 border-t-emerald-500",
    buttonClass: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  },
  PNCP: {
    badgeClass: "bg-slate-900 text-white border-slate-800",
    topBorderClass: "border-t-4 border-t-slate-900",
    buttonClass: "bg-slate-900 text-white border border-slate-800",
  },
  Licitanet: {
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    topBorderClass: "border-t-4 border-t-indigo-500",
    buttonClass: "bg-indigo-50 text-indigo-700 border border-indigo-200",
  },
  BNC: {
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    topBorderClass: "border-t-4 border-t-rose-500",
    buttonClass: "bg-rose-50 text-rose-700 border border-rose-200",
  },
  "ComprasNet BA": {
    badgeClass: "bg-cyan-50 text-cyan-700 border-cyan-200",
    topBorderClass: "border-t-4 border-t-cyan-500",
    buttonClass: "bg-cyan-50 text-cyan-700 border border-cyan-200",
  },
};

export function getPortalTheme(portalName?: string): PortalTheme {
  const raw = (portalName || "").trim();
  if (PORTAL_THEME_MAP[raw]) return PORTAL_THEME_MAP[raw];
  const upper = raw.toUpperCase();
  if (upper.includes("LICITANET")) return PORTAL_THEME_MAP["Licitanet"];
  if (upper.includes("BLL") || upper.includes("BOLSA DE LICITA")) return PORTAL_THEME_MAP["BLL Compras"];
  if (upper.includes("BNC") || upper.includes("BOLSA NACIONAL")) return PORTAL_THEME_MAP["BNC"];
  if (upper.includes("PORTAL DE COMPRAS") || upper.includes("PORTALDECOMPRAS")) {
    return PORTAL_THEME_MAP["Portal de Compras Públicas"];
  }
  if (upper.includes("LICITACOES-E") || upper.includes("LICITAÇÕES-E") || upper.includes("BANCO DO BRASIL")) {
    return PORTAL_THEME_MAP["Licitações-e (BB)"];
  }
  if (upper.includes("COMPRASNET BA") || upper.includes("COMPRASNET.BA")) {
    return PORTAL_THEME_MAP["ComprasNet BA"];
  }
  if (upper.includes("COMPRAS.GOV") || upper.includes("COMPRASNET")) {
    return PORTAL_THEME_MAP["Compras.gov.br"];
  }
  return PORTAL_THEME_MAP["PNCP"];
}

export function detectarPortalProposta(item: {
  sistemaOrigemNome?: string;
  usuarioNome?: string;
  objetoCompra?: string;
  objeto?: string;
  informacaoComplementar?: string;
  linkSistemaOrigem?: string;
  uf?: string;
  ufSigla?: string;
  portal?: string;
}): string {
  const combined = `${item.sistemaOrigemNome || ""} ${item.usuarioNome || ""} ${
    item.objetoCompra || item.objeto || ""
  } ${item.informacaoComplementar || ""} ${item.linkSistemaOrigem || ""}`
    .toUpperCase()
    .trim();

  const ufUpper = String(item.uf || item.ufSigla || "")
    .toUpperCase()
    .trim();

  if (combined.includes("LICITANET")) return "Licitanet";
  if (combined.includes("BLL") || combined.includes("BOLSA DE LICITA")) return "BLL Compras";
  if (combined.includes("BNC") || combined.includes("BOLSA NACIONAL")) return "BNC";
  if (
    combined.includes("PORTAL DE COMPRAS PUBLICAS") ||
    combined.includes("PORTAL DE COMPRAS PÚBLICAS") ||
    combined.includes("PORTALDECOMPRASPUBLICAS")
  ) {
    return "Portal de Compras Públicas";
  }
  if (
    combined.includes("LICITACOES-E") ||
    combined.includes("LICITAÇÕES-E") ||
    combined.includes("BANCO DO BRASIL")
  ) {
    return "Licitações-e (BB)";
  }
  if (
    combined.includes("COMPRASNET BA") ||
    combined.includes("COMPRASNET.BA") ||
    (ufUpper === "BA" && combined.includes("COMPRASNET"))
  ) {
    return "ComprasNet BA";
  }
  if (combined.includes("COMPRAS.GOV") || combined.includes("COMPRASNET")) {
    return "Compras.gov.br";
  }
  return "PNCP";
}

export function playSoftAlertBeep(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(784, 0, 0.16);
    playTone(1046.5, 0.18, 0.24);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore audio context autoplay errors silently
  }
}

export const PORTAL_LINKS = [
  { name: "Compras.gov.br", url: "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras", color: PORTAL_THEME_MAP["Compras.gov.br"].buttonClass },
  { name: "Licitações-e (BB)", url: "https://licitacoes-e2.bb.com.br/", color: PORTAL_THEME_MAP["Licitações-e (BB)"].buttonClass },
  { name: "BLL Compras", url: "https://bllcompras.com/", color: PORTAL_THEME_MAP["BLL Compras"].buttonClass },
  { name: "Portal de Compras Públicas", url: "https://www.portaldecompraspublicas.com.br/", color: PORTAL_THEME_MAP["Portal de Compras Públicas"].buttonClass },
  { name: "PNCP", url: "https://pncp.gov.br/app/editais", color: PORTAL_THEME_MAP["PNCP"].buttonClass },
  { name: "Licitanet", url: "https://licitanet.com.br", color: PORTAL_THEME_MAP["Licitanet"].buttonClass },
  { name: "BNC", url: "https://bnc.org.br", color: PORTAL_THEME_MAP["BNC"].buttonClass },
  { name: "ComprasNet BA", url: "https://www.comprasnet.ba.gov.br", color: PORTAL_THEME_MAP["ComprasNet BA"].buttonClass },
];

export const PORTAL_QUICK_SHORTCUTS = [
  {
    name: "Compras.gov.br (Fornecedor)",
    matchKey: "compras.gov",
    url: "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras",
    badge: "Gov.br",
  },
  {
    name: "Licitações-e (BB)",
    matchKey: "licitações-e",
    url: "https://licitacoes-e2.bb.com.br/",
    badge: "Banco do Brasil",
  },
  {
    name: "BLL Compras",
    matchKey: "bll",
    url: "https://bllcompras.com/",
    badge: "BLL",
  },
  {
    name: "Portal de Compras Públicas",
    matchKey: "compras públicas",
    url: "https://www.portaldecompraspublicas.com.br/",
    badge: "PCP",
  },
  {
    name: "PNCP",
    matchKey: "pncp",
    url: "https://pncp.gov.br/app/editais",
    badge: "Editais",
  },
] as const;

export function sanitizeHttpUrl(raw?: string): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function resolvePortalUrl(portalName?: string, customLink?: string): string {
  const safeCustom = sanitizeHttpUrl(customLink);
  if (safeCustom) return safeCustom;
  const target = (portalName || "").toLowerCase();
  const matched =
    PORTAL_LINKS.find((p) => {
      const pLow = p.name.toLowerCase();
      return target.includes(pLow.split(" ")[0]) || pLow.includes(target.split(" ")[0] || "");
    }) || PORTAL_LINKS[0];
  return matched.url;
}

export const INITIAL_PORTAL_FEES: PortalFee[] = [
  { id: "pf-1", portal: "Compras.gov.br", tipo: "isento", valor: 0, observacao: "Portal Federal gratuito (SICAF)" },
  { id: "pf-2", portal: "ComprasNet BA", tipo: "isento", valor: 0, observacao: "Portal Estadual da Bahia gratuito" },
  { id: "pf-3", portal: "Licitações-e (BB)", tipo: "isento", valor: 0, observacao: "Isento para fornecedor cadastrado" },
  { id: "pf-4", portal: "BLL Compras", tipo: "percentual", valor: 1.5, observacao: "Taxa variável sobre lote adjudicado (até teto)" },
  { id: "pf-5", portal: "Portal de Compras Públicas", tipo: "percentual", valor: 1.2, observacao: "Taxa operacional / plano de adesão" },
  { id: "pf-6", portal: "Licitanet", tipo: "fixo", valor: 45.0, observacao: "Rateio médio de plano por disputa" },
  { id: "pf-7", portal: "BNC", tipo: "percentual", valor: 1.5, observacao: "Taxa de utilização sobre valor vencido" },
];

export const INITIAL_COMPANY: CompanyProfile = {
  razaoSocial: "NEXLIC Suprimentos Corporativos Ltda",
  nomeFantasia: "NEXLIC • Gestão de Licitações",
  cnpj: "",
  ie: "",
  im: "",
  endereco: "",
  telefone: "",
  whatsapp: "",
  email: "contato@nexlic.com.br",
  regimeTributario: "Simples Nacional (Anexo I - Comércio)",
  enquadramento: "EPP - Empresa de Pequeno Porte (LC 123/2006)",
  banco: "",
  agencia: "",
  conta: "",
  pix: "",
  representante: "Marcleidson Cruz",
  cpfRepresentante: "",
  cargoRepresentante: "Sócio-Administrador",
  logoUrl: "",
  custoFixoPerc: 2.5,
  sociosRepresentantes: [
    {
      id: "rep-1",
      nome: "Marcleidson Cruz",
      cpf: "",
      rg: "",
      cargo: "Sócio-Administrador",
      principal: true,
    },
    {
      id: "rep-2",
      nome: "Geovane",
      cpf: "",
      rg: "",
      cargo: "Sócio-Administrador",
      principal: false,
    },
  ],
};

export const INITIAL_USERS: RbacUser[] = [
  { id: "u1", nome: "Administrador NEXLIC", email: "admin@nexlic.com.br", whatsapp: "", cargo: "Administrador Geral", role: "admin", isDefaultApprover: true, ativo: true },
];

export const INITIAL_COMPLIANCE_DOCS: ComplianceDoc[] = [];

export const INITIAL_SUPPLIERS: Supplier[] = [];

export const CATALOG_CATEGORIES = [
  "Material de Escritório",
  "Material de Limpeza",
  "Eletrônicos / Informática",
  "Outros",
] as const;

export const CATALOG_UNITS = ["UN", "CX", "PCT", "RL", "FD", "KG", "GL", "KIT"] as const;

export const INITIAL_INVENTORY: InventoryItem[] = [];

export const INITIAL_RADAR_OPPORTUNITIES: RadarOpportunity[] = [];

export const INITIAL_TENDERS: Tender[] = [];

export const INITIAL_FINANCIAL_RECORDS: FinancialRecord[] = [];

export const INITIAL_FINANCEIRO_LANCAMENTOS: FinanceiroLancamento[] = [];

export const INITIAL_BANK_ACCOUNTS: BankAccountPJ[] = [];

export const INITIAL_BANK_WEBHOOK_CONFIG: BankWebhookConfig = {
  banco: "Banco Inter PJ",
  ambiente: "sandbox",
  clientId: "",
  webhookUrl: "",
  eventos: {
    pixRecebido: true,
    boletoLiquidado: true,
    extratoAutomatico: false,
  },
  ativo: false,
  toleranciaValor: 0.05,
};

export const INITIAL_ARP_CONTRACTS: ArpContract[] = [];

export const INITIAL_HOMOLOGATED_ATAS: HomologatedAta[] = [];

export const INITIAL_AUDIT_LOGS: AuditLog[] = [];

export const SAMPLE_EDITAL_TEXT = `AVISO DE CONTRATAÇÃO DIRETA - DISPENSA ELETRÔNICA Nº 089/2026
ÓRGÃO: Universidade Estadual de Feira de Santana (UEFS)
PORTAL: Compras.gov.br (UASG 926115)
DATA DA SESSÃO PÚBLICA: 08/12/2026 às 09:00h (Horário de Brasília)
CRITÉRIO DE JULGAMENTO: Menor Preço por Item

1. DO OBJETO
Aquisição de materiais de limpeza e copa para atendimento aos pavilhões de aula da UEFS, conforme condições e exigências estabelecidas neste Termo de Referência.

2. DA HABILITAÇÃO E ENTREGA
2.1. Regularidade fiscal perante Fazenda Federal, Estadual, Municipal, FGTS e CNDT.
2.2. Prazo de entrega: até 07 (sete) dias úteis após recebimento da Nota de Empenho, no Almoxarifado Central da UEFS, Av. Transnordestina, s/n, Feira de Santana/BA.
2.3. Todos os produtos saneantes devem possuir registro ou notificação ativa na ANVISA e validade mínima de 12 meses na data da entrega.

3. ESPECIFICAÇÃO DOS ITENS (TERMO DE REFERÊNCIA)
Item 01: Papel toalha interfolhado branco, 2 dobras, 100% celulose virgem, pacote com 1.000 folhas (20x21cm). Quantidade: 120 pacotes. Valor Unitário Estimado: R$ 18,90.
Item 02: Sabonete líquido cremoso erva-doce, galão de 5 litros, pH neutro, com registro ANVISA. Quantidade: 30 galões. Valor Unitário Estimado: R$ 28,50.
Item 03: Saco para lixo reforçado 100 litros, cor preta, espessura mínima 0,08 micras, pacote com 100 unidades. Quantidade: 40 pacotes. Valor Unitário Estimado: R$ 42,00.`;

export function formatCurrency(value: number): string {
  const num = Number(value) || 0;
  return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatDate(dateStr?: string): string {
  if (!dateStr) return "Não informado";
  const trimmed = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return formatLocalDateBR(trimmed, trimmed);
  }
  const formatted = formatLocalDateTimeBR(trimmed, "");
  return formatted || trimmed;
}

export function formatShortDate(dateStr?: string): string {
  if (!dateStr) return "-";
  const trimmed = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return formatLocalDateBR(trimmed, trimmed);
  }
  const parsed = parseDateSafe(trimmed);
  if (!parsed) return trimmed;
  return formatLocalDateBR(parsed, trimmed);
}

export function getDeadlineBadge(dateStr?: string) {
  if (!dateStr) return null;
  const trimmed = String(dateStr).trim();
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? parseLocalDateEndOfDay(trimmed)
    : parseDateSafe(trimmed);
  if (!targetDate) return null;
  const diffHours = (targetDate.getTime() - Date.now()) / (1000 * 60 * 60);

  if (diffHours < 0) {
    return { label: "Encerrado", color: "bg-slate-200 text-slate-700", urgent: false };
  }
  if (diffHours <= 24) {
    return {
      label: `Encerra hoje (${Math.max(1, Math.round(diffHours))}h)`,
      color: "bg-rose-100 text-rose-800 border border-rose-300",
      urgent: true,
    };
  }
  if (diffHours <= 48) {
    return {
      label: `Urgente (${Math.round(diffHours)}h)`,
      color: "bg-amber-100 text-amber-900 border border-amber-300",
      urgent: true,
    };
  }
  const days = Math.ceil(diffHours / 24);
  return {
    label: `Em ${days} dias`,
    color: "bg-sky-50 text-sky-800 border border-sky-200",
    urgent: false,
  };
}

export function slugifyML(text: string): string {
  return (text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

export function slugifyGoogle(text: string): string {
  return encodeURIComponent((text || "").trim()).replace(/%20/g, "+");
}

export function valorPorExtenso(valor: number): string {
  const num = Number(valor) || 0;
  if (num === 0) return "zero reais";

  const unidades = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove"];
  const dezADezenove = [
    "dez", "onze", "doze", "treze", "quatorze",
    "quinze", "dezesseis", "dezessete", "dezoito", "dezenove",
  ];
  const dezenas = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
  const centenas = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

  function converterGrupo(n: number): string {
    if (n === 0) return "";
    if (n === 100) return "cem";
    const partes: string[] = [];
    const c = Math.floor(n / 100);
    const d = Math.floor((n % 100) / 10);
    const u = n % 10;

    if (c > 0) partes.push(centenas[c]);
    if (d === 1) {
      partes.push(dezADezenove[u]);
    } else {
      if (d > 1) partes.push(dezenas[d]);
      if (u > 0) partes.push(unidades[u]);
    }
    return partes.join(" e ");
  }

  const inteiro = Math.floor(num);
  const centavos = Math.round((num - inteiro) * 100);
  const resultado: string[] = [];

  if (inteiro > 0) {
    const milhares = Math.floor(inteiro / 1000);
    const resto = inteiro % 1000;
    const partesInteiro: string[] = [];

    if (milhares > 0) {
      partesInteiro.push(milhares === 1 ? "mil" : `${converterGrupo(milhares)} mil`);
    }
    if (resto > 0) {
      partesInteiro.push(converterGrupo(resto));
    }
    const textoInteiro = partesInteiro.join(resto < 100 && milhares > 0 ? " e " : " ");
    resultado.push(`${textoInteiro} ${inteiro === 1 ? "real" : "reais"}`);
  }

  if (centavos > 0) {
    resultado.push(`${converterGrupo(centavos)} ${centavos === 1 ? "centavo" : "centavos"}`);
  }

  return resultado.join(" e ");
}

export function getPortalFeeConfig(portalName: string | undefined, portalFees: PortalFee[]): PortalFeeConfig {
  if (!portalName) return { tipo: "isento", valor: 0, label: "Isento" };
  const found = portalFees.find((p) =>
    portalName.toLowerCase().includes(p.portal.toLowerCase().split(" ")[0])
  );
  if (!found || found.tipo === "isento" || Number(found.valor) === 0) {
    return { tipo: "isento", valor: 0, label: "Plataforma sem taxa de adesão/participação" };
  }
  if (found.tipo === "percentual") {
    return {
      tipo: "percentual",
      valor: Number(found.valor),
      label: `Taxa operacional de ${found.valor}% sobre o valor vencido`,
    };
  }
  return {
    tipo: "fixo",
    valor: Number(found.valor),
    label: `Custo fixo estimado de ${formatCurrency(found.valor)} por disputa`,
  };
}

export function calcularPrecificacaoItem(
  item: TenderItem,
  defaultImposto: number,
  defaultMargem: number,
  role: ActiveRole,
  portalFeeConfig: PortalFeeConfig,
  totalItemsCount = 1,
  options?: { alertaMargemMinimaPerc?: number; alertaDesvioMaximoRefPerc?: number }
): PricingCalculation {
  return calculateItemPricing(
    item,
    defaultImposto,
    defaultMargem,
    role,
    portalFeeConfig,
    totalItemsCount,
    options
  );
}

export const ROLE_LABELS: Record<ActiveRole, { title: string; color: string }> = {
  admin: { title: "Administrador (Acesso Total)", color: "bg-indigo-600 text-white" },
  tecnico: { title: "Gestor Técnico / Operacional", color: "bg-sky-600 text-white" },
  financeiro: { title: "Gestor Financeiro", color: "bg-emerald-600 text-white" },
};

export function parsePncpControlNumber(
  numeroControle?: string,
  fallbackCnpj?: string,
  fallbackAno?: number,
  fallbackSeq?: number
): { cnpj: string; ano: number; sequencial: number } {
  const raw = String(numeroControle || "").trim();
  const match = raw.match(/^(\d{14})-\d+-0*(\d+)\/(\d{4})$/);
  if (match) {
    return {
      cnpj: match[1],
      sequencial: Math.max(1, Number(match[2]) || 1),
      ano: Number(match[3]) || new Date().getFullYear(),
    };
  }
  const cleanCnpj = String(fallbackCnpj || "").replace(/\D/g, "");
  return {
    cnpj: cleanCnpj,
    ano: Number(fallbackAno) || new Date().getFullYear(),
    sequencial: Math.max(1, Number(fallbackSeq) || 1),
  };
}

export function buildExactPncpUrl(
  numeroControle?: string,
  fallbackCnpj?: string,
  fallbackAno?: number,
  fallbackSeq?: number
): string {
  const parsed = parsePncpControlNumber(numeroControle, fallbackCnpj, fallbackAno, fallbackSeq);
  if (parsed.cnpj.length === 14 && parsed.ano > 2000 && parsed.sequencial >= 1) {
    return `https://pncp.gov.br/app/editais/${parsed.cnpj}/${parsed.ano}/${parsed.sequencial}`;
  }
  return "https://pncp.gov.br/app/editais";
}

export function computeWarrantyEndDate(
  dataInicio: string,
  prazoValor: number,
  prazoUnidade: WarrantyUnit
): string {
  const baseYmd = dataInicio ? toLocalISO(dataInicio) : todayLocalISO();
  const base = baseYmd ? parseLocalDate(baseYmd) : null;
  if (!base) {
    return todayLocalISO();
  }
  const val = Math.max(1, Math.round(Number(prazoValor) || 1));
  if (prazoUnidade === "Dias") {
    return addLocalDays(baseYmd, val);
  }
  const parts = baseYmd.split("-").map(Number);
  const probe = new Date(Date.UTC(parts[0], parts[1] - 1 + val, parts[2], 12, 0, 0, 0));
  return toLocalISO(probe);
}

export function getWarrantyStatus(dataFim: string): {
  status: "Garantia Ativa" | "Vence em breve" | "Garantia Encerrada";
  daysRemaining: number;
  badgeClass: string;
} {
  const endYmd = toLocalISO(String(dataFim || ""));
  const diffDays = endYmd ? diffLocalDays(endYmd, todayLocalISO()) : null;
  if (diffDays === null) {
    return {
      status: "Garantia Ativa",
      daysRemaining: 0,
      badgeClass: "bg-slate-100 text-slate-700 border border-slate-200",
    };
  }
  if (diffDays < 0) {
    return {
      status: "Garantia Encerrada",
      daysRemaining: diffDays,
      badgeClass: "bg-rose-50 text-rose-700 border border-rose-200",
    };
  }
  if (diffDays <= 30) {
    return {
      status: "Vence em breve",
      daysRemaining: diffDays,
      badgeClass: "bg-amber-50 text-amber-800 border border-amber-200",
    };
  }
  return {
    status: "Garantia Ativa",
    daysRemaining: diffDays,
    badgeClass: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  };
}

export function computeEmpenhoDeadlineInfo(
  dataRecebimento?: string,
  prazoEntregaDias?: number,
  statusExecucao?: string
): {
  hasSchedule: boolean;
  deadlineDateStr: string;
  daysRemaining: number | null;
  isUrgent: boolean;
  isOverdue: boolean;
  isCompleted: boolean;
} {
  const doneStatuses = [
    "entregue & atestado",
    "entregue / aguardando atesto",
    "faturado",
    "pago",
  ];
  const isCompleted = doneStatuses.includes(String(statusExecucao || "").trim().toLowerCase());
  const cleanDate = String(dataRecebimento || "").trim();
  const prazo = Number(prazoEntregaDias) || 0;
  if (!cleanDate || prazo <= 0) {
    return {
      hasSchedule: false,
      deadlineDateStr: "-",
      daysRemaining: null,
      isUrgent: false,
      isOverdue: false,
      isCompleted,
    };
  }
  const baseYmd = toLocalISO(cleanDate);
  if (!baseYmd || !parseLocalDate(baseYmd)) {
    return {
      hasSchedule: false,
      deadlineDateStr: "-",
      daysRemaining: null,
      isUrgent: false,
      isOverdue: false,
      isCompleted,
    };
  }
  const deadlineDateStr = addLocalDays(baseYmd, prazo);
  const diffDays = diffLocalDays(deadlineDateStr, todayLocalISO()) ?? 0;
  return {
    hasSchedule: true,
    deadlineDateStr,
    daysRemaining: diffDays,
    isUrgent: !isCompleted && diffDays <= 5,
    isOverdue: !isCompleted && diffDays < 0,
    isCompleted,
  };
}

export function buildWhatsAppQuoteUrl(
  whatsapp: string | undefined,
  itemDesc: string,
  qtd: number,
  unidade: string,
  deliveryCity?: string
): string {
  const cleanDigits = String(whatsapp || "").replace(/\D/g, "");
  const phoneWithDdi =
    cleanDigits.length >= 10
      ? cleanDigits.startsWith("55")
        ? cleanDigits
        : `55${cleanDigits}`
      : "";
  const cityInfo = deliveryCity?.trim() ? ` Entrega prevista para: ${deliveryCity.trim()}.` : "";
  const msg = `Olá! Gostaria de cotação para o item: ${itemDesc} - Qtd: ${qtd} ${unidade}.${cityInfo} Favor informar valor unitário, prazo de entrega e custo de frete.`;
  const encoded = encodeURIComponent(msg);
  return phoneWithDdi ? `https://wa.me/${phoneWithDdi}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function getUserInitials(name?: string): string {
  const clean = String(name || "").trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

const USER_BADGE_TONES = [
  {
    badge: "bg-blue-50 text-blue-800 border-blue-200",
    avatar: "bg-blue-600 text-white",
  },
  {
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    avatar: "bg-emerald-600 text-white",
  },
  {
    badge: "bg-indigo-50 text-indigo-800 border-indigo-200",
    avatar: "bg-indigo-600 text-white",
  },
  {
    badge: "bg-amber-50 text-amber-900 border-amber-200",
    avatar: "bg-amber-600 text-white",
  },
  {
    badge: "bg-teal-50 text-teal-800 border-teal-200",
    avatar: "bg-teal-600 text-white",
  },
  {
    badge: "bg-slate-100 text-slate-800 border-slate-300",
    avatar: "bg-slate-700 text-white",
  },
] as const;

export function getUserBadgeTone(identifier?: string): { badge: string; avatar: string } {
  const seed = String(identifier || "").trim();
  if (!seed) {
    return {
      badge: "bg-slate-100 text-slate-600 border-slate-200",
      avatar: "bg-slate-400 text-white",
    };
  }
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return USER_BADGE_TONES[hash % USER_BADGE_TONES.length];
}

export const MANDATORY_COMPLIANCE_DOCS: ComplianceDoc[] = [
  {
    id: "fixed-doc-municipal",
    nome: "Certidão Negativa Municipal / Mobiliária",
    categoria: "Certidões Negativas",
    orgaoEmissor: "Prefeitura Municipal (SEFAZ Municipal)",
    emissao: "",
    validade: "",
    obrigatorioFixo: true,
  },
  {
    id: "fixed-doc-estadual-ba",
    nome: "Certidão Negativa Estadual (SEFAZ-BA)",
    categoria: "Certidões Negativas",
    orgaoEmissor: "SEFAZ-BA",
    emissao: "",
    validade: "",
    obrigatorioFixo: true,
  },
  {
    id: "fixed-doc-fgts",
    nome: "CRF - Certificado de Regularidade do FGTS",
    categoria: "Certidões Negativas",
    orgaoEmissor: "Caixa Econômica Federal",
    emissao: "",
    validade: "",
    obrigatorioFixo: true,
  },
  {
    id: "fixed-doc-cndt",
    nome: "CNDT - Certidão Negativa de Débitos Trabalhistas",
    categoria: "Certidões Negativas",
    orgaoEmissor: "Tribunal Superior do Trabalho (TST)",
    emissao: "",
    validade: "",
    obrigatorioFixo: true,
  },
  {
    id: "fixed-doc-federal",
    nome: "Certidão Negativa de Débitos Federais (Receita / PGFN)",
    categoria: "Certidões Negativas",
    orgaoEmissor: "Receita Federal / PGFN",
    emissao: "",
    validade: "",
    obrigatorioFixo: true,
  },
  {
    id: "fixed-doc-contrato-cnpj",
    nome: "Contrato Social Consolidado & Cartão CNPJ",
    categoria: "Documentos Fixos",
    orgaoEmissor: "JUCEB / Receita Federal",
    emissao: "",
    validade: "",
    obrigatorioFixo: true,
  },
];

export const MANDATORY_COMPLIANCE_DOC_IDS = new Set(
  MANDATORY_COMPLIANCE_DOCS.map((d) => d.id)
);

export function ensureMandatoryComplianceDocs(docs: ComplianceDoc[]): ComplianceDoc[] {
  const byId = new Map<string, ComplianceDoc>();
  for (const d of docs || []) {
    if (d && d.id) byId.set(d.id, d);
  }
  const fixedList: ComplianceDoc[] = MANDATORY_COMPLIANCE_DOCS.map((tpl) => {
    const existing = byId.get(tpl.id);
    if (!existing) return { ...tpl };
    return {
      ...tpl,
      ...existing,
      id: tpl.id,
      nome: existing.nome || tpl.nome,
      categoria: existing.categoria || tpl.categoria,
      orgaoEmissor: existing.orgaoEmissor || tpl.orgaoEmissor,
      obrigatorioFixo: true,
    };
  });
  const extras = (docs || []).filter(
    (d) => d && d.id && !MANDATORY_COMPLIANCE_DOC_IDS.has(d.id)
  );
  return [...fixedList, ...extras];
}

export type ComplianceSemaphoreStatus =
  | "Falta"
  | "Válido"
  | "Vence em até 15 dias"
  | "Vence em até 5 dias"
  | "Vencido";

export function getComplianceDocSemaphore(doc: ComplianceDoc): {
  status: ComplianceSemaphoreStatus;
  badgeText: string;
  badgeClass: string;
  dotClass: string;
  daysRemaining: number | null;
  hasFile: boolean;
  isOk: boolean;
} {
  const hasFile = Boolean(doc.arquivoNome || doc.arquivoPath || doc.arquivoDataUrl);
  if (!hasFile) {
    return {
      status: "Falta",
      badgeText: "Falta",
      badgeClass: "bg-slate-200 text-slate-800 border border-slate-300",
      dotClass: "bg-slate-500",
      daysRemaining: null,
      hasFile: false,
      isOk: false,
    };
  }
  if (!doc.validade) {
    return {
      status: "Válido",
      badgeText: "Válido (Permanente)",
      badgeClass: "bg-emerald-100 text-emerald-800 border border-emerald-200",
      dotClass: "bg-emerald-500",
      daysRemaining: null,
      hasFile: true,
      isOk: true,
    };
  }
  const validYmd = toLocalISO(doc.validade);
  const diffDays = validYmd ? diffLocalDays(validYmd, todayLocalISO()) : null;
  if (diffDays === null) {
    return {
      status: "Válido",
      badgeText: "Válido",
      badgeClass: "bg-emerald-100 text-emerald-800 border border-emerald-200",
      dotClass: "bg-emerald-500",
      daysRemaining: null,
      hasFile: true,
      isOk: true,
    };
  }
  if (diffDays < 0) {
    return {
      status: "Vencido",
      badgeText: `Vencido (${Math.abs(diffDays)}d)`,
      badgeClass: "bg-rose-100 text-rose-800 border border-rose-300",
      dotClass: "bg-rose-600",
      daysRemaining: diffDays,
      hasFile: true,
      isOk: false,
    };
  }
  if (diffDays <= 5) {
    return {
      status: "Vence em até 5 dias",
      badgeText: `Vence em ${diffDays}d (Crítico)`,
      badgeClass: "bg-rose-100 text-rose-800 border border-rose-300",
      dotClass: "bg-rose-600",
      daysRemaining: diffDays,
      hasFile: true,
      isOk: false,
    };
  }
  if (diffDays <= 15) {
    return {
      status: "Vence em até 15 dias",
      badgeText: `Vence em ${diffDays}d`,
      badgeClass: "bg-amber-100 text-amber-900 border border-amber-300",
      dotClass: "bg-amber-500",
      daysRemaining: diffDays,
      hasFile: true,
      isOk: false,
    };
  }
  return {
    status: "Válido",
    badgeText: `Válido (${diffDays}d)`,
    badgeClass: "bg-emerald-100 text-emerald-800 border border-emerald-200",
    dotClass: "bg-emerald-500",
    daysRemaining: diffDays,
    hasFile: true,
    isOk: true,
  };
}

export function getDefaultLei14133Requirements(): TenderRequirement[] {
  return [
    {
      id: "req-lei-jur-1",
      categoria: "Habilitação Jurídica",
      titulo: "Contrato Social Consolidado & Cartão CNPJ",
      descricao: "Ato constitutivo em vigor compatível com o objeto licitado e comprovante de inscrição no CNPJ.",
      obrigatorio: true,
      documentoSugeridoId: "fixed-doc-contrato-cnpj",
    },
    {
      id: "req-lei-fis-1",
      categoria: "Fiscal, Social e Trabalhista",
      titulo: "Certidão Negativa Federal / PGFN",
      descricao: "Regularidade perante a Fazenda Federal e Seguridade Social.",
      obrigatorio: true,
      documentoSugeridoId: "fixed-doc-federal",
    },
    {
      id: "req-lei-fis-2",
      categoria: "Fiscal, Social e Trabalhista",
      titulo: "CRF - Regularidade do FGTS",
      descricao: "Certificado de Regularidade do FGTS emitido pela Caixa Econômica Federal.",
      obrigatorio: true,
      documentoSugeridoId: "fixed-doc-fgts",
    },
    {
      id: "req-lei-fis-3",
      categoria: "Fiscal, Social e Trabalhista",
      titulo: "CNDT - Débitos Trabalhistas",
      descricao: "Prova de inexistência de débitos inadimplidos perante a Justiça do Trabalho.",
      obrigatorio: true,
      documentoSugeridoId: "fixed-doc-cndt",
    },
    {
      id: "req-lei-fis-4",
      categoria: "Fiscal, Social e Trabalhista",
      titulo: "Certidão Negativa Estadual (SEFAZ)",
      descricao: "Regularidade com a Fazenda Estadual do domicílio ou sede da licitante.",
      obrigatorio: true,
      documentoSugeridoId: "fixed-doc-estadual-ba",
    },
    {
      id: "req-lei-fis-5",
      categoria: "Fiscal, Social e Trabalhista",
      titulo: "Certidão Negativa Municipal / Mobiliária",
      descricao: "Regularidade fiscal junto à Fazenda Municipal da sede.",
      obrigatorio: true,
      documentoSugeridoId: "fixed-doc-municipal",
    },
    {
      id: "req-lei-tec-1",
      categoria: "Qualificação Técnica",
      titulo: "Atestado de Capacidade Técnica compatível",
      descricao: "Atestado(s) emitido(s) por pessoa jurídica de direito público ou privado comprovando fornecimento similar.",
      obrigatorio: true,
    },
    {
      id: "req-lei-eco-1",
      categoria: "Qualificação Econômico-Financeira",
      titulo: "Certidão Negativa de Falência e Balanço Patrimonial",
      descricao: "Certidão negativa de feitos sobre falência expedida pelo distribuidor da sede (quando exigida pelo edital).",
      obrigatorio: false,
    },
  ];
}



