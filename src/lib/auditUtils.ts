import type { AuditLog, AuditModule, AuditOperation } from "../types";

const AUDIT_RICH_STORAGE_KEY = "nexlic_audit_rich_v1";

const SENSITIVE_KEY_PATTERNS = [
  "password",
  "senha",
  "token",
  "secret",
  "apikey",
  "api_key",
  "pfx",
  "chaveprivada",
  "privatekey",
  "authorization",
  "cookie",
  "arquivodataurl",
  "assinaturadataurl",
  "xmlcontent",
  "pdfbase64",
  "certificadobase64",
];

function isSensitiveAuditKey(key: string): boolean {
  const norm = key.toLowerCase().replace(/[^a-z0-9_]/g, "");
  return SENSITIVE_KEY_PATTERNS.some((pat) => norm.includes(pat));
}

export function sanitizeAuditPayload(
  input: unknown,
  depth = 0
): Record<string, unknown> | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object" || Array.isArray(input)) {
    return { valor: typeof input === "string" ? input.slice(0, 300) : input };
  }
  if (depth >= 3) {
    return { resumo: "[Objeto aninhado]" };
  }
  const out: Record<string, unknown> = {};
  const entries = Object.entries(input as Record<string, unknown>).slice(0, 32);
  for (const [key, val] of entries) {
    if (isSensitiveAuditKey(key)) {
      out[key] = "[PROTEGIDO]";
      continue;
    }
    if (val === undefined) continue;
    if (val === null || typeof val === "number" || typeof val === "boolean") {
      out[key] = val;
    } else if (typeof val === "string") {
      out[key] = val.length > 260 ? `${val.slice(0, 260)}...` : val;
    } else if (Array.isArray(val)) {
      out[key] = val.length > 10 ? `[Lista com ${val.length} itens]` : val.map((item) =>
        typeof item === "object" && item !== null ? sanitizeAuditPayload(item, depth + 1) : item
      );
    } else if (typeof val === "object") {
      out[key] = sanitizeAuditPayload(val, depth + 1);
    }
  }
  return out;
}

export function inferAuditMetadata(
  processName: string,
  actionDesc: string
): {
  modulo: AuditModule;
  operacao: AuditOperation;
  resultado: "sucesso" | "bloqueado" | "erro";
} {
  const p = (processName || "").toLowerCase();
  const a = (actionDesc || "").toLowerCase();
  const combined = `${p} ${a}`;

  let modulo: AuditModule = "Sistema";
  if (p.includes("auth") || p.includes("sessão") || p.includes("login") || a.includes("login") || a.includes("logout") || a.includes("encerrou sessão") || a.includes("recuperação de senha")) {
    modulo = "Autenticação";
  } else if (p.includes("usuár") || p.includes("empresa") || p.includes("bdi") || p.includes("tribut") || p.includes("certificado") || p.includes("backup")) {
    modulo = "Empresa & Usuários";
  } else if (p.includes("nf-e") || p.includes("nfe") || p.includes("faturamento") || a.includes("nf-e") || a.includes("danfe") || a.includes("carta de correção")) {
    modulo = "NF-e";
  } else if (p.includes("financeiro") || p.includes("banc") || p.includes("conta") || p.includes("dre") || a.includes("liquidação") || a.includes("concilia") || a.includes("pagamento") || p.includes("receita federal")) {
    modulo = "Financeiro";
  } else if (p.includes("estoque") || a.includes("estoque") || a.includes("sku") || a.includes("reserv")) {
    modulo = "Estoque";
  } else if (p.includes("ata") || p.includes("contrat") || a.includes("empenho parcial") || a.includes("reequilíbrio")) {
    modulo = "Contratos";
  } else if (p.includes("fornecedor") || p.includes("compra") || a.includes("xml") || a.includes("nf de entrada")) {
    modulo = "Fornecedores";
  } else if (p.includes("certid") || p.includes("document") || p.includes("cofre") || a.includes("certidão")) {
    modulo = "Documentação";
  } else if (p.includes("lance") || p.includes("cockpit") || p.includes("disputa") || a.includes("lance")) {
    modulo = "Disputa";
  } else if (p.includes("pe ") || p.includes("pregão") || p.includes("licita") || p.includes("oferta") || p.includes("edital") || p.includes("radar") || p.includes("lote")) {
    modulo = "Licitações";
  }

  let operacao: AuditOperation = "UPDATE";
  if (a.includes("login") || a.includes("entrou no sistema") || a.includes("autentic")) {
    operacao = "LOGIN";
  } else if (a.includes("logout") || a.includes("encerrou sessão") || a.includes("saiu")) {
    operacao = "LOGOUT";
  } else if (a.includes("exclui") || a.includes("remov") || a.includes("delet") || a.includes("apag")) {
    operacao = "DELETE";
  } else if (a.includes("cancel")) {
    operacao = "CANCEL";
  } else if (a.includes("aprov")) {
    operacao = "APPROVE";
  } else if (a.includes("rejeit") || a.includes("reprov") || a.includes("ajuste solicitado") || a.includes("bloque")) {
    operacao = "REJECT";
  } else if (a.includes("export") || a.includes("backup")) {
    operacao = "EXPORT";
  } else if (a.includes("cadastrou") || a.includes("criou") || a.includes("importou") || a.includes("emitiu") || a.includes("registrou") || a.includes("adicionou")) {
    operacao = "CREATE";
  } else if (a.includes("status") || a.includes("ativou") || a.includes("inativo") || a.includes("resultado")) {
    operacao = "STATUS";
  }

  let resultado: "sucesso" | "bloqueado" | "erro" = "sucesso";
  if (combined.includes("bloque") || combined.includes("não autorizado") || combined.includes("negado")) {
    resultado = "bloqueado";
  } else if (combined.includes("falhou") || combined.includes("erro ao")) {
    resultado = "erro";
  }

  return { modulo, operacao, resultado };
}

