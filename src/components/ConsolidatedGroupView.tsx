import { useCallback, useEffect, useState } from "react";
import { Building2, Info, Loader2, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatCurrency } from "../data/seed";
import { getSupabaseClient } from "../lib/supabaseClient";
import type { ActiveRole, EmpresaOption, TabId } from "../types";

export interface ConsolidatedEmpresaRow {
  empresa_id: string;
  nome_empresa: string;
  cnpj: string;
  total_licitacoes: number;
  licitacoes_vencidas: number;
  valor_estimado_licitacoes: number;
  faturamento_nfe: number;
  contas_receber_aberto: number;
  contas_pagar_aberto: number;
  itens_estoque: number;
  atas_vigentes?: number;
}

interface ConsolidatedGroupViewProps {
  activeRole: ActiveRole;
  empresas: EmpresaOption[];
  activeEmpresaId: string;
  onSwitchEmpresa: (empresaId: string) => void;
  onNavigateTab: (tab: TabId) => void;
}

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";
const CONFIG_ID_PREFIXES = ["cfg-", "offer-analysis-"];

export function isMissingRpcFunctionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = String(rec.code || "").trim().toUpperCase();
  const combined = `${String(rec.message || "")} ${String(rec.details || "")} ${String(
    rec.hint || ""
  )}`;
  return (
    code === "PGRST202" ||
    code === "42883" ||
    /could not find the function|schema cache|function .* does not exist/i.test(combined)
  );
}

export function normalizeRpcConsolidatedRows(rawRows: unknown[]): ConsolidatedEmpresaRow[] {
  return rawRows
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
    .map((r) => ({
      empresa_id: String(r.empresa_id || ""),
      nome_empresa: String(r.nome_empresa || r.nome || r.razao_social || "Empresa"),
      cnpj: String(r.cnpj || "-"),
      total_licitacoes: Number(r.total_licitacoes) || 0,
      licitacoes_vencidas: Number(r.licitacoes_vencidas ?? r.total_vencidas) || 0,
      valor_estimado_licitacoes:
        Number(r.valor_estimado_licitacoes ?? r.valor_contratado) || 0,
      faturamento_nfe: Number(r.faturamento_nfe) || 0,
      contas_receber_aberto: Number(r.contas_receber_aberto) || 0,
      contas_pagar_aberto: Number(r.contas_pagar_aberto) || 0,
      itens_estoque: Number(r.itens_estoque) || 0,
      atas_vigentes: r.atas_vigentes !== undefined ? Number(r.atas_vigentes) || 0 : undefined,
    }))
    .filter((r) => Boolean(r.empresa_id));
}

