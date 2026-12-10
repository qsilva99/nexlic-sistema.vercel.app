import type { AuthenticatedRequest } from "../types.ts";

export const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveAuthorizedEmpresaId(
  req: AuthenticatedRequest,
  explicitEmpresaId?: unknown
): Promise<
  | { ok: true; empresaId: string }
  | { ok: false; status: 400 | 403 | 503; error: string }
> {
  const userEmpresaId = String(req.authUser?.empresaId || "").trim();
  const fallbackEmpresaId = UUID_REGEX.test(userEmpresaId)
    ? userEmpresaId
    : DEFAULT_EMPRESA_ID;

  const rawHeader = req.headers?.["x-empresa-id"];
  const candidateRaw =
    explicitEmpresaId !== undefined && explicitEmpresaId !== null && String(explicitEmpresaId).trim() !== ""
      ? String(explicitEmpresaId).trim()
      : typeof rawHeader === "string" && rawHeader.trim() !== ""
        ? rawHeader.trim()
        : "";

  if (!candidateRaw) {
    return { ok: true, empresaId: fallbackEmpresaId };
  }

  if (!UUID_REGEX.test(candidateRaw)) {
    return {
      ok: false,
      status: 400,
      error: "Identificador empresaId inválido (formato UUID obrigatório).",
    };
  }

  if (userEmpresaId && candidateRaw.toLowerCase() === userEmpresaId.toLowerCase()) {
    return { ok: true, empresaId: candidateRaw };
  }

  if (!req.supabaseClient) {
    return {
      ok: false,
      status: 503,
      error: "Cliente Supabase autenticado indisponível para validar empresa.",
    };
  }

  try {
    const { data, error } = await req.supabaseClient
      .from("empresas")
      .select("id")
      .eq("id", candidateRaw)
      .maybeSingle();

    if (error || !data?.id) {
      return {
        ok: false,
        status: 403,
        error: "Acesso negado: você não possui vínculo ativo com a empresa informada.",
      };
    }

    return { ok: true, empresaId: String(data.id) };
  } catch {
    return {
      ok: false,
      status: 403,
      error: "Não foi possível confirmar permissão de acesso para a empresa informada.",
    };
  }
}
