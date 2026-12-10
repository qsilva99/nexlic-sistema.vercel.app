import { formatLocalDateBR, formatLocalDateTimeBR } from "../lib/dates";
import type { TabId } from "../types";

export type SystemUpdateKind = "NOVIDADE" | "CORREÇÃO";

export interface SystemUpdateChangedFile {
  path: string;
  module: string;
  targetTab?: TabId;
  status: "NOVO" | "ATUALIZADO";
  modifiedAt: string;
}

export interface SystemUpdateEntry {
  id: string;
  data: string; // DD/MM/AAAA
  versao: string;
  tipo: SystemUpdateKind;
  titulo: string;
  resumo: string;
  moduloLabel: string;
  targetTab?: TabId;
  isAutoBuild?: boolean;
  buildTimeIso?: string;
  commitShort?: string;
  commitMessage?: string;
  detectionSource?: "git" | "filesystem";
  totalChangedCount?: number;
  modulesTouched?: string[];
  changedFiles?: SystemUpdateChangedFile[];
}

export interface NexlicBuildInfo {
  version: string;
  buildId: string;
  buildTimeIso: string;
  buildDateBR: string;
  buildDateTimeBR: string;
  source: "vite-define" | "env" | "meta-tag" | "runtime";
  commitShort?: string;
  commitMessage?: string;
  detectionSource?: "git" | "filesystem";
  totalChangedCount?: number;
  modulesTouched?: string[];
  primaryTab?: TabId;
  changedFiles?: SystemUpdateChangedFile[];
}

const SEEN_BUILD_STORAGE_KEY = "nexlic_updates_seen_build_id";
const UPDATES_SEEN_EVENT = "nexlic:updates-seen";

function readMetaBuildTag(): { buildId?: string; buildTimeIso?: string } {
  try {
    if (typeof document === "undefined") return {};
    const el = document.querySelector('meta[name="nexlic-build"]');
    if (!el) return {};
    return {
      buildId: el.getAttribute("content") || undefined,
      buildTimeIso: el.getAttribute("data-build-time") || undefined,
    };
  } catch {
    return {};
  }
}

function readEnvVersion(): string | undefined {
  try {
    const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
    const v = meta?.env?.VITE_APP_VERSION;
    return v && v.trim() ? v.trim() : undefined;
  } catch {
    return undefined;
  }
}

function readViteBuildManifest(): Partial<NexlicBuildInfo> {
  try {
    if (typeof __NEXLIC_BUILD_MANIFEST__ === "undefined" || !__NEXLIC_BUILD_MANIFEST__) {
      return {};
    }
    const raw =
      typeof __NEXLIC_BUILD_MANIFEST__ === "string"
        ? (JSON.parse(__NEXLIC_BUILD_MANIFEST__) as Record<string, unknown>)
        : (__NEXLIC_BUILD_MANIFEST__ as unknown as Record<string, unknown>);
    if (!raw || typeof raw !== "object") return {};

    const changedFiles: SystemUpdateChangedFile[] = Array.isArray(raw.changedFiles)
      ? raw.changedFiles
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
          .map((item) => ({
            path: String(item.path || ""),
            module: String(item.module || "Núcleo NEXLIC"),
            targetTab: typeof item.targetTab === "string" ? (item.targetTab as TabId) : undefined,
            status: (item.status === "NOVO" ? "NOVO" : "ATUALIZADO") as "NOVO" | "ATUALIZADO",
            modifiedAt: String(item.modifiedAt || ""),
          }))
          .filter((item) => Boolean(item.path))
      : [];

    const modulesTouched = Array.isArray(raw.modulesTouched)
      ? raw.modulesTouched.filter((m): m is string => typeof m === "string" && Boolean(m.trim()))
      : [];

    return {
      commitShort: typeof raw.commitShort === "string" ? raw.commitShort : undefined,
      commitMessage: typeof raw.commitMessage === "string" ? raw.commitMessage : undefined,
      detectionSource:
        raw.detectionSource === "git" || raw.detectionSource === "filesystem"
          ? raw.detectionSource
          : undefined,
      totalChangedCount:
        typeof raw.totalChangedCount === "number" ? raw.totalChangedCount : changedFiles.length,
      modulesTouched,
      primaryTab: typeof raw.primaryTab === "string" ? (raw.primaryTab as TabId) : undefined,
      changedFiles,
    };
  } catch {
    return {};
  }
}

