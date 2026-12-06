import { createEmptyEnterpriseSuiteState } from "../lib/enterpriseSuite";
import { getSupabaseClient } from "../lib/supabaseClient";
import {
  DEFAULT_EMPRESA_ID,
  getActiveEmpresaId,
  isMissingTableError,
} from "./supabaseSync";
import type { EnterpriseSuiteState } from "../types";

const LOCAL_KEY_PREFIX = "nexlic_enterprise_suite_v1_";

function getLocalKey(empresaId?: string): string {
  return `${LOCAL_KEY_PREFIX}${empresaId || getActiveEmpresaId() || DEFAULT_EMPRESA_ID}`;
}

export function loadEnterpriseSuiteLocal(empresaId?: string): EnterpriseSuiteState {
  try {
    const raw = localStorage.getItem(getLocalKey(empresaId));
    if (!raw) return createEmptyEnterpriseSuiteState();
    const parsed = JSON.parse(raw) as Partial<EnterpriseSuiteState>;
    return normalizeEnterpriseSuiteState(parsed);
  } catch {
    return createEmptyEnterpriseSuiteState();
  }
}

export function persistEnterpriseSuiteLocal(
  state: EnterpriseSuiteState,
  empresaId?: string
): void {
  try {
    localStorage.setItem(getLocalKey(empresaId), JSON.stringify(state));
  } catch {
    // Non-fatal storage quota fallback
  }
}

export function normalizeEnterpriseSuiteState(
  raw?: Partial<EnterpriseSuiteState> | null
): EnterpriseSuiteState {
  const base = createEmptyEnterpriseSuiteState();
  if (!raw || typeof raw !== "object") return base;
  return {
    publicOrgs: Array.isArray(raw.publicOrgs) ? raw.publicOrgs : [],
    legalProcedures: Array.isArray(raw.legalProcedures) ? raw.legalProcedures : [],
    logisticsDeliveries: Array.isArray(raw.logisticsDeliveries) ? raw.logisticsDeliveries : [],
    warrantyTickets: Array.isArray(raw.warrantyTickets) ? raw.warrantyTickets : [],
    warrantySerialMeta:
      raw.warrantySerialMeta && typeof raw.warrantySerialMeta === "object"
        ? raw.warrantySerialMeta
        : {},
    catalogProducts: Array.isArray(raw.catalogProducts) ? raw.catalogProducts : [],
    corporateDocs: Array.isArray(raw.corporateDocs) ? raw.corporateDocs : [],
    competitiveOutcomes: Array.isArray(raw.competitiveOutcomes) ? raw.competitiveOutcomes : [],
    strategicGoals: Array.isArray(raw.strategicGoals) ? raw.strategicGoals : [],
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : base.updatedAt,
  };
}

export async function fetchEnterpriseSuiteFromSupabase(
  empresaId?: string
): Promise<EnterpriseSuiteState | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const targetEmpresaId = empresaId || getActiveEmpresaId();

  try {
    // 1) Tenta ler snapshot unificado em empresa_configs
    const { data, error } = await client
      .from("empresa_configs")
      .select("enterprise_suite_state")
      .eq("empresa_id", targetEmpresaId)
      .maybeSingle();

    let snapshotState: EnterpriseSuiteState | null = null;
    if (!error && data && (data as Record<string, unknown>).enterprise_suite_state) {
      const rawSnap = (data as Record<string, unknown>).enterprise_suite_state;
      if (rawSnap && typeof rawSnap === "object" && Object.keys(rawSnap as object).length > 0) {
        snapshotState = normalizeEnterpriseSuiteState(rawSnap as Partial<EnterpriseSuiteState>);
      }
    }

    // 2) Tenta enriquecer com as tabelas dedicadas da migration 006 caso já tenham sido criadas
    const safeFetchDados = async <T>(table: string): Promise<T[] | null> => {
      try {
        const res = await client
          .from(table)
          .select("dados")
          .eq("empresa_id", targetEmpresaId);
        if (res.error) {
          if (isMissingTableError(res.error)) return null;
          return null;
        }
        return (res.data || [])
          .map((r) => (r as { dados?: T }).dados)
          .filter((d): d is T => Boolean(d && typeof d === "object"));
      } catch {
        return null;
      }
    };

    const [orgs, procs, deliveries, tickets, products, docs, comps, goals] = await Promise.all([
      safeFetchDados<EnterpriseSuiteState["publicOrgs"][number]>("orgaos_publicos_crm"),
      safeFetchDados<EnterpriseSuiteState["legalProcedures"][number]>("recursos_juridicos"),
      safeFetchDados<EnterpriseSuiteState["logisticsDeliveries"][number]>("logistica_entregas"),
      safeFetchDados<EnterpriseSuiteState["warrantyTickets"][number]>("garantias_chamados"),
      safeFetchDados<EnterpriseSuiteState["catalogProducts"][number]>("catalogo_produtos"),
      safeFetchDados<EnterpriseSuiteState["corporateDocs"][number]>("documentos_corporativos"),
      safeFetchDados<EnterpriseSuiteState["competitiveOutcomes"][number]>("inteligencia_competitiva"),
      safeFetchDados<EnterpriseSuiteState["strategicGoals"][number]>("metas_estrategicas"),
    ]);

    const base = snapshotState || createEmptyEnterpriseSuiteState();
    return {
      ...base,
      publicOrgs: orgs && orgs.length > 0 ? orgs : base.publicOrgs,
      legalProcedures: procs && procs.length > 0 ? procs : base.legalProcedures,
      logisticsDeliveries: deliveries && deliveries.length > 0 ? deliveries : base.logisticsDeliveries,
      warrantyTickets: tickets && tickets.length > 0 ? tickets : base.warrantyTickets,
      catalogProducts: products && products.length > 0 ? products : base.catalogProducts,
      corporateDocs: docs && docs.length > 0 ? docs : base.corporateDocs,
      competitiveOutcomes: comps && comps.length > 0 ? comps : base.competitiveOutcomes,
      strategicGoals: goals && goals.length > 0 ? goals : base.strategicGoals,
    };
  } catch {
    return null;
  }
}

