import {
  CARONA_LEGAL_WARNING,
  DEFAULT_CARONA_LIMIT_RULES,
  deduplicateGazetteMatches,
} from "../lib/etapa2Intelligence";
import { getSupabaseClient } from "../lib/supabaseClient";
import { isMissingTableError } from "./supabaseSync";
import { publishNotificationsBatch, type PublishNotificationInput } from "./notificationHub";
import type {
  ActiveRole,
  CaronaLimitRule,
  ExpiringThirdPartyContract,
  GazetteSearchMatch,
} from "../types";

const GAZETTE_LOCAL_KEY = (empresaId: string) => `nexlic_gazettes_alerts_v1_${empresaId}`;
const CARONA_RULES_KEY = (empresaId: string) => `nexlic_carona_rules_v1_${empresaId}`;
const EXPIRING_OPP_KEY = (empresaId: string) => `nexlic_expiring_contracts_opp_v1_${empresaId}`;

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota ou SSR
  }
}

// ============================================================================
// FEATURE 6 — DIÁRIOS OFICIAIS (PERSISTÊNCIA + NOTIFICATION HUB)
// ============================================================================

export function loadLocalGazetteAlerts(empresaId: string): GazetteSearchMatch[] {
  return deduplicateGazetteMatches(
    safeReadJson<GazetteSearchMatch[]>(GAZETTE_LOCAL_KEY(empresaId), [])
  );
}

export function saveLocalGazetteAlerts(
  empresaId: string,
  matches: GazetteSearchMatch[]
): GazetteSearchMatch[] {
  const deduped = deduplicateGazetteMatches(matches).slice(0, 120);
  safeWriteJson(GAZETTE_LOCAL_KEY(empresaId), deduped);
  return deduped;
}

export async function notifyUnreadGazetteMatches(
  empresaId: string,
  matches: GazetteSearchMatch[]
): Promise<number> {
  const unread = matches.filter((m) => !m.lido).slice(0, 15);
  if (unread.length === 0) return 0;

  const payloads: PublishNotificationInput[] = unread.map((m) => ({
    dedupKey: `diario:${m.dedupKey}`,
    modulo: "diarios_oficiais",
    severidade: m.isExtraEdition ? "warning" : "info",
    titulo: `Diário Oficial (${m.municipio}/${m.uf}) — ${m.termoBusca || "Radar"}`,
    mensagem: `${m.dataPublicacao}: ${m.trecho.slice(0, 180)}`,
    dados: {
      targetTab: "radar",
      fonte: m.fonte,
      urlOficial: m.urlOficial,
      dedupKey: m.dedupKey,
    },
  }));

  await publishNotificationsBatch(empresaId, payloads);
  return payloads.length;
}

// ============================================================================
// FEATURE 8 — ALERTAS D-180 / D-120 / D-90 PARA CONTRATOS VENCENDO
// ============================================================================

export function loadCreatedOpportunityContractIds(empresaId: string): Record<string, string> {
  return safeReadJson<Record<string, string>>(EXPIRING_OPP_KEY(empresaId), {});
}

export function saveCreatedOpportunityContractId(
  empresaId: string,
  numeroControlePNCP: string,
  opportunityId: string
): Record<string, string> {
  const current = loadCreatedOpportunityContractIds(empresaId);
  const next = { ...current, [numeroControlePNCP]: opportunityId };
  safeWriteJson(EXPIRING_OPP_KEY(empresaId), next);
  return next;
}

export async function syncExpiringContractAlertsToHub(
  empresaId: string,
  contracts: ExpiringThirdPartyContract[]
): Promise<number> {
  const alertTargets = contracts.filter(
    (c) =>
      c.alertWindow === "D-90" ||
      c.alertWindow === "D-120" ||
      c.alertWindow === "D-180"
  );
  if (alertTargets.length === 0) return 0;

  const batch: PublishNotificationInput[] = alertTargets.slice(0, 20).map((c) => ({
    dedupKey: `exp-ctr:${c.numeroControlePNCP}:${c.alertWindow}`,
    modulo: "contratos_terceiros",
    severidade:
      c.alertWindow === "D-90"
        ? "critical"
        : c.alertWindow === "D-120"
          ? "warning"
          : "info",
    titulo: `Contrato Terceiro Vencendo (${c.alertWindow}) — ${c.orgao}`,
    mensagem: `Contrato ${c.numeroContrato} (${c.fornecedorNome}) vence em ${c.dataVigenciaFim} (${c.diasRestantes} dias). Avalie prospecção antecipada.`,
    dados: {
      targetTab: "radar",
      numeroControlePNCP: c.numeroControlePNCP,
      orgao: c.orgao,
      uf: c.uf,
      janela: c.alertWindow,
    },
  }));

  await publishNotificationsBatch(empresaId, batch);
  return batch.length;
}