export function getNexlicBuildInfo(): NexlicBuildInfo {
  const defineTime =
    typeof __NEXLIC_BUILD_TIME__ !== "undefined" && __NEXLIC_BUILD_TIME__
      ? __NEXLIC_BUILD_TIME__
      : undefined;
  const defineVersion =
    typeof __NEXLIC_BUILD_VERSION__ !== "undefined" && __NEXLIC_BUILD_VERSION__
      ? __NEXLIC_BUILD_VERSION__
      : undefined;
  const defineId =
    typeof __NEXLIC_BUILD_ID__ !== "undefined" && __NEXLIC_BUILD_ID__
      ? __NEXLIC_BUILD_ID__
      : undefined;

  const metaTag = readMetaBuildTag();
  const envVersion = readEnvVersion();
  const manifest = readViteBuildManifest();

  const buildTimeIso =
    defineTime || metaTag.buildTimeIso || new Date().toISOString();
  const version = envVersion || defineVersion || "v5.1.0";
  const buildDateBR = formatLocalDateBR(buildTimeIso);
  const buildDateTimeBR = formatLocalDateTimeBR(buildTimeIso);
  const buildId =
    defineId ||
    metaTag.buildId ||
    `${version}+${buildDateTimeBR.replace(/[^\d]/g, "")}`;

  const source: NexlicBuildInfo["source"] = defineTime
    ? "vite-define"
    : envVersion
      ? "env"
      : metaTag.buildTimeIso
        ? "meta-tag"
        : "runtime";

  return {
    version,
    buildId,
    buildTimeIso,
    buildDateBR,
    buildDateTimeBR,
    source,
    ...(manifest.commitShort ? { commitShort: manifest.commitShort } : {}),
    ...(manifest.commitMessage ? { commitMessage: manifest.commitMessage } : {}),
    ...(manifest.detectionSource ? { detectionSource: manifest.detectionSource } : {}),
    ...(typeof manifest.totalChangedCount === "number"
      ? { totalChangedCount: manifest.totalChangedCount }
      : {}),
    ...(manifest.modulesTouched && manifest.modulesTouched.length > 0
      ? { modulesTouched: manifest.modulesTouched }
      : {}),
    ...(manifest.primaryTab ? { primaryTab: manifest.primaryTab } : {}),
    ...(manifest.changedFiles && manifest.changedFiles.length > 0
      ? { changedFiles: manifest.changedFiles }
      : {}),
  };
}