export async function persistEnterpriseSuiteToSupabase(
  state: EnterpriseSuiteState,
  empresaId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const targetEmpresaId = empresaId || getActiveEmpresaId();
  const nowIso = new Date().toISOString();

  try {
    // Persiste snapshot em empresa_configs quando coluna existir
    await client
      .from("empresa_configs")
      .upsert(
        {
          empresa_id: targetEmpresaId,
          enterprise_suite_state: state,
          atualizado_em: nowIso,
        },
        { onConflict: "empresa_id" }
      )
      .then(({ error }) => {
        if (error && !isMissingTableError(error)) {
          // Ignora silenciosamente se a coluna enterprise_suite_state ainda não foi aplicada na migration 006
        }
      });

    // Sincroniza tabelas dedicadas (não falha se migration 006 ainda não tiver sido aplicada)
    const upsertRows = async (table: string, rows: Array<Record<string, unknown>>) => {
      if (rows.length === 0) return;
      const { error } = await client.from(table).upsert(rows);
      if (error && !isMissingTableError(error)) {
        // Non-blocking warning only
        console.warn(`[Supabase] ${table}:`, error.message);
      }
    };

    await Promise.all([
      upsertRows(
        "orgaos_publicos_crm",
        state.publicOrgs.map((o) => ({
          id: o.id,
          empresa_id: targetEmpresaId,
          dedup_key: o.dedupKey,
          razao_social: o.razaoSocial,
          cnpj: o.cnpj || "",
          esfera: o.esfera,
          municipio: o.municipio || "",
          uf: o.uf || "",
          relevancia: o.relevancia,
          dados: o,
          atualizado_em: nowIso,
        }))
      ),
      upsertRows(
        "recursos_juridicos",
        state.legalProcedures.map((p) => ({
          id: p.id,
          empresa_id: targetEmpresaId,
          licitacao_id: p.licitacaoId || null,
          numero_pregao: p.numeroPregao,
          tipo: p.tipo,
          status: p.status,
          data_limite: p.dataLimite || "",
          dados: p,
          atualizado_em: nowIso,
        }))
      ),
      upsertRows(
        "logistica_entregas",
        state.logisticsDeliveries.map((d) => ({
          id: d.id,
          empresa_id: targetEmpresaId,
          licitacao_id: d.licitacaoId || null,
          orgao: d.orgao,
          status: d.status,
          prazo_previsto: d.prazoPrevistoEntrega || "",
          frete_previsto: Number(d.fretePrevisto) || 0,
          frete_realizado: Number(d.freteRealizado) || 0,
          dados: d,
          atualizado_em: nowIso,
        }))
      ),
      upsertRows(
        "garantias_chamados",
        state.warrantyTickets.map((t) => ({
          id: t.id,
          empresa_id: targetEmpresaId,
          warranty_id: t.warrantyId,
          orgao: t.orgao,
          fornecedor: t.fornecedor,
          status: t.status,
          custo_total: (Number(t.custoManutencao) || 0) + (Number(t.custoSubstituicao) || 0),
          dados: t,
          atualizado_em: nowIso,
        }))
      ),
      upsertRows(
        "catalogo_produtos",
        state.catalogProducts.map((p) => ({
          id: p.id,
          empresa_id: targetEmpresaId,
          codigo_interno: p.codigoInterno || "",
          sku: p.sku || "",
          nome: p.nome,
          categoria: p.categoria || "Geral",
          status: p.status,
          dados: p,
          atualizado_em: nowIso,
        }))
      ),
      upsertRows(
        "documentos_corporativos",
        state.corporateDocs.map((d) => ({
          id: d.id,
          empresa_id: targetEmpresaId,
          categoria: d.categoria,
          pasta: d.pasta,
          titulo: d.titulo,
          status_aprovacao: d.statusAprovacao,
          versao_atual: Number(d.versaoAtual) || 1,
          dados: d,
          atualizado_em: nowIso,
        }))
      ),
      upsertRows(
        "inteligencia_competitiva",
        state.competitiveOutcomes.map((c) => ({
          id: c.id,
          empresa_id: targetEmpresaId,
          licitacao_id: c.licitacaoId || null,
          competitor_nome: c.competitorNome,
          competitor_cnpj: c.competitorCnpj || "",
          venceu_empresa: Boolean(c.venceuEmpresa),
          dados: c,
          atualizado_em: nowIso,
        }))
      ),
      upsertRows(
        "metas_estrategicas",
        state.strategicGoals.map((g) => ({
          id: g.id,
          empresa_id: targetEmpresaId,
          periodo: g.periodo,
          competencia: g.competencia,
          metrica: g.metrica,
          valor_meta: Number(g.valorMeta) || 0,
          dados: g,
          atualizado_em: nowIso,
        }))
      ),
    ]);
  } catch {
    // Non-blocking cloud fallback
  }
}
