import type { Request } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";

export type UserRole = "admin" | "tecnico" | "financeiro";

export interface TokenPayload {
  sub: string;
  email: string;
  nome: string;
  cargo: string;
  whatsapp: string;
  role: UserRole;
  empresaId?: string;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: TokenPayload;
  supabaseClient?: SupabaseClient;
}

export interface StoredCertificateMeta {
  id: string;
  fileName: string;
  titular: string;
  cnpjTitular: string;
  emissor: string;
  serialNumber: string;
  validadeInicio: string;
  validadeFim: string;
  valido: boolean;
  diasRestantes: number;
  icpBrasil: boolean;
  uploadedAt: string;
}

export interface StoredPixWebhookEvent {
  id: string;
  receivedAt: string;
  txid: string;
  endToEndId: string;
  valor: number;
  pagador: string;
  documentoRef: string;
  lancamentoId: string;
  evento: string;
  supabaseUpdated: boolean;
  supabaseMessage?: string;
  reconciliationStatus?: "Liquidado" | "Pendente de conciliação" | "Ignorado" | "Duplicado";
  expectedAmount?: number;
  toleranceBrl?: number;
  duplicate?: boolean;
}
