import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { isSameAdminApprover } from "../components/PendingFinancialDeletionsPanel";
import type {
  EntryInvoicePayload,
  ParsedBatchXmlInvoice,
  SupplierAutoRegisterInfo,
} from "../components/PurchasesView";
import { localEmissorAdapter, type EmissorNfeStatus } from "../services/emissorAdapter";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import {
  INITIAL_BANK_ACCOUNTS,
  INITIAL_BANK_WEBHOOK_CONFIG,
  INITIAL_FINANCEIRO_LANCAMENTOS,
  INITIAL_FINANCIAL_RECORDS,
  formatCurrency,
  playSoftAlertBeep,
} from "../data/seed";
import {
  deleteFinanceiroLancamentoInSupabase,
  deleteFinancialRecordInSupabase,
  deleteWarrantyInSupabase,
  uploadDocumentToSupabaseStorage,
  upsertBankAccountsInSupabase,
  upsertBankWebhookInSupabase,
  upsertEmpresaConfigPatchInSupabase,
  upsertFinanceiroLancamentoInSupabase,
  upsertFinancialRecordInSupabase,
  upsertIssuedNfeInSupabase,
  upsertSupplierInSupabase,
  upsertWarrantyInSupabase,
} from "../services/supabaseSync";
import type {
  BankAccountPJ,
  BankWebhookConfig,
  CompanyProfile,
  DigitalCertificateInfo,
  FinanceiroLancamento,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  InventoryMovement,
  IssuedNfe,
  Supplier,
  SupplierWarranty,
  Tender,
} from "../types";

export interface UseFinanceParams {
  tendersRef: MutableRefObject<Tender[]>;
  companyRef: MutableRefObject<CompanyProfile>;
  globalParamsRef: MutableRefObject<GlobalParams>;
  inventory: InventoryItem[];
  setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  suppliers: Supplier[];
  setSuppliers: React.Dispatch<React.SetStateAction<Supplier[]>>;
  mirrorInventoryToSupabase: (item: InventoryItem) => void;
}

