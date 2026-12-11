import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Copy,
  FileCheck2,
  History,
  PackageMinus,
  Plus,
  Printer,
  Scale,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { CATALOG_CATEGORIES, CATALOG_UNITS, formatCurrency, formatShortDate } from "../data/seed";
import { addLocalDays, diffLocalDays, todayLocalISO } from "../lib/dates";
import { printElementById } from "../lib/printArea";
import {
  EMPENHO_STAGES,
  advanceEmpenhoStage,
  collectAllEmpenhoFlowRecords,
  computeOrganDelayStats,
  createEmpenhoFlowRecord,
  detectEmpenhoFlowAlerts,
  getStageEvent,
  normalizeOrgaoKey,
  syncEmpenhoFlowAlertsToHub,
  upsertEmpenhoFlowInSupabase,
} from "../lib/empenhoPaymentFlow";
import type {
  ActiveRole,
  ArpContract,
  ArpContractItem,
  ArpPartialEmpenho,
  CompanyProfile,
  ContractEmpenhoRecord,
  EmpenhoStageKey,
  FinancialGuarantee,
  HomologatedAta,
  InventoryItem,
  RbacUser,
  Tender,
} from "../types";
import { BrandLogo } from "./BrandLogo";
import { CommentThread } from "./CommentThread";
import { FinancialGuaranteesPanel } from "./FinancialGuaranteesPanel";

export interface PartialEmpenhoSubmitPayload {
  contractId: string;
  empenho: ArpPartialEmpenho;
  baixarEstoque: boolean;
}

interface AtasViewProps {
  company: CompanyProfile;
  atas: HomologatedAta[];
  arpContracts: ArpContract[];
  tenders: Tender[];
  inventory: InventoryItem[];
  onCreateArpContract: (contract: ArpContract) => void;
  onUpdateArpContract?: (updated: ArpContract) => void;
  onDeleteArpContract: (contractId: string) => void;
  onRegisterPartialEmpenho: (payload: PartialEmpenhoSubmitPayload) => void;
  onLogReequilibrio: (contract: ArpContract, itemDesc: string, newPrice: number) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
  activeRole?: ActiveRole;
  activeEmpresaId?: string;
  currentActorName?: string;
  currentUserId?: string;
  teamUsers?: RbacUser[];
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  financialGuarantees?: FinancialGuarantee[];
  onSaveFinancialGuarantee?: (guarantee: FinancialGuarantee) => void;
  onDeleteFinancialGuarantee?: (id: string) => void;
  initialFilter?: {
    key: number;
    subView?: "arp" | "radar-atas" | "garantias";
  } | null;
}

function getDaysUntil(dateIso: string): number {
  const diff = diffLocalDays(dateIso || "", todayLocalISO());
  return diff === null ? 999 : diff;
}

function findMatchingInventory(desc: string, inventory: InventoryItem[]): InventoryItem | null {
  const words = desc
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
  if (words.length === 0) return null;
  for (const inv of inventory) {
    const norm = `${inv.nome} ${inv.sku}`
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const hits = words.filter((w) => norm.includes(w));
    if (hits.length >= 2 || (words.length === 1 && hits.length === 1)) {
      return inv;
    }
  }
  return null;
}