interface StoredRichAuditMeta {
  modulo?: AuditModule;
  operacao?: AuditOperation;
  registro_id?: string;
  antes?: Record<string, unknown> | null;
  depois?: Record<string, unknown> | null;
  origem?: AuditLog["origem"];
  resultado?: AuditLog["resultado"];
}

function loadRichAuditMap(): Record<string, StoredRichAuditMeta> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(AUDIT_RICH_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, StoredRichAuditMeta>) : {};
  } catch {
    return {};
  }
}

export function saveRichAuditMeta(entry: AuditLog): void {
  if (typeof window === "undefined" || !entry.id) return;
  try {
    const map = loadRichAuditMap();
    map[entry.id] = {
      modulo: entry.modulo,
      operacao: entry.operacao,
      registro_id: entry.registro_id,
      antes: entry.antes ?? null,
      depois: entry.depois ?? null,
      origem: entry.origem || "web",
      resultado: entry.resultado || "sucesso",
    };
    const keys = Object.keys(map);
    if (keys.length > 400) {
      for (const oldKey of keys.slice(0, keys.length - 400)) {
        delete map[oldKey];
      }
    }
    window.localStorage.setItem(AUDIT_RICH_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function enrichAuditLog(log: AuditLog): AuditLog {
  const inferred = inferAuditMetadata(log.process, log.action);
  const storedMap = loadRichAuditMap();
  const stored = storedMap[log.id];
  return {
    ...log,
    modulo: log.modulo || stored?.modulo || inferred.modulo,
    operacao: log.operacao || stored?.operacao || inferred.operacao,
    registro_id: log.registro_id || stored?.registro_id,
    antes: log.antes !== undefined ? log.antes : (stored?.antes ?? undefined),
    depois: log.depois !== undefined ? log.depois : (stored?.depois ?? undefined),
    origem: log.origem || stored?.origem || "web",
    resultado: log.resultado || stored?.resultado || inferred.resultado,
  };
}

export interface AuditDiffRow {
  campo: string;
  valorAntes: string;
  valorDepois: string;
  changed: boolean;
}

function formatDiffVal(v: unknown): string {
  if (v === undefined) return "—";
  if (v === null) return "null";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function computeAuditDiffRows(
  antes?: Record<string, unknown> | null,
  depois?: Record<string, unknown> | null
): AuditDiffRow[] {
  const aObj = antes || {};
  const dObj = depois || {};
  const keys = Array.from(new Set([...Object.keys(aObj), ...Object.keys(dObj)]));
  return keys.map((campo) => {
    const va = formatDiffVal(aObj[campo]);
    const vd = formatDiffVal(dObj[campo]);
    return {
      campo,
      valorAntes: va,
      valorDepois: vd,
      changed: va !== vd,
    };
  });
}

function escapeCsvCell(raw: string): string {
  const clean = (raw || "").replace(/\r?\n/g, " ");
  if (clean.includes(";") || clean.includes('"')) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function buildAuditCsv(logs: AuditLog[], formatDateFn: (iso: string) => string): string {
  const header = "Data_Hora;Usuario;Perfil;Modulo;Operacao;Resultado;Origem;Registro_ID;Processo;Acao\n";
  const rows = logs
    .map((raw) => {
      const l = enrichAuditLog(raw);
      return [
        formatDateFn(l.timestamp),
        l.user,
        l.role,
        l.modulo || "Sistema",
        l.operacao || "UPDATE",
        l.resultado || "sucesso",
        l.origem || "web",
        l.registro_id || "-",
        l.process,
        l.action,
      ]
        .map((cell) => escapeCsvCell(String(cell)))
        .join(";");
    })
    .join("\n");
  return `\uFEFF${header}${rows}`;
}