export const STATIC_SYSTEM_UPDATES: SystemUpdateEntry[] = [
  {
    id: "upd-2026-12-09-cnpj-raio-x",
    data: "09/12/2026",
    versao: "v5.1.0",
    tipo: "NOVIDADE",
    titulo: "Análise de CNPJ / Raio-X do Licitante (CEIS, CNEP, PNCP & Certidões)",
    resumo:
      "Nova guia para dossiê corporativo do próprio CNPJ, concorrentes e fornecedores com KPIs de aptidão, consulta direta aos cadastros federais (CEIS/CNEP/CEPIM/CEAF), links oficiais TCU/CNJ, contratos homologados e sessões públicas no PNCP.",
    moduloLabel: "Análise de CNPJ",
    targetTab: "analise-cnpj",
  },
  {
    id: "upd-2026-12-09-robo-lances-pregoeiro",
    data: "09/12/2026",
    versao: "v5.0.5",
    tipo: "NOVIDADE",
    titulo: "Robô de Lances com Trava de Piso + Ponte com Portais & Central do Pregoeiro",
    resumo:
      "Estratégia automatizada por item com fila de passos, trava rígida de piso mínimo rentável (protegida por RBAC para perfil técnico), registro de lances executados no portal, credenciais por portal na aba Empresa e mensagens padronizadas de chat com o Pregoeiro.",
    moduloLabel: "Sala de Disputa & Portais",
    targetTab: "sala-lances",
  },
  {
    id: "upd-2026-12-09-ia-triagem-aprendizado",
    data: "09/12/2026",
    versao: "v5.0.2",
    tipo: "NOVIDADE",
    titulo: "IA que Aprende com Cada Clique na Triagem do Radar",
    resumo:
      "Feedback instantâneo 'Gostei / Participar' e 'Não serve / Descartar' com registro de motivos, recalibrando dinamicamente os scores de aderência no Radar com barra de status da calibração e reinício opcional.",
    moduloLabel: "Radar de Oportunidades",
    targetTab: "radar",
  },
  {
    id: "upd-2026-12-09-comparador-edital-portal-ocr",
    data: "09/12/2026",
    versao: "v5.0.0",
    tipo: "NOVIDADE",
    titulo: "Comparador 'Divergência Edital × Portal' (Nota 1–5) & Triagem Ampla OCR",
    resumo:
      "Comparação lado a lado entre descrição do Edital e do Portal com escala 1 a 5, alerta automático de Regra de Ouro para notas ≥ 3, suporte a imagens/PDFs escaneados via OCR multimodal, veredito SIM/NÃO e ranking de lotes.",
    moduloLabel: "Analisador de Ofertas",
    targetTab: "analisador-oferta",
  },
  {
    id: "upd-2026-12-09-conexoes-portais-empresa",
    data: "09/12/2026",
    versao: "v4.9.5",
    tipo: "NOVIDADE",
    titulo: "Conexão de Portais de Licitação e Operadores Credenciados",
    resumo:
      "Gerenciamento completo de portais (Compras.gov.br, BLL, BNC, Portal de Compras Públicas, Licitanet, Licitações-e) com certificado A1/A3 ou Gov.br, operador responsável e parâmetros padrão de disputa.",
    moduloLabel: "Empresa & Usuários",
    targetTab: "perfil-usuarios",
  },
  {
    id: "upd-2026-12-09-sinonimos-boletim-atas",
    data: "09/12/2026",
    versao: "v4.9.0",
    tipo: "NOVIDADE",
    titulo: "Radar Inteligente: Sinônimos, Boletim por Watchlist e Atas Vigentes (PNCP)",
    resumo:
      "Busca ampliada por sinônimos e termos correlatos nas palavras-chave do Radar, assinatura de Boletim Diário por Watchlist e nova guia para pesquisa direta de Atas de Registro de Preços vigentes homologadas no PNCP.",
    moduloLabel: "Radar de Oportunidades",
    targetTab: "radar",
  },
  {
    id: "upd-2026-12-09-pergunte-edital-pecas-14133",
    data: "09/12/2026",
    versao: "v4.8.5",
    tipo: "NOVIDADE",
    titulo: "Copiloto 'Pergunte ao Edital' e Assistente Guiado de Peças (Lei 14.133/2021)",
    resumo:
      "Chat auditável fundamentado exclusivamente no texto/PDF/PNCP do edital com citação de cláusulas e histórico salvo, integrado ao Analisador e à Ficha PNCP, além de assistente guiado para Esclarecimentos, Impugnações, Recursos e Reequilíbrio/Aditivos com exportação .DOCX e PDF.",
    moduloLabel: "Analisador de Ofertas & Jurídico",
    targetTab: "analisador-oferta",
  },
  {
    id: "upd-2026-12-09-composicao-custos-exequibilidade",
    data: "09/12/2026",
    versao: "v4.8.0",
    tipo: "NOVIDADE",
    titulo: "Planilha de Composição de Custos & Memória de Exequibilidade (.DOCX / PDF)",
    resumo:
      "Cálculo transparente item a item (aquisição, frete, seguro, impostos por regime/UF, taxa do portal, despesas operacionais, garantias e ponto de equilíbrio) com exportação oficial da Memória de Cálculo para resposta a diligências na Sala de Disputa e Propostas.",
    moduloLabel: "Propostas & Margem",
    targetTab: "propostas-margem",
  },
  {
    id: "upd-2026-12-08-pdf-analise-assincrona",
    data: "08/12/2026",
    versao: "v4.7.2",
    tipo: "CORREÇÃO",
    titulo: "Estabilidade e Retomada em PDFs Grandes no Analisador",
    resumo:
      "Corrigidos timeouts e quedas de leitura em editais extensos: processamento em fila assíncrona com polling tolerante a falhas momentâneas e extração automática em blocos via pdfjs-dist.",
    moduloLabel: "Analisador de Ofertas",
    targetTab: "analisador-oferta",
  },
  {
    id: "upd-2026-12-08-impressao-multipagina",
    data: "08/12/2026",
    versao: "v4.7.1",
    tipo: "CORREÇÃO",
    titulo: "Impressão Multipágina Completa via Iframe Dedicado",
    resumo:
      "Substituição da impressão direta acoplada ao viewport modal por iframe isolado em 13 módulos, eliminando cortes horizontais e truncamento de tabelas em propostas e declarações unificadas.",
    moduloLabel: "Propostas & Declarações",
    targetTab: "propostas-margem",
  },
  {
    id: "upd-2026-12-07-estabilidade-health-ia",
    data: "07/12/2026",
    versao: "v4.7.0",
    tipo: "CORREÇÃO",
    titulo: "Estabilidade da Conexão e Banner de Saúde do Servidor (/api/health)",
    resumo:
      "Separação de liveness e verificação profunda no endpoint /api/health, tolerância a oscilações com 3 verificações consecutivas antes de alertar offline e ocultamento do banner durante chamadas longas de IA.",
    moduloLabel: "Dashboard & Saúde do Servidor",
    targetTab: "dashboard",
  },
  {
    id: "upd-2026-12-06-garantias-penalidades",
    data: "06/12/2026",
    versao: "v4.6.0",
    tipo: "NOVIDADE",
    titulo: "Gestão de Garantias Financeiras e Controle de Penalidades / Defesas",
    resumo:
      "Cadastro completo de garantias de proposta, seguro-garantia e cauções com alertas D-30/D-15/D-7 e impacto direto no DRE e no simulador, além do painel de notificações, prazos de defesa e multas.",
    moduloLabel: "Atas e Contratos",
    targetTab: "atas",
  },
  {
    id: "upd-2026-12-05-planilha-tributaria-margem",
    data: "05/12/2026",
    versao: "v4.5.0",
    tipo: "NOVIDADE",
    titulo: "Motor Tributário Real (Simples, Presumido, Real, DIFAL e ICMS-ST) e Margem Real",
    resumo:
      "Apuração automática de carga tributária por UF de destino, operação e comissão na precificação de itens e na Sala de Disputa com atualização instantânea do semáforo de margem líquida.",
    moduloLabel: "Sala de Disputa",
    targetTab: "sala-lances",
  },
  {
    id: "upd-2026-12-04-unificacao-fontes",
    data: "04/12/2026",
    versao: "v4.4.2",
    tipo: "CORREÇÃO",
    titulo: "Unificação de Fontes em Garantias Pós-Venda e Banco de Preços",
    resumo:
      "Eliminação de duplicidades entre histórico contratual de garantias/chamados e sincronização única do Banco de Preços Inteligente com suporte multiempresa e RLS no Supabase.",
    moduloLabel: "Garantias & Pós-Venda",
    targetTab: "garantias-pos-venda",
  },
  {
    id: "upd-2026-12-03-score-aderencia",
    data: "03/12/2026",
    versao: "v4.4.0",
    tipo: "NOVIDADE",
    titulo: "Score de Aderência 0–100% em Editais do Radar",
    resumo:
      "Pontuação detalhada combinando aderência de catálogo/estoque, viabilidade de margem líquida, conformidade do cofre de certidões e janela de prazo, com alertas configuráveis por pontuação mínima.",
    moduloLabel: "Radar de Oportunidades",
    targetTab: "radar",
  },
  {
    id: "upd-2026-12-02-inteligencia-competitiva-pncp",
    data: "02/12/2026",
    versao: "v4.3.0",
    tipo: "NOVIDADE",
    titulo: "Inteligência Competitiva PNCP e Histórico de Vencedores por Órgão",
    resumo:
      "Consulta de contratos e atas homologadas no PNCP, média de descontos praticados pelo órgão, concorrentes recorrentes e análise comparativa de pós-morte competitivo.",
    moduloLabel: "Inteligência Competitiva",
    targetTab: "inteligencia-competitiva",
  },
  {
    id: "upd-2026-12-01-analisador-assincrono-blocos",
    data: "01/12/2026",
    versao: "v4.2.0",
    tipo: "NOVIDADE",
    titulo: "Analisador de Ofertas Assíncrono com Extração de PDF em Blocos",
    resumo:
      "Envio e leitura progressiva de editais em PDF, DOCX, texto ou link direto do PNCP com cruzamento automático de estoque, fornecedores, certidões e fila de acompanhamento em tempo real.",
    moduloLabel: "Analisador de Ofertas",
    targetTab: "analisador-oferta",
  },
  {
    id: "upd-2026-11-30-radar-uasg-autocomplete",
    data: "30/11/2026",
    versao: "v4.1.0",
    tipo: "NOVIDADE",
    titulo: "Radar UASG com Autocomplete SIASG e Varredura Multipágina",
    resumo:
      "Busca inteligente por código UASG, órgão ou CNPJ com sugestões do SIASG/PNCP, cache de unidades compradoras, monitoramento de lista própria de UASGs e janelas rápidas de pesquisa.",
    moduloLabel: "Radar de Oportunidades",
    targetTab: "radar",
  },
];