export function AtasView({
  company,
  atas,
  arpContracts,
  tenders,
  inventory,
  onCreateArpContract,
  onUpdateArpContract,
  onDeleteArpContract,
  onRegisterPartialEmpenho,
  onLogReequilibrio,
  onNotifyToast,
  activeRole = "admin",
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  currentActorName = "Equipe NEXLIC",
  currentUserId,
  teamUsers = [],
  apiFetch,
  financialGuarantees = [],
  onSaveFinancialGuarantee,
  onDeleteFinancialGuarantee,
  initialFilter,
}: AtasViewProps) {
  const canManageFinancialStages = activeRole === "admin" || activeRole === "financeiro";
  const [subView, setSubView] = useState<"arp" | "radar-atas" | "garantias">(
    initialFilter?.subView === "garantias" && !canManageFinancialStages
      ? "arp"
      : initialFilter?.subView || "arp"
  );

  useEffect(() => {
    if (!initialFilter?.subView) return;
    if (initialFilter.subView === "garantias" && !canManageFinancialStages) {
      setSubView("arp");
      return;
    }
    setSubView(initialFilter.subView);
  }, [canManageFinancialStages, initialFilter]);

  const [newFlowModal, setNewFlowModal] = useState<{
    open: boolean;
    contract: ArpContract | null;
    numeroEmpenho: string;
    valorEmpenhado: number;
    prazoPagamentoContratoDias: number;
    dataNotaEmpenho: string;
    observacao: string;
  }>({
    open: false,
    contract: null,
    numeroEmpenho: "",
    valorEmpenhado: 0,
    prazoPagamentoContratoDias: 30,
    dataNotaEmpenho: todayLocalISO(),
    observacao: "",
  });

  const [stageModal, setStageModal] = useState<{
    open: boolean;
    contract: ArpContract | null;
    empenho: ContractEmpenhoRecord | null;
    etapa: EmpenhoStageKey;
    dataEvento: string;
    responsavelNome: string;
    observacao: string;
  }>({
    open: false,
    contract: null,
    empenho: null,
    etapa: "ordem_fornecimento",
    dataEvento: todayLocalISO(),
    responsavelNome: currentActorName,
    observacao: "",
  });

  const allEmpenhoFlowRecords = useMemo(
    () => collectAllEmpenhoFlowRecords(arpContracts),
    [arpContracts]
  );

  const organDelayStats = useMemo(
    () => computeOrganDelayStats(allEmpenhoFlowRecords),
    [allEmpenhoFlowRecords]
  );

  const empenhoFlowAlerts = useMemo(
    () => detectEmpenhoFlowAlerts(allEmpenhoFlowRecords, organDelayStats),
    [allEmpenhoFlowRecords, organDelayStats]
  );

  useEffect(() => {
    if (empenhoFlowAlerts.length === 0) return;
    void syncEmpenhoFlowAlertsToHub(activeEmpresaId, empenhoFlowAlerts);
  }, [activeEmpresaId, empenhoFlowAlerts]);

  const handleSaveNewEmpenhoFlow = (e: FormEvent) => {
    e.preventDefault();
    if (!newFlowModal.contract || !onUpdateArpContract) return;
    if (!canManageFinancialStages) {
      onNotifyToast("Somente Admin ou Financeiro podem iniciar fluxo financeiro de empenho.", "error");
      return;
    }
    if (!newFlowModal.numeroEmpenho.trim()) {
      onNotifyToast("Informe o número da Nota de Empenho.", "error");
      return;
    }
    const created = createEmpenhoFlowRecord({
      contratoId: newFlowModal.contract.id,
      licitacaoId: newFlowModal.contract.licitacaoId,
      numeroEmpenho: newFlowModal.numeroEmpenho.trim(),
      orgao: newFlowModal.contract.orgao,
      cnpjOrgao: newFlowModal.contract.cnpjOrgao,
      valorEmpenhado: newFlowModal.valorEmpenhado,
      prazoPagamentoContratoDias: newFlowModal.prazoPagamentoContratoDias,
      dataNotaEmpenho: newFlowModal.dataNotaEmpenho,
      responsavelNome: currentActorName,
      observacao: newFlowModal.observacao,
    });
    const updatedContract: ArpContract = {
      ...newFlowModal.contract,
      prazoPagamentoDias: newFlowModal.prazoPagamentoContratoDias,
      empenhosFluxo: [created, ...(newFlowModal.contract.empenhosFluxo || [])],
    };
    onUpdateArpContract(updatedContract);
    void upsertEmpenhoFlowInSupabase(activeEmpresaId, created);
    setNewFlowModal((prev) => ({ ...prev, open: false, contract: null }));
  };

  const handleConfirmStageAdvance = (e: FormEvent) => {
    e.preventDefault();
    if (!stageModal.contract || !stageModal.empenho || !onUpdateArpContract) return;
    if (!canManageFinancialStages && stageModal.etapa !== "entrega") {
      onNotifyToast("Perfil Técnico só pode registrar a etapa de Entrega.", "error");
      return;
    }
    const updatedEmp = advanceEmpenhoStage(stageModal.empenho, {
      etapa: stageModal.etapa,
      dataEvento: stageModal.dataEvento,
      responsavelNome: stageModal.responsavelNome || currentActorName,
      observacao: stageModal.observacao,
    });
    const updatedList = (stageModal.contract.empenhosFluxo || []).map((emp) =>
      emp.id === updatedEmp.id ? updatedEmp : emp
    );
    onUpdateArpContract({
      ...stageModal.contract,
      empenhosFluxo: updatedList,
    });
    void upsertEmpenhoFlowInSupabase(activeEmpresaId, updatedEmp);
    setStageModal((prev) => ({ ...prev, open: false, contract: null, empenho: null }));
  };

  const handleTrackPartialEmpenhoInFlow = (contract: ArpContract, pe: ArpPartialEmpenho) => {
    if (!onUpdateArpContract) return;
    const exists = (contract.empenhosFluxo || []).some(
      (e) => e.numeroEmpenho.trim().toUpperCase() === pe.numeroEmpenho.trim().toUpperCase()
    );
    if (exists) {
      onNotifyToast("Este empenho já está sendo acompanhado na esteira de 5 etapas.", "info");
      return;
    }
    const created = createEmpenhoFlowRecord({
      contratoId: contract.id,
      licitacaoId: contract.licitacaoId,
      numeroEmpenho: pe.numeroEmpenho,
      orgao: contract.orgao,
      cnpjOrgao: contract.cnpjOrgao,
      valorEmpenhado: pe.valorTotal,
      prazoPagamentoContratoDias: contract.prazoPagamentoDias ?? 30,
      dataNotaEmpenho: pe.dataEmpenho,
      responsavelNome: currentActorName,
      observacao: pe.observacao,
    });
    onUpdateArpContract({
      ...contract,
      empenhosFluxo: [created, ...(contract.empenhosFluxo || [])],
    });
    void upsertEmpenhoFlowInSupabase(activeEmpresaId, created);
    onNotifyToast(`Empenho ${pe.numeroEmpenho} adicionado à esteira de 5 etapas!`);
  };

  // Modal: New ARP Contract
  const [newArpOpen, setNewArpOpen] = useState(false);
  const [pendingDeleteContract, setPendingDeleteContract] = useState<ArpContract | null>(null);
  const [newArpForm, setNewArpForm] = useState({
    licitacaoId: "",
    numeroAta: "",
    numeroPregao: "",
    orgao: "",
    cnpjOrgao: "",
    objeto: "",
    categoria: "Material de Escritório",
    dataAssinatura: todayLocalISO(),
    dataVigenciaFim: addLocalDays(todayLocalISO(), 365),
  });
  const [newArpItems, setNewArpItems] = useState<
    Array<{
      descricao: string;
      unidade: string;
      qtdRegistrada: number;
      valorUnitario: number;
      custoFornecedor: number;
      fornecedorNome: string;
    }>
  >([
    {
      descricao: "",
      unidade: "UN",
      qtdRegistrada: 10,
      valorUnitario: 0,
      custoFornecedor: 0,
      fornecedorNome: "",
    },
  ]);

  // Modal: Register Partial Empenho
  const [partialModal, setPartialModal] = useState<{
    open: boolean;
    contract: ArpContract | null;
    numeroEmpenho: string;
    dataEmpenho: string;
    observacao: string;
    baixarEstoque: boolean;
    quantities: Record<string, number>;
  }>({
    open: false,
    contract: null,
    numeroEmpenho: "",
    dataEmpenho: todayLocalISO(),
    observacao: "",
    baixarEstoque: true,
    quantities: {},
  });

  // Modal: Reequilíbrio Econômico-Financeiro
  const [reeqModal, setReeqModal] = useState<{
    open: boolean;
    contract: ArpContract | null;
    itemId: string;
    custoAnterior: number;
    custoAtual: number;
    comprovanteRef: string;
    justificativa: string;
  }>({
    open: false,
    contract: null,
    itemId: "",
    custoAnterior: 0,
    custoAtual: 0,
    comprovanteRef: "Nota Fiscal de Compra / Tabela Oficial do Fabricante",
    justificativa:
      "Aumento extraordinário de custos dos insumos e frete na cadeia de distribuição, comprovado mediante notas fiscais e cotações anexas.",
  });

  const arpSummary = useMemo(() => {
    return arpContracts.reduce(
      (acc, c) => {
        const daysLeft = getDaysUntil(c.dataVigenciaFim);
        if (c.status === "Vigente" || c.status === "Renovada") {
          acc.activeCount += 1;
          if (daysLeft <= 30) acc.expiringSoonCount += 1;
        }
        for (const it of c.itens) {
          const totalReg = (Number(it.qtdRegistrada) || 0) * (Number(it.valorUnitario) || 0);
          const saldoQtd = Math.max(0, (Number(it.qtdRegistrada) || 0) - (Number(it.qtdEmpenhada) || 0));
          acc.totalRegistrado += totalReg;
          acc.saldoDisponivel += saldoQtd * (Number(it.valorUnitario) || 0);
        }
        return acc;
      },
      { activeCount: 0, expiringSoonCount: 0, totalRegistrado: 0, saldoDisponivel: 0 }
    );
  }, [arpContracts]);

  const handlePrefillFromTender = (tenderId: string) => {
    const t = tenders.find((x) => x.id === tenderId);
    if (!t) {
      setNewArpForm((prev) => ({ ...prev, licitacaoId: "" }));
      return;
    }
    setNewArpForm((prev) => ({
      ...prev,
      licitacaoId: t.id,
      numeroPregao: t.numeroPregao,
      orgao: t.orgao,
      objeto: t.objeto,
      categoria: t.categoria || prev.categoria,
    }));
    if (t.itens && t.itens.length > 0) {
      setNewArpItems(
        t.itens.map((it) => ({
          descricao: it.descricao,
          unidade: it.unidade || "UN",
          qtdRegistrada: Math.max(1, Number(it.qtd) || 1),
          valorUnitario: Number(it.meuLanceAtual) || Number(it.valorRef) || 0,
          custoFornecedor: Number(it.custoFornecedor) || 0,
          fornecedorNome: "",
        }))
      );
    }
  };

  const handleSubmitNewArp = (e: FormEvent) => {
    e.preventDefault();
    const validItems: ArpContractItem[] = newArpItems
      .filter((it) => it.descricao.trim())
      .map((it, idx) => ({
        id: `arp-it-${Date.now()}-${idx}`,
        numero: idx + 1,
        descricao: it.descricao.trim(),
        unidade: it.unidade || "UN",
        qtdRegistrada: Math.max(1, Number(it.qtdRegistrada) || 1),
        qtdEmpenhada: 0,
        valorUnitario: Math.max(0, Number(it.valorUnitario) || 0),
        custoFornecedor: Math.max(0, Number(it.custoFornecedor) || 0),
        fornecedorNome: it.fornecedorNome.trim() || undefined,
      }));

    if (validItems.length === 0) {
      onNotifyToast("Adicione pelo menos 1 item válido na Ata.", "error");
      return;
    }

    const contract: ArpContract = {
      id: `arp-${Date.now()}`,
      licitacaoId: newArpForm.licitacaoId || undefined,
      numeroAta: newArpForm.numeroAta.trim(),
      numeroPregao: newArpForm.numeroPregao.trim(),
      orgao: newArpForm.orgao.trim(),
      cnpjOrgao: newArpForm.cnpjOrgao.trim() || undefined,
      objeto: newArpForm.objeto.trim(),
      categoria: newArpForm.categoria,
      dataAssinatura: newArpForm.dataAssinatura,
      dataVigenciaFim: newArpForm.dataVigenciaFim,
      status: "Vigente",
      itens: validItems,
      empenhosParciais: [],
    };

    onCreateArpContract(contract);
    setNewArpOpen(false);
    setNewArpForm({
      licitacaoId: "",
      numeroAta: "",
      numeroPregao: "",
      orgao: "",
      cnpjOrgao: "",
      objeto: "",
      categoria: "Material de Escritório",
      dataAssinatura: todayLocalISO(),
      dataVigenciaFim: addLocalDays(todayLocalISO(), 365),
    });
    setNewArpItems([
      {
        descricao: "",
        unidade: "UN",
        qtdRegistrada: 10,
        valorUnitario: 0,
        custoFornecedor: 0,
        fornecedorNome: "",
      },
    ]);
  };

  const openPartialEmpenhoModal = (contract: ArpContract) => {
    const initialQty: Record<string, number> = {};
    for (const it of contract.itens) {
      initialQty[it.id] = 0;
    }
    setPartialModal({
      open: true,
      contract,
      numeroEmpenho: "",
      dataEmpenho: todayLocalISO(),
      observacao: "",
      baixarEstoque: true,
      quantities: initialQty,
    });
  };

  const buildPartialSupplierOrderText = () => {
    if (!partialModal.contract) return "";
    const selectedLines = partialModal.contract.itens
      .map((it) => {
        const q = Number(partialModal.quantities[it.id]) || 0;
        if (q <= 0) return null;
        return `• Item ${it.numero}: ${q} ${it.unidade} — ${it.descricao} (Ref. Ata ${partialModal.contract?.numeroAta})`;
      })
      .filter(Boolean);

    if (selectedLines.length === 0) return "";
    return (
      `PEDIDO AO FORNECEDOR — ${company.razaoSocial}\n` +
      `Referência: ${partialModal.contract.numeroAta} (${partialModal.contract.orgao})\n` +
      `Nota de Empenho: ${partialModal.numeroEmpenho || "A informar"}\n\n` +
      `ITENS SOLICITADOS:\n${selectedLines.join("\n")}\n\n` +
      `Favor confirmar prazo de faturamento e entrega. Contato: ${company.telefone}`
    );
  };

  const handleConfirmPartialEmpenho = (e: FormEvent) => {
    e.preventDefault();
    if (!partialModal.contract) return;

    const chosenItems = partialModal.contract.itens
      .map((it) => {
        const saldo = Math.max(0, (Number(it.qtdRegistrada) || 0) - (Number(it.qtdEmpenhada) || 0));
        const q = Math.min(saldo, Math.max(0, Number(partialModal.quantities[it.id]) || 0));
        if (q <= 0) return null;
        return {
          itemId: it.id,
          itemNumero: it.numero,
          descricao: it.descricao,
          unidade: it.unidade,
          qtd: q,
          valorUnitario: Number(it.valorUnitario) || 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (chosenItems.length === 0) {
      onNotifyToast("Informe a quantidade de pelo menos 1 item do saldo disponível.", "error");
      return;
    }

    const valorTotal = chosenItems.reduce((acc, it) => acc + it.qtd * it.valorUnitario, 0);
    const empenho: ArpPartialEmpenho = {
      id: `pe-${Date.now()}`,
      numeroEmpenho: partialModal.numeroEmpenho.trim(),
      dataEmpenho: partialModal.dataEmpenho,
      itens: chosenItems,
      valorTotal,
      baixadoEstoque: partialModal.baixarEstoque,
      observacao: partialModal.observacao.trim() || undefined,
    };

    onRegisterPartialEmpenho({
      contractId: partialModal.contract.id,
      empenho,
      baixarEstoque: partialModal.baixarEstoque,
    });
    setPartialModal((prev) => ({ ...prev, open: false, contract: null }));
  };

  const openReequilibrioModal = (contract: ArpContract) => {
    const firstItem = contract.itens[0];
    const custoAnt = Number(firstItem?.custoFornecedor) || Number(firstItem?.valorUnitario || 0) * 0.78;
    const custoAt = Number((custoAnt * 1.18).toFixed(2));
    setReeqModal({
      open: true,
      contract,
      itemId: firstItem?.id || "",
      custoAnterior: Number(custoAnt.toFixed(2)),
      custoAtual: custoAt,
      comprovanteRef: "Notas Fiscais de Compra / Tabela Oficial do Fabricante",
      justificativa:
        "Elevação extraordinária e imprevisível dos custos de aquisição junto ao fabricante/distribuidor durante a execução da Ata, comprometendo a equação econômico-financeira original.",
    });
  };

  const reequilibrioDraft = useMemo(() => {
    if (!reeqModal.contract) return { text: "", newPrice: 0, pctDiff: 0, itemDesc: "" };
    const item =
      reeqModal.contract.itens.find((i) => i.id === reeqModal.itemId) ||
      reeqModal.contract.itens[0];
    if (!item) return { text: "", newPrice: 0, pctDiff: 0, itemDesc: "" };

    const ant = Math.max(0.01, Number(reeqModal.custoAnterior) || 1);
    const atual = Math.max(0.01, Number(reeqModal.custoAtual) || ant);
    const pctDiff = ((atual - ant) / ant) * 100;
    const deltaCusto = atual - ant;
    const newPrice = Math.max(0, Number((item.valorUnitario + deltaCusto).toFixed(2)));
    const hoje = new Date().toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

    const text =
      `AO SETOR DE CONTRATOS / GESTOR DA ATA DE REGISTRO DE PREÇOS DO(A) ${reeqModal.contract.orgao.toUpperCase()}\n\n` +
      `REF.: PEDIDO DE REEQUILÍBRIO ECONÔMICO-FINANCEIRO (REVISÃO DE PREÇO REGISTRADO)\n` +
      `Ata de Registro de Preços: ${reeqModal.contract.numeroAta} | Processo: ${reeqModal.contract.numeroPregao}\n\n` +
      `A empresa ${company.razaoSocial}, inscrita no CNPJ sob o nº ${company.cnpj}, detentora da Ata de Registro de Preços em epígrafe, vem, respeitosamente, à presença de Vossa Senhoria, com fundamento no art. 124, inciso II, alínea "d", e art. 134 da Lei nº 14.133/2021, bem como no Decreto nº 11.462/2023 (arts. 25 e seguintes), requerer o REEQUILÍBRIO ECONÔMICO-FINANCEIRO do item abaixo discriminado:\n\n` +
      `1. ITEM OBJETO DO REEQUILÍBRIO\n` +
      `• Item nº ${item.numero}: ${item.descricao} (${item.unidade})\n` +
      `• Preço Registrado Atual na Ata: ${formatCurrency(item.valorUnitario)}\n` +
      `• Custo Base de Fornecimento à época da proposta: ${formatCurrency(ant)}\n` +
      `• Novo Custo Comprovado do Fornecedor: ${formatCurrency(atual)} (Variação de +${pctDiff.toFixed(
        2
      )}%)\n` +
      `• Preço Unitário Reequilibrado Proposto: ${formatCurrency(newPrice)}\n\n` +
      `2. DOS FATOS E FUNDAMENTAÇÃO JURÍDICA\n` +
      `${reeqModal.justificativa}\n\n` +
      `Conforme determina a Constituição Federal (art. 37, XXI) e a Nova Lei de Licitações e Contratos (art. 124, II, "d" da Lei nº 14.133/2021), devem ser mantidas as condições efetivas da proposta durante toda a vigência contratual/ata, restabelecendo-se a relação entre os encargos do contratado e a retribuição da Administração diante de fatos supervenientes ou álea econômica extraordinária.\n\n` +
      `3. DOCUMENTAÇÃO COMPROBATÓRIA ANEXA\n` +
      `• ${reeqModal.comprovanteRef}.\n\n` +
      `4. DO PEDIDO\n` +
      `Diante do exposto, requer o deferimento da revisão do preço unitário registrado do Item nº ${item.numero} para ${formatCurrency(
        newPrice
      )}, ou, alternativamente, caso este Órgão entenda pela impossibilidade da revisão, a liberação do compromisso assumido sem aplicação de penalidades, nos termos regulamentares.\n\n` +
      `Nestes termos, pede deferimento.\n` +
      `${hoje}.\n\n` +
      `_____________________________________________________\n` +
      `${company.representante} — ${company.cargoRepresentante}\n` +
      `${company.razaoSocial} | CNPJ: ${company.cnpj}`;

    return { text, newPrice, pctDiff, itemDesc: item.descricao };
  }, [reeqModal, company]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
            Contratos & Registro de Preços
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Gestão de Atas de Registro de Preços (ARP) & Radar de Atas
          </h1>
          <p className="text-sm text-slate-600">
            Controle saldo registrado vs. empenhado, vigência com alerta de 30 dias, empenhos
            parciais e pedidos de reequilíbrio pela Lei nº 14.133/2021.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => setSubView("arp")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                subView === "arp"
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5" /> Atas & Contratos Vigentes ({arpContracts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView("radar-atas")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                subView === "radar-atas"
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <History className="w-3.5 h-3.5" /> Radar de Atas Homologadas ({atas.length})
            </button>
            {canManageFinancialStages && (
              <button
                type="button"
                onClick={() => setSubView("garantias")}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  subView === "garantias"
                    ? "bg-[#041128] text-white shadow-xs"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Garantias Financeiras ({financialGuarantees.length})
              </button>
            )}
          </div>

          {subView === "arp" && (
            <button
              type="button"
              onClick={() => setNewArpOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Nova Ata / Contrato ARP
            </button>
          )}
        </div>
      </div>

      {subView === "arp" ? (
        <div className="space-y-5">
          {/* KPIs DE ARPs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-slate-500">Atas / Contratos Ativos</span>
              <p className="text-2xl font-extrabold text-[#041128] mt-1">
                {arpSummary.activeCount}
              </p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-slate-500">Valor Global Registrado</span>
              <p className="text-2xl font-extrabold text-slate-900 mt-1">
                {formatCurrency(arpSummary.totalRegistrado)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-slate-500">Saldo Disponível a Empenhar</span>
              <p className="text-2xl font-extrabold text-emerald-700 mt-1">
                {formatCurrency(arpSummary.saldoDisponivel)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-slate-500">Vencendo em até 30 dias</span>
              <p
                className={`text-2xl font-extrabold mt-1 ${
                  arpSummary.expiringSoonCount > 0 ? "text-amber-600" : "text-emerald-700"
                }`}
              >
                {arpSummary.expiringSoonCount} Ata(s)
              </p>
            </div>
          </div>

          {/* LISTA DE ATAS / CONTRATOS VIGENTES */}
          {arpContracts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-800">
                Nenhuma Ata de Registro de Preços ou Contrato cadastrado ainda.
              </p>
              <p className="text-xs text-slate-500">
                Clique em "+ Nova Ata / Contrato ARP" para controlar saldos, empenhos parciais e
                reequilíbrio econômico-financeiro.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {arpContracts.map((contract) => {
                const daysRemaining = getDaysUntil(contract.dataVigenciaFim);
                const isExpired = daysRemaining < 0;
                const isExpiringSoon = !isExpired && daysRemaining <= 30;

                const contractFinancials = contract.itens.reduce(
                  (acc, it) => {
                    const regVal = (Number(it.qtdRegistrada) || 0) * (Number(it.valorUnitario) || 0);
                    const empVal = (Number(it.qtdEmpenhada) || 0) * (Number(it.valorUnitario) || 0);
                    acc.reg += regVal;
                    acc.emp += empVal;
                    return acc;
                  },
                  { reg: 0, emp: 0 }
                );
                const saldoFin = Math.max(0, contractFinancials.reg - contractFinancials.emp);
                const consumedPct =
                  contractFinancials.reg > 0
                    ? Math.min(100, Math.round((contractFinancials.emp / contractFinancials.reg) * 100))
                    : 0;

                return (
                  <div
                    key={contract.id}
                    className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
                  >
                    {/* HEADER DA ATA */}
                    <div className="p-5 bg-slate-50/70 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#041128] text-white">
                            {contract.numeroAta}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
                            {contract.numeroPregao}
                          </span>
                          {isExpired ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              <AlertTriangle className="w-3.5 h-3.5" /> Vigência Encerrada (
                              {formatShortDate(contract.dataVigenciaFim)})
                            </span>
                          ) : isExpiringSoon ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-700" /> Alerta 30d:
                              Vence em {daysRemaining} dia(s) (
                              {formatShortDate(contract.dataVigenciaFim)})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Vigente até{" "}
                              {formatShortDate(contract.dataVigenciaFim)} ({daysRemaining}d)
                            </span>
                          )}
                        </div>
                        <h3 className="text-base sm:text-lg font-bold text-slate-900">
                          {contract.orgao}
                        </h3>
                        <p className="text-xs text-slate-600 leading-relaxed">{contract.objeto}</p>
                        <div className="flex flex-wrap gap-4 text-xs text-slate-600 pt-1 tabular-nums">
                          <span>
                            Registrado: <strong className="text-slate-900">{formatCurrency(contractFinancials.reg)}</strong>
                          </span>
                          <span>
                            Empenhado: <strong className="text-[#0062D6]">{formatCurrency(contractFinancials.emp)}</strong> ({consumedPct}%)
                          </span>
                          <span>
                            Saldo Disponível: <strong className="text-emerald-700">{formatCurrency(saldoFin)}</strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openPartialEmpenhoModal(contract)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                        >
                          <Plus className="w-4 h-4" /> Registrar Novo Empenho Parcial
                        </button>
                        <button
                          type="button"
                          onClick={() => openReequilibrioModal(contract)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer"
                        >
                          <Scale className="w-4 h-4 text-[#00D4AA]" /> Solicitar Reequilíbrio
                          Econômico-Financeiro
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteContract(contract)}
                          title="Excluir Ata"
                          className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* TABELA DE SALDOS POR ITEM */}
                    <div className="p-5 space-y-4">
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left text-xs min-w-[780px]">
                          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wider">
                            <tr>
                              <th className="p-3 font-bold w-14">Item</th>
                              <th className="p-3 font-bold">Descrição do Material / Serviço</th>
                              <th className="p-3 font-bold text-center">Registrado</th>
                              <th className="p-3 font-bold text-center">Empenhado</th>
                              <th className="p-3 font-bold text-center">Saldo Disp.</th>
                              <th className="p-3 font-bold w-48">Consumo da Ata</th>
                              <th className="p-3 font-bold text-right">V. Unitário</th>
                              <th className="p-3 font-bold text-right">Saldo (R$)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {contract.itens.map((it) => {
                              const reg = Number(it.qtdRegistrada) || 0;
                              const emp = Number(it.qtdEmpenhada) || 0;
                              const disp = Math.max(0, reg - emp);
                              const pct = reg > 0 ? Math.min(100, Math.round((emp / reg) * 100)) : 0;
                              const barColor =
                                pct >= 90
                                  ? "bg-rose-500"
                                  : pct >= 70
                                    ? "bg-amber-500"
                                    : "bg-[#0077FF]";
                              return (
                                <tr key={it.id} className="hover:bg-slate-50/70">
                                  <td className="p-3 font-bold text-slate-800 tabular-nums">
                                    #{it.numero}
                                  </td>
                                  <td className="p-3 font-medium text-slate-800">{it.descricao}</td>
                                  <td className="p-3 text-center font-semibold tabular-nums">
                                    {reg} {it.unidade}
                                  </td>
                                  <td className="p-3 text-center font-bold text-[#0062D6] tabular-nums">
                                    {emp} {it.unidade}
                                  </td>
                                  <td className="p-3 text-center font-extrabold text-emerald-700 tabular-nums">
                                    {disp} {it.unidade}
                                  </td>
                                  <td className="p-3">
                                    <div className="flex items-center gap-2 tabular-nums">
                                      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                        <div
                                          className={`h-full ${barColor} transition-all`}
                                          style={{ width: `${pct}%` }}
                                        />
                                      </div>
                                      <span className="text-[11px] font-bold text-slate-600 w-9 text-right">
                                        {pct}%
                                      </span>
                                    </div>
                                  </td>
                                  <td className="p-3 text-right font-semibold tabular-nums">
                                    {formatCurrency(it.valorUnitario)}
                                  </td>
                                  <td className="p-3 text-right font-extrabold text-slate-900 tabular-nums">
                                    {formatCurrency(disp * (Number(it.valorUnitario) || 0))}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* HISTÓRICO DE EMPENHOS PARCIAIS */}
                      {contract.empenhosParciais && contract.empenhosParciais.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <ClipboardList className="w-3.5 h-3.5 text-[#0077FF]" />
                            Empenhos Parciais Recebidos ({contract.empenhosParciais.length})
                          </h4>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                            {contract.empenhosParciais.map((pe) => {
                              const tracked = (contract.empenhosFluxo || []).some(
                                (e) =>
                                  e.numeroEmpenho.trim().toUpperCase() ===
                                  pe.numeroEmpenho.trim().toUpperCase()
                              );
                              return (
                                <div
                                  key={pe.id}
                                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-3"
                                >
                                  <div className="space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <strong className="text-slate-900">{pe.numeroEmpenho}</strong>
                                      <span className="text-slate-500 tabular-nums">
                                        · {formatShortDate(pe.dataEmpenho)}
                                      </span>
                                      {pe.baixadoEstoque && (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                          Baixado no Estoque
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-600">
                                      {pe.itens
                                        .map((x) => `${x.qtd} ${x.unidade} (${x.descricao.slice(0, 32)})`)
                                        .join(" · ")}
                                    </p>
                                    {pe.observacao && (
                                      <p className="text-[11px] text-slate-500">{pe.observacao}</p>
                                    )}
                                    {onUpdateArpContract && canManageFinancialStages && !tracked && (
                                      <button
                                        type="button"
                                        onClick={() => handleTrackPartialEmpenhoInFlow(contract, pe)}
                                        className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-bold text-[#005FCC] hover:bg-blue-100 cursor-pointer"
                                      >
                                        + Acompanhar Fluxo (5 Etapas)
                                      </button>
                                    )}
                                  </div>
                                  {canManageFinancialStages && (
                                    <strong className="text-emerald-700 tabular-nums shrink-0">
                                      {formatCurrency(pe.valorTotal)}
                                    </strong>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* ESTEIRA DE EXECUÇÃO E PAGAMENTO DO EMPENHO (5 ETAPAS) */}
                      <div className="pt-2 border-t border-slate-200/80 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-extrabold text-[#041128] flex items-center gap-1.5">
                              <FileCheck2 className="w-4 h-4 text-[#0077FF]" />
                              Fluxo de Empenho &amp; Recebimento (5 Etapas)
                            </h4>
                            <p className="text-[11px] text-slate-500">
                              Nota de Empenho → Ordem de Fornecimento → Entrega → Atesto → Pagamento
                              {(() => {
                                const orgStat =
                                  organDelayStats[normalizeOrgaoKey(contract.orgao, contract.cnpjOrgao)];
                                return orgStat
                                  ? ` · Mediana real do órgão: ${orgStat.medianaDiasAposAtesto} dia(s) após atesto (${orgStat.amostrasCount} amostra(s))`
                                  : "";
                              })()}
                            </p>
                          </div>
                          {onUpdateArpContract && canManageFinancialStages && (
                            <button
                              type="button"
                              onClick={() =>
                                setNewFlowModal({
                                  open: true,
                                  contract,
                                  numeroEmpenho: "",
                                  valorEmpenhado: saldoFin > 0 ? Number(saldoFin.toFixed(2)) : 0,
                                  prazoPagamentoContratoDias: contract.prazoPagamentoDias ?? 30,
                                  dataNotaEmpenho: todayLocalISO(),
                                  observacao: "",
                                })
                              }
                              className="px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 text-[#00D4AA]" /> Novo Fluxo de Empenho
                            </button>
                          )}
                        </div>

                        {(!contract.empenhosFluxo || contract.empenhosFluxo.length === 0) ? (
                          <p className="text-[11px] text-slate-400">
                            Nenhum empenho na esteira de 5 etapas neste contrato. Clique em &quot;Novo Fluxo de Empenho&quot; ou inicie a partir de um Empenho Parcial.
                          </p>
                        ) : (
                          <div className="space-y-2.5">
                            {contract.empenhosFluxo.map((emp) => {
                              const empAlerts = empenhoFlowAlerts.filter((a) => a.empenhoId === emp.id);
                              const nextStage =
                                EMPENHO_STAGES.find(
                                  (st) => !getStageEvent(emp, st.key)
                                )?.key || "pagamento";

                              return (
                                <div
                                  key={emp.id}
                                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <strong className="text-slate-900">
                                        NE {emp.numeroEmpenho}
                                      </strong>
                                      {canManageFinancialStages ? (
                                        <span className="font-bold text-emerald-700 tabular-nums">
                                          {formatCurrency(emp.valorEmpenhado)}
                                        </span>
                                      ) : (
                                        <span className="text-[10px] text-slate-500">
                                          Valor restrito (RBAC)
                                        </span>
                                      )}
                                      <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-bold text-[#005FCC]">
                                        Prazo contrato: {emp.prazoPagamentoContratoDias}d pós-atesto
                                      </span>
                                      {emp.diasAtrasoReal !== null && emp.diasAtrasoReal !== undefined && (
                                        <span className="px-2 py-0.5 rounded bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-emerald-800 tabular-nums">
                                          Pago em {emp.diasAtrasoReal}d após atesto
                                        </span>
                                      )}
                                    </div>

                                    {onUpdateArpContract &&
                                      (canManageFinancialStages || nextStage === "entrega") &&
                                      emp.etapaAtual !== "pagamento" && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setStageModal({
                                              open: true,
                                              contract,
                                              empenho: emp,
                                              etapa: canManageFinancialStages ? nextStage : "entrega",
                                              dataEvento: todayLocalISO(),
                                              responsavelNome: currentActorName,
                                              observacao: "",
                                            })
                                          }
                                          className="px-2.5 py-1 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-[11px] font-bold cursor-pointer"
                                        >
                                          Registrar Etapa
                                        </button>
                                      )}
                                  </div>

                                  {empAlerts.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {empAlerts.map((al) => (
                                        <span
                                          key={al.id}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold"
                                        >
                                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                          {al.titulo}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                                    {EMPENHO_STAGES.map((st) => {
                                      const ev = getStageEvent(emp, st.key);
                                      return (
                                        <div
                                          key={st.key}
                                          className={`p-2 rounded-lg border text-[11px] ${
                                            ev
                                              ? "bg-emerald-50/80 border-emerald-200 text-emerald-950"
                                              : "bg-white border-slate-200 text-slate-400"
                                          }`}
                                        >
                                          <strong className="block text-[10px] uppercase tracking-wider">
                                            {st.shortLabel}
                                          </strong>
                                          {ev ? (
                                            <>
                                              <span className="block font-bold tabular-nums mt-0.5">
                                                {formatShortDate(ev.dataEvento)}
                                              </span>
                                              <span className="block text-[10px] truncate">
                                                {ev.responsavelNome}
                                              </span>
                                            </>
                                          ) : (
                                            <span className="block text-[10px] mt-0.5">Pendente</span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <details className="pt-2 border-t border-slate-100">
                        <summary className="text-xs font-bold text-[#0062D6] cursor-pointer select-none">
                          Comentários & @Menções desta Ata ({contract.numeroAta})
                        </summary>
                        <div className="mt-3">
                          <CommentThread
                            empresaId={activeEmpresaId}
                            entidadeTipo="ata"
                            entidadeId={contract.id}
                            entidadeLabel={`Ata ${contract.numeroAta}`}
                            targetTab="atas"
                            activeRole={activeRole}
                            currentUserId={currentUserId}
                            currentActorName={currentActorName}
                            teamUsers={teamUsers}
                            apiFetch={apiFetch}
                            title={`Notas da Equipe — Ata ${contract.numeroAta}`}
                            compact
                            onNotifyToast={onNotifyToast}
                          />
                        </div>
                      </details>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : subView === "garantias" && canManageFinancialStages ? (
        <FinancialGuaranteesPanel
          activeRole={activeRole}
          activeEmpresaId={activeEmpresaId}
          guarantees={financialGuarantees}
          tenders={tenders}
          arpContracts={arpContracts}
          onSaveGuarantee={(g) => onSaveFinancialGuarantee?.(g)}
          onDeleteGuarantee={(id) => onDeleteFinancialGuarantee?.(id)}
          onNotifyToast={onNotifyToast}
        />
      ) : (
        /* RADAR DE ATAS HOMOLOGADAS (PRESERVADO) */
        <div className="space-y-4">
          <div className="md:hidden space-y-3">
            {atas.map((ata) => (
              <div
                key={ata.id}
                className="bg-white rounded-xl border border-slate-200/90 p-4 space-y-2 shadow-xs text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className="text-slate-900">
                    {ata.orgao} ({ata.uf})
                  </strong>
                  <span className="text-slate-500 tabular-nums shrink-0">
                    {formatShortDate(ata.data)}
                  </span>
                </div>
                <p className="text-slate-700">{ata.item}</p>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 tabular-nums">
                  <div>
                    <span className="block text-[10px] text-slate-500">Qtd</span>
                    <strong>{ata.qtd}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500">Estimado</span>
                    <span className="text-slate-600">{formatCurrency(ata.valorRef)}</span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] text-emerald-700 font-semibold">Vencedor</span>
                    <strong className="text-emerald-700">
                      {formatCurrency(ata.valorHomologado)}
                    </strong>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Órgão Comprador</th>
                  <th className="p-3.5">Item Homologado</th>
                  <th className="p-3.5 text-center">Qtd</th>
                  <th className="p-3.5 text-right">Estimado Unit.</th>
                  <th className="p-3.5 text-right">Melhor Lance Vencedor</th>
                  <th className="p-3.5">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {atas.map((ata) => (
                  <tr key={ata.id} className="hover:bg-slate-50/70">
                    <td className="p-3.5 font-bold text-slate-800">
                      {ata.orgao} ({ata.uf})
                    </td>
                    <td className="p-3.5 text-slate-700">{ata.item}</td>
                    <td className="p-3.5 text-center tabular-nums">{ata.qtd}</td>
                    <td className="p-3.5 text-right text-slate-500 tabular-nums">
                      {formatCurrency(ata.valorRef)}
                    </td>
                    <td className="p-3.5 text-right font-extrabold text-emerald-700 tabular-nums">
                      {formatCurrency(ata.valorHomologado)}
                    </td>
                    <td className="p-3.5 text-slate-500 tabular-nums">
                      {formatShortDate(ata.data)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: NOVA ATA / CONTRATO ARP */}
      {newArpOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitNewArp}
            className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4 my-6"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Cadastrar Nova Ata de Registro de Preços (ARP) / Contrato
              </h3>
              <button
                type="button"
                onClick={() => setNewArpOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block font-bold text-slate-600 mb-1">
                  Importar Itens de Licitação (Opcional)
                </label>
                <select
                  value={newArpForm.licitacaoId}
                  onChange={(e) => handlePrefillFromTender(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                >
                  <option value="">Preencher manualmente</option>
                  {tenders.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.numeroPregao} — {t.orgao}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Nº da Ata / Contrato *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: ARP nº 077/2026"
                  value={newArpForm.numeroAta}
                  onChange={(e) => setNewArpForm({ ...newArpForm, numeroAta: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Nº Pregão / Processo *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: PE SRP nº 041/2026"
                  value={newArpForm.numeroPregao}
                  onChange={(e) => setNewArpForm({ ...newArpForm, numeroPregao: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Categoria</label>
                <select
                  value={newArpForm.categoria}
                  onChange={(e) => setNewArpForm({ ...newArpForm, categoria: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                >
                  {CATALOG_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Órgão Público *</label>
                <input
                  type="text"
                  required
                  placeholder="Nome completo do órgão"
                  value={newArpForm.orgao}
                  onChange={(e) => setNewArpForm({ ...newArpForm, orgao: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Data Assinatura *</label>
                <input
                  type="date"
                  required
                  value={newArpForm.dataAssinatura}
                  onChange={(e) => setNewArpForm({ ...newArpForm, dataAssinatura: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Vigência Final *</label>
                <input
                  type="date"
                  required
                  value={newArpForm.dataVigenciaFim}
                  onChange={(e) =>
                    setNewArpForm({ ...newArpForm, dataVigenciaFim: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Objeto *</label>
                <input
                  type="text"
                  required
                  placeholder="Objeto resumido da Ata / Contrato"
                  value={newArpForm.objeto}
                  onChange={(e) => setNewArpForm({ ...newArpForm, objeto: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  Itens Registrados na Ata ({newArpItems.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setNewArpItems((prev) => [
                      ...prev,
                      {
                        descricao: "",
                        unidade: "UN",
                        qtdRegistrada: 10,
                        valorUnitario: 0,
                        custoFornecedor: 0,
                        fornecedorNome: "",
                      },
                    ])
                  }
                  className="text-xs font-bold text-[#0077FF] hover:underline cursor-pointer"
                >
                  + Adicionar Item
                </button>
              </div>
              <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                {newArpItems.map((it, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs items-center"
                  >
                    <input
                      type="text"
                      required
                      placeholder={`Descrição item ${idx + 1}`}
                      value={it.descricao}
                      onChange={(e) =>
                        setNewArpItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, descricao: e.target.value } : row
                          )
                        )
                      }
                      className="col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                    <select
                      value={it.unidade}
                      onChange={(e) =>
                        setNewArpItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, unidade: e.target.value } : row
                          )
                        )
                      }
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
                    >
                      {CATALOG_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      placeholder="Qtd"
                      value={it.qtdRegistrada}
                      onChange={(e) =>
                        setNewArpItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, qtdRegistrada: Number(e.target.value) } : row
                          )
                        )
                      }
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="V. Unit."
                      value={it.valorUnitario}
                      onChange={(e) =>
                        setNewArpItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, valorUnitario: Number(e.target.value) } : row
                          )
                        )
                      }
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setNewArpItems((prev) =>
                          prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev
                        )
                      }
                      className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewArpOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
              >
                Salvar Ata / Contrato
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: REGISTRAR NOVO EMPENHO PARCIAL */}
      {partialModal.open && partialModal.contract && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmPartialEmpenho}
            className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 my-6"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Registrar Novo Empenho Parcial — {partialModal.contract.numeroAta}
                </h3>
                <p className="text-xs text-slate-500">{partialModal.contract.orgao}</p>
              </div>
              <button
                type="button"
                onClick={() => setPartialModal((prev) => ({ ...prev, open: false }))}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Número da Nota de Empenho *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: NE-2026/002910"
                  value={partialModal.numeroEmpenho}
                  onChange={(e) =>
                    setPartialModal((prev) => ({ ...prev, numeroEmpenho: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Data do Empenho *</label>
                <input
                  type="date"
                  required
                  value={partialModal.dataEmpenho}
                  onChange={(e) =>
                    setPartialModal((prev) => ({ ...prev, dataEmpenho: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {partialModal.contract.itens.map((it) => {
                const saldo = Math.max(
                  0,
                  (Number(it.qtdRegistrada) || 0) - (Number(it.qtdEmpenhada) || 0)
                );
                const stockMatch = findMatchingInventory(it.descricao, inventory);
                return (
                  <div
                    key={it.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-900">
                        Item #{it.numero} — {it.descricao}
                      </p>
                      <p className="text-[11px] text-slate-600 tabular-nums">
                        Saldo restante na Ata: <strong className="text-emerald-700">{saldo} {it.unidade}</strong>{" "}
                        · V. Unit.: <strong>{formatCurrency(it.valorUnitario)}</strong>
                        {stockMatch && (
                          <span className="ml-2 text-[#0062D6] font-bold">
                            · Estoque ({stockMatch.sku}): {stockMatch.quantidadeAtual} {stockMatch.unidade}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-bold text-slate-600">Qtd Empenho:</span>
                      <input
                        type="number"
                        min="0"
                        max={saldo}
                        value={partialModal.quantities[it.id] || 0}
                        onChange={(e) =>
                          setPartialModal((prev) => ({
                            ...prev,
                            quantities: {
                              ...prev.quantities,
                              [it.id]: Math.min(saldo, Math.max(0, Number(e.target.value) || 0)),
                            },
                          }))
                        }
                        className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-right tabular-nums"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <label className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-950 cursor-pointer">
              <input
                type="checkbox"
                checked={partialModal.baixarEstoque}
                onChange={(e) =>
                  setPartialModal((prev) => ({ ...prev, baixarEstoque: e.target.checked }))
                }
                className="w-4 h-4 rounded border-emerald-400"
              />
              <PackageMinus className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Dar baixa automática no módulo de <strong>Estoque</strong> para os itens com saldo
                disponível em depósito
              </span>
            </label>

            <input
              type="text"
              placeholder="Observação / Local de entrega (opcional)"
              value={partialModal.observacao}
              onChange={(e) =>
                setPartialModal((prev) => ({ ...prev, observacao: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const txt = buildPartialSupplierOrderText();
                  if (!txt) {
                    onNotifyToast("Informe quantidades nos itens para copiar o pedido.", "info");
                    return;
                  }
                  navigator.clipboard?.writeText(txt);
                  onNotifyToast("Pedido ao fornecedor copiado para a área de transferência!");
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#0077FF]" /> Copiar Pedido ao Fornecedor
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPartialModal((prev) => ({ ...prev, open: false }))}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Abater Saldo & Registrar Empenho
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: SOLICITAR REEQUILÍBRIO ECONÔMICO-FINANCEIRO (LEI 14.133/2021) */}
      {reeqModal.open && reeqModal.contract && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 no-print">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Scale className="w-5 h-5 text-[#0077FF]" />
                Pedido de Reequilíbrio Econômico-Financeiro (Lei nº 14.133/2021)
              </h3>
              <button
                type="button"
                onClick={() => setReeqModal((prev) => ({ ...prev, open: false }))}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs no-print">
              <div className="sm:col-span-3">
                <label className="block font-bold text-slate-600 mb-1">
                  Item da Ata que sofreu alta de custo
                </label>
                <select
                  value={reeqModal.itemId}
                  onChange={(e) => {
                    const selected = reeqModal.contract?.itens.find(
                      (i) => i.id === e.target.value
                    );
                    const baseAnt =
                      Number(selected?.custoFornecedor) ||
                      Number(selected?.valorUnitario || 0) * 0.78;
                    setReeqModal((prev) => ({
                      ...prev,
                      itemId: e.target.value,
                      custoAnterior: Number(baseAnt.toFixed(2)),
                      custoAtual: Number((baseAnt * 1.18).toFixed(2)),
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                >
                  {reeqModal.contract.itens.map((it) => (
                    <option key={it.id} value={it.id}>
                      Item #{it.numero}: {it.descricao} (Registrado:{" "}
                      {formatCurrency(it.valorUnitario)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Custo Anterior Fornecedor (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={reeqModal.custoAnterior}
                  onChange={(e) =>
                    setReeqModal((prev) => ({ ...prev, custoAnterior: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Novo Custo Comprovado (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={reeqModal.custoAtual}
                  onChange={(e) =>
                    setReeqModal((prev) => ({ ...prev, custoAtual: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-rose-300 font-bold text-rose-700 tabular-nums"
                />
              </div>
              <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 flex flex-col justify-center tabular-nums">
                <span className="text-[10px] font-bold uppercase text-[#0062D6]">
                  Novo Preço Proposto
                </span>
                <strong className="text-sm text-[#041128]">
                  {formatCurrency(reequilibrioDraft.newPrice)} (+
                  {reequilibrioDraft.pctDiff.toFixed(1)}%)
                </strong>
              </div>
              <div className="sm:col-span-3">
                <label className="block font-bold text-slate-600 mb-1">
                  Provas Anexas (NFs de Compra / Tabelas / Comunicados)
                </label>
                <input
                  type="text"
                  value={reeqModal.comprovanteRef}
                  onChange={(e) =>
                    setReeqModal((prev) => ({ ...prev, comprovanteRef: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div
              id="printable-area"
              className="border border-slate-200 rounded-xl bg-white overflow-hidden"
            >
              <div className="p-4 sm:p-5 border-b-2 border-[#041128] bg-slate-50/70 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <BrandLogo
                    logoUrl={company.logoUrl}
                    companyName={company.nomeFantasia || company.razaoSocial}
                    surface="light"
                  />
                  <div className="text-[11px] leading-snug text-slate-700">
                    <p className="font-extrabold text-slate-900 uppercase">{company.razaoSocial}</p>
                    <p>
                      CNPJ: {company.cnpj} • IE: {company.ie}
                    </p>
                    <p className="text-slate-500">{company.endereco}</p>
                  </div>
                </div>
                <div className="text-right text-[11px] shrink-0">
                  <span className="inline-block px-2.5 py-1 rounded bg-[#041128] text-white font-bold uppercase">
                    Reequilíbrio Econômico
                  </span>
                  <p className="font-bold text-slate-800 mt-1">{reeqModal.contract.numeroAta}</p>
                </div>
              </div>

              <pre className="p-4 sm:p-5 font-serif text-xs leading-relaxed text-slate-900 whitespace-pre-wrap max-h-72 overflow-y-auto print:max-h-none">
                {reequilibrioDraft.text}
              </pre>
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(reequilibrioDraft.text);
                  if (reeqModal.contract) {
                    onLogReequilibrio(
                      reeqModal.contract,
                      reequilibrioDraft.itemDesc,
                      reequilibrioDraft.newPrice
                    );
                  }
                  onNotifyToast("Minuta de reequilíbrio econômico-financeiro copiada!");
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
              >
                <Copy className="w-4 h-4" /> Copiar Minuta
              </button>
              <button
                type="button"
                onClick={() => {
                  if (reeqModal.contract) {
                    onLogReequilibrio(
                      reeqModal.contract,
                      reequilibrioDraft.itemDesc,
                      reequilibrioDraft.newPrice
                    );
                  }
                  printElementById(
                    "printable-area",
                    `Reequilíbrio Econômico — ${reeqModal.contract?.numeroAta || ""}`
                  );
                }}
                className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Imprimir / Salvar PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDeleteContract && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Confirmar exclusão de Ata / Contrato</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Deseja excluir a Ata{" "}
              <strong className="text-slate-900">{pendingDeleteContract.numeroAta}</strong> (
              {pendingDeleteContract.orgao})? Esta ação será gravada na auditoria.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteContract(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteArpContract(pendingDeleteContract.id);
                  setPendingDeleteContract(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirmar Exclusão
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOVO FLUXO DE EMPENHO (5 ETAPAS) */}
      {newFlowModal.open && newFlowModal.contract && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveNewEmpenhoFlow}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Iniciar Fluxo de Empenho — {newFlowModal.contract.numeroAta}
              </h3>
              <button
                type="button"
                onClick={() => setNewFlowModal((p) => ({ ...p, open: false, contract: null }))}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Nº da Nota de Empenho *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: 2026NE000142"
                  value={newFlowModal.numeroEmpenho}
                  onChange={(e) =>
                    setNewFlowModal((p) => ({ ...p, numeroEmpenho: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Data do Empenho *</label>
                  <input
                    type="date"
                    required
                    value={newFlowModal.dataNotaEmpenho}
                    onChange={(e) =>
                      setNewFlowModal((p) => ({ ...p, dataNotaEmpenho: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Prazo Pagamento Contrato (dias)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={newFlowModal.prazoPagamentoContratoDias}
                    onChange={(e) =>
                      setNewFlowModal((p) => ({
                        ...p,
                        prazoPagamentoContratoDias: Math.max(1, Number(e.target.value) || 30),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Valor Empenhado (R$) *</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={newFlowModal.valorEmpenhado}
                  onChange={(e) =>
                    setNewFlowModal((p) => ({
                      ...p,
                      valorEmpenhado: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Observação</label>
                <input
                  type="text"
                  value={newFlowModal.observacao}
                  onChange={(e) => setNewFlowModal((p) => ({ ...p, observacao: e.target.value }))}
                  placeholder="Opcional"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewFlowModal((p) => ({ ...p, open: false, contract: null }))}
                className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar Empenho
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: REGISTRAR ETAPA DO EMPENHO */}
      {stageModal.open && stageModal.contract && stageModal.empenho && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmStageAdvance}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Avançar Etapa — NE {stageModal.empenho.numeroEmpenho}
              </h3>
              <button
                type="button"
                onClick={() =>
                  setStageModal((p) => ({ ...p, open: false, contract: null, empenho: null }))
                }
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Etapa *</label>
                <select
                  value={stageModal.etapa}
                  onChange={(e) =>
                    setStageModal((p) => ({
                      ...p,
                      etapa: e.target.value as EmpenhoStageKey,
                    }))
                  }
                  disabled={!canManageFinancialStages}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold bg-white"
                >
                  {EMPENHO_STAGES.map((st) => (
                    <option key={st.key} value={st.key}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Data da Etapa *</label>
                  <input
                    type="date"
                    required
                    value={stageModal.dataEvento}
                    onChange={(e) =>
                      setStageModal((p) => ({ ...p, dataEvento: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Responsável *</label>
                  <input
                    type="text"
                    required
                    value={stageModal.responsavelNome}
                    onChange={(e) =>
                      setStageModal((p) => ({ ...p, responsavelNome: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Observação</label>
                <input
                  type="text"
                  value={stageModal.observacao}
                  onChange={(e) => setStageModal((p) => ({ ...p, observacao: e.target.value }))}
                  placeholder="Nº da OF, protocolo de entrega ou NF/OB"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() =>
                  setStageModal((p) => ({ ...p, open: false, contract: null, empenho: null }))
                }
                className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer"
              >
                Confirmar Etapa
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