export async function markThirdPartyContractOpportunityCreated(params: {
  empresaId: string;
  contract: ExpiringThirdPartyContract;
  opportunityId: string;
}): Promise<void> {
  saveCreatedOpportunityContractId(
    params.empresaId,
    params.contract.numeroControlePNCP,
    params.opportunityId
  );

  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client
      .from("contratos_terceiros_monitorados")
      .upsert(
        {
          id: `exp-${params.contract.numeroControlePNCP.slice(0, 80)}`,
          empresa_id: params.empresaId,
          numero_controle_pncp: params.contract.numeroControlePNCP,
          numero_contrato: params.contract.numeroContrato,
          orgao: params.contract.orgao,
          cnpj_orgao: params.contract.cnpjOrgao,
          uf: params.contract.uf,
          fornecedor_nome: params.contract.fornecedorNome,
          fornecedor_cnpj: params.contract.fornecedorCnpj,
          objeto: params.contract.objeto,
          valor_global: params.contract.valorGlobal,
          data_vigencia_fim: params.contract.dataVigenciaFim || null,
          link_pncp: params.contract.linkPncp,
          oportunidade_criada_id: params.opportunityId,
          alerta_d90_enviado: params.contract.alertWindow === "D-90",
          alerta_d120_enviado: params.contract.alertWindow === "D-120",
          alerta_d180_enviado: params.contract.alertWindow === "D-180",
          atualizado_em: new Date().toISOString(),
        },
        { onConflict: "empresa_id,numero_controle_pncp" }
      );
    if (error && !isMissingTableError(error)) {
      console.warn("[NEXLIC] Falha ao registrar contrato terceiro no Supabase:", error.message);
    }
  } catch {
    // Fallback local já persistido
  }
}

// ============================================================================
// FEATURE 10 — LIMITES CONFIGURÁVEIS DE ADESÃO À ATA (CARONA)
// ============================================================================

export function loadLocalCaronaRules(empresaId: string): CaronaLimitRule[] {
  const saved = safeReadJson<CaronaLimitRule[]>(CARONA_RULES_KEY(empresaId), []);
  if (Array.isArray(saved) && saved.length > 0) {
    return saved;
  }
  return DEFAULT_CARONA_LIMIT_RULES.map((r) => ({ ...r, empresaId }));
}

export async function fetchCaronaRules(empresaId: string): Promise<CaronaLimitRule[]> {
  const local = loadLocalCaronaRules(empresaId);
  const client = getSupabaseClient();
  if (!client) return local;
  try {
    const { data, error } = await client
      .from("adesao_carona_limites")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("esfera", { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return local;
      return local;
    }
    if (!Array.isArray(data) || data.length === 0) return local;
    const mapped: CaronaLimitRule[] = data.map((row) => {
      const r = row as Record<string, unknown>;
      const esferaRaw = String(r.esfera || "Geral");
      const esfera: CaronaLimitRule["esfera"] =
        esferaRaw === "Federal" ||
        esferaRaw === "Estadual" ||
        esferaRaw === "Municipal"
          ? esferaRaw
          : "Geral";
      return {
        id: String(r.id || ""),
        empresaId: String(r.empresa_id || empresaId),
        esfera,
        nomeRegra: String(r.nome_regra || CARONA_LEGAL_WARNING),
        limiteIndividualPerc: Number(r.limite_individual_perc ?? 50),
        limiteGlobalPerc: Number(r.limite_global_perc ?? 200),
        prazoMinimoVigenciaDias: Number(r.prazo_minimo_vigencia_dias ?? 30),
        exigeJustificativaVantajosidade: r.exige_justificativa_vantajosidade !== false,
        observacao: String(r.observacao || ""),
        atualizadoPor: r.atualizado_por ? String(r.atualizado_por) : undefined,
        atualizadoEm: r.atualizado_em ? String(r.atualizado_em) : undefined,
      };
    });
    safeWriteJson(CARONA_RULES_KEY(empresaId), mapped);
    return mapped;
  } catch {
    return local;
  }
}

export async function saveCaronaRule(params: {
  empresaId: string;
  activeRole: ActiveRole;
  actorName: string;
  rule: CaronaLimitRule;
}): Promise<CaronaLimitRule[]> {
  if (params.activeRole === "tecnico") {
    throw new Error("Apenas Admin ou Financeiro pode editar a tabela de limites de carona.");
  }
  const current = loadLocalCaronaRules(params.empresaId);
  const nextRule: CaronaLimitRule = {
    ...params.rule,
    empresaId: params.empresaId,
    atualizadoPor: params.actorName,
    atualizadoEm: new Date().toISOString(),
  };
  const exists = current.some((r) => r.id === nextRule.id);
  const nextList = exists
    ? current.map((r) => (r.id === nextRule.id ? nextRule : r))
    : [...current, nextRule];
  safeWriteJson(CARONA_RULES_KEY(params.empresaId), nextList);

  const client = getSupabaseClient();
  if (client) {
    try {
      const { error } = await client.from("adesao_carona_limites").upsert(
        {
          id: nextRule.id,
          empresa_id: params.empresaId,
          esfera: nextRule.esfera,
          nome_regra: nextRule.nomeRegra,
          limite_individual_perc: nextRule.limiteIndividualPerc,
          limite_global_perc: nextRule.limiteGlobalPerc,
          prazo_minimo_vigencia_dias: nextRule.prazoMinimoVigenciaDias,
          exige_justificativa_vantajosidade: nextRule.exigeJustificativaVantajosidade,
          observacao: nextRule.observacao,
          atualizado_por: params.actorName,
          atualizado_em: nextRule.atualizadoEm,
        },
        { onConflict: "id" }
      );
      if (error && !isMissingTableError(error)) {
        throw new Error(error.message);
      }
    } catch (err) {
      if (err instanceof Error && !err.message.includes("schema cache")) {
        console.warn("[NEXLIC] Carona limites salvo localmente:", err.message);
      }
    }
  }
  return nextList;
}
