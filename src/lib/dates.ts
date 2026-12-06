export const NEXLIC_TIMEZONE = "America/Bahia";

const YMD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const YMD_PREFIX_REGEX = /^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/;

const bahiaDatePartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: NEXLIC_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const bahiaDateTimePartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: NEXLIC_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const bahiaDisplayDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: NEXLIC_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const bahiaDisplayShortDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: NEXLIC_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
});

const bahiaDisplayDateTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: NEXLIC_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function extractParts(formatter: Intl.DateTimeFormat, date: Date): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") {
      parts[part.type] = part.value;
    }
  }
  return parts;
}

function validateYmd(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Faz parsing estrito de uma data "YYYY-MM-DD" para 00:00:00.000 em America/Bahia (UTC-3 fixo).
 * Retorna null se o formato ou data de calendário (ex: 2026-02-31) for inválido.
 */
export function parseLocalDate(ymd: string): Date | null {
  if (typeof ymd !== "string") return null;
  const trimmed = ymd.trim();
  const match = YMD_REGEX.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!validateYmd(year, month, day)) return null;

  // America/Bahia é UTC-3 sem horário de verão: 00:00:00-03:00 == 03:00:00 UTC.
  return new Date(Date.UTC(year, month - 1, day, 3, 0, 0, 0));
}

/**
 * Faz parsing de "YYYY-MM-DD" para 23:59:59.999 em America/Bahia (UTC-3).
 */
export function parseLocalDateEndOfDay(ymd: string): Date | null {
  const start = parseLocalDate(ymd);
  if (!start) return null;
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

/**
 * Faz parsing seguro de datas livres (YYYY-MM-DD, ISO com horário, ou timestamp).
 * Para strings YYYY-MM-DD puras, evita deslocamento UTC usando parseLocalDate.
 */
export function parseDateSafe(input: Date | string | number | null | undefined): Date | null {
  if (input === null || input === undefined || input === "") return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : new Date(input.getTime());
  }
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const trimmed = String(input).trim();
  if (!trimmed) return null;
  if (YMD_REGEX.test(trimmed)) {
    return parseLocalDate(trimmed);
  }
  // Strings tipo "YYYY-MM-DDTHH:mm" sem offset devem ser interpretadas em America/Bahia (-03:00).
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(trimmed)) {
    const normalized = trimmed.replace(" ", "T");
    const withSeconds = normalized.length === 16 ? `${normalized}:00` : normalized;
    const d = new Date(`${withSeconds}-03:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Converte Date, timestamp ou string de data para "YYYY-MM-DD" no fuso America/Bahia.
 */
export function toLocalISO(input: Date | string | number = new Date()): string {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (YMD_REGEX.test(trimmed)) {
      return parseLocalDate(trimmed) ? trimmed : "";
    }
    const parsed = parseDateSafe(trimmed);
    if (!parsed) {
      const prefix = YMD_PREFIX_REGEX.exec(trimmed);
      if (prefix && parseLocalDate(prefix[1])) return prefix[1];
      return "";
    }
    const parts = extractParts(bahiaDatePartsFormatter, parsed);
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const parts = extractParts(bahiaDatePartsFormatter, d);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Retorna a data de hoje no formato "YYYY-MM-DD" em America/Bahia (UTC-3).
 */
export function todayLocalISO(now: Date = new Date()): string {
  return toLocalISO(now);
}

/**
 * Retorna a data de hoje no formato compacto "YYYYMMDD" em America/Bahia.
 */
export function toCompactYmd(input: Date | string = new Date()): string {
  const iso = toLocalISO(input);
  return iso ? iso.replace(/-/g, "") : "";
}

/**
 * Formata Date/timestamp/string como "YYYY-MM-DDTHH:mm" em America/Bahia para inputs datetime-local.
 */
export function toDatetimeLocalValue(input: Date | string | number = new Date()): string {
  const d = parseDateSafe(input);
  if (!d) return "";
  const parts = extractParts(bahiaDateTimePartsFormatter, d);
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`;
}

/**
 * Retorna a hora atual "HH:mm" em America/Bahia.
 */
export function nowLocalTimeHHmm(now: Date = new Date()): string {
  const parts = extractParts(bahiaDateTimePartsFormatter, now);
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return `${hour}:${parts.minute}`;
}

function getYmdComponents(input: Date | string): { year: number; month: number; day: number } | null {
  const ymd = typeof input === "string" && YMD_REGEX.test(input.trim()) ? input.trim() : toLocalISO(input);
  const match = YMD_REGEX.exec(ymd);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!validateYmd(year, month, day)) return null;
  return { year, month, day };
}

