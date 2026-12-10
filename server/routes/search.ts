import { Router } from "express";
import { requireAuth } from "../middleware/auth.ts";
import type { AuthenticatedRequest, UserRole } from "../types.ts";

export interface ServerGlobalSearchItem {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  tab:
    | "analisador"
    | "sala-lances"
    | "fornecedores"
    | "atas"
    | "catalogo-produtos"
    | "inteligencia"
    | "recursos-impugnacoes";
  tenderId?: string;
  source: "server";
}

/**
 * Remove operadores de filtro PostgREST e caracteres perigosos da string de busca,
 * limitando o tamanho para evitar abuso em consultas `.or(...ilike...)`.
 */
export function sanitizeSearchFilterTerm(raw: string): string {
  return String(raw || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[%*(),.'"\\;`]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/**
 * Mascara valores monetários e restringe itens sensíveis caso o usuário tenha perfil 'tecnico'.
 */
export function maskSearchItemForRole(
  item: ServerGlobalSearchItem,
  role: UserRole
): ServerGlobalSearchItem {
  if (role !== "tecnico") return item;
  const scrubCurrency = (txt: string) =>
    txt.replace(/R\$\s*[\d.,]+/gi, "Valor restrito");
  return {
    ...item,
    title: scrubCurrency(item.title),
    subtitle: scrubCurrency(item.subtitle),
  };
}

export function createSearchRouter(): Router {
  const router = Router();

  router.get("/search", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const rawQ = typeof req.query.q === "string" ? req.query.q : "";
      const term = sanitizeSearchFilterTerm(rawQ);
      if (term.length < 2) {
        res.json({ query: term, results: [] });
        return;
      }

    const supabase = req.supabaseClient;
    const empresaId =
      req.authUser?.empresaId || "00000000-0000-0000-0000-000000000001";
    const role: UserRole = req.authUser?.role || "tecnico";

    if (!supabase) {
      res.json({ query: term, results: [] });
      return;
    }

    const like = `%${term}%`;

    const queryTenders = async (): Promise<ServerGlobalSearchItem[]> => {
      const primary = await supabase
        .from("licitacoes_data_show")
        .select("id, numero_pregao, orgao, status, dados")
        .eq("empresa_id", empresaId)
        .or(`numero_pregao.ilike.${like},orgao.ilike.${like},status.ilike.${like}`)
        .limit(8);

      let rows = primary.data;
      if (primary.error) {
        const fallback = await supabase
          .from("licitacoes")
          .select("id, numero_pregao, orgao, status, dados")
          .eq("empresa_id", empresaId)
          .or(`numero_pregao.ilike.${like},orgao.ilike.${like},status.ilike.${like}`)
          .limit(8);
        rows = fallback.data;
      }

      if (!Array.isArray(rows)) return [];
      return rows.map((row: Record<string, unknown>) => {
        const dados = (row.dados && typeof row.dados === "object"
          ? row.dados
          : {}) as Record<string, unknown>;
        const status = String(row.status || dados.status || "");
        const objeto = String(dados.objeto || status || "Licitação");
        const num = String(row.numero_pregao || dados.numeroPregao || "Processo");
        const orgao = String(row.orgao || dados.orgao || "Órgão Público");
        return {
          id: String(row.id || ""),
          title: `${num} — ${orgao}`,
          subtitle: objeto,
          category: "Licitação",
          tab: status === "Aprovado para Disputa" ? "sala-lances" : "analisador",
          tenderId: String(row.id || ""),
          source: "server" as const,
        };
      });
    };

    const querySuppliers = async (): Promise<ServerGlobalSearchItem[]> => {
      const { data, error } = await supabase
        .from("fornecedores")
        .select("id, razao_social, nome_fantasia, cnpj, categoria")
        .eq("empresa_id", empresaId)
        .or(
          `razao_social.ilike.${like},nome_fantasia.ilike.${like},cnpj.ilike.${like},categoria.ilike.${like}`
        )
        .limit(8);

      if (error || !Array.isArray(data)) return [];
      return data.map((row: Record<string, unknown>) => ({
        id: String(row.id || ""),
        title: String(row.nome_fantasia || row.razao_social || "Fornecedor"),
        subtitle: `${String(row.cnpj || "Sem CNPJ")} • ${String(row.categoria || "Geral")}`,
        category: "Fornecedor",
        tab: "fornecedores" as const,
        source: "server" as const,
      }));
    };

    const queryAtas = async (): Promise<ServerGlobalSearchItem[]> => {
      const { data, error } = await supabase
        .from("atas_contratos")
        .select("id, numero_ata, numero_pregao, orgao, objeto, status")
        .eq("empresa_id", empresaId)
        .or(
          `numero_ata.ilike.${like},numero_pregao.ilike.${like},orgao.ilike.${like},objeto.ilike.${like}`
        )
        .limit(8);

      if (error || !Array.isArray(data)) return [];
      return data.map((row: Record<string, unknown>) => ({
        id: String(row.id || ""),
        title: `${String(row.numero_ata || row.numero_pregao || "Ata")} — ${String(
          row.orgao || "Órgão"
        )}`,
        subtitle: `${String(row.objeto || "Ata de Registro de Preços")} • ${String(
          row.status || "Vigente"
        )}`,
        category: "Ata / Contrato",
        tab: "atas" as const,
        source: "server" as const,
      }));
    };

    const queryCatalog = async (): Promise<ServerGlobalSearchItem[]> => {
      const { data, error } = await supabase
        .from("catalogo_produtos")
        .select("id, codigo_interno, sku, nome, categoria, status")
        .eq("empresa_id", empresaId)
        .or(
          `nome.ilike.${like},sku.ilike.${like},codigo_interno.ilike.${like},categoria.ilike.${like}`
        )
        .limit(6);

      if (error || !Array.isArray(data)) return [];
      return data.map((row: Record<string, unknown>) => ({
        id: String(row.id || ""),
        title: `${String(row.sku || row.codigo_interno || "SKU")} — ${String(
          row.nome || "Produto"
        )}`,
        subtitle: `${String(row.categoria || "Catálogo")} • ${String(row.status || "Ativo")}`,
        category: "Catálogo",
        tab: "catalogo-produtos" as const,
        source: "server" as const,
      }));
    };

    const queryPriceBankProducts = async (): Promise<ServerGlobalSearchItem[]> => {
      const { data, error } = await supabase
        .from("produtos")
        .select("id, nome, sku, marca, categoria, unidade")
        .eq("empresa_id", empresaId)
        .or(`nome.ilike.${like},sku.ilike.${like},marca.ilike.${like},categoria.ilike.${like}`)
        .limit(6);

      if (error || !Array.isArray(data)) return [];
      return data.map((row: Record<string, unknown>) => ({
        id: String(row.id || ""),
        title: `${String(row.nome || "Item")} (${String(row.marca || "Sem marca")})`,
        subtitle: `${String(row.sku || row.unidade || "")} • ${String(
          row.categoria || "Banco de Preços"
        )}`,
        category: "Banco de Preços",
        tab: "inteligencia" as const,
        source: "server" as const,
      }));
    };

    const queryPenalties = async (): Promise<ServerGlobalSearchItem[]> => {
      const { data, error } = await supabase
        .from("penalidades")
        .select("id, tipo, orgao, contrato_ref, status")
        .eq("empresa_id", empresaId)
        .or(`orgao.ilike.${like},contrato_ref.ilike.${like},tipo.ilike.${like}`)
        .limit(5);

      if (error || !Array.isArray(data)) return [];
      return data.map((row: Record<string, unknown>) => ({
        id: String(row.id || ""),
        title: `Penalidade (${String(row.tipo || "Ocorrência")}) — ${String(
          row.orgao || "Órgão"
        )}`,
        subtitle: `${String(row.contrato_ref || "Sem contrato")} • ${String(
          row.status || "em prazo"
        )}`,
        category: "Penalidade",
        tab: "recursos-impugnacoes" as const,
        source: "server" as const,
      }));
    };

    const settled = await Promise.allSettled([
      queryTenders(),
      querySuppliers(),
      queryAtas(),
      queryCatalog(),
      queryPriceBankProducts(),
      queryPenalties(),
    ]);

    const seen = new Set<string>();
    const results: ServerGlobalSearchItem[] = [];

    for (const part of settled) {
      if (part.status !== "fulfilled") continue;
      for (const rawItem of part.value) {
        if (!rawItem.id) continue;
        const key = `${rawItem.category}:${rawItem.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push(maskSearchItemForRole(rawItem, role));
        if (results.length >= 30) break;
      }
      if (results.length >= 30) break;
    }

      res.json({ query: term, results });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Erro na busca global: ${err.message}`
            : "Erro interno ao executar busca global.",
      });
    }
  });

  return router;
}