export function buildAutoBuildUpdateEntry(
  buildInfo: NexlicBuildInfo = getNexlicBuildInfo()
): SystemUpdateEntry {
  const files = buildInfo.changedFiles || [];
  const totalCount = buildInfo.totalChangedCount ?? files.length;
  const modules = (buildInfo.modulesTouched || []).filter(Boolean);
  const displayModules = modules.slice(0, 4);
  const extraModulesCount = Math.max(0, modules.length - displayModules.length);
  const moduleSummary =
    displayModules.length > 0
      ? `${displayModules.join(", ")}${extraModulesCount > 0 ? ` (+${extraModulesCount})` : ""}`
      : "Dashboard & Núcleo do Sistema";

  const commitHint = buildInfo.commitShort
    ? ` · Commit ${buildInfo.commitShort}${
        buildInfo.commitMessage ? `: ${buildInfo.commitMessage}` : ""
      }`
    : "";

  const resumo =
    files.length > 0
      ? `Compilação ${buildInfo.buildId} gerada automaticamente a partir de ${totalCount} arquivo(s) atualizado(s) (${moduleSummary})${commitHint}. Controle anti-cache ativo para HTML/preview.`
      : `Compilação automática ${buildInfo.buildId} em vigor com controle anti-cache ativo para HTML/preview${commitHint}.`;

  const titulo =
    files.length > 0
      ? `Build Ativo (${totalCount} arquivo${totalCount === 1 ? "" : "s"} · ${buildInfo.buildDateTimeBR})`
      : `Build Ativo Sincronizado (${buildInfo.buildDateTimeBR})`;

  return {
    id: `upd-build-${buildInfo.buildId}`,
    data: buildInfo.buildDateBR,
    versao: buildInfo.version,
    tipo: "NOVIDADE",
    titulo,
    resumo,
    moduloLabel: modules[0] || "Dashboard & Núcleo do Sistema",
    targetTab: buildInfo.primaryTab || "dashboard",
    isAutoBuild: true,
    buildTimeIso: buildInfo.buildTimeIso,
    commitShort: buildInfo.commitShort,
    commitMessage: buildInfo.commitMessage,
    detectionSource: buildInfo.detectionSource,
    totalChangedCount: totalCount,
    modulesTouched: modules,
    changedFiles: files,
  };
}

