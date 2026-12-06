import type { SupabaseClient } from "@supabase/supabase-js";
import { todayLocalISO, toLocalISO } from "../lib/dates";
import {
  createEmptyPriceBankState,
  loadPriceBankStateLocal,
  persistPriceBankStateLocal,
  stableProductSlug,
} from "../lib/priceBank";
import { getSupabaseClient } from "../lib/supabaseClient";
import { getActiveEmpresaId, isMissingTableError } from "./supabaseSync";
import type {
  ActiveRole,
  PriceBankAuditEntry,
  PriceBankProduct,
  PriceBankRecord,
  PriceBankState,
  PriceSourceType,
} from "../types";

export type PriceBankCloudStatus = "synced" | "fallback" | "offline" | "error";

export interface ImportLocalPriceBankResult {
  importedRecords: number;
  updatedProducts: number;
  alreadySynced: number;
  skippedForRole: number;
  totalLocal: number;
}

function normalizeSourceType(raw: unknown): PriceSourceType {
  const s = String(raw || "").trim().toLowerCase();
  if (
    s === "cotado" ||
    s === "contratado" ||
    s === "homologado" ||
    s === "comprado" ||
    s === "estimado"
  ) {
    return s;
  }
  return "cotado";
}

function normalizeAuditAction(raw: unknown): PriceBankAuditEntry["acao"] {
  const a = String(raw || "").trim().toLowerCase();
  if (a === "create" || a === "edit" || a === "validate" || a === "delete" || a === "import") {
    return a;
  }
  return "edit";
}

function normalizeRole(raw: unknown): ActiveRole {
  const r = String(raw || "").trim().toLowerCase();
  if (r === "admin" || r === "financeiro" || r === "tecnico") return r;
  return "tecnico";
}

export function buildFonteIdentificador(rec: Pick<PriceBankRecord, "id" | "manualEntry">): string {
  return rec.manualEntry !== false ? `manual:${rec.id}` : String(rec.id);
}

export function resolveProductIdForRecord(rec: Pick<PriceBankRecord, "productId" | "productName" | "unidade">): string {
  const existing = String(rec.productId || "").trim();
  if (existing) return existing;
  return stableProductSlug(`${rec.productName || "Produto"}|${rec.unidade || "UN"}|||`);
}

