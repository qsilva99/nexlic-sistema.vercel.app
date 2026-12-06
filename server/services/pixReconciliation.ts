import { todayLocalISO } from "../../src/lib/dates.ts";

export const DEFAULT_PIX_TOLERANCE_BRL = 0.05;

export interface ParsedPixWebhookPayload {
  txid: string;
  endToEndId: string;
  lancamentoId: string;
  documentoRef: string;
  valor: number;
  pagador: string;
  evento: string;
}

export type PixPayloadParseResult =
  | { ok: true; data: ParsedPixWebhookPayload }
  | { ok: false; error: string };

export interface PixAmountEvaluation {
  matched: boolean;
  difference: number;
  expectedAmount: number;
  receivedAmount: number;
  toleranceBrl: number;
  nextStatus: "Liquidado" | "Pendente de conciliação";
  reason?: string;
}

function parseStrictPositiveAmount(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 && raw <= 1_000_000_000
      ? Math.round(raw * 100) / 100
      : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+(?:[.,]\d{1,4})?$/.test(trimmed)) return null;
    const normalized = Number(trimmed.replace(",", "."));
    return Number.isFinite(normalized) && normalized > 0 && normalized <= 1_000_000_000
      ? Math.round(normalized * 100) / 100
      : null;
  }
  return null;
}

function readOptionalShortString(value: unknown, fieldName: string, maxLen = 120): string | null {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error(`Campo '${fieldName}' deve ser texto.`);
  }
  const str = String(value).trim();
  if (str.length > maxLen) {
    throw new Error(`Campo '${fieldName}' excede o limite de ${maxLen} caracteres.`);
  }
  if (/[\x00-\x1f\x7f]/.test(str)) {
    throw new Error(`Campo '${fieldName}' contém caracteres inválidos.`);
  }
  return str;
}

/**
 * Valida e normaliza o payload do webhook Pix/Bancário.
 * Aceita formato plano ou envelope Bacen `{ pix: [ { endToEndId, txid, valor, pagador } ] }`.
 */
export function parsePixWebhookPayload(rawBody: unknown): PixPayloadParseResult {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return {
      ok: false,
      error: "Payload inválido: corpo JSON deve ser um objeto.",
    };
  }

  const body = rawBody as Record<string, unknown>;
  let firstPix: Record<string, unknown> = body;
  if (body.pix !== undefined) {
    if (!Array.isArray(body.pix) || body.pix.length === 0) {
      return {
        ok: false,
        error: "Payload inválido: campo 'pix' deve ser um array não vazio.",
      };
    }
    const candidate = body.pix[0];
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      return {
        ok: false,
        error: "Payload inválido: item em 'pix[0]' deve ser um objeto.",
      };
    }
    firstPix = candidate as Record<string, unknown>;
  }

  try {
    const txid = readOptionalShortString(firstPix.txid ?? body.txid ?? body.identificador, "txid", 100) || "";
    const endToEndId =
      readOptionalShortString(firstPix.endToEndId ?? firstPix.e2eid ?? body.endToEndId, "endToEndId", 100) || "";
    const lancamentoId =
      readOptionalShortString(body.lancamentoId ?? firstPix.lancamentoId ?? body.idLancamento, "lancamentoId", 100) || "";
    const rawDocRef =
      readOptionalShortString(body.documentoRef ?? firstPix.documentoRef, "documentoRef", 120) || "";
    const documentoRef = rawDocRef || txid || endToEndId;

    if (endToEndId && !/^[A-Za-z0-9._:/-]{4,100}$/.test(endToEndId)) {
      return {
        ok: false,
        error: "Campo 'endToEndId' possui formato inválido.",
      };
    }

    if (!endToEndId && !txid && !lancamentoId && !documentoRef) {
      return {
        ok: false,
        error: "Payload incompleto: informe ao menos 'endToEndId', 'txid', 'lancamentoId' ou 'documentoRef'.",
      };
    }

    const valor = parseStrictPositiveAmount(firstPix.valor ?? body.valor);
    if (valor === null) {
      return {
        ok: false,
        error: "Campo 'valor' obrigatório e deve ser numérico maior que zero.",
      };
    }

    let pagador = "Pagador Pix";
    const rawPagador = firstPix.pagador ?? body.pagador;
    if (typeof rawPagador === "string" && rawPagador.trim()) {
      pagador = readOptionalShortString(rawPagador, "pagador", 160) || "Pagador Pix";
    } else if (rawPagador && typeof rawPagador === "object" && !Array.isArray(rawPagador)) {
      const pObj = rawPagador as Record<string, unknown>;
      pagador =
        readOptionalShortString(pObj.nome ?? body.pagadorNome, "pagador.nome", 160) || "Pagador Pix";
    } else if (body.pagadorNome !== undefined) {
      pagador = readOptionalShortString(body.pagadorNome, "pagadorNome", 160) || "Pagador Pix";
    }

    const evento =
      readOptionalShortString(body.evento ?? firstPix.evento, "evento", 60) || "pix_recebido";

    return {
      ok: true,
      data: {
        txid,
        endToEndId,
        lancamentoId,
        documentoRef,
        valor,
        pagador,
        evento,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Payload inválido no webhook Pix.",
    };
  }
}