export function getDynamicSystemUpdates(): SystemUpdateEntry[] {
  const buildInfo = getNexlicBuildInfo();
  return [buildAutoBuildUpdateEntry(buildInfo), ...STATIC_SYSTEM_UPDATES];
}

export const SYSTEM_UPDATES: SystemUpdateEntry[] = getDynamicSystemUpdates();

export function getSeenSystemBuildId(): string | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(SEEN_BUILD_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function hasUnreadSystemUpdates(): boolean {
  const currentBuildId = getNexlicBuildInfo().buildId;
  return getSeenSystemBuildId() !== currentBuildId;
}

export function markSystemUpdatesSeen(buildId?: string): string {
  const targetBuildId = buildId || getNexlicBuildInfo().buildId;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SEEN_BUILD_STORAGE_KEY, targetBuildId);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(UPDATES_SEEN_EVENT, { detail: { buildId: targetBuildId } })
      );
    }
  } catch {
    // Ignore storage unavailability
  }
  return targetBuildId;
}

export function subscribeSystemUpdatesSeen(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onCustom = () => listener();
  const onStorage = (e: StorageEvent) => {
    if (e.key === SEEN_BUILD_STORAGE_KEY) listener();
  };
  window.addEventListener(UPDATES_SEEN_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(UPDATES_SEEN_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

export function getSystemUpdatesSnapshot(): {
  buildInfo: NexlicBuildInfo;
  updates: SystemUpdateEntry[];
  unread: boolean;
} {
  const buildInfo = getNexlicBuildInfo();
  return {
    buildInfo,
    updates: [buildAutoBuildUpdateEntry(buildInfo), ...STATIC_SYSTEM_UPDATES],
    unread: getSeenSystemBuildId() !== buildInfo.buildId,
  };
}