export function mapNormalizedRowsToPriceBankState(params: {
  role: ActiveRole;
  produtosRows: Array<Record<string, unknown>>;
  precosRows: Array<Record<string, unknown>>;
  alteracoesRows: Array<Record<string, unknown>>;
}): PriceBankState {
  const isTecnico = params.role === "tecnico";
  const productOverrides: Record<string, Partial<PriceBankProduct>> = {};
  const validatedProductIds: string[] = [];

  for (const row of params.produtosRows) {
    const id = String(row.id || "").trim();
    if (!id) continue;
    const overridesObj =
      row.overrides && typeof row.overrides === "object" && !Array.isArray(row.overrides)
        ? (row.overrides as Partial<PriceBankProduct>)
        : {};
    const validatedBy = row.validated_by ? String(row.validated_by) : undefined;
    const validatedAt = row.validated_at ? String(row.validated_at) : undefined;
    const needsValidation = Boolean(row.needs_human_validation);

    if (!needsValidation && (validatedBy || validatedAt || overridesObj.needsHumanValidation === false)) {
      validatedProductIds.push(id);
    }

    const mergedOverride: Partial<PriceBankProduct> = {
      ...overridesObj,
      needsHumanValidation: needsValidation,
      ...(validatedBy ? { validatedBy } : {}),
      ...(validatedAt ? { validatedAt } : {}),
      ...(row.validation_reason ? { validationReason: String(row.validation_reason) } : {}),
    };
    if (Object.keys(mergedOverride).length > 0) {
      productOverrides[id] = mergedOverride;
    }
  }

  const customRecords: PriceBankRecord[] = [];
  for (const row of params.precosRows) {
    const sourceType = normalizeSourceType(row.tipo_preco);
    if (isTecnico && sourceType === "comprado") continue;

    const id = String(row.id || "").trim();
    if (!id) continue;

    customRecords.push({
      id,
      productId: String(row.produto_id || ""),
      productName: String(row.produto_nome || "Produto"),
      sourceType,
      fornecedorOuOrgao: String(row.fornecedor_ou_orgao || ""),
      cnpjParte: row.cnpj_parte ? String(row.cnpj_parte) : undefined,
      precoUnitario: Number(row.valor_unitario) || 0,
      quantidade: Math.max(1, Number(row.quantidade) || 1),
      unidade: String(row.unidade || "UN"),
      dataColeta: toLocalISO(String(row.data_coleta || "")) || todayLocalISO(),
      uf: String(row.uf || "BR"),
      municipio: String(row.municipio || ""),
      origemReferencia: String(row.fonte || "Registro Manual"),
      origemLink: row.origem_link ? String(row.origem_link) : undefined,
      condicoesPagamento: String(row.condicoes_pagamento || "A combinar"),
      prazoEntrega: String(row.prazo_entrega || "A combinar"),
      freteUnitario: isTecnico ? 0 : Number(row.frete_unitario) || 0,
      impostoPerc: isTecnico ? 0 : Number(row.imposto_perc) || 0,
      custosExtras: isTecnico ? 0 : Number(row.custos_extras) || 0,
      status: String(row.status || "Validado Manualmente"),
      observacao: row.observacao ? String(row.observacao) : undefined,
      manualEntry: row.manual_entry !== false,
      editedBy: row.criado_por ? String(row.criado_por) : undefined,
      editedAt: row.atualizado_em ? String(row.atualizado_em) : undefined,
    });
  }

  const auditTrail: PriceBankAuditEntry[] = [];
  for (const row of params.alteracoesRows) {
    const antes =
      row.antes && typeof row.antes === "object" && !Array.isArray(row.antes)
        ? (row.antes as Record<string, unknown>)
        : null;
    const depois =
      row.depois && typeof row.depois === "object" && !Array.isArray(row.depois)
        ? (row.depois as Record<string, unknown>)
        : null;
    const antesTipo = String(antes?.sourceType || antes?.tipo_preco || "");
    const depoisTipo = String(depois?.sourceType || depois?.tipo_preco || "");
    if (isTecnico && (antesTipo === "comprado" || depoisTipo === "comprado")) {
      continue;
    }

    auditTrail.push({
      id: String(row.id || `alt-${auditTrail.length}`),
      timestamp: String(row.quando || new Date().toISOString()),
      autor: String(row.quem_nome || "Equipe NEXLIC"),
      autorRole: normalizeRole(row.quem_perfil),
      acao: normalizeAuditAction(row.acao),
      recordId: row.preco_observado_id ? String(row.preco_observado_id) : undefined,
      productId: row.produto_id ? String(row.produto_id) : undefined,
      detalhe: String(row.detalhe || ""),
      antes,
      depois,
    });
  }

  return {
    customRecords,
    productOverrides,
    validatedProductIds: Array.from(new Set(validatedProductIds)),
    auditTrail,
  };
}

