import type { Request } from "express";

function cleanUrlCandidate(raw: unknown): string {
  const txt = String(raw || "")
    .replace(/[\r\n]+/g, "")
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .trim();
  if (!txt || /^MY_[A-Z0-9_]+$/i.test(txt)) return "";
  return txt;
}

export function normalizeBaseUrl(raw: unknown): string {
  const clean = cleanUrlCandidate(raw);
  if (!clean) return "";
  const withScheme = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

export function resolveConfiguredAppUrl(): string {
  const candidates = [
    process.env.APP_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.PUBLIC_APP_URL,
    process.env.RENDER_EXTERNAL_HOSTNAME
      ? `https://${String(process.env.RENDER_EXTERNAL_HOSTNAME).trim()}`
      : "",
  ];
  for (const candidate of candidates) {
    const normalized = normalizeBaseUrl(candidate);
    if (normalized) return normalized;
  }
  return "";
}

export function resolveRequestBaseUrl(req?: Pick<Request, "headers" | "protocol" | "get">): string {
  const configured = resolveConfiguredAppUrl();
  if (configured) return configured;

  if (!req) return "";

  const forwardedHost = String(req.headers?.["x-forwarded-host"] || "")
    .split(",")[0]
    .trim();
  const hostHeader =
    forwardedHost ||
    String(req.headers?.host || req.get?.("host") || "")
      .split(",")[0]
      .trim();

  if (!hostHeader) return "";

  const forwardedProto = String(req.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const isLocal =
    hostHeader.startsWith("localhost") ||
    hostHeader.startsWith("127.0.0.1") ||
    hostHeader.startsWith("0.0.0.0");
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : req.protocol === "https" || (!isLocal && !hostHeader.includes(":3000"))
        ? "https"
        : req.protocol || "http";

  return normalizeBaseUrl(`${proto}://${hostHeader}`);
}

export function buildAppEndpointUrl(
  req: Pick<Request, "headers" | "protocol" | "get"> | undefined,
  pathname: string
): string {
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const base = resolveRequestBaseUrl(req);
  return base ? `${base}${cleanPath}` : cleanPath;
}
