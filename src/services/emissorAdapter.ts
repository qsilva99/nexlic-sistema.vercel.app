import { IssuedNfe } from "../types";

export type EmissorNfeStatus =
  | "Autorizada"
  | "Faturada"
  | "Rejeitada"
  | "Cancelada"
  | "Pendente"
  | "Autorizada (Homologação)"
  | "Emitida (Pronta p/ SEFAZ)";

export interface PrepararEmissaoInput {
  draft: Omit<IssuedNfe, "id" | "dataEmissao" | "status" | "chaveAcesso"> & {
    status?: EmissorNfeStatus;
  };
  chaveAcesso: string;
  nowIso: string;
}

export interface CancelamentoNfeInput {
  nfe: IssuedNfe;
  motivo: string;
  actorName: string;
  prazoHoras: number;
  nowIso?: string;
}

export interface CancelamentoNfeResult {
  ok: boolean;
  error?: string;
  updatedNfe?: IssuedNfe;
  horasDecorridas?: number;
}

export interface EmissorNfeAdapter {
  readonly mode: "local_preparacao";
  prepararEmissao(input: PrepararEmissaoInput): IssuedNfe;
  registrarCancelamento(input: CancelamentoNfeInput): CancelamentoNfeResult;
  alterarStatusManual(
    nfe: IssuedNfe,
    novoStatus: EmissorNfeStatus,
    actorName: string,
    detalhes?: { codigoRejeicao?: string; mensagemRejeicao?: string }
  ): IssuedNfe;
}

export function getNfePrazoInfo(
  nfe: Pick<IssuedNfe, "autorizadaEm" | "dataEmissao" | "status">,
  prazoHoras = 24,
  nowMs = Date.now()
): {
  baseIso: string;
  deadlineMs: number;
  remainingMs: number;
  expired: boolean;
  warningLessThan4h: boolean;
  formattedRemaining: string;
} {
  const baseIso = nfe.autorizadaEm || nfe.dataEmissao;
  const parsedBase = Date.parse(baseIso);
  const safeBaseMs = Number.isFinite(parsedBase) ? parsedBase : nowMs;
  const safePrazoHoras = Number.isFinite(prazoHoras) && prazoHoras > 0 ? prazoHoras : 24;
  const deadlineMs = safeBaseMs + safePrazoHoras * 60 * 60 * 1000;
  const remainingMs = deadlineMs - nowMs;
  const expired = remainingMs <= 0;
  const warningLessThan4h = !expired && remainingMs < 4 * 60 * 60 * 1000;

  if (expired) {
    return {
      baseIso,
      deadlineMs,
      remainingMs: 0,
      expired: true,
      warningLessThan4h: false,
      formattedRemaining: "Prazo expirado",
    };
  }

  const totalMinutes = Math.floor(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    baseIso,
    deadlineMs,
    remainingMs,
    expired: false,
    warningLessThan4h,
    formattedRemaining: `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`,
  };
}

export function prepararEmissaoNfeLocal(input: PrepararEmissaoInput): IssuedNfe {
  const initialStatus: EmissorNfeStatus = input.draft.status || "Emitida (Pronta p/ SEFAZ)";
  return {
    ...input.draft,
    id: `nfe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dataEmissao: input.nowIso,
    autorizadaEm:
      initialStatus === "Autorizada" || initialStatus === "Autorizada (Homologação)"
        ? input.nowIso
        : undefined,
    status: initialStatus,
    chaveAcesso: input.chaveAcesso,
    statusManual: false,
  };
}

export function registrarCancelamentoNfeLocal(input: CancelamentoNfeInput): CancelamentoNfeResult {
  const motivoLimpo = input.motivo.trim();
  if (motivoLimpo.length < 15) {
    return {
      ok: false,
      error: "Informe a justificativa do cancelamento com pelo menos 15 caracteres.",
    };
  }
  if (input.nfe.status === "Cancelada") {
    return {
      ok: false,
      error: "Esta NF-e já se encontra cancelada.",
    };
  }
  const nowIso = input.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const prazoInfo = getNfePrazoInfo(input.nfe, input.prazoHoras, Number.isFinite(nowMs) ? nowMs : Date.now());
  if (prazoInfo.expired) {
    return {
      ok: false,
      error: `Prazo legal de ${input.prazoHoras}h para cancelamento da NF-e já expirou. Utilize Carta de Correção ou NF-e de devolução/estorno conforme orientação contábil.`,
    };
  }

  const updatedNfe: IssuedNfe = {
    ...input.nfe,
    status: "Cancelada",
    motivoCancelamento: motivoLimpo,
    canceladaEm: nowIso,
    canceladaPor: input.actorName,
    statusManual: true,
    atualizadoPor: input.actorName,
    atualizadoEm: nowIso,
  };

  return {
    ok: true,
    updatedNfe,
  };
}

export function alterarStatusNfeManual(
  nfe: IssuedNfe,
  novoStatus: EmissorNfeStatus,
  actorName: string,
  detalhes?: { codigoRejeicao?: string; mensagemRejeicao?: string }
): IssuedNfe {
  const nowIso = new Date().toISOString();
  return {
    ...nfe,
    status: novoStatus,
    statusManual: true,
    atualizadoPor: actorName,
    atualizadoEm: nowIso,
    autorizadaEm:
      novoStatus === "Autorizada" || novoStatus === "Autorizada (Homologação)"
        ? nfe.autorizadaEm || nowIso
        : nfe.autorizadaEm,
    codigoRejeicao:
      novoStatus === "Rejeitada" ? detalhes?.codigoRejeicao ?? nfe.codigoRejeicao : nfe.codigoRejeicao,
    mensagemRejeicao:
      novoStatus === "Rejeitada" ? detalhes?.mensagemRejeicao ?? nfe.mensagemRejeicao : nfe.mensagemRejeicao,
  };
}

export const localEmissorAdapter: EmissorNfeAdapter = {
  mode: "local_preparacao",
  prepararEmissao: prepararEmissaoNfeLocal,
  registrarCancelamento: registrarCancelamentoNfeLocal,
  alterarStatusManual: alterarStatusNfeManual,
};