export async function fetchPriceBankFromSupabaseNormalized(
  role: ActiveRole,
  empresaId?: string,
  providedClient?: SupabaseClient
): Promise<PriceBankState | null> {
  const client = providedClient || getSupabaseClient();
  if (!client) return null;
  const eid = empresaId || getActiveEmpresaId();

  try {
    const [prodRes, obsSafeRes, altRes] = await Promise.all([
      client.from("produtos").select("*").eq("empresa_id", eid),
      client
        .from("precos_observados_seguros")
        .select("*")
        .eq("empresa_id", eid)
        .order("data_coleta", { ascending: false }),
      client
        .from("precos_alteracoes")
        .select("*")
        .eq("empresa_id", eid)
        .order("quando", { ascending: false })
        .limit(200),
    ]);

    if (prodRes.error && isMissingTableError(prodRes.error)) {
      return null;
    }

    let obsRows: Array<Record<string, unknown>> = [];
    if (obsSafeRes.error) {
      if (isMissingTableError(obsSafeRes.error)) {
        // Fallback para tabela direta com filtro RBAC caso a view ainda não exista
        const directRes = await client
          .from("precos_observados")
          .select("*")
          .eq("empresa_id", eid)
          .order("data_coleta", { ascending: false });
        if (directRes.error) {
          if (isMissingTableError(directRes.error)) return null;
          throw new Error(directRes.error.message);
        }
        obsRows = (directRes.data || []) as Array<Record<string, unknown>>;
      } else {
        throw new Error(obsSafeRes.error.message);
      }
    } else {
      obsRows = (obsSafeRes.data || []) as Array<Record<string, unknown>>;
    }

    const produtosRows = (prodRes.data || []) as Array<Record<string, unknown>>;
    const alteracoesRows =
      altRes.error && isMissingTableError(altRes.error)
        ? []
        : ((altRes.data || []) as Array<Record<string, unknown>>);

    const mapped = mapNormalizedRowsToPriceBankState({
      role,
      produtosRows,
      precosRows: obsRows,
      alteracoesRows,
    });

    persistPriceBankStateLocal(mapped);
    return mapped;
  } catch (err) {
    if (isMissingTableError(err)) return null;
    throw err;
  }
}

function buildProductUpsertPayload(params: {
  productId: string;
  nome: string;
  unidade: string;
  categoria?: string;
  descricaoDetalhada?: string;
  override?: Partial<PriceBankProduct>;
  validated?: boolean;
  actorName: string;
  empresaId: string;
}): Record<string, unknown> {
  const ov = params.override || {};
  return {
    id: params.productId,
    empresa_id: params.empresaId,
    nome: ov.nome || params.nome || "Produto",
    descricao_detalhada: ov.descricaoDetalhada || params.descricaoDetalhada || params.nome || "",
    categoria: ov.categoria || params.categoria || "Cadastro Manual",
    marca: ov.marca || "",
    modelo: ov.modelo || "",
    unidade: ov.unidade || params.unidade || "UN",
    sku: ov.sku || "",
    ean: ov.ean || "",
    especificacoes_tecnicas: ov.especificacoesTecnicas || "",
    needs_human_validation: params.validated ? false : Boolean(ov.needsHumanValidation),
    validation_reason: ov.validationReason || null,
    validated_by: ov.validatedBy || (params.validated ? params.actorName : null),
    validated_at: ov.validatedAt || (params.validated ? new Date().toISOString() : null),
    overrides: ov,
    criado_por: params.actorName,
    atualizado_em: new Date().toISOString(),
  };
}

function buildObservedPricePayload(params: {
  rec: PriceBankRecord;
  productId: string;
  actorName: string;
  actorId?: string;
  activeRole: ActiveRole;
  empresaId: string;
}): Record<string, unknown> {
  const isTecnico = params.activeRole === "tecnico";
  return {
    id: params.rec.id,
    empresa_id: params.empresaId,
    produto_id: params.productId,
    produto_nome: params.rec.productName,
    tipo_preco: params.rec.sourceType,
    valor_unitario: Number(params.rec.precoUnitario) || 0,
    quantidade: Math.max(1, Number(params.rec.quantidade) || 1),
    unidade: params.rec.unidade || "UN",
    data_coleta: toLocalISO(params.rec.dataColeta) || todayLocalISO(),
    uf: (params.rec.uf || "BR").toUpperCase().slice(0, 2),
    municipio: params.rec.municipio || "",
    fonte: params.rec.origemReferencia || "Cadastro Manual",
    fonte_identificador: buildFonteIdentificador(params.rec),
    fornecedor_ou_orgao: params.rec.fornecedorOuOrgao || "",
    cnpj_parte: params.rec.cnpjParte || null,
    origem_link: params.rec.origemLink || null,
    condicoes_pagamento: params.rec.condicoesPagamento || "A combinar",
    prazo_entrega: params.rec.prazoEntrega || "A combinar",
    frete_unitario: Number(params.rec.freteUnitario) || 0,
    imposto_perc: isTecnico ? 0 : Number(params.rec.impostoPerc) || 0,
    custos_extras: isTecnico ? 0 : Number(params.rec.custosExtras) || 0,
    status: params.rec.status || "Validado Manualmente",
    observacao: params.rec.observacao || null,
    manual_entry: params.rec.manualEntry !== false,
    criado_por: params.rec.editedBy || params.actorName,
    ...(params.actorId ? { criado_por_id: params.actorId } : {}),
    atualizado_em: params.rec.editedAt || new Date().toISOString(),
  };
}

