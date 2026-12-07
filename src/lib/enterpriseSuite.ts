import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { diffLocalDays, parseDateSafe, todayLocalISO, toLocalISO } from "./dates";
import type { PriceBankDataset } from "./priceBank";
import type {
  ActiveRole,
  ArpContract,
  AuditLog,
  CatalogProduct,
  CompanyProfile,
  CompetitiveBidOutcome,
  ComplianceDoc,
  CoreTask,
  CorporateDocument,
  EnterpriseSuiteState,
  FinanceiroLancamento,
  FinancialRecord,
  InventoryItem,
  IssuedNfe,
  LegalProcedure,
  LogisticsDelivery,
  PublicOrgEsfera,
  PublicOrgProfile,
  PublicOrgRelevance,
  RadarOpportunity,
  SavedCompetitor,
  StrategicGoal,
  Supplier,
  SupplierWarranty,
  Tender,
  WarrantyServiceTicket,
} from "../types";

export function createEmptyEnterpriseSuiteState(): EnterpriseSuiteState {
  return {
    publicOrgs: [],
    legalProcedures: [],
    logisticsDeliveries: [],
    warrantyTickets: [],
    warrantySerialMeta: {},
    catalogProducts: [],
    corporateDocs: [],
    competitiveOutcomes: [],
    strategicGoals: [],
    riskAssessments: [],
    marginSimulations: [],
    commercialProposals: [],
    radarHistory: [],
    sanctionsChecks: [],
    lgpdConfig: {
      encarregadoDpo: "",
      emailDpo: "",
      retencaoDiasLogs: 1825,
      retencaoDiasPropostas: 1825,
      anonimizarDadosPessoaisExport: true,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeOrgKey(rawName: string, rawCnpj?: string): string {
  const digits = String(rawCnpj || "").replace(/\D/g, "");
  if (digits.length === 14) return `cnpj:${digits}`;
  return (
    "nome:" +
    String(rawName || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
  );
}

export function inferOrgEsfera(name: string): PublicOrgEsfera {
  const upper = String(name || "").toUpperCase();
  if (
    upper.includes("PREFEITURA") ||
    upper.includes("CÂMARA MUNICIPAL") ||
    upper.includes("CAMARA MUNICIPAL") ||
    upper.includes("MUNICÍPIO") ||
    upper.includes("MUNICIPIO")
  ) {
    return "Municipal";
  }
  if (
    upper.includes("GOVERNO DO ESTADO") ||
    upper.includes("SECRETARIA DE ESTADO") ||
    upper.includes("ASSEMBLEIA LEGISLATIVA") ||
    upper.includes("TRIBUNAL DE JUSTIÇA") ||
    upper.includes("POLÍCIA MILITAR") ||
    upper.includes("SEC ")
  ) {
    return "Estadual";
  }
  if (
    upper.includes("MINISTÉRIO") ||
    upper.includes("MINISTERIO") ||
    upper.includes("EXÉRCITO") ||
    upper.includes("MARINHA") ||
    upper.includes("AERONÁUTICA") ||
    upper.includes("UNIVERSIDADE FEDERAL") ||
    upper.includes("INSTITUTO FEDERAL") ||
    upper.includes("TRIBUNAL REGIONAL")
  ) {
    return "Federal";
  }
  if (
    upper.includes("AUTARQUIA") ||
    upper.includes("FUNDAÇÃO") ||
    upper.includes("FUNDACAO") ||
    upper.includes("SAAE") ||
    upper.includes("DAAE")
  ) {
    return "Autarquia / Fundação";
  }
  return "Não informada";
}

// ============================================================================
// COMANDO 06 — CRM DE ÓRGÃOS PÚBLICOS (DEDUPLICAÇÃO E CONSOLIDAÇÃO)
// ============================================================================

export interface ConsolidatedOrgTimelineEvent {
  id: string;
  dataHora: string;
  origem: string;
  titulo: string;
  detalhe?: string;
}

export interface ConsolidatedPublicOrg {
  profile: PublicOrgProfile;
  tenders: Tender[];
  contracts: ArpContract[];
  financialRecords: FinancialRecord[];
  issuedNfes: IssuedNfe[];
  radarOpportunities: RadarOpportunity[];
  volumeNegociado: number;
  contratosConquistadosCount: number;
  licitacoesVencidasCount: number;
  totalFaturado: number;
  totalRecebido: number;
  timeline: ConsolidatedOrgTimelineEvent[];
}

export function buildConsolidatedPublicOrgs(params: {
  savedOrgs: PublicOrgProfile[];
  tenders: Tender[];
  arpContracts: ArpContract[];
  financialRecords: FinancialRecord[];
  issuedNfes: IssuedNfe[];
  radarOpportunities: RadarOpportunity[];
  activeRole: ActiveRole;
}): ConsolidatedPublicOrg[] {
  const canSeeFinance = params.activeRole === "admin" || params.activeRole === "financeiro";
  const map = new Map<string, PublicOrgProfile>();

  const ensureOrg = (
    name: string,
    cnpj?: string,
    extra?: Partial<PublicOrgProfile>
  ): PublicOrgProfile | null => {
    const cleanName = String(name || "").trim();
    const cleanCnpj = String(cnpj || "").replace(/\D/g, "");
    if (!cleanName && cleanCnpj.length !== 14) return null;

    // 1. Tenta casar por CNPJ exato
    let existing: PublicOrgProfile | undefined;
    if (cleanCnpj.length === 14) {
      for (const item of map.values()) {
        if (item.cnpj.replace(/\D/g, "") === cleanCnpj) {
          existing = item;
          break;
        }
      }
    }
    // 2. Caso contrário tenta casar por nome normalizado
    const nameKey = normalizeOrgKey(cleanName);
    if (!existing) {
      for (const item of map.values()) {
        if (normalizeOrgKey(item.razaoSocial) === nameKey) {
          existing = item;
          break;
        }
      }
    }

    if (existing) {
      if (!existing.cnpj && cnpj) existing.cnpj = cnpj;
      if (!existing.municipio && extra?.municipio) existing.municipio = extra.municipio;
      if (!existing.uf && extra?.uf) existing.uf = extra.uf;
      if (!existing.uasgCodigo && extra?.uasgCodigo) existing.uasgCodigo = extra.uasgCodigo;
      if (!existing.endereco && extra?.endereco) existing.endereco = extra.endereco;
      if (existing.esfera === "Não informada" && cleanName) {
        existing.esfera = inferOrgEsfera(cleanName);
      }
      return existing;
    }

    const dedupKey = normalizeOrgKey(cleanName || cleanCnpj, cnpj);
    const nowIso = new Date().toISOString();
    const created: PublicOrgProfile = {
      id: `org-${dedupKey.replace(/[^a-z0-9]/g, "-").slice(0, 48)}`,
      dedupKey,
      razaoSocial: cleanName || `Órgão CNPJ ${cnpj}`,
      nomeFantasia: extra?.nomeFantasia,
      cnpj: cnpj || "",
      esfera: extra?.esfera || inferOrgEsfera(cleanName),
      endereco: extra?.endereco || "",
      municipio: extra?.municipio || "",
      uf: extra?.uf || "",
      cep: extra?.cep,
      telefoneInstitucional: extra?.telefoneInstitucional,
      emailInstitucional: extra?.emailInstitucional,
      uasgCodigo: extra?.uasgCodigo,
      relevancia: extra?.relevancia || "Prospecção",
      fonteExterna: extra?.fonteExterna,
      consultadoExternaEm: extra?.consultadoExternaEm,
      contatos: [],
      interacoes: [],
      oportunidadesFuturas: [],
      criadoEm: nowIso,
      atualizadoEm: nowIso,
    };
    map.set(created.dedupKey, created);
    return created;
  };

  for (const saved of params.savedOrgs) {
    map.set(saved.dedupKey || normalizeOrgKey(saved.razaoSocial, saved.cnpj), {
      ...saved,
      contatos: Array.isArray(saved.contatos) ? saved.contatos : [],
      interacoes: Array.isArray(saved.interacoes) ? saved.interacoes : [],
      oportunidadesFuturas: Array.isArray(saved.oportunidadesFuturas)
        ? saved.oportunidadesFuturas
        : [],
    });
  }

  for (const t of params.tenders) {
    ensureOrg(t.orgao);
  }
  for (const arp of params.arpContracts) {
    ensureOrg(arp.orgao, arp.cnpjOrgao);
  }
  for (const fr of params.financialRecords) {
    ensureOrg(fr.orgao);
  }
  for (const nfe of params.issuedNfes) {
    ensureOrg(nfe.destinatarioNome, nfe.destinatarioCnpj, {
      endereco: nfe.destinatarioEndereco,
      municipio: nfe.destinatarioMunicipio,
      uf: nfe.destinatarioUf,
      cep: nfe.destinatarioCep,
    });
  }
  for (const op of params.radarOpportunities) {
    ensureOrg(op.orgao, op.cnpjOrgao, {
      municipio: op.municipio,
      uf: op.uf,
      uasgCodigo: op.unidadeCodigo,
      fonteExterna: "PNCP / Radar NEXLIC",
      consultadoExternaEm: op.dataPublicacaoPncp || todayLocalISO(),
    });
  }

  const results: ConsolidatedPublicOrg[] = [];
  for (const profile of map.values()) {
    const matchesOrg = (orgName?: string, orgCnpj?: string) => {
      const c1 = profile.cnpj.replace(/\D/g, "");
      const c2 = String(orgCnpj || "").replace(/\D/g, "");
      if (c1.length === 14 && c2.length === 14) return c1 === c2;
      return normalizeOrgKey(profile.razaoSocial) === normalizeOrgKey(orgName || "");
    };

    const tenders = params.tenders.filter((t) => matchesOrg(t.orgao));
    const contracts = params.arpContracts.filter((a) => matchesOrg(a.orgao, a.cnpjOrgao));
    const financialRecords = canSeeFinance
      ? params.financialRecords.filter((f) => matchesOrg(f.orgao))
      : [];
    const issuedNfes = canSeeFinance
      ? params.issuedNfes.filter((n) => matchesOrg(n.destinatarioNome, n.destinatarioCnpj))
      : [];
    const radarOpportunities = params.radarOpportunities.filter((r) =>
      matchesOrg(r.orgao, r.cnpjOrgao)
    );

    const wonTenders = tenders.filter((t) => /ganha|vence|homolog/i.test(t.resultado || ""));
    const tenderNegotiated = tenders.reduce(
      (s, t) => s + (Number(t.valorFinalVencedor) || Number(t.valorEstimado) || 0),
      0
    );
    const contractsValue = contracts.reduce(
      (s, a) =>
        s +
        a.itens.reduce((acc, it) => acc + (Number(it.qtdRegistrada) || 0) * (Number(it.valorUnitario) || 0), 0),
      0
    );
    const volumeNegociado = Math.max(tenderNegotiated, contractsValue);

    const totalFaturado = canSeeFinance
      ? issuedNfes
          .filter((n) => n.status !== "Cancelada" && n.status !== "Rejeitada")
          .reduce((s, n) => s + (Number(n.valorTotal) || 0), 0) +
        financialRecords
          .filter((f) => f.tipoRegistro !== "entrada" && f.numeroNfVenda)
          .reduce((s, f) => s + (Number(f.valorVenda) || 0), 0)
      : 0;

    const totalRecebido = canSeeFinance
      ? financialRecords
          .filter((f) => f.statusRecebimento === "Pago")
          .reduce((s, f) => s + (Number(f.valorVenda) || 0), 0)
      : 0;

    // Relevância sugerida caso ainda esteja como Prospecção
    let autoRelevance: PublicOrgRelevance = profile.relevancia;
    if (profile.relevancia === "Prospecção") {
      if (contracts.length > 0 || wonTenders.length >= 2 || volumeNegociado >= 150000) {
        autoRelevance = "Estratégico (A)";
      } else if (tenders.length >= 2 || wonTenders.length === 1) {
        autoRelevance = "Recorrente (B)";
      } else if (tenders.length === 1) {
        autoRelevance = "Ocasional (C)";
      }
    }

    const timeline: ConsolidatedOrgTimelineEvent[] = [];
    for (const inter of profile.interacoes) {
      timeline.push({
        id: `tl-int-${inter.id}`,
        dataHora: inter.dataHora,
        origem: inter.tipo,
        titulo: inter.titulo,
        detalhe: `${inter.descricao} • Resp.: ${inter.responsavel}`,
      });
    }
    for (const t of tenders) {
      timeline.push({
        id: `tl-tnd-${t.id}`,
        dataHora: t.dataSessao || t.dataAprovacao || todayLocalISO(),
        origem: "Licitação",
        titulo: `${t.numeroPregao} (${t.resultado || t.status})`,
        detalhe: t.objeto.slice(0, 140),
      });
    }
    for (const a of contracts) {
      timeline.push({
        id: `tl-arp-${a.id}`,
        dataHora: a.dataAssinatura || todayLocalISO(),
        origem: "Ata / Contrato",
        titulo: `Ata ${a.numeroAta} (${a.status})`,
        detalhe: `${a.empenhosParciais.length} empenho(s) · Vigência até ${a.dataVigenciaFim}`,
      });
    }
    if (canSeeFinance) {
      for (const n of issuedNfes) {
        timeline.push({
          id: `tl-nfe-${n.id}`,
          dataHora: n.dataEmissao || todayLocalISO(),
          origem: "NF-e",
          titulo: `NF-e ${n.numero} (${n.status})`,
          detalhe: `Valor total R$ ${(Number(n.valorTotal) || 0).toFixed(2)}`,
        });
      }
    }

    timeline.sort(
      (a, b) =>
        (parseDateSafe(b.dataHora)?.getTime() ?? 0) -
        (parseDateSafe(a.dataHora)?.getTime() ?? 0)
    );

    results.push({
      profile: { ...profile, relevancia: autoRelevance },
      tenders,
      contracts,
      financialRecords,
      issuedNfes,
      radarOpportunities,
      volumeNegociado,
      contratosConquistadosCount: contracts.length + wonTenders.length,
      licitacoesVencidasCount: wonTenders.length,
      totalFaturado,
      totalRecebido,
      timeline,
    });
  }

  return results.sort((a, b) => b.volumeNegociado - a.volumeNegociado);
}

// ============================================================================
// COMANDO 07 — CENTRAL DE RECURSOS, IMPUGNAÇÕES E ESCLARECIMENTOS
// ============================================================================

export function getLegalProcedureDeadlineInfo(proc: LegalProcedure): {
  daysLeft: number | null;
  severity: "vencido" | "critico" | "atencao" | "ok" | "concluido";
  label: string;
} {
  if (
    proc.status === "Protocolado" ||
    proc.status === "Acolhido / Deferido" ||
    proc.status === "Parcialmente Acolhido" ||
    proc.status === "Rejeitado / Indeferido" ||
    proc.status === "Encerrado"
  ) {
    return { daysLeft: null, severity: "concluido", label: proc.status };
  }
  const limitIso = toLocalISO(proc.dataLimite);
  if (!limitIso) {
    return { daysLeft: null, severity: "ok", label: "Sem data limite" };
  }
  const daysLeft = diffLocalDays(limitIso, todayLocalISO());
  if (daysLeft === null) return { daysLeft: null, severity: "ok", label: "Sem data limite" };
  if (daysLeft < 0) {
    return { daysLeft, severity: "vencido", label: `Vencido há ${Math.abs(daysLeft)} dia(s)` };
  }
  if (daysLeft === 0) {
    return { daysLeft: 0, severity: "critico", label: "Vence HOJE" };
  }
  if (daysLeft <= (Number(proc.alertaAntecipadoDias) || 2)) {
    return { daysLeft, severity: "atencao", label: `Vence em ${daysLeft} dia(s)` };
  }
  return { daysLeft, severity: "ok", label: `${daysLeft} dia(s) restantes` };
}

// ============================================================================
// COMANDO 08 — LOGÍSTICA E CONTROLE DE ENTREGAS
// ============================================================================

export function canCompleteLogisticsDelivery(delivery: LogisticsDelivery): {
  ok: boolean;
  reason?: string;
} {
  const hasAttachment = Array.isArray(delivery.comprovantes) && delivery.comprovantes.length > 0;
  const hasManualJustification =
    typeof delivery.justificativaConclusaoManual === "string" &&
    delivery.justificativaConclusaoManual.trim().length >= 10;
  if (hasAttachment || hasManualJustification) {
    return { ok: true };
  }
  return {
    ok: false,
    reason:
      "Regra NEXLIC: anexe ao menos 1 comprovante (canhoto, foto ou recibo) ou informe uma justificativa formal de conclusão manual (mín. 10 caracteres).",
  };
}

export function isLogisticsDeliveryOverdue(delivery: LogisticsDelivery): boolean {
  if (delivery.status === "Concluída" || delivery.status === "Devolvida / Recusada") {
    return false;
  }
  const target = toLocalISO(delivery.prazoPrevistoEntrega || delivery.prazoContratual);
  if (!target) return false;
  const diff = diffLocalDays(target, todayLocalISO());
  return diff !== null && diff < 0;
}

export function computeLogisticsMetrics(deliveries: LogisticsDelivery[]) {
  const total = deliveries.length;
  const completed = deliveries.filter((d) => d.status === "Concluída");
  const overdue = deliveries.filter((d) => d.status === "Atrasada" || isLogisticsDeliveryOverdue(d));
  const returned = deliveries.filter((d) => d.status === "Devolvida / Recusada");
  const partial = deliveries.filter((d) => d.status === "Entrega Parcial");

  let onTimeCompleted = 0;
  for (const d of completed) {
    const due = toLocalISO(d.prazoContratual || d.prazoPrevistoEntrega);
    const done = toLocalISO(d.dataEfetivaEntrega || todayLocalISO());
    if (!due || !done) {
      onTimeCompleted += 1;
      continue;
    }
    const diff = diffLocalDays(due, done);
    if (diff !== null && diff >= 0) onTimeCompleted += 1;
  }

  const onTimeRate =
    completed.length > 0 ? Math.round((onTimeCompleted / completed.length) * 100) : 100;
  const totalFretePrevisto = deliveries.reduce((s, d) => s + (Number(d.fretePrevisto) || 0), 0);
  const totalFreteRealizado = deliveries.reduce((s, d) => s + (Number(d.freteRealizado) || 0), 0);

  return {
    total,
    completedCount: completed.length,
    overdueCount: overdue.length,
    returnedCount: returned.length,
    partialCount: partial.length,
    onTimeRate,
    totalFretePrevisto,
    totalFreteRealizado,
    freteDesvio: totalFreteRealizado - totalFretePrevisto,
  };
}

// ============================================================================
// COMANDO 10 — CATÁLOGO INTELIGENTE DE PRODUTOS E SERVIÇOS
// ============================================================================

export function buildConsolidatedCatalog(params: {
  customProducts: CatalogProduct[];
  inventory: InventoryItem[];
  suppliers: Supplier[];
  priceBank: PriceBankDataset;
  tenders: Tender[];
}): Array<CatalogProduct & { vendasEmLicitacoesCount: number; quantidadeVendidaTotal: number }> {
  const map = new Map<string, CatalogProduct>();

  const normKey = (name: string, sku?: string) => {
    const cleanSku = String(sku || "").trim().toLowerCase();
    if (cleanSku) return `sku:${cleanSku}`;
    return (
      "nome:" +
      String(name || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
    );
  };

  for (const cp of params.customProducts) {
    map.set(normKey(cp.nome, cp.sku), cp);
  }

  for (const inv of params.inventory) {
    const key = normKey(inv.nome, inv.sku);
    if (map.has(key)) continue;
    map.set(key, {
      id: `cat-inv-${inv.id}`,
      tipoItem: "Produto",
      codigoInterno: inv.sku || inv.id.slice(-8).toUpperCase(),
      sku: inv.sku || "",
      nome: inv.nome,
      descricaoTecnica: inv.nome,
      marca: "",
      modelo: "",
      fabricante: inv.fornecedorNome || "",
      unidade: inv.unidade || "UN",
      categoria: inv.categoria || "Estoque",
      ncm: inv.ncm || "",
      palavrasChave: [inv.categoria, inv.sku].filter(Boolean) as string[],
      status: inv.quantidadeAtual > 0 ? "Disponível" : "Sob Encomenda",
      inventoryItemId: inv.id,
      custoAquisicaoReferencia: Number(inv.custoMedioUnitario) || 0,
      precoVendaSugerido: Number(inv.precoBaseVenda) || 0,
      fornecedoresVinculados: inv.fornecedorNome
        ? [
            {
              id: `sup-inv-${inv.id}`,
              fornecedorNome: inv.fornecedorNome,
              custoAquisicao: Number(inv.custoMedioUnitario) || 0,
              prazoEntrega: "Estoque local",
              dataCotacao: inv.ultimaAtualizacao || todayLocalISO(),
            },
          ]
        : [],
      historicoCustosVendas: (inv.movimentacoes || [])
        .filter((m) => Number(m.custoUnitario) > 0)
        .slice(0, 10)
        .map((m) => ({
          id: `hist-${m.id}`,
          data: m.data,
          tipo: m.tipo === "entrada" ? "Compra" : "Venda",
          valorUnitario: Number(m.custoUnitario) || 0,
          referencia: m.motivo,
        })),
      anexos: [],
      equivalentes: [],
      criadoEm: inv.ultimaAtualizacao || todayLocalISO(),
      atualizadoEm: inv.ultimaAtualizacao || todayLocalISO(),
    });
  }

  for (const sup of params.suppliers) {
    for (const sp of sup.produtos || []) {
      const key = normKey(sp.nome, sp.sku);
      const existing = map.get(key);
      if (existing) {
        if (!existing.fornecedoresVinculados.some((f) => f.fornecedorNome === sup.nomeFantasia)) {
          existing.fornecedoresVinculados.push({
            id: `sup-link-${sup.id}-${sp.id}`,
            supplierId: sup.id,
            fornecedorNome: sup.nomeFantasia || sup.razaoSocial,
            cnpj: sup.cnpj,
            custoAquisicao: Number(sp.preco) || 0,
            prazoEntrega: sp.prazoEntrega || sup.prazoEntrega || "A combinar",
            dataCotacao: sp.dataCotacao || todayLocalISO(),
          });
        }
        continue;
      }
      map.set(key, {
        id: `cat-sup-${sup.id}-${sp.id}`,
        tipoItem: "Produto",
        codigoInterno: sp.sku || sp.id.slice(-8).toUpperCase(),
        sku: sp.sku || "",
        nome: sp.nome,
        descricaoTecnica: sp.nome,
        marca: "",
        modelo: "",
        fabricante: sup.nomeFantasia || sup.razaoSocial,
        unidade: sp.unidade || "UN",
        categoria: sp.categoria || sup.categoria || "Suprimentos",
        palavrasChave: [sp.categoria || "", sup.nomeFantasia || ""].filter(Boolean),
        status: "Disponível",
        custoAquisicaoReferencia: Number(sp.preco) || 0,
        precoVendaSugerido: 0,
        fornecedoresVinculados: [
          {
            id: `sup-link-${sup.id}-${sp.id}`,
            supplierId: sup.id,
            fornecedorNome: sup.nomeFantasia || sup.razaoSocial,
            cnpj: sup.cnpj,
            custoAquisicao: Number(sp.preco) || 0,
            prazoEntrega: sp.prazoEntrega || sup.prazoEntrega || "A combinar",
            dataCotacao: sp.dataCotacao || todayLocalISO(),
          },
        ],
        historicoCustosVendas: [
          {
            id: `hist-sup-${sp.id}`,
            data: sp.dataCotacao || todayLocalISO(),
            tipo: "Cotação",
            valorUnitario: Number(sp.preco) || 0,
            referencia: sup.nomeFantasia || sup.razaoSocial,
          },
        ],
        anexos: [],
        equivalentes: [],
        criadoEm: sp.dataCotacao || todayLocalISO(),
        atualizadoEm: sp.dataCotacao || todayLocalISO(),
      });
    }
  }

  for (const pb of params.priceBank.products || []) {
    const key = normKey(pb.nome, pb.sku);
    if (map.has(key)) continue;
    map.set(key, {
      id: `cat-pb-${pb.id}`,
      tipoItem: "Produto",
      codigoInterno: pb.sku || pb.id.slice(-8).toUpperCase(),
      sku: pb.sku || "",
      nome: pb.nome,
      descricaoTecnica: pb.especificacoesTecnicas || pb.descricaoDetalhada || pb.nome,
      marca: pb.marca || "",
      modelo: pb.modelo || "",
      fabricante: pb.marca || "",
      unidade: pb.unidade || "UN",
      categoria: pb.categoria || "Banco de Preços",
      palavrasChave: [pb.categoria, pb.marca, pb.modelo].filter(Boolean),
      status: "Disponível",
      priceBankProductId: pb.id,
      custoAquisicaoReferencia: 0,
      precoVendaSugerido: 0,
      fornecedoresVinculados: [],
      historicoCustosVendas: [],
      anexos: [],
      equivalentes: [],
      criadoEm: pb.criadoEm || todayLocalISO(),
      atualizadoEm: pb.criadoEm || todayLocalISO(),
    });
  }

  const wonTenders = params.tenders.filter((t) =>
    /ganha|vence|homolog/i.test(t.resultado || "")
  );

  return [...map.values()].map((prod) => {
    const tokens = prod.nome
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    let salesCount = 0;
    let totalQty = 0;
    for (const wt of wonTenders) {
      for (const it of wt.itens || []) {
        const desc = it.descricao.toLowerCase();
        const matchSku = prod.sku && desc.includes(prod.sku.toLowerCase());
        const matchTokens =
          tokens.length > 0 &&
          tokens.filter((tk) => desc.includes(tk)).length >= Math.min(2, tokens.length);
        if (matchSku || matchTokens) {
          salesCount += 1;
          totalQty += Number(it.qtd) || 0;
        }
      }
    }
    return {
      ...prod,
      vendasEmLicitacoesCount: salesCount,
      quantidadeVendidaTotal: totalQty,
    };
  });
}

// ============================================================================
// COMANDO 11 — CENTRAL DE DOCUMENTOS & EXPORTAÇÃO DOCX
// ============================================================================

export function canUserAccessCorporateDoc(
  doc: CorporateDocument,
  activeRole: ActiveRole,
  userId?: string
): boolean {
  if (activeRole === "admin") return true;
  if (Array.isArray(doc.usuariosPermitidosIds) && doc.usuariosPermitidosIds.length > 0) {
    if (userId && doc.usuariosPermitidosIds.includes(userId)) return true;
    return false;
  }
  return Array.isArray(doc.perfisPermitidos) ? doc.perfisPermitidos.includes(activeRole) : true;
}

export function buildCorporateDocTemplateContent(
  templateId: string,
  company: CompanyProfile,
  tender?: Tender | null
): { titulo: string; categoria: CorporateDocument["categoria"]; conteudo: string } {
  const rep =
    company.sociosRepresentantes?.find((r) => r.principal) ||
    company.sociosRepresentantes?.[0];
  const repNome = rep?.nome || company.representante || "[REPRESENTANTE LEGAL]";
  const repCpf = rep?.cpf || company.cpfRepresentante || "[CPF]";
  const repCargo = rep?.cargo || company.cargoRepresentante || "Sócio-Administrador";
  const header = `${company.razaoSocial || "[RAZÃO SOCIAL]"} — CNPJ ${company.cnpj || "[CNPJ]"}\nEndereço: ${company.endereco || "[ENDEREÇO]"} · E-mail: ${company.email || "-"} · Tel: ${company.telefone || "-"}\n`;
  const tenderRef = tender
    ? `Processo de Referência: ${tender.numeroPregao} — ${tender.orgao}\nObjeto: ${tender.objeto}\n`
    : "Processo de Referência: [INFORMAR NÚMERO DO PREGÃO / ÓRGÃO]\n";

  if (templateId === "declaracao-inexistencia-fatos") {
    return {
      titulo: `Declaração de Inexistência de Fatos Impeditivos${tender ? ` — ${tender.numeroPregao}` : ""}`,
      categoria: "Declarações",
      conteudo: `${header}\nDECLARAÇÃO DE INEXISTÊNCIA DE FATOS IMPEDITIVOS (LEI 14.133/2021)\n\n${tenderRef}\nA empresa ${company.razaoSocial}, inscrita no CNPJ nº ${company.cnpj}, por intermédio de seu representante legal ${repNome} (${repCargo}), CPF nº ${repCpf}, DECLARA sob as penas da lei que inexistem fatos impeditivos à sua habilitação e participação no certame em referência.\n\n[Local e Data]\n\n_________________________________________\n${repNome}\n${repCargo} — CPF ${repCpf}\n(Documento interno aguardando revisão/aprovação interna antes de emissão oficial.)`,
    };
  }
  if (templateId === "procuracao-representacao") {
    return {
      titulo: `Procuração Ad Negotia para Certames${tender ? ` — ${tender.numeroPregao}` : ""}`,
      categoria: "Procurações",
      conteudo: `${header}\nINSTRUMENTO PARTICULAR DE PROCURAÇÃO\n\nOUTORGANTE: ${company.razaoSocial}, CNPJ ${company.cnpj}, representada por ${repNome}, CPF ${repCpf}.\nOUTORGADO(A): [NOME DO PREPOSTO/PROCURADOR], CPF [INFORMAR CPF], RG [INFORMAR RG].\n\nPODERES: Representar a outorgante em sessões públicas, formulação de lances, entrega de documentos e assinatura de atas no âmbito de ${tender ? `${tender.numeroPregao} (${tender.orgao})` : "licitações públicas"}.\n\n[Local e Data]\n\n_________________________________________\n${repNome} — Outorgante`,
    };
  }
  return {
    titulo: `Termo Operacional / Proposta Interna${tender ? ` — ${tender.numeroPregao}` : ""}`,
    categoria: "Propostas",
    conteudo: `${header}\nDOCUMENTO PADRONIZADO INTERNO NEXLIC\n\n${tenderRef}\nResponsável pela elaboração: ${repNome}\nRegime Tributário: ${company.regimeTributario || "-"} · Enquadramento: ${company.enquadramento || "-"}\nDados Bancários: Banco ${company.banco || "-"} · Ag. ${company.agencia || "-"} · Cc. ${company.conta || "-"} · PIX ${company.pix || "-"}\n\n[INSERIR CONTEÚDO ESPECÍFICO]`,
  };
}

export async function exportCorporateDocAsDocxBlob(doc: CorporateDocument): Promise<Blob> {
  const lines = String(doc.conteudoTexto || "").split(/\r?\n/);
  const paragraphs = [
    new Paragraph({
      text: doc.titulo,
      heading: HeadingLevel.HEADING_1,
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Categoria: ${doc.categoria} | Versão ${doc.versaoAtual} | Status interno: ${doc.statusAprovacao}`,
          italics: true,
          size: 20,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    ...lines.map(
      (line) =>
        new Paragraph({
          children: [new TextRun({ text: line || " ", size: 22 })],
        })
    ),
  ];

  const wordDoc = new Document({
    sections: [{ properties: {}, children: paragraphs }],
  });
  return Packer.toBlob(wordDoc);
}

// ============================================================================
// COMANDO 12 — DESEMPENHO E PRODUTIVIDADE DA EQUIPE (SOMENTE DADOS REAIS)
// ============================================================================

export interface UserProductivitySummary {
  userKey: string;
  userName: string;
  roleLabel: string;
  licitacoesAnalisadas: number;
  oportunidadesAvaliadas: number;
  decisoesRegistradas: number;
  propostasPreparadas: number;
  tarefasConcluidas: number;
  tarefasAtrasadas: number;
  tarefasPendentes: number;
  tempoMedioConclusaoHoras: number | null;
  recursosEDocsElaborados: number;
  ultimasAtividades: Array<{ dataHora: string; modulo: string; acao: string }>;
}

export function computeTeamProductivity(params: {
  tenders: Tender[];
  tasks: CoreTask[];
  auditLogs: AuditLog[];
  legalProcedures: LegalProcedure[];
  corporateDocs: CorporateDocument[];
  periodDays: number; // 0 = todo período
  moduleFilter: string;
  userFilter: string;
  activeRole: ActiveRole;
  currentUserName: string;
  knownUsers: Array<{ id?: string; nome: string; role: ActiveRole }>;
}): {
  rows: UserProductivitySummary[];
  totals: {
    licitacoesAnalisadas: number;
    oportunidadesAvaliadas: number;
    decisoesRegistradas: number;
    propostasPreparadas: number;
    tarefasConcluidas: number;
    tarefasAtrasadas: number;
    tarefasPendentes: number;
    recursosEDocs: number;
  };
  bottlenecks: Array<{ userName: string; tarefasAtrasadas: number; tarefasPendentes: number }>;
} {
  const cutoffMs =
    params.periodDays > 0 ? Date.now() - params.periodDays * 24 * 60 * 60 * 1000 : 0;
  const inPeriod = (iso?: string) => {
    if (!cutoffMs) return true;
    const ms = parseDateSafe(iso)?.getTime();
    if (!ms) return true;
    return ms >= cutoffMs;
  };

  const todayIso = todayLocalISO();
  const isAdmin = params.activeRole === "admin";
  const selfNorm = params.currentUserName.trim().toLowerCase();

  const buckets = new Map<string, UserProductivitySummary>();
  const getOrCreateBucket = (nameRaw: string, roleHint?: ActiveRole): UserProductivitySummary => {
    const clean = String(nameRaw || "Equipe NEXLIC").trim() || "Equipe NEXLIC";
    const key = clean.toLowerCase();
    const existing = buckets.get(key);
    if (existing) return existing;
    const known = params.knownUsers.find((u) => u.nome.trim().toLowerCase() === key);
    const resolvedRole = known?.role || roleHint || "tecnico";
    const row: UserProductivitySummary = {
      userKey: key,
      userName: known?.nome || clean,
      roleLabel:
        resolvedRole === "admin"
          ? "Administrador"
          : resolvedRole === "financeiro"
            ? "Financeiro"
            : "Técnico",
      licitacoesAnalisadas: 0,
      oportunidadesAvaliadas: 0,
      decisoesRegistradas: 0,
      propostasPreparadas: 0,
      tarefasConcluidas: 0,
      tarefasAtrasadas: 0,
      tarefasPendentes: 0,
      tempoMedioConclusaoHoras: null,
      recursosEDocsElaborados: 0,
      ultimasAtividades: [],
    };
    buckets.set(key, row);
    return row;
  };

  for (const ku of params.knownUsers) {
    getOrCreateBucket(ku.nome, ku.role);
  }

  const taskDurations = new Map<string, number[]>();

  for (const t of params.tenders) {
    if (t.responsavel_nome && inPeriod(t.dataAprovacao || t.dataSessao)) {
      const b = getOrCreateBucket(t.responsavel_nome);
      b.licitacoesAnalisadas += 1;
      b.oportunidadesAvaliadas += 1;
    }
    const dec = t.decisionAssessment?.decisaoHumanaAtual;
    if (dec?.usuario && inPeriod(dec.dataHora)) {
      const b = getOrCreateBucket(dec.usuario, dec.role);
      b.decisoesRegistradas += 1;
    }
  }

  for (const task of params.tasks) {
    if (!inPeriod(task.criadoEm)) continue;
    const b = getOrCreateBucket(task.responsavelNome || task.criadoPor);
    if (task.status === "feito") {
      b.tarefasConcluidas += 1;
      const startMs = parseDateSafe(task.criadoEm)?.getTime();
      const endMs = parseDateSafe(task.concluidoEm || task.atualizadoEm)?.getTime();
      if (startMs && endMs && endMs >= startMs) {
        const hours = (endMs - startMs) / 3600000;
        const list = taskDurations.get(b.userKey) || [];
        list.push(hours);
        taskDurations.set(b.userKey, list);
      }
    } else {
      b.tarefasPendentes += 1;
      const due = toLocalISO(task.prazo);
      if (due) {
        const diff = diffLocalDays(due, todayIso);
        if (diff !== null && diff < 0) {
          b.tarefasAtrasadas += 1;
        }
      }
    }
  }

  for (const proc of params.legalProcedures) {
    if (!inPeriod(proc.criadoEm)) continue;
    const b = getOrCreateBucket(proc.criadoPor || proc.responsavelNome);
    b.recursosEDocsElaborados += 1;
  }
  for (const doc of params.corporateDocs) {
    if (!inPeriod(doc.elaboradoEm)) continue;
    const b = getOrCreateBucket(doc.elaboradoPor);
    b.recursosEDocsElaborados += 1;
    if (doc.categoria === "Propostas") {
      b.propostasPreparadas += 1;
    }
  }

  for (const log of params.auditLogs) {
    if (!inPeriod(log.timestamp)) continue;
    if (params.moduleFilter !== "Todos" && (log.modulo || "Sistema") !== params.moduleFilter) {
      continue;
    }
    const b = getOrCreateBucket(log.user, log.role);
    if (/proposta|lance/i.test(log.action || "")) {
      b.propostasPreparadas += 1;
    }
    if (b.ultimasAtividades.length < 15) {
      b.ultimasAtividades.push({
        dataHora: log.timestamp,
        modulo: log.modulo || "Sistema",
        acao: log.action,
      });
    }
  }

  for (const row of buckets.values()) {
    const durations = taskDurations.get(row.userKey) || [];
    if (durations.length > 0) {
      const avg = durations.reduce((s, v) => s + v, 0) / durations.length;
      row.tempoMedioConclusaoHoras = Number(avg.toFixed(1));
    }
  }

  let rows = [...buckets.values()];
  if (!isAdmin) {
    rows = rows.filter((r) => r.userKey === selfNorm);
  } else if (params.userFilter && params.userFilter !== "Todos") {
    rows = rows.filter((r) => r.userKey === params.userFilter.toLowerCase());
  }

  rows.sort(
    (a, b) =>
      b.tarefasConcluidas +
      b.licitacoesAnalisadas +
      b.recursosEDocsElaborados -
      (a.tarefasConcluidas + a.licitacoesAnalisadas + a.recursosEDocsElaborados)
  );

  const totals = rows.reduce(
    (acc, r) => ({
      licitacoesAnalisadas: acc.licitacoesAnalisadas + r.licitacoesAnalisadas,
      oportunidadesAvaliadas: acc.oportunidadesAvaliadas + r.oportunidadesAvaliadas,
      decisoesRegistradas: acc.decisoesRegistradas + r.decisoesRegistradas,
      propostasPreparadas: acc.propostasPreparadas + r.propostasPreparadas,
      tarefasConcluidas: acc.tarefasConcluidas + r.tarefasConcluidas,
      tarefasAtrasadas: acc.tarefasAtrasadas + r.tarefasAtrasadas,
      tarefasPendentes: acc.tarefasPendentes + r.tarefasPendentes,
      recursosEDocs: acc.recursosEDocs + r.recursosEDocsElaborados,
    }),
    {
      licitacoesAnalisadas: 0,
      oportunidadesAvaliadas: 0,
      decisoesRegistradas: 0,
      propostasPreparadas: 0,
      tarefasConcluidas: 0,
      tarefasAtrasadas: 0,
      tarefasPendentes: 0,
      recursosEDocs: 0,
    }
  );

  const bottlenecks = rows
    .filter((r) => r.tarefasAtrasadas > 0 || r.tarefasPendentes >= 3)
    .map((r) => ({
      userName: r.userName,
      tarefasAtrasadas: r.tarefasAtrasadas,
      tarefasPendentes: r.tarefasPendentes,
    }));

  return { rows, totals, bottlenecks };
}

// ============================================================================
// COMANDO 14 — INTELIGÊNCIA COMPETITIVA
// ============================================================================

export function buildCompetitiveOutcomesView(params: {
  customOutcomes: CompetitiveBidOutcome[];
  tenders: Tender[];
  savedCompetitors: SavedCompetitor[];
}): CompetitiveBidOutcome[] {
  const list = [...params.customOutcomes];
  const seenTenders = new Set(list.map((o) => o.licitacaoId).filter(Boolean));

  for (const t of params.tenders) {
    if (seenTenders.has(t.id)) continue;
    const isWon = /ganha|vence|homolog/i.test(t.resultado || "");
    const isLost = /perdid|desclass|fracass|revog/i.test(t.resultado || "");
    if (!isWon && !isLost) continue;

    const myBid = t.itens.reduce(
      (s, it) => s + (Number(it.meuLanceAtual) || Number(it.valorRef) || 0) * (Number(it.qtd) || 1),
      0
    );
    const compBid = t.itens.reduce(
      (s, it) => s + (Number(it.concorrenteAtual) || 0) * (Number(it.qtd) || 1),
      0
    );

    list.push({
      id: `comp-tnd-${t.id}`,
      licitacaoId: t.id,
      numeroPregao: t.numeroPregao,
      orgao: t.orgao,
      uf: "BR",
      modalidade: t.criterioJulgamento || "Pregão Eletrônico",
      categoria: t.categoria || "Geral",
      dataDisputa: toLocalISO(t.dataSessao) || todayLocalISO(),
      competitorNome: isWon ? "Nossa Empresa (Vencedora)" : "Concorrente não identificado no pregão",
      nossoPreco: Number(myBid.toFixed(2)),
      precoVencedorHomologado: Number((t.valorFinalVencedor || compBid || myBid).toFixed(2)),
      venceuEmpresa: isWon,
      motivoPerda: isLost ? "Preço" : undefined,
      fonteDado: "Registro Interno NEXLIC",
      confirmado: true,
      registradoEm: t.dataAprovacao || todayLocalISO(),
    });
  }

  for (const sc of params.savedCompetitors) {
    for (const v of sc.historicoVitorias || []) {
      const id = `comp-pncp-${sc.cnpj}-${v.numeroControlePNCP || v.data}`;
      if (list.some((x) => x.id === id)) continue;
      list.push({
        id,
        numeroPregao: v.numeroControlePNCP || "PNCP Homologado",
        orgao: v.orgao,
        uf: sc.uf || "BR",
        modalidade: "PNCP Homologado",
        categoria: "Homologado PNCP",
        dataDisputa: toLocalISO(v.data) || todayLocalISO(),
        competitorCnpj: sc.cnpj,
        competitorNome: sc.razaoSocial,
        nossoPreco: 0,
        precoVencedorHomologado: Number(v.valorHomologado) || 0,
        venceuEmpresa: false,
        fonteDado: "PNCP Homologado",
        confirmado: true,
        registradoEm: sc.salvoEm || todayLocalISO(),
      });
    }
  }

  return list.sort((a, b) => (b.dataDisputa || "").localeCompare(a.dataDisputa || ""));
}

// ============================================================================
// COMANDO 15 — CENTRO DE INTELIGÊNCIA E METAS EMPRESARIAIS
// ============================================================================

export function computeStrategicOverview(params: {
  activeRole: ActiveRole;
  tenders: Tender[];
  radarOpportunitiesCount: number;
  financialRecords: FinancialRecord[];
  financeiroLancamentos: FinanceiroLancamento[];
  issuedNfes: IssuedNfe[];
  inventory: InventoryItem[];
  suppliers: Supplier[];
  deliveries: LogisticsDelivery[];
  tasks: CoreTask[];
  goals: StrategicGoal[];
  monthlyBillingGoal: number;
  monthlyProfitGoal: number;
}) {
  const canSeeFinance = params.activeRole === "admin" || params.activeRole === "financeiro";
  const todayIso = todayLocalISO();
  const currentYm = todayIso.slice(0, 7);

  const identificadas = params.radarOpportunitiesCount + params.tenders.length;
  const analisadas = params.tenders.length;
  const disputadas = params.tenders.filter(
    (t) =>
      t.status === "Aprovado para Disputa" ||
      (t.historicoLances && t.historicoLances.length > 0) ||
      /ganha|perdid/i.test(t.resultado || "")
  ).length;
  const vencidas = params.tenders.filter((t) => /ganha|vence|homolog/i.test(t.resultado || "")).length;
  const perdidas = params.tenders.filter((t) => /perdid|desclass|fracass/i.test(t.resultado || "")).length;

  const faturamentoReal = canSeeFinance
    ? params.issuedNfes
        .filter((n) => n.status !== "Cancelada" && n.status !== "Rejeitada")
        .reduce((s, n) => s + (Number(n.valorTotal) || 0), 0) +
      params.financialRecords
        .filter((r) => r.tipoRegistro !== "entrada" && r.numeroNfVenda)
        .reduce((s, r) => s + (Number(r.valorVenda) || 0), 0)
    : 0;

  const despesasReal = canSeeFinance
    ? params.financeiroLancamentos
        .filter((l) => l.tipo === "pagar" && l.status !== "Cancelado")
        .reduce((s, l) => s + (Number(l.valor) || 0), 0) +
      params.financialRecords.reduce(
        (s, r) =>
          s +
          (Number(r.valorCompra) || 0) +
          (Number(r.freteTotal) || 0) +
          (Number(r.custoParticipacao) || 0) +
          (Number(r.impostosValor) || 0),
        0
      )
    : 0;

  const lucroReal = canSeeFinance ? faturamentoReal - despesasReal : 0;

  const recebidosReal = canSeeFinance
    ? params.financialRecords
        .filter((r) => r.statusRecebimento === "Pago")
        .reduce((s, r) => s + (Number(r.valorVenda) || 0), 0) +
      params.financeiroLancamentos
        .filter((l) => l.tipo === "receber" && l.status === "Liquidado")
        .reduce((s, l) => s + (Number(l.valor) || 0), 0)
    : 0;

  const inadimplenciaAtrasada = canSeeFinance
    ? params.financeiroLancamentos
        .filter((l) => {
          if (l.tipo !== "receber" || l.status === "Liquidado" || l.status === "Cancelado") {
            return false;
          }
          const due = toLocalISO(l.dataVencimento);
          const diff = due ? diffLocalDays(due, todayIso) : null;
          return diff !== null && diff < 0;
        })
        .reduce((s, l) => s + (Number(l.valor) || 0), 0)
    : 0;

  const logistics = computeLogisticsMetrics(params.deliveries);
  const lowStockCount = params.inventory.filter(
    (it) => Number(it.quantidadeAtual) <= Number(it.estoqueMinimo)
  ).length;
  const tasksDone = params.tasks.filter((t) => t.status === "feito").length;
  const tasksPending = params.tasks.filter((t) => t.status !== "feito").length;

  // Projeção linear transparente baseada no avanço do mês atual
  const dayOfMonth = Math.max(1, Number(todayIso.slice(8, 10)) || 1);
  const monthScale = 30 / dayOfMonth;

  const evaluateGoalReal = (g: StrategicGoal): number => {
    switch (g.metrica) {
      case "faturamento":
        return faturamentoReal;
      case "lucro":
        return lucroReal;
      case "vendas_qtd":
        return params.issuedNfes.length + params.financialRecords.filter((r) => r.numeroNfVenda).length;
      case "participacao_licitacoes":
        return disputadas;
      case "contratos_conquistados":
        return vencidas;
      case "entregas_no_prazo_perc":
        return logistics.onTimeRate;
      default:
        return 0;
    }
  };

  const goalProgress = params.goals
    .filter((g) => canSeeFinance || (g.metrica !== "faturamento" && g.metrica !== "lucro"))
    .map((g) => {
      const realValue = evaluateGoalReal(g);
      const pct = g.valorMeta > 0 ? Math.round((realValue / g.valorMeta) * 100) : 0;
      const projection =
        g.unidade === "PERC"
          ? realValue
          : Number((realValue * (g.periodo === "Mensal" ? monthScale : 1.15)).toFixed(2));
      const inRisk = g.valorMeta > 0 && pct < 50 && dayOfMonth >= 15;
      return { goal: g, realValue, pct, projection, inRisk };
    });

  return {
    competenciaAtual: currentYm,
    licitacoes: { identificadas, analisadas, disputadas, vencidas, perdidas },
    financeiro: canSeeFinance
      ? {
          faturamentoReal,
          lucroReal,
          despesasReal,
          recebidosReal,
          inadimplenciaAtrasada,
          metaFaturamentoMensal: params.monthlyBillingGoal,
          metaLucroMensal: params.monthlyProfitGoal,
          projecaoFaturamentoMes: Number((faturamentoReal * monthScale).toFixed(2)),
        }
      : null,
    operacoes: {
      entregasTotal: logistics.total,
      entregasNoPrazoPerc: logistics.onTimeRate,
      entregasAtrasadas: logistics.overdueCount,
      estoqueItens: params.inventory.length,
      estoqueBaixo: lowStockCount,
      fornecedores: params.suppliers.length,
    },
    produtividade: {
      tasksDone,
      tasksPending,
    },
    goalProgress,
  };
}