export async function buildRlsConsolidatedFallback(
  client: SupabaseClient,
  knownEmpresas: EmpresaOption[],
  activeEmpresaId: string
): Promise<ConsolidatedEmpresaRow[]> {
  const safeSelect = async (
    table: string,
    columns = "*"
  ): Promise<Array<Record<string, unknown>>> => {
    try {
      const { data, error } = await client.from(table).select(columns);
      if (error || !Array.isArray(data)) return [];
      return data as unknown as Array<Record<string, unknown>>;
    } catch {
      return [];
    }
  };

  const [
    empresasRows,
    licitacoesDsRows,
    licitacoesLegacyRows,
    atasRows,
    nfesEmitidasRows,
    notasFiscaisRows,
    financeiroRows,
    estoqueRows,
  ] = await Promise.all([
    safeSelect("empresas", "id, nome, razao_social, cnpj, ativo"),
    safeSelect("licitacoes_data_show", "id, empresa_id, dados"),
    safeSelect(
      "licitacoes",
      "id, empresa_id, resultado, valor_estimado, valor_final_vencedor"
    ),
    safeSelect("atas_contratos", "id, empresa_id, status, valor_global"),
    safeSelect("nfes_emitidas", "id, empresa_id, status, valor_total"),
    safeSelect("notas_fiscais", "id, empresa_id, status_recebimento, valor_venda"),
    safeSelect("financeiro_lancamentos", "id, empresa_id, dados"),
    safeSelect("estoque_itens", "id, empresa_id"),
  ]);

  const bucketMap = new Map<string, ConsolidatedEmpresaRow>();
  const ensureBucket = (
    empresaId: string,
    meta?: { nome?: string; cnpj?: string }
  ): ConsolidatedEmpresaRow => {
    const id = empresaId || activeEmpresaId || DEFAULT_EMPRESA_ID;
    const existing = bucketMap.get(id);
    if (existing) {
      if (meta?.nome && (!existing.nome_empresa || existing.nome_empresa === "Empresa")) {
        existing.nome_empresa = meta.nome;
      }
      if (meta?.cnpj && (!existing.cnpj || existing.cnpj === "-")) {
        existing.cnpj = meta.cnpj;
      }
      return existing;
    }
    const created: ConsolidatedEmpresaRow = {
      empresa_id: id,
      nome_empresa: meta?.nome || "Empresa",
      cnpj: meta?.cnpj || "-",
      total_licitacoes: 0,
      licitacoes_vencidas: 0,
      valor_estimado_licitacoes: 0,
      faturamento_nfe: 0,
      contas_receber_aberto: 0,
      contas_pagar_aberto: 0,
      itens_estoque: 0,
      atas_vigentes: 0,
    };
    bucketMap.set(id, created);
    return created;
  };

  for (const emp of knownEmpresas) {
    ensureBucket(emp.id, { nome: emp.nome || emp.razaoSocial, cnpj: emp.cnpj });
  }
  for (const row of empresasRows) {
    const id = String(row.id || "");
    if (!id) continue;
    ensureBucket(id, {
      nome: String(row.nome || row.razao_social || "Empresa"),
      cnpj: String(row.cnpj || "-"),
    });
  }

  const tenderSource = licitacoesDsRows.length > 0 ? licitacoesDsRows : licitacoesLegacyRows;
  for (const row of tenderSource) {
    const empId = String(row.empresa_id || activeEmpresaId || DEFAULT_EMPRESA_ID);
    const bucket = ensureBucket(empId);
    const dados = (row.dados && typeof row.dados === "object"
      ? (row.dados as Record<string, unknown>)
      : row) as Record<string, unknown>;
    const resultado = String(dados.resultado ?? row.resultado ?? "");
    const valorFinal = Number(dados.valorFinalVencedor ?? row.valor_final_vencedor ?? 0) || 0;
    const valorEst = Number(dados.valorEstimado ?? row.valor_estimado ?? 0) || 0;
    bucket.total_licitacoes += 1;
    if (resultado === "Vencida" || resultado === "Ganho / Homologado") {
      bucket.licitacoes_vencidas += 1;
    }
    bucket.valor_estimado_licitacoes += valorFinal > 0 ? valorFinal : valorEst;
  }

  for (const row of atasRows) {
    const empId = String(row.empresa_id || activeEmpresaId || DEFAULT_EMPRESA_ID);
    const bucket = ensureBucket(empId);
    const status = String(row.status || "Vigente");
    if (/vigente|ativa/i.test(status)) {
      bucket.atas_vigentes = (bucket.atas_vigentes || 0) + 1;
    }
  }

  const useNfesEmitidas = nfesEmitidasRows.length > 0;
  if (useNfesEmitidas) {
    for (const row of nfesEmitidasRows) {
      if (String(row.status || "") === "Cancelada") continue;
      const empId = String(row.empresa_id || activeEmpresaId || DEFAULT_EMPRESA_ID);
      const bucket = ensureBucket(empId);
      bucket.faturamento_nfe += Number(row.valor_total) || 0;
    }
  } else {
    for (const row of notasFiscaisRows) {
      if (String(row.status_recebimento || "") === "Cancelada") continue;
      const empId = String(row.empresa_id || activeEmpresaId || DEFAULT_EMPRESA_ID);
      const bucket = ensureBucket(empId);
      bucket.faturamento_nfe += Number(row.valor_venda) || 0;
    }
  }

  for (const row of financeiroRows) {
    const idStr = String(row.id || "");
    if (CONFIG_ID_PREFIXES.some((prefix) => idStr.startsWith(prefix))) continue;
    const dados = (row.dados && typeof row.dados === "object"
      ? (row.dados as Record<string, unknown>)
      : {}) as Record<string, unknown>;
    if (dados.recordKind) continue;
    const status = String(dados.status || "Pendente");
    if (status === "Liquidado" || status === "Cancelado") continue;
    const tipo = dados.tipo === "pagar" ? "pagar" : "receber";
    const valor = Number(dados.valor) || 0;
    const empId = String(row.empresa_id || activeEmpresaId || DEFAULT_EMPRESA_ID);
    const bucket = ensureBucket(empId);
    if (tipo === "pagar") {
      bucket.contas_pagar_aberto += valor;
    } else {
      bucket.contas_receber_aberto += valor;
    }
  }

  for (const row of estoqueRows) {
    const empId = String(row.empresa_id || activeEmpresaId || DEFAULT_EMPRESA_ID);
    const bucket = ensureBucket(empId);
    bucket.itens_estoque += 1;
  }

  return Array.from(bucketMap.values());
}