export async function syncPriceBankActionToSupabase(params: {
  prevState: PriceBankState;
  nextState: PriceBankState;
  activeRole: ActiveRole;
  actorName: string;
  actorId?: string;
  empresaId?: string;
  providedClient?: SupabaseClient;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const client = params.providedClient || getSupabaseClient();
  if (!client) return { ok: false, skipped: true };
  const eid = params.empresaId || getActiveEmpresaId();
  const isTecnico = params.activeRole === "tecnico";

  try {
    const prevById = new Map((params.prevState.customRecords || []).map((r) => [r.id, r]));
    const nextById = new Map((params.nextState.customRecords || []).map((r) => [r.id, r]));

    const upsertRecords: PriceBankRecord[] = [];
    for (const rec of nextById.values()) {
      if (isTecnico && rec.sourceType === "comprado") continue;
      const prev = prevById.get(rec.id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(rec)) {
        upsertRecords.push(rec);
      }
    }

    const removedRecords: PriceBankRecord[] = [];
    for (const [id, rec] of prevById.entries()) {
      if (!nextById.has(id)) {
        if (isTecnico && rec.sourceType === "comprado") continue;
        removedRecords.push(rec);
      }
    }

    // 1. Produtos atualizados/validados ou referenciados pelos registros
    const productPayloadsMap = new Map<string, Record<string, unknown>>();
    const validatedSet = new Set(params.nextState.validatedProductIds || []);

    for (const rec of upsertRecords) {
      const pid = resolveProductIdForRecord(rec);
      productPayloadsMap.set(
        pid,
        buildProductUpsertPayload({
          productId: pid,
          nome: rec.productName,
          unidade: rec.unidade,
          descricaoDetalhada: rec.observacao || rec.productName,
          override: params.nextState.productOverrides?.[pid],
          validated: validatedSet.has(pid),
          actorName: params.actorName,
          empresaId: eid,
        })
      );
    }

    for (const [pid, ov] of Object.entries(params.nextState.productOverrides || {})) {
      const prevOv = params.prevState.productOverrides?.[pid];
      const wasValidated = (params.prevState.validatedProductIds || []).includes(pid);
      const isValidated = validatedSet.has(pid);
      if (JSON.stringify(prevOv) !== JSON.stringify(ov) || wasValidated !== isValidated) {
        productPayloadsMap.set(
          pid,
          buildProductUpsertPayload({
            productId: pid,
            nome: ov.nome || pid,
            unidade: ov.unidade || "UN",
            override: ov,
            validated: isValidated,
            actorName: params.actorName,
            empresaId: eid,
          })
        );
      }
    }

    if (productPayloadsMap.size > 0) {
      const { error } = await client
        .from("produtos")
        .upsert(Array.from(productPayloadsMap.values()), { onConflict: "id" });
      if (error) {
        if (isMissingTableError(error)) return { ok: false, skipped: true };
        return { ok: false, error: error.message };
      }
    }

    // 2. Upsert registros observados
    if (upsertRecords.length > 0) {
      const payloads = upsertRecords.map((rec) =>
        buildObservedPricePayload({
          rec,
          productId: resolveProductIdForRecord(rec),
          actorName: params.actorName,
          actorId: params.actorId,
          activeRole: params.activeRole,
          empresaId: eid,
        })
      );
      const { error } = await client
        .from("precos_observados")
        .upsert(payloads, { onConflict: "empresa_id,tipo_preco,fonte_identificador" });
      if (error) {
        if (isMissingTableError(error)) return { ok: false, skipped: true };
        return { ok: false, error: error.message };
      }
    }

    // 3. Exclusões
    for (const rem of removedRecords) {
      const { error } = await client
        .from("precos_observados")
        .delete()
        .eq("empresa_id", eid)
        .eq("id", rem.id);
      if (error && !isMissingTableError(error)) {
        return { ok: false, error: error.message };
      }
    }

    // 4. Histórico imutável (precos_alteracoes) com antes e depois
    const prevAuditIds = new Set((params.prevState.auditTrail || []).map((a) => a.id));
    const newAudits = (params.nextState.auditTrail || []).filter((a) => !prevAuditIds.has(a.id));

    if (newAudits.length > 0) {
      const altPayloads = newAudits
        .filter((a) => {
          const targetRec = a.recordId
            ? nextById.get(a.recordId) || prevById.get(a.recordId)
            : undefined;
          return !(isTecnico && targetRec?.sourceType === "comprado");
        })
        .map((a) => {
          const beforeRec = a.recordId ? prevById.get(a.recordId) || null : null;
          const afterRec = a.recordId ? nextById.get(a.recordId) || null : null;
          const antesPayload =
            a.antes ??
            (beforeRec
              ? ({ ...beforeRec } as Record<string, unknown>)
              : a.productId && params.prevState.productOverrides?.[a.productId]
                ? ({ ...params.prevState.productOverrides[a.productId] } as Record<string, unknown>)
                : null);
          const depoisPayload =
            a.depois ??
            (afterRec
              ? ({ ...afterRec } as Record<string, unknown>)
              : a.productId && params.nextState.productOverrides?.[a.productId]
                ? ({ ...params.nextState.productOverrides[a.productId] } as Record<string, unknown>)
                : null);

          return {
            id: a.id,
            empresa_id: eid,
            preco_observado_id: a.recordId || null,
            produto_id: a.productId || (afterRec ? resolveProductIdForRecord(afterRec) : null),
            acao: a.acao,
            ...(params.actorId ? { quem_id: params.actorId } : {}),
            quem_nome: a.autor || params.actorName,
            quem_perfil: a.autorRole || params.activeRole,
            quando: a.timestamp || new Date().toISOString(),
            antes: antesPayload,
            depois: depoisPayload,
            detalhe: a.detalhe,
          };
        });

      if (altPayloads.length > 0) {
        const { error } = await client
          .from("precos_alteracoes")
          .upsert(altPayloads, { onConflict: "id", ignoreDuplicates: true });
        if (error && !isMissingTableError(error)) {
          return { ok: false, error: error.message };
        }
      }
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao sincronizar Banco de Preços." };
  }
}

export async function importLocalPriceBankToSupabase(params: {
  activeRole: ActiveRole;
  actorName: string;
  actorId?: string;
  empresaId?: string;
  providedClient?: SupabaseClient;
  localStateOverride?: PriceBankState;
}): Promise<ImportLocalPriceBankResult> {
  const client = params.providedClient || getSupabaseClient();
  if (!client) {
    throw new Error("Conecte-se ao Supabase para importar dados locais para a nuvem.");
  }

  const eid = params.empresaId || getActiveEmpresaId();
  const isTecnico = params.activeRole === "tecnico";
  const local = params.localStateOverride || loadPriceBankStateLocal() || createEmptyPriceBankState();
  const totalLocal = (local.customRecords || []).length;

  const allowedRecords: PriceBankRecord[] = [];
  let skippedForRole = 0;
  for (const rec of local.customRecords || []) {
    if (isTecnico && rec.sourceType === "comprado") {
      skippedForRole += 1;
      continue;
    }
    allowedRecords.push(rec);
  }

  // Checar chaves já existentes para evitar contagem duplicada e informar exatamente o que foi novo
  const { data: existingRows, error: existingErr } = await client
    .from("precos_observados")
    .select("id, tipo_preco, fonte_identificador")
    .eq("empresa_id", eid);

  if (existingErr) {
    if (isMissingTableError(existingErr)) {
      throw new Error(
        "As tabelas do Banco de Preços (produtos / precos_observados) ainda não foram criadas no Supabase. Execute a migração 004_etapa3_fixes_and_price_bank.sql."
      );
    }
    throw new Error(`Erro ao consultar registros existentes no Supabase: ${existingErr.message}`);
  }

  const existingKeys = new Set(
    (existingRows || []).map(
      (r) => `${String((r as Record<string, unknown>).tipo_preco || "")}::${String((r as Record<string, unknown>).fonte_identificador || "")}`
    )
  );

  // Deduplicar também internamente por (tipo_preco, fonte_identificador)
  const dedupedRecords: PriceBankRecord[] = [];
  const seenLocalKeys = new Set<string>();
  let alreadySynced = 0;
  let newRecordsCount = 0;

  for (const rec of allowedRecords) {
    const fonteId = buildFonteIdentificador(rec);
    const key = `${rec.sourceType}::${fonteId}`;
    if (seenLocalKeys.has(key)) continue;
    seenLocalKeys.add(key);

    if (existingKeys.has(key)) {
      alreadySynced += 1;
    } else {
      newRecordsCount += 1;
      dedupedRecords.push(rec);
    }
  }

  const productPayloadsMap = new Map<string, Record<string, unknown>>();
  const validatedSet = new Set(local.validatedProductIds || []);

  for (const rec of dedupedRecords) {
    const pid = resolveProductIdForRecord(rec);
    productPayloadsMap.set(
      pid,
      buildProductUpsertPayload({
        productId: pid,
        nome: rec.productName,
        unidade: rec.unidade,
        descricaoDetalhada: rec.observacao || rec.productName,
        override: local.productOverrides?.[pid],
        validated: validatedSet.has(pid),
        actorName: params.actorName,
        empresaId: eid,
      })
    );
  }

  for (const [pid, ov] of Object.entries(local.productOverrides || {})) {
    if (!productPayloadsMap.has(pid)) {
      productPayloadsMap.set(
        pid,
        buildProductUpsertPayload({
          productId: pid,
          nome: ov.nome || pid,
          unidade: ov.unidade || "UN",
          override: ov,
          validated: validatedSet.has(pid),
          actorName: params.actorName,
          empresaId: eid,
        })
      );
    }
  }

  let updatedProducts = 0;
  if (productPayloadsMap.size > 0) {
    const prods = Array.from(productPayloadsMap.values());
    const { error: prodErr } = await client
      .from("produtos")
      .upsert(prods, { onConflict: "id" });
    if (prodErr) {
      throw new Error(`Erro ao salvar produtos na nuvem: ${prodErr.message}`);
    }
    updatedProducts = prods.length;
  }

  if (dedupedRecords.length > 0) {
    const obsPayloads = dedupedRecords.map((rec) =>
      buildObservedPricePayload({
        rec,
        productId: resolveProductIdForRecord(rec),
        actorName: params.actorName,
        actorId: params.actorId,
        activeRole: params.activeRole,
        empresaId: eid,
      })
    );
    const { error: obsErr } = await client
      .from("precos_observados")
      .upsert(obsPayloads, { onConflict: "empresa_id,tipo_preco,fonte_identificador", ignoreDuplicates: true });
    if (obsErr) {
      throw new Error(`Erro ao importar preços para precos_observados: ${obsErr.message}`);
    }
  }

  if (newRecordsCount > 0 || updatedProducts > 0) {
    const { error: altErr } = await client.from("precos_alteracoes").insert({
      id: `pb-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      empresa_id: eid,
      acao: "import",
      ...(params.actorId ? { quem_id: params.actorId } : {}),
      quem_nome: params.actorName,
      quem_perfil: params.activeRole,
      quando: new Date().toISOString(),
      antes: null,
      depois: {
        importedRecords: newRecordsCount,
        updatedProducts,
        alreadySynced,
        skippedForRole,
      },
      detalhe: `Importação local -> nuvem concluída (${newRecordsCount} novo(s), ${alreadySynced} já sincronizado(s)).`,
    });
    if (altErr && !isMissingTableError(altErr)) {
      console.warn("[NEXLIC PriceBank] Falha ao registrar evento de importação:", altErr.message);
    }
  }

  return {
    importedRecords: newRecordsCount,
    updatedProducts,
    alreadySynced,
    skippedForRole,
    totalLocal,
  };
}