export function resolvePixToleranceBrl(
  tenantTolerance?: unknown,
  envTolerance: string | undefined = process.env.BANK_WEBHOOK_TOLERANCE,
): number {
  if (typeof tenantTolerance === "number" && Number.isFinite(tenantTolerance) && tenantTolerance >= 0) {
    return Math.round(tenantTolerance * 100) / 100;
  }
  if (typeof tenantTolerance === "string" && tenantTolerance.trim() !== "") {
    const parsed = Number(tenantTolerance.replace(",", "."));
    if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed * 100) / 100;
  }
  if (typeof envTolerance === "string" && envTolerance.trim() !== "") {
    const parsed = Number(envTolerance.replace(",", "."));
    if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed * 100) / 100;
  }
  return DEFAULT_PIX_TOLERANCE_BRL;
}

/**
 * Compara o valor recebido no webhook Pix com o valor esperado do lançamento Pendente.
 * Dentro da tolerância -> "Liquidado". Fora da tolerância -> "Pendente de conciliação".
 */
export function evaluatePixAmountMatch(params: {
  expectedAmount: number;
  receivedAmount: number;
  toleranceBrl?: number;
}): PixAmountEvaluation {
  const expectedAmount = Math.round((Number(params.expectedAmount) || 0) * 100) / 100;
  const receivedAmount = Math.round((Number(params.receivedAmount) || 0) * 100) / 100;
  const toleranceBrl = Math.max(0, Math.round((Number(params.toleranceBrl) || 0) * 100) / 100);
  const difference = Math.round(Math.abs(receivedAmount - expectedAmount) * 100) / 100;

  if (expectedAmount <= 0 || receivedAmount <= 0) {
    return {
      matched: false,
      difference,
      expectedAmount,
      receivedAmount,
      toleranceBrl,
      nextStatus: "Pendente de conciliação",
      reason: "Valor esperado ou recebido inválido para liquidação automática.",
    };
  }

  if (difference <= toleranceBrl) {
    return {
      matched: true,
      difference,
      expectedAmount,
      receivedAmount,
      toleranceBrl,
      nextStatus: "Liquidado",
    };
  }

  return {
    matched: false,
    difference,
    expectedAmount,
    receivedAmount,
    toleranceBrl,
    nextStatus: "Pendente de conciliação",
    reason: `Divergência de valor: esperado R$ ${expectedAmount.toFixed(2)}, recebido R$ ${receivedAmount.toFixed(2)} (tolerância R$ ${toleranceBrl.toFixed(2)}).`,
  };
}

/**
 * Gera o novo objeto JSONB `dados` apenas se o lançamento estiver atualmente com status "Pendente".
 * Retorna null caso o lançamento não seja elegível (ex: já Liquidado, Cancelado ou já em conciliação).
 */
export function buildUpdatedLancamentoDados(
  currentDados: Record<string, unknown>,
  params: {
    receivedAmount: number;
    endToEndId: string;
    txid: string;
    toleranceBrl: number;
    now?: Date;
  },
): { updatedDados: Record<string, unknown>; evaluation: PixAmountEvaluation } | null {
  const currentStatus = String(currentDados.status || "Pendente").trim();
  if (currentStatus !== "Pendente") {
    return null;
  }

  const expectedAmount = Number(currentDados.valor) || 0;
  const evaluation = evaluatePixAmountMatch({
    expectedAmount,
    receivedAmount: params.receivedAmount,
    toleranceBrl: params.toleranceBrl,
  });

  const now = params.now || new Date();
  const todayIso = todayLocalISO(now);
  const nowIso = now.toISOString();
  const refCode = params.endToEndId || params.txid || `PIX-${now.getTime()}`;

  const existingObs = typeof currentDados.observacao === "string" ? currentDados.observacao.trim() : "";
  const auditNote = evaluation.matched
    ? `[Pix Webhook ${todayIso}] Liquidado via ${refCode} (R$ ${evaluation.receivedAmount.toFixed(2)}).`
    : `[Pix Webhook ${todayIso}] Divergência detectada via ${refCode}: ${evaluation.reason}`;

  const updatedDados: Record<string, unknown> = {
    ...currentDados,
    status: evaluation.nextStatus,
    extratoRef: refCode,
    atualizadoEm: nowIso,
    observacao: existingObs ? `${existingObs}\n${auditNote}` : auditNote,
  };

  if (evaluation.matched) {
    updatedDados.dataLiquidacao = todayIso;
    updatedDados.conciliadoBancario = true;
    updatedDados.dataConciliacao = todayIso;
  } else {
    updatedDados.conciliadoBancario = false;
  }

  return { updatedDados, evaluation };
}