export function useFinance({
  tendersRef,
  companyRef,
  globalParamsRef,
  inventory,
  setInventory,
  suppliers,
  setSuppliers,
  mirrorInventoryToSupabase,
}: UseFinanceParams) {
  const {
    supabaseUser,
    supabaseUserRef,
    supabaseUserIdRef,
    authUser,
    authUserRef,
    activeRole,
    activeRoleRef,
    currentActorName,
    apiFetch,
    emitAuthAudit,
  } = useAuth();
  const { showToast } = useToast();

  const [financialRecords, setFinancialRecords] = useState<FinancialRecord[]>(
    INITIAL_FINANCIAL_RECORDS
  );
  const [financeiroLancamentos, setFinanceiroLancamentos] = useState<FinanceiroLancamento[]>(
    INITIAL_FINANCEIRO_LANCAMENTOS
  );
  const [bankAccounts, setBankAccounts] = useState<BankAccountPJ[]>(() => {
    try {
      const raw = localStorage.getItem("nexlic_bank_accounts_pj");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed as BankAccountPJ[];
      }
    } catch {
      // ignore storage errors
    }
    return INITIAL_BANK_ACCOUNTS;
  });
  const [bankWebhookConfig, setBankWebhookConfig] = useState<BankWebhookConfig>(() => {
    try {
      const raw = localStorage.getItem("nexlic_bank_webhook_pj");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed as BankWebhookConfig;
      }
    } catch {
      // ignore storage errors
    }
    return INITIAL_BANK_WEBHOOK_CONFIG;
  });
  const [issuedNfes, setIssuedNfes] = useState<IssuedNfe[]>([]);
  const [monthlyBillingGoal, setMonthlyBillingGoal] = useState<number>(50000);
  const [monthlyProfitGoal, setMonthlyProfitGoal] = useState<number>(12000);
  const [certificate, setCertificate] = useState<DigitalCertificateInfo | null>(null);
  const [warranties, setWarranties] = useState<SupplierWarranty[]>(() => {
    try {
      const raw = localStorage.getItem("nexlic_garantias_vendas");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as SupplierWarranty[];
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [partnerDeletionAlert, setPartnerDeletionAlert] = useState<{
    id: string;
    variant: "pending" | "completed";
    title: string;
    message: string;
  } | null>(null);

  const billingGoalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profitGoalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const financeiroLancamentosMapRef = useRef<Map<string, FinanceiroLancamento>>(new Map());
  const shownDeletionAlertSignaturesRef = useRef<Set<string>>(new Set());
  const locallyDeletedLancamentoIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const map = new Map<string, FinanceiroLancamento>();
    for (const item of financeiroLancamentos) {
      map.set(item.id, item);
    }
    financeiroLancamentosMapRef.current = map;
  }, [financeiroLancamentos]);

  const evaluatePartnerDeletionAlertForRow = useCallback((row: FinanceiroLancamento) => {
    if (activeRoleRef.current !== "admin") return;
    if (!row.exclusao_solicitada) return;
    const approvals = Array.isArray(row.aprovacoes_exclusao) ? row.aprovacoes_exclusao : [];
    if (approvals.length !== 1) return;

    const firstApprover = approvals[0];
    const curId = supabaseUserRef.current?.id || authUserRef.current?.id || "";
    const curName = authUserRef.current?.nome || "";
    const curEmail = supabaseUserRef.current?.email || authUserRef.current?.email || "";

    if (isSameAdminApprover(firstApprover, curId, curName, curEmail)) {
      return;
    }

    const signature = `${row.id}-approval-1`;
    if (shownDeletionAlertSignaturesRef.current.has(signature)) return;
    shownDeletionAlertSignaturesRef.current.add(signature);

    setPartnerDeletionAlert({
      id: signature,
      variant: "pending",
      title: "Aprovação pendente para você",
      message: `${firstApprover.nome} aprovou a exclusão de "${row.descricao}" (${formatCurrency(
        row.valor
      )}). Falta sua aprovação (1/2).`,
    });
    playSoftAlertBeep();
  }, [activeRoleRef, authUserRef, supabaseUserRef]);

  useEffect(() => {
    if (activeRole !== "admin") return;
    for (const entry of financeiroLancamentos) {
      if (entry.exclusao_solicitada) {
        evaluatePartnerDeletionAlertForRow(entry);
      }
    }
  }, [
    financeiroLancamentos,
    activeRole,
    supabaseUser?.id,
    authUser.id,
    authUser.nome,
    authUser.email,
    evaluatePartnerDeletionAlertForRow,
  ]);

  const mirrorFinancialToSupabase = useCallback(
    (rec: FinancialRecord) => {
      if (!supabaseUserIdRef.current) return;
      void upsertFinancialRecordInSupabase(rec, supabaseUserIdRef.current).catch((e) =>
        showToast(
          e instanceof Error ? e.message : "Erro ao sincronizar nota fiscal no Supabase.",
          "error"
        )
      );
    },
    [showToast, supabaseUserIdRef]
  );

  const mirrorFinanceiroLancamentoToSupabase = useCallback(
    (entry: FinanceiroLancamento) => {
      if (!supabaseUserIdRef.current) return;
      void upsertFinanceiroLancamentoInSupabase(entry).catch((e) =>
        showToast(
          e instanceof Error
            ? e.message
            : "Erro ao sincronizar lançamento financeiro no Supabase.",
          "error"
        )
      );
    },
    [showToast, supabaseUserIdRef]
  );

  const handleUpdateBillingGoal = useCallback(
    (nextGoal: number) => {
      setMonthlyBillingGoal(nextGoal);
      if (billingGoalTimerRef.current) clearTimeout(billingGoalTimerRef.current);
      billingGoalTimerRef.current = setTimeout(() => {
        if (supabaseUserIdRef.current) {
          void upsertEmpresaConfigPatchInSupabase({ monthly_billing_goal: nextGoal }).catch((e) =>
            showToast(
              e instanceof Error ? e.message : "Erro ao salvar meta de faturamento.",
              "error"
            )
          );
        }
      }, 400);
    },
    [showToast, supabaseUserIdRef]
  );

  const handleUpdateProfitGoal = useCallback(
    (nextGoal: number) => {
      setMonthlyProfitGoal(nextGoal);
      if (profitGoalTimerRef.current) clearTimeout(profitGoalTimerRef.current);
      profitGoalTimerRef.current = setTimeout(() => {
        if (supabaseUserIdRef.current) {
          void upsertEmpresaConfigPatchInSupabase({ monthly_profit_goal: nextGoal }).catch((e) =>
            showToast(e instanceof Error ? e.message : "Erro ao salvar meta de lucro.", "error")
          );
        }
      }, 400);
    },
    [showToast, supabaseUserIdRef]
  );

  const handleUpdateReceivable = useCallback(
    (
      recordId: string,
      patch: Partial<Pick<FinancialRecord, "statusRecebimento" | "dataEntregaAtesto" | "prazoPagamentoDias">>
    ) => {
      const target = financialRecords.find((r) => r.id === recordId);
      const updatedRec = target ? { ...target, ...patch } : null;
      setFinancialRecords((prev) => prev.map((r) => (r.id === recordId ? { ...r, ...patch } : r)));
      if (updatedRec) {
        mirrorFinancialToSupabase(updatedRec);
      }
      if (patch.statusRecebimento === "Pago" && target) {
        emitAuthAudit(
          target.numeroPregao,
          `Confirmou pagamento/liquidação da NF #${target.numeroNfVenda} (${formatCurrency(
            target.valorVenda
          )}).`,
          { modulo: "Financeiro", operacao: "STATUS", registro_id: recordId }
        );
        showToast(
          `Recebimento de ${formatCurrency(target.valorVenda)} marcado como Pago/Liquidado!`
        );
      } else if (patch.dataEntregaAtesto) {
        showToast("Data de atesto/entrega atualizada!");
      }
    },
    [emitAuthAudit, financialRecords, mirrorFinancialToSupabase, showToast]
  );

  const handleSaveFinanceiroLancamento = useCallback(
    (entry: FinanceiroLancamento, isEditing: boolean) => {
      setFinanceiroLancamentos((prev) =>
        isEditing ? prev.map((l) => (l.id === entry.id ? entry : l)) : [entry, ...prev]
      );
      mirrorFinanceiroLancamentoToSupabase(entry);
      emitAuthAudit(
        entry.numeroPregao || "Financeiro",
        `${isEditing ? "Atualizou" : "Registrou"} ${
          entry.tipo === "pagar" ? "Conta a Pagar" : "Conta a Receber"
        }: "${entry.descricao}" (${formatCurrency(entry.valor)})${
          entry.conciliadoBancario ? " • Conciliado no extrato" : ""
        }.`,
        {
          modulo: "Financeiro",
          operacao: isEditing ? "UPDATE" : "CREATE",
          registro_id: entry.id,
        }
      );
      showToast(
        isEditing
          ? "Lançamento financeiro atualizado!"
          : `${entry.tipo === "pagar" ? "Conta a pagar" : "Conta a receber"} registrada!`
      );
    },
    [emitAuthAudit, mirrorFinanceiroLancamentoToSupabase, showToast]
  );

  const handleRequestLancamentoDeletion = useCallback(
    (entry: FinanceiroLancamento, motivo: string) => {
      const actorId = supabaseUser?.id || authUser.id || authUser.email || authUser.nome;
      const actorLabel = authUser.email ? `${authUser.nome} (${authUser.email})` : authUser.nome;
      const updated: FinanceiroLancamento = {
        ...entry,
        exclusao_solicitada: true,
        motivo_exclusao: motivo.trim(),
        solicitado_por: actorLabel,
        solicitado_por_id: actorId,
        solicitado_em: new Date().toISOString(),
        aprovacoes_exclusao: [],
        atualizadoEm: new Date().toISOString(),
      };
      setFinanceiroLancamentos((prev) => prev.map((l) => (l.id === entry.id ? updated : l)));
      mirrorFinanceiroLancamentoToSupabase(updated);
      emitAuthAudit(
        entry.numeroPregao || "Financeiro",
        `Solicitou exclusão de "${entry.descricao}" (${formatCurrency(
          entry.valor
        )}). Motivo: ${motivo.trim()}. Aguardando aprovação de 2 Sócios Admin (0/2).`,
        { modulo: "Financeiro", operacao: "UPDATE", registro_id: entry.id }
      );
      showToast(
        "Solicitação de exclusão enviada para aprovação dos 2 Sócios Administradores (0/2)!"
      );
    },
    [authUser, emitAuthAudit, mirrorFinanceiroLancamentoToSupabase, showToast, supabaseUser?.id]
  );

  const handleApproveLancamentoDeletion = useCallback(
    (entry: FinanceiroLancamento) => {
      if (activeRole !== "admin") {
        showToast("Apenas Sócios Administradores podem aprovar exclusões financeiras.", "error");
        return;
      }

      const actorId = supabaseUser?.id || authUser.id || authUser.email || authUser.nome || "admin";
      const actorName = authUser.nome || "Sócio Administrador";
      const actorEmail = supabaseUser?.email || authUser.email;
      const currentApprovals = Array.isArray(entry.aprovacoes_exclusao)
        ? entry.aprovacoes_exclusao
        : [];

      if (
        currentApprovals.some((ap) =>
          isSameAdminApprover(ap, actorId, actorName, actorEmail)
        )
      ) {
        showToast(
          "Você já registrou sua aprovação (1/2). Aguarde o outro Sócio Administrador.",
          "info"
        );
        return;
      }

      const nextApprovals = [
        ...currentApprovals,
        {
          userId: actorId,
          nome: actorName,
          email: actorEmail,
          aprovadoEm: new Date().toISOString(),
        },
      ];

      if (nextApprovals.length < 2) {
        shownDeletionAlertSignaturesRef.current.add(`${entry.id}-approval-1`);
        const updated: FinanceiroLancamento = {
          ...entry,
          exclusao_solicitada: true,
          aprovacoes_exclusao: nextApprovals,
          atualizadoEm: new Date().toISOString(),
        };
        setFinanceiroLancamentos((prev) => prev.map((l) => (l.id === entry.id ? updated : l)));
        mirrorFinanceiroLancamentoToSupabase(updated);
        emitAuthAudit(
          entry.numeroPregao || "Financeiro",
          `Aprovou exclusão financeira (1/2) de "${entry.descricao}" (${formatCurrency(
            entry.valor
          )}). Aguardando o segundo Sócio Administrador.`,
          { modulo: "Financeiro", operacao: "APPROVE", registro_id: entry.id }
        );
        showToast("Aprovação 1/2 registrada! Aguardando aprovação do outro Sócio Admin.");
        return;
      }

      shownDeletionAlertSignaturesRef.current.add(`${entry.id}-deleted-2`);
      locallyDeletedLancamentoIdsRef.current.add(entry.id);
      setFinanceiroLancamentos((prev) => prev.filter((l) => l.id !== entry.id));
      if (supabaseUserIdRef.current) {
        void deleteFinanceiroLancamentoInSupabase(entry.id).catch((e) =>
          showToast(
            e instanceof Error
              ? e.message
              : "Erro ao excluir lançamento financeiro no Supabase.",
            "error"
          )
        );
      }
      const approverNames = nextApprovals.map((a) => a.nome).join(" e ");
      emitAuthAudit(
        entry.numeroPregao || "Financeiro",
        `Exclusão financeira concluída (2/2) de "${entry.descricao}" (${formatCurrency(
          entry.valor
        )}). Solicitante: ${entry.solicitado_por || "-"}. Aprovado por: ${approverNames}.`,
        { modulo: "Financeiro", operacao: "DELETE", registro_id: entry.id }
      );
      showToast(`Exclusão financeira concluída (2/2)! Aprovado por ${approverNames}.`);
    },
    [
      activeRole,
      authUser,
      emitAuthAudit,
      mirrorFinanceiroLancamentoToSupabase,
      showToast,
      supabaseUser?.email,
      supabaseUser?.id,
      supabaseUserIdRef,
    ]
  );

  const handleRejectLancamentoDeletion = useCallback(
    (entry: FinanceiroLancamento) => {
      if (activeRole !== "admin") {
        showToast("Apenas Sócios Administradores podem rejeitar solicitações.", "error");
        return;
      }
      const updated: FinanceiroLancamento = {
        ...entry,
        exclusao_solicitada: false,
        motivo_exclusao: undefined,
        solicitado_por: undefined,
        solicitado_por_id: undefined,
        solicitado_em: undefined,
        aprovacoes_exclusao: [],
        atualizadoEm: new Date().toISOString(),
      };
      setFinanceiroLancamentos((prev) => prev.map((l) => (l.id === entry.id ? updated : l)));
      mirrorFinanceiroLancamentoToSupabase(updated);
      emitAuthAudit(
        entry.numeroPregao || "Financeiro",
        `Rejeitou solicitação de exclusão de "${entry.descricao}" (${formatCurrency(
          entry.valor
        )}). Lançamento mantido.`,
        { modulo: "Financeiro", operacao: "REJECT", registro_id: entry.id }
      );
      showToast("Solicitação de exclusão rejeitada. Lançamento mantido.", "info");
    },
    [activeRole, emitAuthAudit, mirrorFinanceiroLancamentoToSupabase, showToast]
  );

  const handleSaveBankAccounts = useCallback(
    (next: BankAccountPJ[]) => {
      setBankAccounts(next);
      try {
        localStorage.setItem("nexlic_bank_accounts_pj", JSON.stringify(next));
      } catch {
        // ignore
      }
      if (supabaseUserIdRef.current) {
        void upsertBankAccountsInSupabase(next).catch((e) =>
          showToast(
            e instanceof Error ? e.message : "Erro ao salvar contas bancárias no Supabase.",
            "error"
          )
        );
      }
      emitAuthAudit(
        "Integração Bancária",
        `Atualizou cadastro de Contas Bancárias PJ (${next.length}).`,
        { modulo: "Financeiro", operacao: "UPDATE" }
      );
      showToast("Contas bancárias PJ atualizadas!");
    },
    [emitAuthAudit, showToast, supabaseUserIdRef]
  );

  const handleSaveBankWebhookConfig = useCallback(
    (cfg: BankWebhookConfig) => {
      setBankWebhookConfig(cfg);
      try {
        localStorage.setItem("nexlic_bank_webhook_pj", JSON.stringify(cfg));
      } catch {
        // ignore
      }
      if (supabaseUserIdRef.current) {
        void upsertBankWebhookInSupabase(cfg).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao salvar Webhook no Supabase.", "error")
        );
        void upsertEmpresaConfigPatchInSupabase({ bank_webhook_config: cfg }).catch(() => {});
      }
      emitAuthAudit(
        "Webhook Bancário",
        `Salvou configuração API/Webhook (${cfg.banco} • ${cfg.ambiente}).`,
        { modulo: "Financeiro", operacao: "UPDATE" }
      );
      showToast("Configuração de Webhook / API Bancária salva!");
    },
    [emitAuthAudit, showToast, supabaseUserIdRef]
  );

  const handleRegisterWarranty = useCallback(
    (payload: Omit<SupplierWarranty, "id">) => {
      const created: SupplierWarranty = {
        ...payload,
        id: `gar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        criadoEm: new Date().toISOString(),
      };
      setWarranties((prev) => {
        const next = [created, ...prev];
        try {
          localStorage.setItem("nexlic_garantias_vendas", JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (supabaseUserIdRef.current) {
        void upsertWarrantyInSupabase(created).catch(() => {});
      }
      emitAuthAudit(
        created.numeroPregao || "Garantias",
        `Registrou garantia de fornecedor (${created.prazoValor} ${created.prazoUnidade} até ${created.dataFim}) para "${created.itemDescricao}" (${created.fornecedor}).`,
        { modulo: "Financeiro", operacao: "CREATE", registro_id: created.id }
      );
      showToast(
        `Garantia de ${created.prazoValor} ${created.prazoUnidade} registrada até ${created.dataFim}!`
      );
    },
    [emitAuthAudit, showToast, supabaseUserIdRef]
  );

  const handleDeleteWarranty = useCallback(
    (id: string) => {
      const target = warranties.find((w) => w.id === id);
      setWarranties((prev) => {
        const next = prev.filter((w) => w.id !== id);
        try {
          localStorage.setItem("nexlic_garantias_vendas", JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (supabaseUserIdRef.current) {
        void deleteWarrantyInSupabase(id).catch(() => {});
      }
      emitAuthAudit(
        target?.numeroPregao || "Garantias",
        `Excluiu registro de garantia "${target?.itemDescricao || id}".`,
        { modulo: "Financeiro", operacao: "DELETE", registro_id: id }
      );
      showToast("Registro de garantia removido.", "info");
    },
    [emitAuthAudit, showToast, supabaseUserIdRef, warranties]
  );

  const handleInspectCertificate = useCallback(
    async (pfxBase64: string, password: string, fileName: string): Promise<boolean> => {
      try {
        const res = await apiFetch("/api/certificate/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pfxBase64, password, fileName }),
        });
        const data = await safeParseApiResponse<{
          certificate?: DigitalCertificateInfo;
          error?: string;
        }>(res, {
          requiredFields: ["certificate"],
          defaultError: "Erro ao validar certificado A1.",
        });
        if (!data.certificate) {
          showToast("A resposta do servidor de certificado veio incompleta.", "error");
          return false;
        }
        setCertificate(data.certificate);
        if (supabaseUserIdRef.current) {
          void upsertEmpresaConfigPatchInSupabase({
            certificado_digital_meta: data.certificate,
          }).catch(() => {});
        }
        emitAuthAudit(
          "Certificado Digital",
          `Validou certificado A1 de ${data.certificate.titular} (${data.certificate.cnpjTitular}).`,
          { modulo: "NF-e", operacao: "CREATE" }
        );
        showToast(`Certificado Digital validado: ${data.certificate.titular}`);
        return true;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Erro de comunicação ao validar certificado.",
          "error"
        );
        return false;
      }
    },
    [apiFetch, emitAuthAudit, showToast, supabaseUserIdRef]
  );

  const handleRemoveCertificate = useCallback(async (): Promise<void> => {
    try {
      await apiFetch("/api/certificate", { method: "DELETE" });
    } catch {
      return;
    }
    setCertificate(null);
    if (supabaseUserIdRef.current) {
      void upsertEmpresaConfigPatchInSupabase({ certificado_digital_meta: null }).catch(() => {});
    }
    showToast("Certificado Digital removido.", "info");
  }, [apiFetch, showToast, supabaseUserIdRef]);

  const handleUploadNfToRecord = useCallback(
    async (recordId: string, kind: "compra" | "venda", file: File) => {
      const target = financialRecords.find((r) => r.id === recordId);
      if (!target) return;
      try {
        const folder = kind === "compra" ? `nfs-compra/${recordId}` : `nfs-venda/${recordId}`;
        const uploaded = await uploadDocumentToSupabaseStorage(file, folder);
        const patch: Partial<FinancialRecord> =
          kind === "compra"
            ? { nfCompraNome: uploaded.fileName, nfCompraPath: uploaded.path }
            : { nfVendaNome: uploaded.fileName, nfVendaPath: uploaded.path };
        const updatedRec: FinancialRecord = { ...target, ...patch };
        setFinancialRecords((prev) => prev.map((r) => (r.id === recordId ? updatedRec : r)));
        mirrorFinancialToSupabase(updatedRec);
        emitAuthAudit(
          target.numeroPregao,
          `Anexou ${kind === "compra" ? "NF de Compra" : "NF de Venda"} "${uploaded.fileName}" no Storage.`,
          { modulo: "Financeiro", operacao: "UPDATE", registro_id: recordId }
        );
        showToast(`Arquivo "${uploaded.fileName}" salvo na nuvem!`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Erro ao anexar NF no Supabase Storage.",
          "error"
        );
      }
    },
    [emitAuthAudit, financialRecords, mirrorFinancialToSupabase, showToast]
  );

  const handleDeleteFinancialRecord = useCallback(
    (recordId: string) => {
      const target = financialRecords.find((r) => r.id === recordId);
      setFinancialRecords((prev) => prev.filter((r) => r.id !== recordId));
      if (supabaseUserIdRef.current) {
        void deleteFinancialRecordInSupabase(recordId).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao excluir NF no Supabase.", "error")
        );
      }
      emitAuthAudit(
        target?.numeroPregao || "Financeiro",
        `Removeu lançamento fiscal ${target?.numeroNfVenda || target?.numeroNfCompra || recordId}.`,
        {
          modulo: "Financeiro",
          operacao: "DELETE",
          registro_id: recordId,
          antes: target
            ? {
                numeroNfCompra: target.numeroNfCompra,
                numeroNfVenda: target.numeroNfVenda,
                fornecedor: target.fornecedor,
                valorCompra: target.valorCompra,
                valorVenda: target.valorVenda,
              }
            : null,
          depois: null,
        }
      );
      showToast("Lançamento fiscal removido.", "info");
    },
    [emitAuthAudit, financialRecords, showToast, supabaseUserIdRef]
  );

  const handleUpdateFinancialRecordStatus = useCallback(
    (recordId: string, status: string) => {
      const target = financialRecords.find((r) => r.id === recordId);
      setFinancialRecords((prev) =>
        prev.map((r) => (r.id === recordId ? { ...r, statusRecebimento: status } : r))
      );
      if (target) {
        mirrorFinancialToSupabase({ ...target, statusRecebimento: status });
      }
    },
    [financialRecords, mirrorFinancialToSupabase]
  );

  const handleRegisterEntryInvoice = useCallback(
    async (payload: EntryInvoicePayload) => {
      const nowIso = new Date().toISOString();
      const recId = `fin-ent-${Date.now()}`;
      const linkedTender = payload.licitacaoId
        ? tendersRef.current.find((t) => t.id === payload.licitacaoId)
        : undefined;

      let nfCompraNome = `NF_Entrada_${payload.numeroNf}.pdf`;
      let nfCompraPath: string | undefined;
      let boletoNome = payload.boletoFile?.name;
      let boletoPath: string | undefined;

      if (supabaseUserIdRef.current) {
        try {
          if (payload.nfFile) {
            const upNf = await uploadDocumentToSupabaseStorage(
              payload.nfFile,
              `nfs-compra/${recId}`
            );
            nfCompraNome = upNf.fileName;
            nfCompraPath = upNf.path;
          }
          if (payload.boletoFile) {
            const upBol = await uploadDocumentToSupabaseStorage(
              payload.boletoFile,
              `boletos/${recId}`
            );
            boletoNome = upBol.fileName;
            boletoPath = upBol.path;
          }
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : "Erro ao enviar arquivos da entrada para Storage.",
            "error"
          );
        }
      }

      const totalProdutos = payload.itens.reduce(
        (acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.valorUnitario) || 0),
        0
      );
      const totalCompra = totalProdutos + (Number(payload.freteTotal) || 0);

      const record: FinancialRecord = {
        id: recId,
        licitacaoId: linkedTender?.id || "",
        numeroPregao: linkedTender?.numeroPregao || `Entrada NF #${payload.numeroNf}`,
        orgao: linkedTender?.orgao || "Estoque / Compra Direta",
        fornecedor: payload.fornecedorNome,
        fornecedorCnpj: payload.fornecedorCnpj,
        itensCobertos: payload.itens.map((i) => `${i.qtd}x ${i.descricao}`).join(", "),
        garantiaMeses: 12,
        numeroNfCompra: payload.numeroNf,
        nfCompraNome,
        nfCompraPath,
        numeroNfVenda: "-",
        nfVendaNome: "Entrada de Mercadoria",
        numeroEmpenho: linkedTender?.empenho?.numero || "-",
        valorVenda: 0,
        valorCompra: totalProdutos,
        freteTotal: Number(payload.freteTotal) || 0,
        custoParticipacao: 0,
        impostosValor: 0,
        statusRecebimento: "Entrada Registrada",
        dataRegistro: payload.dataEmissao || nowIso.slice(0, 10),
        dataEmissao: payload.dataEmissao,
        tipoRegistro: "entrada",
        formaPagamentoCompra: payload.formaPagamento,
        linhaDigitavelOuPix: payload.linhaDigitavelOuPix,
        dataVencimentoCompra: payload.dataVencimento,
        boletoNome,
        boletoPath,
        itensEntrada: payload.itens.map((i) => ({
          id: i.id,
          inventoryItemId: i.inventoryItemId,
          sku: i.sku,
          ncm: i.ncm,
          descricao: i.descricao,
          unidade: i.unidade,
          qtd: i.qtd,
          valorUnitario: i.valorUnitario,
          valorTotal: Number((i.qtd * i.valorUnitario).toFixed(2)),
        })),
      };

      setFinancialRecords((prev) => [record, ...prev]);
      mirrorFinancialToSupabase(record);

      const invMap = new Map<string, InventoryItem>(inventory.map((it) => [it.id, { ...it }]));
      const touchedIds = new Set<string>();
      for (const line of payload.itens) {
        const addQty = Math.max(0, Number(line.qtd) || 0);
        if (addQty <= 0) continue;
        let match = line.inventoryItemId ? invMap.get(line.inventoryItemId) : undefined;
        if (!match && line.sku) {
          match = Array.from(invMap.values()).find(
            (i) => i.sku.trim().toLowerCase() === line.sku!.trim().toLowerCase()
          );
        }
        if (!match) {
          const normDesc = line.descricao.trim().toLowerCase();
          match = Array.from(invMap.values()).find((i) => i.nome.trim().toLowerCase() === normDesc);
        }
        if (match) {
          const oldQty = Number(match.quantidadeAtual) || 0;
          const oldCost = Number(match.custoMedioUnitario) || 0;
          const newQty = oldQty + addQty;
          const avgCost =
            newQty > 0
              ? Number(((oldQty * oldCost + addQty * line.valorUnitario) / newQty).toFixed(2))
              : line.valorUnitario;
          const mov: InventoryMovement = {
            id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            tipo: "entrada",
            motivo: `Entrada NF #${payload.numeroNf}`,
            qtd: addQty,
            custoUnitario: line.valorUnitario,
            nfCompra: payload.numeroNf,
            licitacaoId: linkedTender?.id,
            numeroPregao: linkedTender?.numeroPregao,
            usuario: currentActorName,
            data: nowIso,
            observacao: `Fornecedor: ${payload.fornecedorNome}`,
          };
          invMap.set(match.id, {
            ...match,
            quantidadeAtual: newQty,
            custoMedioUnitario: avgCost,
            ncm: line.ncm || match.ncm,
            nfCompra: payload.numeroNf,
            fornecedorNome: payload.fornecedorNome || match.fornecedorNome,
            ultimaAtualizacao: nowIso,
            movimentacoes: [mov, ...(match.movimentacoes || [])].slice(0, 200),
          });
          touchedIds.add(match.id);
        } else {
          const newId = `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          invMap.set(newId, {
            id: newId,
            sku: line.sku || `SKU-${Date.now().toString().slice(-5)}`,
            ncm: line.ncm,
            nome: line.descricao,
            categoria: payload.fornecedorCategoria || "Geral / Suprimentos",
            unidade: line.unidade || "UN",
            localizacao: "Almoxarifado Principal",
            quantidadeAtual: addQty,
            estoqueMinimo: 2,
            custoMedioUnitario: Number(line.valorUnitario) || 0,
            nfCompra: payload.numeroNf,
            fornecedorNome: payload.fornecedorNome,
            ultimaAtualizacao: nowIso,
            reservas: [],
            movimentacoes: [
              {
                id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                tipo: "entrada",
                motivo: `Cadastro automático via NF #${payload.numeroNf}`,
                qtd: addQty,
                custoUnitario: line.valorUnitario,
                nfCompra: payload.numeroNf,
                usuario: currentActorName,
                data: nowIso,
              },
            ],
          });
          touchedIds.add(newId);
        }
      }
      if (touchedIds.size > 0) {
        setInventory(Array.from(invMap.values()));
        for (const invId of touchedIds) {
          const itemToSave = invMap.get(invId);
          if (itemToSave) mirrorInventoryToSupabase(itemToSave);
        }
      }

      const pagarEntry: FinanceiroLancamento = {
        id: `fin-pagar-${Date.now()}`,
        tipo: "pagar",
        descricao: `NF Entrada #${payload.numeroNf} — ${payload.fornecedorNome}`,
        categoria: "Compra de Mercadorias / Estoque",
        contraparte: payload.fornecedorNome,
        documentoRef: `NF ${payload.numeroNf}`,
        licitacaoId: linkedTender?.id,
        numeroPregao: linkedTender?.numeroPregao,
        dataVencimento: payload.dataVencimento || nowIso.slice(0, 10),
        valor: Number(totalCompra.toFixed(2)),
        status: "Pendente",
        contaBancaria: bankAccounts[0]?.banco || "Conta Principal",
        formaPagamento: payload.formaPagamento,
        linhaDigitavelOuPix: payload.linhaDigitavelOuPix,
        boletoNome,
        boletoPath,
        conciliadoBancario: false,
        atualizadoEm: nowIso,
      };
      setFinanceiroLancamentos((prev) => [pagarEntry, ...prev]);
      mirrorFinanceiroLancamentoToSupabase(pagarEntry);

      emitAuthAudit(
        linkedTender?.numeroPregao || `NF #${payload.numeroNf}`,
        `Registrou entrada NF #${payload.numeroNf} (${payload.fornecedorNome}) — Estoque atualizado e Conta a Pagar criada.`,
        { modulo: "Financeiro", operacao: "CREATE", registro_id: recId }
      );
      showToast(`NF Entrada #${payload.numeroNf} registrada no Estoque e Contas a Pagar!`);
    },
    [
      bankAccounts,
      currentActorName,
      emitAuthAudit,
      inventory,
      mirrorFinanceiroLancamentoToSupabase,
      mirrorFinancialToSupabase,
      mirrorInventoryToSupabase,
      setInventory,
      showToast,
      supabaseUserIdRef,
      tendersRef,
    ]
  );

  const handleBatchImportEntryXmls = useCallback(
    async (
      invoices: ParsedBatchXmlInvoice[]
    ): Promise<{ imported: number; skippedDuplicates: number }> => {
      const existingKeys = new Set(
        financialRecords
          .map((r) => (r.chaveAcessoNf || "").trim())
          .filter((k) => k.length > 0)
      );

      let imported = 0;
      let skippedDuplicates = 0;
      const nowIso = new Date().toISOString();

      const nextRecords: FinancialRecord[] = [];
      const nextLancamentos: FinanceiroLancamento[] = [];
      const invMap = new Map<string, InventoryItem>(inventory.map((it) => [it.id, { ...it }]));
      const touchedInvIds = new Set<string>();
      const currentSuppliers = [...suppliers];
      const createdSuppliers: Supplier[] = [];

      for (const inv of invoices) {
        const chave = (inv.chaveAcessoNf || "").trim();
        if (chave && existingKeys.has(chave)) {
          skippedDuplicates += 1;
          continue;
        }
        if (chave) existingKeys.add(chave);

        const recId = `fin-xml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        let nfCompraPath: string | undefined;
        if (supabaseUserIdRef.current && inv.xmlFile) {
          try {
            const up = await uploadDocumentToSupabaseStorage(
              inv.xmlFile,
              `nfs-compra/${recId}`,
              inv.xmlFile.name
            );
            nfCompraPath = up.path;
          } catch {
            // Segue sem Storage
          }
        }

        const rec: FinancialRecord = {
          id: recId,
          licitacaoId: "",
          numeroPregao: `XML NF #${inv.numeroNf}`,
          orgao: "Importação XML em Lote",
          fornecedor: inv.fornecedorNome,
          fornecedorCnpj: inv.fornecedorCnpj,
          itensCobertos: inv.itens.map((i) => `${i.qtd}x ${i.descricao}`).join(", "),
          garantiaMeses: 12,
          numeroNfCompra: inv.numeroNf,
          serieNf: inv.serieNf,
          chaveAcessoNf: chave || undefined,
          nfCompraNome: inv.xmlFile?.name || `NFe_${inv.numeroNf}.xml`,
          nfCompraPath,
          numeroNfVenda: "-",
          nfVendaNome: "Entrada XML",
          numeroEmpenho: "-",
          valorVenda: 0,
          valorCompra: inv.valorProdutos || inv.valorTotalNf,
          freteTotal: inv.freteTotal,
          custoParticipacao: 0,
          impostosValor: 0,
          statusRecebimento: "Entrada Registrada",
          dataRegistro: inv.dataEmissao || nowIso.slice(0, 10),
          dataEmissao: inv.dataEmissao,
          tipoRegistro: "entrada",
          itensEntrada: inv.itens.map((i) => ({
            id: i.id,
            inventoryItemId: i.inventoryItemId,
            sku: i.sku,
            ncm: i.ncm,
            descricao: i.descricao,
            unidade: i.unidade,
            qtd: i.qtd,
            valorUnitario: i.valorUnitario,
            valorTotal: Number((i.qtd * i.valorUnitario).toFixed(2)),
          })),
          duplicatas: inv.duplicatas,
        };
        nextRecords.push(rec);

        for (const line of inv.itens) {
          const addQty = Math.max(0, Number(line.qtd) || 0);
          if (addQty <= 0) continue;
          let match = line.sku
            ? Array.from(invMap.values()).find(
                (i) => i.sku.trim().toLowerCase() === line.sku!.trim().toLowerCase()
              )
            : undefined;
          if (!match && line.ncm) {
            match = Array.from(invMap.values()).find(
              (i) =>
                (i.ncm || "").trim() === line.ncm!.trim() &&
                i.nome.trim().toLowerCase() === line.descricao.trim().toLowerCase()
            );
          }
          if (!match) {
            const normDesc = line.descricao.trim().toLowerCase();
            match = Array.from(invMap.values()).find(
              (i) => i.nome.trim().toLowerCase() === normDesc
            );
          }
          if (match) {
            const oldQty = Number(match.quantidadeAtual) || 0;
            const oldCost = Number(match.custoMedioUnitario) || 0;
            const newQty = oldQty + addQty;
            const avgCost =
              newQty > 0
                ? Number(((oldQty * oldCost + addQty * line.valorUnitario) / newQty).toFixed(2))
                : line.valorUnitario;
            const mov: InventoryMovement = {
              id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              tipo: "entrada",
              motivo: `XML NF #${inv.numeroNf}`,
              qtd: addQty,
              custoUnitario: line.valorUnitario,
              nfCompra: inv.numeroNf,
              usuario: currentActorName,
              data: nowIso,
              observacao: `Fornecedor: ${inv.fornecedorNome}`,
            };
            invMap.set(match.id, {
              ...match,
              quantidadeAtual: newQty,
              custoMedioUnitario: avgCost,
              ncm: line.ncm || match.ncm,
              nfCompra: inv.numeroNf,
              fornecedorNome: inv.fornecedorNome || match.fornecedorNome,
              ultimaAtualizacao: nowIso,
              movimentacoes: [mov, ...(match.movimentacoes || [])].slice(0, 200),
            });
            touchedInvIds.add(match.id);
          } else {
            const newInvId = `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
            invMap.set(newInvId, {
              id: newInvId,
              sku: line.sku || `SKU-${Date.now().toString().slice(-5)}`,
              ncm: line.ncm,
              nome: line.descricao,
              categoria: "Geral / Suprimentos",
              unidade: line.unidade || "UN",
              localizacao: "Almoxarifado Principal",
              quantidadeAtual: addQty,
              estoqueMinimo: 2,
              custoMedioUnitario: Number(line.valorUnitario) || 0,
              nfCompra: inv.numeroNf,
              fornecedorNome: inv.fornecedorNome,
              ultimaAtualizacao: nowIso,
              reservas: [],
              movimentacoes: [
                {
                  id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  tipo: "entrada",
                  motivo: `Importação XML NF #${inv.numeroNf}`,
                  qtd: addQty,
                  custoUnitario: line.valorUnitario,
                  nfCompra: inv.numeroNf,
                  usuario: currentActorName,
                  data: nowIso,
                },
              ],
            });
            touchedInvIds.add(newInvId);
          }
        }

        const cleanCnpj = (inv.fornecedorCnpj || "").replace(/\D/g, "");
        const hasSupplier = currentSuppliers.some(
          (s) =>
            (cleanCnpj && (s.cnpj || "").replace(/\D/g, "") === cleanCnpj) ||
            s.nomeFantasia.trim().toLowerCase() === inv.fornecedorNome.trim().toLowerCase()
        );
        if (!hasSupplier && inv.fornecedorNome.trim()) {
          const newSup: Supplier = {
            id: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            razaoSocial: inv.fornecedorNome.trim(),
            nomeFantasia: inv.fornecedorNome.trim(),
            cnpj: inv.fornecedorCnpj || "",
            categoria: "Geral / Suprimentos",
            whatsapp: "",
            cidadeUf: inv.fornecedorCidadeUf || "Brasil",
            prazoEntrega: "Conforme NF",
            avaliacao: 5,
            produtos: [],
            ocorrencias: [],
          };
          currentSuppliers.unshift(newSup);
          createdSuppliers.push(newSup);
        }

        if (inv.duplicatas && inv.duplicatas.length > 0) {
          for (const dup of inv.duplicatas) {
            nextLancamentos.push({
              id: `fin-dup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              tipo: "pagar",
              descricao: `NF #${inv.numeroNf} (Dup ${dup.numero}) — ${inv.fornecedorNome}`,
              categoria: "Compra de Mercadorias / Estoque",
              contraparte: inv.fornecedorNome,
              documentoRef: `NF ${inv.numeroNf} / ${dup.numero}`,
              dataVencimento: dup.vencimento || inv.dataEmissao || nowIso.slice(0, 10),
              valor: Number(dup.valor) || 0,
              status: "Pendente",
              contaBancaria: bankAccounts[0]?.banco || "Conta Principal",
              formaPagamento: "Boleto Bancário",
              conciliadoBancario: false,
              atualizadoEm: nowIso,
            });
          }
        } else if (inv.valorTotalNf > 0) {
          nextLancamentos.push({
            id: `fin-xmlp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            tipo: "pagar",
            descricao: `NF Entrada #${inv.numeroNf} — ${inv.fornecedorNome}`,
            categoria: "Compra de Mercadorias / Estoque",
            contraparte: inv.fornecedorNome,
            documentoRef: `NF ${inv.numeroNf}`,
            dataVencimento: inv.dataEmissao || nowIso.slice(0, 10),
            valor: Number(inv.valorTotalNf) || 0,
            status: "Pendente",
            contaBancaria: bankAccounts[0]?.banco || "Conta Principal",
            formaPagamento: "Boleto Bancário",
            conciliadoBancario: false,
            atualizadoEm: nowIso,
          });
        }

        imported += 1;
      }

      if (nextRecords.length > 0) {
        setFinancialRecords((prev) => [...nextRecords, ...prev]);
        for (const r of nextRecords) {
          mirrorFinancialToSupabase(r);
        }
      }
      if (touchedInvIds.size > 0) {
        setInventory(Array.from(invMap.values()));
        for (const id of touchedInvIds) {
          const it = invMap.get(id);
          if (it) mirrorInventoryToSupabase(it);
        }
      }
      setSuppliers(currentSuppliers);
      for (const s of createdSuppliers) {
        if (supabaseUserIdRef.current) {
          void upsertSupplierInSupabase(s).catch(() => {});
        }
      }
      if (nextLancamentos.length > 0) {
        setFinanceiroLancamentos((prev) => [...nextLancamentos, ...prev]);
        for (const l of nextLancamentos) {
          mirrorFinanceiroLancamentoToSupabase(l);
        }
      }

      emitAuthAudit(
        "Importação XML em Lote",
        `Importou ${imported} XML(s) de NF-e de Entrada (${skippedDuplicates} duplicado(s) ignorado(s)).`,
        { modulo: "Financeiro", operacao: "CREATE" }
      );
      showToast(
        `XMLs processados: ${imported} importada(s), ${skippedDuplicates} duplicada(s) ignorada(s).`
      );
      return { imported, skippedDuplicates };
    },
    [
      bankAccounts,
      currentActorName,
      emitAuthAudit,
      financialRecords,
      inventory,
      mirrorFinanceiroLancamentoToSupabase,
      mirrorFinancialToSupabase,
      mirrorInventoryToSupabase,
      setInventory,
      setSuppliers,
      showToast,
      supabaseUserIdRef,
      suppliers,
    ]
  );

  const handleAddPurchaseRecord = useCallback(
    async (
      record: FinancialRecord,
      supplierInfo?: SupplierAutoRegisterInfo,
      files?: { compraFile?: File | null; vendaFile?: File | null }
    ) => {
      let enrichedRecord: FinancialRecord = { ...record };

      if (supabaseUserIdRef.current) {
        try {
          if (files?.compraFile) {
            const upCompra = await uploadDocumentToSupabaseStorage(
              files.compraFile,
              `nfs-compra/${record.id}`
            );
            enrichedRecord = {
              ...enrichedRecord,
              nfCompraNome: upCompra.fileName,
              nfCompraPath: upCompra.path,
            };
          }
          if (files?.vendaFile) {
            const upVenda = await uploadDocumentToSupabaseStorage(
              files.vendaFile,
              `nfs-venda/${record.id}`
            );
            enrichedRecord = {
              ...enrichedRecord,
              nfVendaNome: upVenda.fileName,
              nfVendaPath: upVenda.path,
            };
          }
        } catch (err) {
          showToast(
            err instanceof Error
              ? err.message
              : "Erro ao enviar arquivos das NFs para o Supabase Storage.",
            "error"
          );
        }
      }

      setFinancialRecords((prev) => [enrichedRecord, ...prev]);
      mirrorFinancialToSupabase(enrichedRecord);

      let autoCreated = false;
      if (supplierInfo?.nome?.trim()) {
        const normCnpj = (supplierInfo.cnpj || "").replace(/\D/g, "");
        const normName = supplierInfo.nome.trim().toLowerCase();

        const existingSupplier = suppliers.find((s) => {
          const sCnpj = (s.cnpj || "").replace(/\D/g, "");
          if (normCnpj && sCnpj && sCnpj === normCnpj) return true;
          return (
            s.nomeFantasia.trim().toLowerCase() === normName ||
            s.razaoSocial.trim().toLowerCase() === normName
          );
        });

        const newProd =
          enrichedRecord.itensCobertos && enrichedRecord.valorCompra > 0
            ? {
                id: `p-${Date.now()}`,
                nome: `${enrichedRecord.itensCobertos.slice(0, 70)} (NF #${enrichedRecord.numeroNfCompra})`,
                preco: enrichedRecord.valorCompra,
                dataCotacao: enrichedRecord.dataRegistro,
              }
            : null;

        if (existingSupplier) {
          const updatedSupplier: Supplier = {
            ...existingSupplier,
            cnpj: existingSupplier.cnpj || supplierInfo.cnpj || "",
            cidadeUf: existingSupplier.cidadeUf || supplierInfo.cidadeUf || "",
            produtos: newProd
              ? [newProd, ...existingSupplier.produtos]
              : existingSupplier.produtos,
          };
          setSuppliers((prev) =>
            prev.map((s) => (s.id === existingSupplier.id ? updatedSupplier : s))
          );
          if (supabaseUserIdRef.current) {
            void upsertSupplierInSupabase(updatedSupplier).catch(() => {});
          }
        } else {
          autoCreated = true;
          const created: Supplier = {
            id: `sup-${Date.now()}`,
            razaoSocial: supplierInfo.nome.trim(),
            nomeFantasia: supplierInfo.nome.trim(),
            cnpj: supplierInfo.cnpj || "",
            categoria: supplierInfo.categoria || "Geral / Suprimentos",
            whatsapp: supplierInfo.telefone || "",
            cidadeUf: supplierInfo.cidadeUf || "Brasil",
            prazoEntrega: "Conforme NF",
            avaliacao: 5,
            produtos: newProd ? [newProd] : [],
            ocorrencias: [],
          };
          setSuppliers((prev) => [created, ...prev]);
          if (supabaseUserIdRef.current) {
            void upsertSupplierInSupabase(created).catch(() => {});
          }
        }
      }

      emitAuthAudit(
        enrichedRecord.numeroPregao,
        `Registrou NF Compra #${enrichedRecord.numeroNfCompra} (${enrichedRecord.fornecedor}) e NF Venda #${enrichedRecord.numeroNfVenda}.`,
        { modulo: "Financeiro", operacao: "CREATE", registro_id: enrichedRecord.id }
      );
      showToast(
        autoCreated
          ? `NF salva e fornecedor "${enrichedRecord.fornecedor}" cadastrado automaticamente!`
          : "Notas Fiscais de Entrada/Saída e custos salvos!"
      );
    },
    [
      emitAuthAudit,
      mirrorFinancialToSupabase,
      setSuppliers,
      showToast,
      supabaseUserIdRef,
      suppliers,
    ]
  );

  const handleExplainNfeRejection = useCallback(
    async (input: {
      codigo?: string;
      mensagem: string;
      nfeNumero?: string;
      cfop?: string;
      ncm?: string;
    }) => {
      try {
        const res = await apiFetch("/api/nfe/explain-rejection", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            codigoRejeicao: input.codigo,
            mensagemRejeicao: input.mensagem,
            cfop: input.cfop,
            ncm: input.ncm,
            regimeTributario: companyRef.current.regimeTributario,
          }),
        });
        return await safeParseApiResponse<{
          causaProvavel: string;
          camposVerificar: string[];
          passosCorrecao: string[];
        }>(res, {
          requiredFields: ["causaProvavel"],
          defaultError: "Não foi possível diagnosticar a rejeição via IA.",
        });
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : "Falha de comunicação ao consultar diagnóstico de rejeição.",
          "error"
        );
        return null;
      }
    },
    [apiFetch, companyRef, showToast]
  );

  const handleIssueNfe = useCallback(
    (nfeDraft: IssuedNfe) => {
      const prepared = localEmissorAdapter.prepararEmissao({
        draft: nfeDraft,
        chaveAcesso: nfeDraft.chaveAcesso,
        nowIso: nfeDraft.dataEmissao || new Date().toISOString(),
      });
      const finalNfe: IssuedNfe = {
        ...prepared,
        id: nfeDraft.id || prepared.id,
        status: nfeDraft.status || prepared.status,
      };
      setIssuedNfes((prev) => [finalNfe, ...prev]);
      if (supabaseUserIdRef.current) {
        void upsertIssuedNfeInSupabase(finalNfe).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao salvar NF-e no Supabase.", "error")
        );
      }

      const nowIso = new Date().toISOString();
      const invMap = new Map<string, InventoryItem>(inventory.map((it) => [it.id, { ...it }]));
      const touchedInvIds = new Set<string>();
      for (const line of finalNfe.itens) {
        const qtySold = Math.max(0, Number(line.qtd) || 0);
        if (qtySold <= 0) continue;
        let match = line.inventoryItemId ? invMap.get(line.inventoryItemId) : undefined;
        if (!match && line.codigo) {
          match = Array.from(invMap.values()).find(
            (i) => i.sku.trim().toLowerCase() === line.codigo.trim().toLowerCase()
          );
        }
        if (!match) {
          const normDesc = line.descricao.trim().toLowerCase();
          match = Array.from(invMap.values()).find(
            (i) => i.nome.trim().toLowerCase() === normDesc
          );
        }
        if (match && (Number(match.quantidadeAtual) || 0) > 0) {
          const deductQty = Math.min(qtySold, Number(match.quantidadeAtual) || 0);
          if (deductQty > 0) {
            const newQty = Math.max(0, (Number(match.quantidadeAtual) || 0) - deductQty);
            const mov: InventoryMovement = {
              id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              tipo: "saida",
              motivo: `Saída via NF-e #${finalNfe.numero}`,
              qtd: deductQty,
              licitacaoId: finalNfe.licitacaoId || undefined,
              numeroPregao: finalNfe.numeroPregao || undefined,
              usuario: currentActorName,
              data: nowIso,
              observacao: `Destinatário: ${finalNfe.destinatarioNome}`,
            };
            invMap.set(match.id, {
              ...match,
              quantidadeAtual: newQty,
              ultimaAtualizacao: nowIso,
              movimentacoes: [mov, ...(match.movimentacoes || [])].slice(0, 200),
            });
            touchedInvIds.add(match.id);
          }
        }
      }
      if (touchedInvIds.size > 0) {
        setInventory(Array.from(invMap.values()));
        for (const invId of touchedInvIds) {
          const itemToSave = invMap.get(invId);
          if (itemToSave) mirrorInventoryToSupabase(itemToSave);
        }
      }

      const linkedTender = tendersRef.current.find((t) => t.id === finalNfe.licitacaoId);
      const finRecId = `fin-nfe-${Date.now()}`;
      const xmlFileName = `NFe_${finalNfe.numero}_Serie${finalNfe.serie}.xml`;
      const compraVinculada = finalNfe.itens.reduce(
        (acc, i) => acc + (Number(i.custoCompraUnitario) || 0) * (Number(i.qtd) || 0),
        0
      );
      const nfEntradaRefStr =
        Array.from(
          new Set(
            finalNfe.itens
              .map((i) => i.nfEntradaNumeroRef)
              .filter((v): v is string => Boolean(v && v.trim()))
          )
        ).join(", ") || "-";

      const finRec: FinancialRecord = {
        id: finRecId,
        licitacaoId: finalNfe.licitacaoId,
        numeroPregao: finalNfe.numeroPregao || `NF-e ${finalNfe.numero}`,
        orgao: finalNfe.destinatarioNome,
        fornecedor: companyRef.current.nomeFantasia,
        itensCobertos: finalNfe.itens.map((i) => `${i.qtd}x ${i.descricao}`).join(", "),
        garantiaMeses: 12,
        numeroNfCompra: nfEntradaRefStr,
        nfCompraNome:
          nfEntradaRefStr !== "-"
            ? `Vinculada NF Entrada #${nfEntradaRefStr}`
            : "Emissão Própria",
        numeroNfVenda: finalNfe.numero,
        serieNf: finalNfe.serie,
        chaveAcessoNf: finalNfe.chaveAcesso,
        nfVendaNome: xmlFileName,
        numeroEmpenho: finalNfe.numeroEmpenho,
        valorVenda: finalNfe.valorTotal,
        valorCompra: Number(compraVinculada.toFixed(2)),
        freteTotal: finalNfe.valorFrete,
        custoParticipacao: 0,
        impostosValor: finalNfe.valorImpostosEstimados,
        statusRecebimento: "NF Emitida",
        dataRegistro: finalNfe.dataEmissao.slice(0, 10),
        dataEmissao: finalNfe.dataEmissao.slice(0, 10),
        dataEntregaAtesto: finalNfe.dataEmissao.slice(0, 10),
        prazoPagamentoDias: 30,
        categoria: linkedTender?.categoria,
        tipoRegistro: "saida",
        itensSaida: finalNfe.itens.map((i) => ({
          id: i.id,
          inventoryItemId: i.inventoryItemId,
          sku: i.codigo,
          ncm: i.ncm,
          cfop: i.cfop,
          descricao: i.descricao,
          unidade: i.unidade,
          qtd: i.qtd,
          valorUnitario: i.valorUnitario,
          valorTotal: Number((i.qtd * i.valorUnitario - i.desconto).toFixed(2)),
        })),
      };
      setFinancialRecords((prev) => [finRec, ...prev]);
      if (supabaseUserIdRef.current) {
        const xmlBlob = new Blob([finalNfe.xmlContent], { type: "application/xml" });
        void uploadDocumentToSupabaseStorage(xmlBlob, `nfs-venda/${finRecId}`, xmlFileName)
          .then((uploaded) => {
            const withPath: FinancialRecord = { ...finRec, nfVendaPath: uploaded.path };
            setFinancialRecords((prev) => prev.map((r) => (r.id === finRecId ? withPath : r)));
            mirrorFinancialToSupabase(withPath);
          })
          .catch(() => {
            mirrorFinancialToSupabase(finRec);
          });
      }

      emitAuthAudit(
        finalNfe.numeroPregao || `NF-e ${finalNfe.numero}`,
        `Emitiu NF-e #${finalNfe.numero} (${finalNfe.destinatarioNome}) no valor de ${formatCurrency(
          finalNfe.valorTotal
        )}${
          touchedInvIds.size > 0
            ? ` • Baixa automática em ${touchedInvIds.size} item(ns) do estoque`
            : ""
        }.`,
        { modulo: "NF-e", operacao: "CREATE", registro_id: finalNfe.id }
      );
      showToast(`NF-e #${finalNfe.numero} emitida e registrada!`);
    },
    [
      companyRef,
      currentActorName,
      emitAuthAudit,
      inventory,
      mirrorFinancialToSupabase,
      mirrorInventoryToSupabase,
      setInventory,
      showToast,
      supabaseUserIdRef,
      tendersRef,
    ]
  );

  const handleCancelNfe = useCallback(
    (nfeId: string, motivo?: string) => {
      const target = issuedNfes.find((n) => n.id === nfeId);
      if (!target) return;
      const result = localEmissorAdapter.registrarCancelamento({
        nfe: target,
        motivo: motivo || "Cancelamento solicitado via sistema NEXLIC.",
        actorName: currentActorName,
        prazoHoras: globalParamsRef.current.nfeCancelamentoPrazoHoras ?? 24,
      });
      if (!result.ok || !result.updatedNfe) {
        showToast(result.error || "Não foi possível cancelar a NF-e.", "error");
        return;
      }
      const updatedNfe = result.updatedNfe;
      setIssuedNfes((prev) => prev.map((n) => (n.id === nfeId ? updatedNfe : n)));
      if (supabaseUserIdRef.current) {
        void upsertIssuedNfeInSupabase(updatedNfe).catch(() => {});
      }
      emitAuthAudit(
        `NF-e #${target.numero}`,
        `Cancelou NF-e #${target.numero}. Motivo: ${updatedNfe.motivoCancelamento}`,
        {
          modulo: "NF-e",
          operacao: "CANCEL",
          registro_id: nfeId,
          antes: { status: target.status, valorTotal: target.valorTotal },
          depois: {
            status: updatedNfe.status,
            motivoCancelamento: updatedNfe.motivoCancelamento,
            canceladaEm: updatedNfe.canceladaEm,
          },
        }
      );
      showToast(`NF-e #${target.numero} cancelada com justificativa registrada.`, "info");
    },
    [currentActorName, emitAuthAudit, globalParamsRef, issuedNfes, showToast, supabaseUserIdRef]
  );

  const handleManualChangeNfeStatus = useCallback(
    (
      nfeId: string,
      novoStatus: EmissorNfeStatus,
      details?: {
        protocoloAutorizacao?: string;
        codigoRejeicao?: string;
        mensagemRejeicao?: string;
      }
    ) => {
      const target = issuedNfes.find((n) => n.id === nfeId);
      if (!target) return;
      const updatedNfe = localEmissorAdapter.alterarStatusManual(
        target,
        novoStatus,
        currentActorName,
        details
      );
      setIssuedNfes((prev) => prev.map((n) => (n.id === nfeId ? updatedNfe : n)));
      if (supabaseUserIdRef.current) {
        void upsertIssuedNfeInSupabase(updatedNfe).catch(() => {});
      }
      emitAuthAudit(
        `NF-e #${target.numero}`,
        `Alterou manualmente status da NF-e #${target.numero} para "${novoStatus}".`,
        {
          modulo: "NF-e",
          operacao: "STATUS",
          registro_id: nfeId,
          antes: { status: target.status },
          depois: {
            status: updatedNfe.status,
            statusManual: true,
            codigoRejeicao: updatedNfe.codigoRejeicao,
          },
        }
      );
      showToast(`Status da NF-e #${target.numero} atualizado para "${novoStatus}".`);
    },
    [currentActorName, emitAuthAudit, issuedNfes, showToast, supabaseUserIdRef]
  );

  const handleAddCorrectionLetter = useCallback(
    (nfeId: string, texto: string) => {
      const target = issuedNfes.find((n) => n.id === nfeId);
      const updated = target ? { ...target, cartaCorrecao: texto } : null;
      setIssuedNfes((prev) =>
        prev.map((n) => (n.id === nfeId ? { ...n, cartaCorrecao: texto } : n))
      );
      if (updated && supabaseUserIdRef.current) {
        void upsertIssuedNfeInSupabase(updated).catch(() => {});
      }
      emitAuthAudit("NF-e", `Registrou CC-e na NF-e ${nfeId}.`, {
        modulo: "NF-e",
        operacao: "UPDATE",
        registro_id: nfeId,
      });
      showToast("Carta de Correção (CC-e) registrada!");
    },
    [emitAuthAudit, issuedNfes, showToast, supabaseUserIdRef]
  );

  return {
    financialRecords,
    setFinancialRecords,
    financeiroLancamentos,
    setFinanceiroLancamentos,
    bankAccounts,
    setBankAccounts,
    bankWebhookConfig,
    setBankWebhookConfig,
    issuedNfes,
    setIssuedNfes,
    monthlyBillingGoal,
    setMonthlyBillingGoal,
    monthlyProfitGoal,
    setMonthlyProfitGoal,
    certificate,
    setCertificate,
    warranties,
    setWarranties,
    partnerDeletionAlert,
    setPartnerDeletionAlert,
    financeiroLancamentosMapRef,
    shownDeletionAlertSignaturesRef,
    locallyDeletedLancamentoIdsRef,
    evaluatePartnerDeletionAlertForRow,
    mirrorFinancialToSupabase,
    mirrorFinanceiroLancamentoToSupabase,
    handleUpdateBillingGoal,
    handleUpdateProfitGoal,
    handleUpdateReceivable,
    handleSaveFinanceiroLancamento,
    handleRequestLancamentoDeletion,
    handleApproveLancamentoDeletion,
    handleRejectLancamentoDeletion,
    handleSaveBankAccounts,
    handleSaveBankWebhookConfig,
    handleRegisterWarranty,
    handleDeleteWarranty,
    handleInspectCertificate,
    handleRemoveCertificate,
    handleUploadNfToRecord,
    handleDeleteFinancialRecord,
    handleUpdateFinancialRecordStatus,
    handleRegisterEntryInvoice,
    handleBatchImportEntryXmls,
    handleAddPurchaseRecord,
    handleExplainNfeRejection,
    handleIssueNfe,
    handleCancelNfe,
    handleManualChangeNfeStatus,
    handleAddCorrectionLetter,
  };
}