/**
 * Soma ou subtrai dias corridos preservando calendário America/Bahia, retornando "YYYY-MM-DD".
 */
export function addLocalDays(base: Date | string, days: number): string {
  const comp = getYmdComponents(base);
  if (!comp) return "";
  const probe = new Date(Date.UTC(comp.year, comp.month - 1, comp.day + Math.trunc(days), 12, 0, 0, 0));
  const y = probe.getUTCFullYear();
  const m = String(probe.getUTCMonth() + 1).padStart(2, "0");
  const d = String(probe.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Soma ou subtrai dias úteis (segunda a sexta, excluindo feriados opcionais em YYYY-MM-DD)
 * retornando "YYYY-MM-DD" no calendário America/Bahia.
 */
export function addBusinessDays(
  base: Date | string,
  businessDays: number,
  holidays?: ReadonlySet<string> | readonly string[],
): string {
  const comp = getYmdComponents(base);
  if (!comp) return "";

  const holidaySet: ReadonlySet<string> =
    holidays instanceof Set
      ? holidays
      : Array.isArray(holidays)
        ? new Set(holidays)
        : new Set<string>();

  const cursor = new Date(Date.UTC(comp.year, comp.month - 1, comp.day, 12, 0, 0, 0));
  const totalSteps = Math.trunc(businessDays);
  const direction = totalSteps >= 0 ? 1 : -1;
  let remaining = Math.abs(totalSteps);

  const formatUtcNoon = (dt: Date): string => {
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };

  while (remaining > 0) {
    cursor.setUTCDate(cursor.getUTCDate() + direction);
    const weekday = cursor.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    if (holidaySet.has(formatUtcNoon(cursor))) continue;
    remaining -= 1;
  }

  return formatUtcNoon(cursor);
}

/**
 * Retorna a diferença inteira em dias de calendário (target - reference) em America/Bahia.
 */
export function diffLocalDays(target: Date | string, reference: Date | string = new Date()): number | null {
  const a = getYmdComponents(target);
  const b = getYmdComponents(reference);
  if (!a || !b) return null;
  const msA = Date.UTC(a.year, a.month - 1, a.day, 12, 0, 0, 0);
  const msB = Date.UTC(b.year, b.month - 1, b.day, 12, 0, 0, 0);
  return Math.round((msA - msB) / 86_400_000);
}

/**
 * Formata data no padrão brasileiro DD/MM/AAAA no fuso America/Bahia sem shift de fuso.
 */
export function formatLocalDateBR(
  value: Date | string | number | null | undefined,
  fallback = "-",
): string {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "string") {
    const trimmed = value.trim();
    const match = YMD_REGEX.exec(trimmed);
    if (match && parseLocalDate(trimmed)) {
      return `${match[3]}/${match[2]}/${match[1]}`;
    }
  }
  const parsed = parseDateSafe(value);
  if (!parsed) return typeof value === "string" && value.trim() ? value : fallback;
  return bahiaDisplayDateFormatter.format(parsed);
}

/**
 * Formata data curta DD/MM no fuso America/Bahia.
 */
export function formatShortDateBR(
  value: Date | string | number | null | undefined,
  fallback = "-",
): string {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "string") {
    const trimmed = value.trim();
    const match = YMD_REGEX.exec(trimmed);
    if (match && parseLocalDate(trimmed)) {
      return `${match[3]}/${match[2]}`;
    }
  }
  const parsed = parseDateSafe(value);
  if (!parsed) return fallback;
  return bahiaDisplayShortDateFormatter.format(parsed);
}

/**
 * Formata data e hora no padrão brasileiro DD/MM/AAAA HH:mm em America/Bahia.
 */
export function formatLocalDateTimeBR(
  value: Date | string | number | null | undefined,
  fallback = "-",
): string {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = parseDateSafe(value);
  if (!parsed) return fallback;
  return bahiaDisplayDateTimeFormatter.format(parsed).replace(",", "");
}
