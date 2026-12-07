export const DEFAULT_TENANT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";

/**
 * Isolamento estrito Multiempresa (M15) para persistência local.
 * Cada empresa tem seu próprio namespace em localStorage (`${baseKey}__${empresaId}`).
 * Chaves legadas sem sufixo só são migradas automaticamente para a empresa Matriz padrão,
 * impedindo vazamento de dados financeiros/licitações ao trocar para uma segunda empresa.
 */
export function getTenantStorageKey(baseKey: string, empresaId?: string): string {
  const cleanEmpresa = (empresaId || DEFAULT_TENANT_EMPRESA_ID).trim() || DEFAULT_EMPRESA_ID_FALLBACK;
  return `${baseKey}__${cleanEmpresa}`;
}

const DEFAULT_EMPRESA_ID_FALLBACK = DEFAULT_TENANT_EMPRESA_ID;

export function readTenantLocalRaw(baseKey: string, empresaId?: string): string | null {
  try {
    const cleanEmpresa = (empresaId || DEFAULT_TENANT_EMPRESA_ID).trim() || DEFAULT_TENANT_EMPRESA_ID;
    const scopedKey = `${baseKey}__${cleanEmpresa}`;
    const scopedValue = window.localStorage.getItem(scopedKey);
    if (scopedValue !== null) return scopedValue;

    // Fallback seguro apenas para a Matriz padrão a partir da chave legada global
    if (cleanEmpresa === DEFAULT_TENANT_EMPRESA_ID) {
      const legacy = window.localStorage.getItem(baseKey);
      if (legacy !== null) {
        window.localStorage.setItem(scopedKey, legacy);
        return legacy;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function readTenantLocalJson<T>(baseKey: string, fallback: T, empresaId?: string): T {
  try {
    const raw = readTenantLocalRaw(baseKey, empresaId);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeTenantLocalJson<T>(baseKey: string, value: T, empresaId?: string): void {
  try {
    const scopedKey = getTenantStorageKey(baseKey, empresaId);
    window.localStorage.setItem(scopedKey, JSON.stringify(value));
  } catch {
    // non-fatal storage quota fallback
  }
}
