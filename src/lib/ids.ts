/**
 * Gerador padronizado de identificadores UUID para todo o NEXLIC.
 * Usa exclusivamente crypto.randomUUID() sem fallbacks inseguros.
 */
export function newId(prefix?: string): string {
  const uuid = globalThis.crypto.randomUUID();
  return prefix ? `${prefix}-${uuid}` : uuid;
}