export function ConsolidatedGroupView({
  activeRole,
  empresas,
  activeEmpresaId,
  onSwitchEmpresa,
  onNavigateTab,
}: ConsolidatedGroupViewProps) {
  const [rows, setRows] = useState<ConsolidatedEmpresaRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [usingRlsFallback, setUsingRlsFallback] = useState(false);

  const loadConsolidated = useCallback(async () => {
    if (activeRole !== "admin") return;
    const client = getSupabaseClient();
    if (!client) {
      setRpcError("Conecte-se ao Supabase para consolidar todas as empresas do grupo.");
      return;
    }
    setLoading(true);
    setRpcError(null);
    setUsingRlsFallback(false);
    try {
      const { data, error } = await client.rpc("admin_consolidated_empresa_summary");
      if (error) {
        if (isMissingRpcFunctionError(error)) {
          const fallbackRows = await buildRlsConsolidatedFallback(
            client,
            empresas,
            activeEmpresaId
          );
          setRows(fallbackRows);
          setUsingRlsFallback(true);
          return;
        }
        setRpcError(`Não foi possível carregar o consolidado (${error.message}).`);
        return;
      }
      setRows(Array.isArray(data) ? normalizeRpcConsolidatedRows(data) : []);
    } catch (err) {
      if (isMissingRpcFunctionError(err)) {
        const fallbackRows = await buildRlsConsolidatedFallback(
          client,
          empresas,
          activeEmpresaId
        );
        setRows(fallbackRows);
        setUsingRlsFallback(true);
        return;
      }
      setRpcError(err instanceof Error ? err.message : "Erro ao carregar consolidado.");
    } finally {
      setLoading(false);
    }
  }, [activeRole, activeEmpresaId, empresas]);

  useEffect(() => {
    void loadConsolidated();
  }, [loadConsolidated]);

  if (activeRole !== "admin") {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
        <Lock className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-sm font-extrabold text-slate-900">
          Consolidado do Grupo Exclusivo para Administradores
        </h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          A visão consolidada intercompany (Matriz e Filiais) é protegida por RBAC e restrita a
          Administradores.
        </p>
      </div>
    );
  }

  const totalLicitacoes = rows.reduce((a, r) => a + (Number(r.total_licitacoes) || 0), 0);
  const totalVencidas = rows.reduce((a, r) => a + (Number(r.licitacoes_vencidas) || 0), 0);
  const totalFaturado = rows.reduce((a, r) => a + (Number(r.faturamento_nfe) || 0), 0);
  const totalReceber = rows.reduce((a, r) => a + (Number(r.contas_receber_aberto) || 0), 0);

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="bg-gradient-to-r from-[#041128] via-[#0A2048] to-[#0D2E66] text-white rounded-2xl p-6 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#00D4AA] text-xs font-extrabold uppercase tracking-wider">
              <Building2 className="w-4 h-4" />
              M15 — Visão Consolidada Multiempresa (Grupo Empresarial)
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Holding & Filiais — Isolamento por Tenant + Consolidado Admin
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Compare desempenho comercial, licitações, faturamento NF-e e estoque entre todas as
              empresas vinculadas ao grupo, mantendo isolamento operacional por empresa ativa.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadConsolidated()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              Atualizar Consolidado
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("perfil-usuarios")}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#00D4AA]" />
              Gerenciar Permissões por Empresa
            </button>
          </div>
        </div>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">Empresas no Grupo</span>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {Math.max(empresas.length, rows.length)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Total Licitações (Grupo)
          </span>
          <p className="text-2xl font-extrabold text-[#0077FF] mt-1 tabular-nums">
            {totalLicitacoes}{" "}
            <span className="text-xs font-bold text-emerald-700">({totalVencidas} vencidas)</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Faturamento NF-e Grupo
          </span>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {formatCurrency(totalFaturado)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Recebíveis Abertos Grupo
          </span>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
            {formatCurrency(totalReceber)}
          </p>
        </div>
      </div>

      {usingRlsFallback && !rpcError && (
        <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200 text-xs text-slate-700 flex items-center gap-2.5">
          <Info className="w-4 h-4 text-[#005FCC] shrink-0" />
          <span>
            Consolidado montado automaticamente via leitura direta das tabelas autorizadas pelo RLS.
            Para somar todas as filiais simultaneamente em uma única chamada, aplique a migration{" "}
            <code className="font-mono font-semibold">007_master_ecosystem_evolution.sql</code> no
            SQL Editor do Supabase.
          </span>
        </div>
      )}

      {rpcError && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
          {rpcError}
        </div>
      )}

      {/* TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-slate-900">
            Comparativo por Unidade / CNPJ
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Empresa</th>
                <th className="px-4 py-3">CNPJ</th>
                <th className="px-4 py-3 text-right">Licitações (Venc.)</th>
                <th className="px-4 py-3 text-right">Faturamento NF-e</th>
                <th className="px-4 py-3 text-right">A Receber</th>
                <th className="px-4 py-3 text-right">A Pagar</th>
                <th className="px-4 py-3 text-right">Itens Estoque</th>
                <th className="px-4 py-3 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(rows.length > 0
                ? rows
                : empresas.map((e) => ({
                    empresa_id: e.id,
                    nome_empresa: e.nome,
                    cnpj: e.cnpj || "-",
                    total_licitacoes: 0,
                    licitacoes_vencidas: 0,
                    valor_estimado_licitacoes: 0,
                    faturamento_nfe: 0,
                    contas_receber_aberto: 0,
                    contas_pagar_aberto: 0,
                    itens_estoque: 0,
                  }))
              ).map((r) => {
                const isActive = r.empresa_id === activeEmpresaId;
                return (
                  <tr key={r.empresa_id} className={isActive ? "bg-blue-50/50" : ""}>
                    <td className="px-4 py-3 font-extrabold text-slate-900">
                      {r.nome_empresa}
                      {isActive && (
                        <span className="ml-2 text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#0077FF] text-white">
                          Ativa
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">{r.cnpj || "-"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {r.total_licitacoes} ({r.licitacoes_vencidas})
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {formatCurrency(r.faturamento_nfe)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-700">
                      {formatCurrency(r.contas_receber_aberto)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-rose-700">
                      {formatCurrency(r.contas_pagar_aberto)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.itens_estoque}</td>
                    <td className="px-4 py-3 text-right">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            onSwitchEmpresa(r.empresa_id);
                            onNavigateTab("dashboard");
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                        >
                          Acessar Tenant
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
