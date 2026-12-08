import { useMemo, useState } from "react";
import {
  BarChart3,
  Building2,
  Calendar,
  ExternalLink,
  FileText,
  Filter,
  History,
  Landmark,
  Loader2,
  Mail,
  MapPin,
  MessageSquarePlus,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  UserPlus,
} from "lucide-react";
import { formatCurrency, formatDate } from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import { getOrgPenaltySummary } from "../lib/penalties";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import {
  buildConsolidatedPublicOrgs,
  inferOrgEsfera,
  normalizeOrgKey,
  type ConsolidatedPublicOrg,
} from "../lib/enterpriseSuite";
import type {
  ActiveRole,
  ArpContract,
  FinancialRecord,
  IssuedNfe,
  PenaltyRecord,
  PublicOrgContact,
  PublicOrgEsfera,
  PublicOrgFutureOpportunity,
  PublicOrgInteraction,
  PublicOrgProfile,
  PublicOrgRelevance,
  RadarOpportunity,
  ReceitaCnpjData,
  TabId,
  Tender,
} from "../types";

interface PublicOrgCrmViewProps {
  activeRole: ActiveRole;
  currentActorName: string;
  savedOrgs: PublicOrgProfile[];
  tenders: Tender[];
  arpContracts: ArpContract[];
  financialRecords: FinancialRecord[];
  issuedNfes: IssuedNfe[];
  radarOpportunities: RadarOpportunity[];
  penalties?: PenaltyRecord[];
  onSaveOrg: (org: PublicOrgProfile) => void;
  onDeleteOrg: (id: string) => void;
  onLookupCnpj: (cnpj: string) => Promise<ReceitaCnpjData | null>;
  onNavigateTab: (tab: TabId, tenderId?: string) => void;
  apiFetch?: (url: string, init?: RequestInit) => Promise<Response>;
}

const ESFERAS: PublicOrgEsfera[] = [
  "Federal",
  "Estadual",
  "Municipal",
  "Autarquia / Fundação",
  "Não informada",
];

const RELEVANCES: PublicOrgRelevance[] = [
  "Estratégico (A)",
  "Recorrente (B)",
  "Ocasional (C)",
  "Prospecção",
];

export function PublicOrgCrmView({
  activeRole,
  currentActorName,
  savedOrgs,
  tenders,
  arpContracts,
  financialRecords,
  issuedNfes,
  radarOpportunities,
  penalties = [],
  onSaveOrg,
  onDeleteOrg,
  onLookupCnpj,
  onNavigateTab,
  apiFetch,
}: PublicOrgCrmViewProps) {
  const canSeeFinance = activeRole === "admin" || activeRole === "financeiro";
  const [orgIntelLoading, setOrgIntelLoading] = useState(false);
  const [orgIntelResult, setOrgIntelResult] = useState<{
    dedupKey: string;
    sampleSize: number;
    smallSampleWarning: boolean;
    avgDiscountPerc: number;
    topWinners: Array<{ nome: string; wins: number; avgDiscountPerc: number; totalHomologado: number }>;
    error?: string;
  } | null>(null);

  const consolidated = useMemo(
    () =>
      buildConsolidatedPublicOrgs({
        savedOrgs,
        tenders,
        arpContracts,
        financialRecords,
        issuedNfes,
        radarOpportunities,
        activeRole,
      }),
    [savedOrgs, tenders, arpContracts, financialRecords, issuedNfes, radarOpportunities, activeRole]
  );

  // Filters
  const [search, setSearch] = useState("");
  const [ufFilter, setUfFilter] = useState("Todas");
  const [municipioFilter, setMunicipioFilter] = useState("Todos");
  const [esferaFilter, setEsferaFilter] = useState("Todas");
  const [relevanciaFilter, setRelevanciaFilter] = useState("Todas");
  const [minVolume, setMinVolume] = useState("");

  // Selected org
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [detailTab, setDetailTab] = useState<
    "resumo" | "contatos" | "interacoes" | "oportunidades" | "historico" | "timeline"
  >("resumo");

  // Create / Edit Org modal
  const [showOrgModal, setShowOrgModal] = useState(false);
  const [lookingUpCnpj, setLookingUpCnpj] = useState(false);
  const [orgForm, setOrgForm] = useState<Partial<PublicOrgProfile>>({
    razaoSocial: "",
    nomeFantasia: "",
    cnpj: "",
    esfera: "Municipal",
    endereco: "",
    municipio: "",
    uf: "",
    cep: "",
    telefoneInstitucional: "",
    emailInstitucional: "",
    uasgCodigo: "",
    relevancia: "Prospecção",
    observacoes: "",
  });

  // Sub-forms inside detail
  const [contactForm, setContactForm] = useState({
    nome: "",
    cargoSetor: "",
    email: "",
    telefone: "",
  });
  const [interactionForm, setInteractionForm] = useState<{
    tipo: PublicOrgInteraction["tipo"];
    titulo: string;
    descricao: string;
    canal: string;
  }>({
    tipo: "Contato",
    titulo: "",
    descricao: "",
    canal: "Telefone / E-mail",
  });
  const [oppForm, setOppForm] = useState<{
    titulo: string;
    categoria: string;
    valorEstimado: string;
    previsaoData: string;
    interesse: PublicOrgFutureOpportunity["interesse"];
    observacao: string;
  }>({
    titulo: "",
    categoria: "",
    valorEstimado: "",
    previsaoData: "",
    interesse: "Alto",
    observacao: "",
  });

  const ufs = useMemo(
    () =>
      [...new Set(consolidated.map((o) => o.profile.uf).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b)
      ),
    [consolidated]
  );

  const municipios = useMemo(
    () =>
      [
        ...new Set(
          consolidated
            .filter((o) => ufFilter === "Todas" || o.profile.uf === ufFilter)
            .map((o) => o.profile.municipio)
            .filter(Boolean)
        ),
      ].sort((a, b) => a.localeCompare(b)),
    [consolidated, ufFilter]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minVol = Number(minVolume) || 0;
    return consolidated.filter((item) => {
      if (ufFilter !== "Todas" && item.profile.uf !== ufFilter) return false;
      if (municipioFilter !== "Todos" && item.profile.municipio !== municipioFilter) return false;
      if (esferaFilter !== "Todas" && item.profile.esfera !== esferaFilter) return false;
      if (relevanciaFilter !== "Todas" && item.profile.relevancia !== relevanciaFilter) return false;
      if (minVol > 0 && item.volumeNegociado < minVol) return false;
      if (!q) return true;
      return (
        item.profile.razaoSocial.toLowerCase().includes(q) ||
        (item.profile.nomeFantasia || "").toLowerCase().includes(q) ||
        item.profile.cnpj.toLowerCase().includes(q) ||
        item.profile.municipio.toLowerCase().includes(q) ||
        (item.profile.uasgCodigo || "").toLowerCase().includes(q)
      );
    });
  }, [consolidated, search, ufFilter, municipioFilter, esferaFilter, relevanciaFilter, minVolume]);

  const activeItem: ConsolidatedPublicOrg | null = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((o) => o.profile.dedupKey === selectedKey) || filtered[0];
  }, [filtered, selectedKey]);

  const activeOrgPenalties = useMemo(() => {
    if (!activeItem) return { total: 0, emPrazo: 0, urgentes: 0, items: [] as PenaltyRecord[] };
    return getOrgPenaltySummary(penalties, {
      cnpj: activeItem.profile.cnpj,
      orgao: activeItem.profile.razaoSocial,
    });
  }, [activeItem, penalties]);

  const kpis = useMemo(() => {
    const totalOrgs = consolidated.length;
    const strategicCount = consolidated.filter(
      (o) => o.profile.relevancia === "Estratégico (A)"
    ).length;
    const totalVolume = consolidated.reduce((s, o) => s + o.volumeNegociado, 0);
    const totalContracts = consolidated.reduce((s, o) => s + o.contracts.length, 0);
    const totalFaturado = canSeeFinance
      ? consolidated.reduce((s, o) => s + o.totalFaturado, 0)
      : 0;
    const totalRecebido = canSeeFinance
      ? consolidated.reduce((s, o) => s + o.totalRecebido, 0)
      : 0;
    return { totalOrgs, strategicCount, totalVolume, totalContracts, totalFaturado, totalRecebido };
  }, [consolidated, canSeeFinance]);

  const openNewOrgModal = () => {
    setOrgForm({
      razaoSocial: "",
      nomeFantasia: "",
      cnpj: "",
      esfera: "Municipal",
      endereco: "",
      municipio: "",
      uf: "",
      cep: "",
      telefoneInstitucional: "",
      emailInstitucional: "",
      uasgCodigo: "",
      relevancia: "Prospecção",
      observacoes: "",
    });
    setShowOrgModal(true);
  };

  const openEditOrgModal = (profile: PublicOrgProfile) => {
    setOrgForm({ ...profile });
    setShowOrgModal(true);
  };

  const handleCnpjConsult = async () => {
    if (!orgForm.cnpj) return;
    setLookingUpCnpj(true);
    try {
      const res = await onLookupCnpj(orgForm.cnpj);
      if (res) {
        setOrgForm((prev) => ({
          ...prev,
          cnpj: res.cnpj || prev.cnpj,
          razaoSocial: res.razaoSocial || prev.razaoSocial,
          nomeFantasia: res.nomeFantasia || prev.nomeFantasia,
          endereco:
            [res.logradouro, res.numero, res.bairro].filter(Boolean).join(", ") || prev.endereco,
          municipio: res.municipio || prev.municipio,
          uf: res.uf || prev.uf,
          cep: res.cep || prev.cep,
          telefoneInstitucional: res.telefone || prev.telefoneInstitucional,
          emailInstitucional: res.email || prev.emailInstitucional,
          esfera: inferOrgEsfera(res.razaoSocial || prev.razaoSocial || ""),
          fonteExterna: res.fonte,
          consultadoExternaEm: res.consultadoEm,
        }));
      }
    } finally {
      setLookingUpCnpj(false);
    }
  };

  const handleSubmitOrg = (e: React.FormEvent) => {
    e.preventDefault();
    const razao = String(orgForm.razaoSocial || "").trim();
    if (!razao) return;
    const nowIso = new Date().toISOString();
    const dedupKey = normalizeOrgKey(razao, orgForm.cnpj);
    const existingSaved = savedOrgs.find(
      (s) => s.id === orgForm.id || s.dedupKey === dedupKey
    );

    const nextOrg: PublicOrgProfile = {
      id:
        existingSaved?.id ||
        orgForm.id ||
        `org-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dedupKey,
      razaoSocial: razao,
      nomeFantasia: orgForm.nomeFantasia?.trim() || undefined,
      cnpj: orgForm.cnpj?.trim() || "",
      esfera: orgForm.esfera || inferOrgEsfera(razao),
      endereco: orgForm.endereco?.trim() || "",
      municipio: orgForm.municipio?.trim() || "",
      uf: (orgForm.uf || "").trim().toUpperCase().slice(0, 2),
      cep: orgForm.cep?.trim() || undefined,
      telefoneInstitucional: orgForm.telefoneInstitucional?.trim() || undefined,
      emailInstitucional: orgForm.emailInstitucional?.trim() || undefined,
      uasgCodigo: orgForm.uasgCodigo?.trim() || undefined,
      relevancia: orgForm.relevancia || "Prospecção",
      fonteExterna: orgForm.fonteExterna || existingSaved?.fonteExterna,
      consultadoExternaEm: orgForm.consultadoExternaEm || existingSaved?.consultadoExternaEm,
      contatos: existingSaved?.contatos || orgForm.contatos || [],
      interacoes: existingSaved?.interacoes || orgForm.interacoes || [],
      oportunidadesFuturas:
        existingSaved?.oportunidadesFuturas || orgForm.oportunidadesFuturas || [],
      observacoes: orgForm.observacoes?.trim() || undefined,
      criadoEm: existingSaved?.criadoEm || nowIso,
      atualizadoEm: nowIso,
    };

    if (orgForm.fonteExterna && (!existingSaved || existingSaved.consultadoExternaEm !== orgForm.consultadoExternaEm)) {
      nextOrg.interacoes = [
        {
          id: `int-${Date.now()}`,
          tipo: "Consulta Externa",
          dataHora: nowIso,
          titulo: "Dados cadastrais validados na Receita Federal",
          descricao: `Origem: ${orgForm.fonteExterna}`,
          responsavel: currentActorName,
          origemDado: orgForm.fonteExterna,
        },
        ...nextOrg.interacoes,
      ];
    }

    onSaveOrg(nextOrg);
    setSelectedKey(nextOrg.dedupKey);
    setShowOrgModal(false);
  };

  const persistActiveProfilePatch = (
    item: ConsolidatedPublicOrg,
    patch: Partial<PublicOrgProfile>
  ) => {
    const nowIso = new Date().toISOString();
    onSaveOrg({
      ...item.profile,
      ...patch,
      atualizadoEm: nowIso,
    });
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || !contactForm.nome.trim()) return;
    const newContact: PublicOrgContact = {
      id: `ct-${Date.now()}`,
      nome: contactForm.nome.trim(),
      cargoSetor: contactForm.cargoSetor.trim() || "Licitações / Compras",
      email: contactForm.email.trim() || undefined,
      telefone: contactForm.telefone.trim() || undefined,
      origemRegistro: `Manual (${currentActorName})`,
      registradoEm: new Date().toISOString(),
    };
    persistActiveProfilePatch(activeItem, {
      contatos: [newContact, ...activeItem.profile.contatos],
    });
    setContactForm({ nome: "", cargoSetor: "", email: "", telefone: "" });
  };

  const handleAddInteraction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || !interactionForm.titulo.trim()) return;
    const newInt: PublicOrgInteraction = {
      id: `int-${Date.now()}`,
      tipo: interactionForm.tipo,
      dataHora: new Date().toISOString(),
      titulo: interactionForm.titulo.trim(),
      descricao: interactionForm.descricao.trim() || interactionForm.titulo.trim(),
      responsavel: currentActorName,
      canal: interactionForm.canal.trim() || undefined,
    };
    persistActiveProfilePatch(activeItem, {
      interacoes: [newInt, ...activeItem.profile.interacoes],
    });
    setInteractionForm({
      tipo: "Contato",
      titulo: "",
      descricao: "",
      canal: "Telefone / E-mail",
    });
  };

  const handleAddOpportunity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || !oppForm.titulo.trim()) return;
    const newOpp: PublicOrgFutureOpportunity = {
      id: `opp-${Date.now()}`,
      titulo: oppForm.titulo.trim(),
      categoria: oppForm.categoria.trim() || undefined,
      valorEstimado: oppForm.valorEstimado ? Number(oppForm.valorEstimado) : undefined,
      previsaoData: oppForm.previsaoData || undefined,
      interesse: oppForm.interesse,
      observacao: oppForm.observacao.trim() || undefined,
      criadoPor: currentActorName,
      criadoEm: todayLocalISO(),
    };
    persistActiveProfilePatch(activeItem, {
      oportunidadesFuturas: [newOpp, ...activeItem.profile.oportunidadesFuturas],
    });
    setOppForm({
      titulo: "",
      categoria: "",
      valorEstimado: "",
      previsaoData: "",
      interesse: "Alto",
      observacao: "",
    });
  };

  const isSavedExplicitly = (id: string) => savedOrgs.some((s) => s.id === id);

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Landmark className="w-5 h-5 text-[#0077FF]" />
            CRM de Órgãos Públicos
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Base única deduplicada por CNPJ/razão social integrando Radar, Licitações, Atas, Contratos{canSeeFinance ? ", NF-es e Financeiro" : ""}.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewOrgModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo Órgão Público
        </button>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Órgãos Mapeados</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{kpis.totalOrgs}</p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{kpis.strategicCount} estratégicos (A)</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Contratos / Atas</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{kpis.totalContracts}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Vínculos ativos e encerrados</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Volume Negociado</p>
          <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {formatCurrency(kpis.totalVolume)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Disputas & atas registradas</p>
        </div>
        {canSeeFinance ? (
          <>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Faturado</p>
              <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {formatCurrency(kpis.totalFaturado)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">NF-es e registros de saída</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Recebido</p>
              <p className="text-xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatCurrency(kpis.totalRecebido)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">Pagamentos liquidados</p>
            </div>
          </>
        ) : (
          <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 col-span-2 flex items-center justify-center text-xs text-slate-500">
            Totais de faturamento e recebimentos ocultos para o perfil Técnico.
          </div>
        )}
      </div>

      {/* FILTERS */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-center">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar órgão, CNPJ, município ou UASG..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-xs"
          />
        </div>
        <select
          value={ufFilter}
          onChange={(e) => {
            setUfFilter(e.target.value);
            setMunicipioFilter("Todos");
          }}
          className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
        >
          <option value="Todas">UF: Todas</option>
          {ufs.map((uf) => (
            <option key={uf} value={uf}>
              {uf}
            </option>
          ))}
        </select>
        <select
          value={municipioFilter}
          onChange={(e) => setMunicipioFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
        >
          <option value="Todos">Município: Todos</option>
          {municipios.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          value={esferaFilter}
          onChange={(e) => setEsferaFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
        >
          <option value="Todas">Esfera: Todas</option>
          {ESFERAS.map((esf) => (
            <option key={esf} value={esf}>
              {esf}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <select
            value={relevanciaFilter}
            onChange={(e) => setRelevanciaFilter(e.target.value)}
            className="flex-1 px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
          >
            <option value="Todas">Relevância</option>
            {RELEVANCES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="0"
            value={minVolume}
            onChange={(e) => setMinVolume(e.target.value)}
            placeholder="Vol. mín R$"
            title="Volume mínimo negociado (R$)"
            className="w-24 px-2.5 py-2 rounded-lg border border-slate-200 text-xs tabular-nums"
          />
        </div>
      </div>

      {/* MASTER-DETAIL */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LIST */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              Carteira ({filtered.length})
            </span>
          </div>
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhum órgão encontrado com os filtros selecionados.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {filtered.map((item) => {
                const isSelected = activeItem?.profile.dedupKey === item.profile.dedupKey;
                const orgPen = getOrgPenaltySummary(penalties, {
                  cnpj: item.profile.cnpj,
                  orgao: item.profile.razaoSocial,
                });
                return (
                  <button
                    key={item.profile.dedupKey}
                    type="button"
                    onClick={() => setSelectedKey(item.profile.dedupKey)}
                    className={`w-full text-left p-4 transition cursor-pointer ${
                      isSelected ? "bg-blue-50/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900 leading-snug">
                        {item.profile.razaoSocial}
                      </p>
                      <span className="text-[11px] font-semibold text-slate-700 shrink-0">
                        {item.profile.relevancia}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {item.profile.cnpj || "CNPJ não informado"} · {item.profile.esfera}
                      {item.profile.municipio ? ` · ${item.profile.municipio}/${item.profile.uf}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                      <span>{item.tenders.length} licitações</span>
                      <span>· {item.contracts.length} contratos/atas</span>
                      <span>· Vol. {formatCurrency(item.volumeNegociado)}</span>
                      {orgPen.total > 0 && (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-bold ${
                            orgPen.urgentes > 0
                              ? "bg-rose-100 text-rose-800"
                              : orgPen.emPrazo > 0
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          <ShieldAlert className="w-3 h-3" />
                          {orgPen.total} penalidade(s)
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* DETAIL */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden">
          {!activeItem ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Selecione um órgão à esquerda ou cadastre um novo órgão público.
            </div>
          ) : (
            <div>
              <div className="p-5 border-b border-slate-100 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      {activeItem.profile.razaoSocial}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      CNPJ: <span className="tabular-nums font-medium text-slate-700">{activeItem.profile.cnpj || "Não cadastrado"}</span>
                      {" · "}
                      {activeItem.profile.esfera}
                      {activeItem.profile.uasgCodigo ? ` · UASG ${activeItem.profile.uasgCodigo}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Classificação comercial do órgão"
                      value={activeItem.profile.relevancia}
                      onChange={(e) =>
                        persistActiveProfilePatch(activeItem, {
                          relevancia: e.target.value as PublicOrgRelevance,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
                    >
                      {RELEVANCES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => openEditOrgModal(activeItem.profile)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Editar Cadastro
                    </button>
                    {isSavedExplicitly(activeItem.profile.id) && activeRole === "admin" && (
                      <button
                        type="button"
                        onClick={() => onDeleteOrg(activeItem.profile.id)}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-slate-500 hover:text-rose-700 cursor-pointer"
                        title="Remover cadastro manual do CRM"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                    <span className="text-[10px] font-bold uppercase text-slate-500">Volume Negociado</span>
                    <p className="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                      {formatCurrency(activeItem.volumeNegociado)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                    <span className="text-[10px] font-bold uppercase text-slate-500">Conquistas</span>
                    <p className="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                      {activeItem.licitacoesVencidasCount} vitórias · {activeItem.contracts.length} atas
                    </p>
                  </div>
                  {canSeeFinance ? (
                    <>
                      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                        <span className="text-[10px] font-bold uppercase text-slate-500">Faturado</span>
                        <p className="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                          {formatCurrency(activeItem.totalFaturado)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                        <span className="text-[10px] font-bold uppercase text-slate-500">Recebido</span>
                        <p className="text-sm font-extrabold text-emerald-700 tabular-nums mt-0.5">
                          {formatCurrency(activeItem.totalRecebido)}
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="col-span-2 rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 text-[11px] text-slate-500 flex items-center">
                      Faturamento e recebimentos visíveis apenas para Financeiro/Admin.
                    </div>
                  )}
                </div>

                {/* INTEGRATIONS SHORTCUTS */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigateTab("radar")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-blue-50 hover:text-[#0062D6] cursor-pointer whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" /> Radar PNCP
                  </button>
                  {activeItem.tenders[0] && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab("analisador-oferta", activeItem.tenders[0].id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-blue-50 hover:text-[#0062D6] cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3 h-3" /> Decisão / Oferta
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigateTab("atas")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-blue-50 hover:text-[#0062D6] cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3 h-3" /> Contratos & Atas
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab("recursos-impugnacoes")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                      activeOrgPenalties.emPrazo > 0
                        ? "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                        : "border-slate-200 text-slate-700 hover:bg-blue-50 hover:text-[#0062D6]"
                    }`}
                  >
                    <ShieldAlert className="w-3 h-3" /> Penalidades / Defesas
                    {activeOrgPenalties.total > 0 ? ` (${activeOrgPenalties.total})` : ""}
                  </button>
                  {canSeeFinance && (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigateTab("faturamento-nfe")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-blue-50 hover:text-[#0062D6] cursor-pointer whitespace-nowrap"
                      >
                        Faturamento NF-e
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigateTab("painel-financeiro")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-blue-50 hover:text-[#0062D6] cursor-pointer whitespace-nowrap"
                      >
                        Financeiro
                      </button>
                    </>
                  )}
                  {apiFetch && (
                    <button
                      type="button"
                      disabled={orgIntelLoading}
                      onClick={async () => {
                        setOrgIntelLoading(true);
                        try {
                          const qs = new URLSearchParams();
                          if (activeItem.profile.cnpj) qs.set("cnpjOrgao", activeItem.profile.cnpj);
                          if (activeItem.profile.uasgCodigo) qs.set("uasg", activeItem.profile.uasgCodigo);
                          if (activeItem.profile.razaoSocial) qs.set("orgao", activeItem.profile.razaoSocial);
                          if (activeItem.profile.uf) qs.set("uf", activeItem.profile.uf);
                          const resp = await apiFetch(`/api/pncp/organ-intelligence?${qs.toString()}`);
                          try {
                            const data = await safeParseApiResponse<{
                              sampleSize: number;
                              smallSampleWarning: boolean;
                              avgDiscountPerc: number;
                              topWinners: Array<{
                                nome: string;
                                wins: number;
                                avgDiscountPerc: number;
                                totalHomologado: number;
                              }>;
                            }>(resp, { defaultError: "Falha ao consultar PNCP." });
                            setOrgIntelResult({
                              dedupKey: activeItem.profile.dedupKey,
                              ...data,
                            });
                          } catch (err) {
                            setOrgIntelResult({
                              dedupKey: activeItem.profile.dedupKey,
                              sampleSize: 0,
                              smallSampleWarning: true,
                              avgDiscountPerc: 0,
                              topWinners: [],
                              error:
                                err instanceof Error
                                  ? err.message
                                  : "Erro temporário no PNCP.",
                            });
                          }
                        } finally {
                          setOrgIntelLoading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] disabled:opacity-60 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                    >
                      {orgIntelLoading ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <BarChart3 className="w-3 h-3 text-[#00D4AA]" />
                      )}
                      Inteligência PNCP
                    </button>
                  )}
                </div>

                {orgIntelResult && orgIntelResult.dedupKey === activeItem.profile.dedupKey && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                    {orgIntelResult.error ? (
                      <p className="text-amber-800 font-semibold">{orgIntelResult.error}</p>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            Referência PNCP ({orgIntelResult.sampleSize} processo(s)) · Desconto médio{" "}
                            {orgIntelResult.avgDiscountPerc > 0
                              ? `${orgIntelResult.avgDiscountPerc.toFixed(1)}%`
                              : "N/D"}
                          </span>
                          {orgIntelResult.smallSampleWarning && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                              Amostra pequena (&lt; 5)
                            </span>
                          )}
                        </div>
                        {orgIntelResult.topWinners.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            {orgIntelResult.topWinners.slice(0, 3).map((w, i) => (
                              <span
                                key={i}
                                className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700"
                              >
                                {w.nome} ({w.wins}x)
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* SUB-TABS */}
              <div className="px-5 border-b border-slate-200 flex gap-4 overflow-x-auto text-xs font-bold">
                {(
                  [
                    ["resumo", "Dados Gerais"],
                    ["contatos", `Contatos (${activeItem.profile.contatos.length})`],
                    ["interacoes", `Interações (${activeItem.profile.interacoes.length})`],
                    ["oportunidades", `Oportunidades (${activeItem.profile.oportunidadesFuturas.length})`],
                    ["historico", `Negócios (${activeItem.tenders.length + activeItem.contracts.length})`],
                    ["timeline", `Linha do Tempo (${activeItem.timeline.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDetailTab(key)}
                    className={`py-3 border-b-2 transition whitespace-nowrap cursor-pointer ${
                      detailTab === key
                        ? "border-[#0077FF] text-[#0062D6]"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="p-5 text-xs space-y-4">
                {detailTab === "resumo" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                        <span className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> Localização
                        </span>
                        <p className="text-slate-800 font-medium">
                          {activeItem.profile.endereco || "Endereço não informado"}
                        </p>
                        <p className="text-slate-600">
                          {activeItem.profile.municipio || "Município N/I"}
                          {activeItem.profile.uf ? `/${activeItem.profile.uf}` : ""}
                          {activeItem.profile.cep ? ` · CEP ${activeItem.profile.cep}` : ""}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                        <span className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                          <Phone className="w-3 h-3" /> Canais Institucionais
                        </span>
                        <p className="text-slate-800 flex items-center gap-1.5">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {activeItem.profile.telefoneInstitucional || "Não informado"}
                        </p>
                        <p className="text-slate-800 flex items-center gap-1.5">
                          <Mail className="w-3 h-3 text-slate-400" />
                          {activeItem.profile.emailInstitucional || "Não informado"}
                        </p>
                      </div>
                    </div>
                    {activeItem.profile.fonteExterna && (
                      <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/50 text-slate-700">
                        <strong className="text-slate-900">Origem externa auditada:</strong>{" "}
                        {activeItem.profile.fonteExterna}
                        {activeItem.profile.consultadoExternaEm
                          ? ` (em ${formatDate(activeItem.profile.consultadoExternaEm)})`
                          : ""}
                      </div>
                    )}
                    {activeItem.profile.observacoes && (
                      <div className="p-3 rounded-lg border border-slate-200 bg-white">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                          Observações Comerciais
                        </span>
                        <p className="text-slate-700 whitespace-pre-line">
                          {activeItem.profile.observacoes}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {detailTab === "contatos" && (
                  <div className="space-y-4">
                    <form onSubmit={handleAddContact} className="p-3 rounded-lg border border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        required
                        value={contactForm.nome}
                        onChange={(e) => setContactForm((p) => ({ ...p, nome: e.target.value }))}
                        placeholder="Nome do pregoeiro / gestor / fiscal..."
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <input
                        type="text"
                        value={contactForm.cargoSetor}
                        onChange={(e) => setContactForm((p) => ({ ...p, cargoSetor: e.target.value }))}
                        placeholder="Cargo / Setor (ex: Pregoeiro, Compras)"
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <input
                        type="email"
                        value={contactForm.email}
                        onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))}
                        placeholder="E-mail institucional"
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={contactForm.telefone}
                          onChange={(e) => setContactForm((p) => ({ ...p, telefone: e.target.value }))}
                          placeholder="Telefone / Ramal"
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#041128] text-white font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" /> Adicionar
                        </button>
                      </div>
                    </form>
                    {activeItem.profile.contatos.length === 0 ? (
                      <p className="text-slate-500 text-center py-4">Nenhum responsável cadastrado para este órgão.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                        {activeItem.profile.contatos.map((c) => (
                          <div key={c.id} className="p-3 flex items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-900">{c.nome}</p>
                              <p className="text-slate-500">
                                {c.cargoSetor} {c.email ? `· ${c.email}` : ""} {c.telefone ? `· ${c.telefone}` : ""}
                              </p>
                            </div>
                            <span className="text-[10px] text-slate-400">{c.origemRegistro}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {detailTab === "interacoes" && (
                  <div className="space-y-4">
                    <form onSubmit={handleAddInteraction} className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={interactionForm.tipo}
                          onChange={(e) =>
                            setInteractionForm((p) => ({
                              ...p,
                              tipo: e.target.value as PublicOrgInteraction["tipo"],
                            }))
                          }
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                        >
                          <option value="Contato">Contato</option>
                          <option value="Reunião">Reunião</option>
                          <option value="Comunicação">Comunicação</option>
                          <option value="Ocorrência">Ocorrência</option>
                        </select>
                        <input
                          type="text"
                          required
                          value={interactionForm.titulo}
                          onChange={(e) => setInteractionForm((p) => ({ ...p, titulo: e.target.value }))}
                          placeholder="Assunto do contato ou reunião..."
                          className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={interactionForm.descricao}
                          onChange={(e) => setInteractionForm((p) => ({ ...p, descricao: e.target.value }))}
                          placeholder="Resumo do que foi tratado / encaminhamentos..."
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#0077FF] text-white font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5" /> Registrar
                        </button>
                      </div>
                    </form>

                    {activeItem.profile.interacoes.length === 0 ? (
                      <p className="text-slate-500 text-center py-4">Nenhuma interação registrada ainda.</p>
                    ) : (
                      <div className="space-y-2">
                        {activeItem.profile.interacoes.map((it) => (
                          <div key={it.id} className="p-3 rounded-lg border border-slate-200">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                [{it.tipo}] {it.titulo}
                              </span>
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                {formatDate(it.dataHora)}
                              </span>
                            </div>
                            <p className="text-slate-600 mt-1">{it.descricao}</p>
                            <p className="text-[11px] text-slate-400 mt-1">
                              Responsável: {it.responsavel} {it.canal ? `· Canal: ${it.canal}` : ""}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {detailTab === "oportunidades" && (
                  <div className="space-y-4">
                    <form onSubmit={handleAddOpportunity} className="p-3 rounded-lg border border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        required
                        value={oppForm.titulo}
                        onChange={(e) => setOppForm((p) => ({ ...p, titulo: e.target.value }))}
                        placeholder="Objeto / Oportunidade futura prevista..."
                        className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <input
                        type="text"
                        value={oppForm.categoria}
                        onChange={(e) => setOppForm((p) => ({ ...p, categoria: e.target.value }))}
                        placeholder="Categoria / Linha de fornecimento"
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={oppForm.valorEstimado}
                        onChange={(e) => setOppForm((p) => ({ ...p, valorEstimado: e.target.value }))}
                        placeholder="Valor estimado (R$)"
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                      />
                      <input
                        type="date"
                        value={oppForm.previsaoData}
                        onChange={(e) => setOppForm((p) => ({ ...p, previsaoData: e.target.value }))}
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <div className="flex gap-2">
                        <select
                          value={oppForm.interesse}
                          onChange={(e) =>
                            setOppForm((p) => ({
                              ...p,
                              interesse: e.target.value as PublicOrgFutureOpportunity["interesse"],
                            }))
                          }
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                        >
                          <option value="Alto">Interesse Alto</option>
                          <option value="Médio">Interesse Médio</option>
                          <option value="Baixo">Interesse Baixo</option>
                        </select>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#041128] text-white font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Target className="w-3.5 h-3.5" /> Salvar
                        </button>
                      </div>
                    </form>

                    {activeItem.profile.oportunidadesFuturas.length === 0 ? (
                      <p className="text-slate-500 text-center py-4">Nenhuma oportunidade futura cadastrada.</p>
                    ) : (
                      <div className="space-y-2">
                        {activeItem.profile.oportunidadesFuturas.map((op) => (
                          <div key={op.id} className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-900">{op.titulo}</p>
                              <p className="text-slate-500">
                                Interesse: {op.interesse}
                                {op.categoria ? ` · ${op.categoria}` : ""}
                                {op.previsaoData ? ` · Previsão ${formatDate(op.previsaoData)}` : ""}
                              </p>
                            </div>
                            {op.valorEstimado ? (
                              <span className="font-extrabold text-slate-900 tabular-nums shrink-0">
                                {formatCurrency(op.valorEstimado)}
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {detailTab === "historico" && (
                  <div className="space-y-4">
                    <div>
                      <h4 className="font-bold text-slate-800 mb-2">Licitações Disputadas ({activeItem.tenders.length})</h4>
                      {activeItem.tenders.length === 0 ? (
                        <p className="text-slate-500">Nenhuma licitação vinculada.</p>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                          {activeItem.tenders.map((t) => (
                            <div key={t.id} className="p-3 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 truncate">{t.numeroPregao} · {t.resultado || t.status}</p>
                                <p className="text-slate-500 truncate">{t.objeto}</p>
                              </div>
                              <span className="font-bold tabular-nums text-slate-800 shrink-0">
                                {formatCurrency(t.valorFinalVencedor || t.valorEstimado)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h4 className="font-bold text-slate-800 mb-2">Contratos, Atas e Empenhos ({activeItem.contracts.length})</h4>
                      {activeItem.contracts.length === 0 ? (
                        <p className="text-slate-500">Nenhuma ata ou contrato vinculado.</p>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                          {activeItem.contracts.map((a) => (
                            <div key={a.id} className="p-3 flex items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-slate-900">Ata {a.numeroAta} ({a.status})</p>
                                <p className="text-slate-500">
                                  {a.empenhosParciais.length} empenho(s) · Vigência até {formatDate(a.dataVigenciaFim)}
                                </p>
                              </div>
                              <span className="text-slate-600 tabular-nums shrink-0">{a.itens.length} item(ns)</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {canSeeFinance && activeItem.issuedNfes.length > 0 && (
                      <div>
                        <h4 className="font-bold text-slate-800 mb-2">Notas Fiscais Emitidas ({activeItem.issuedNfes.length})</h4>
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                          {activeItem.issuedNfes.map((n) => (
                            <div key={n.id} className="p-3 flex items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-slate-900">NF-e {n.numero} · {n.status}</p>
                                <p className="text-slate-500">Emissão {formatDate(n.dataEmissao)}</p>
                              </div>
                              <span className="font-bold text-slate-900 tabular-nums">{formatCurrency(n.valorTotal)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {detailTab === "timeline" && (
                  <div className="space-y-2.5">
                    {activeItem.timeline.length === 0 ? (
                      <p className="text-slate-500 text-center py-6">Sem eventos históricos para este órgão.</p>
                    ) : (
                      activeItem.timeline.map((ev) => (
                        <div key={ev.id} className="p-3 rounded-lg border border-slate-200 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900">
                              <History className="w-3.5 h-3.5 inline mr-1.5 text-[#0077FF]" />
                              {ev.titulo}
                            </p>
                            {ev.detalhe && <p className="text-slate-600 mt-0.5">{ev.detalhe}</p>}
                          </div>
                          <div className="text-right shrink-0 text-[11px] text-slate-500">
                            <span className="block font-semibold text-slate-700">{ev.origem}</span>
                            <span className="tabular-nums flex items-center gap-1 justify-end">
                              <Calendar className="w-3 h-3" /> {formatDate(ev.dataHora)}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL CADASTRO / EDIÇÃO */}
      {showOrgModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitOrg}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-[#0077FF]" />
                Cadastro de Órgão Público
              </h3>
              <button
                type="button"
                onClick={() => setShowOrgModal(false)}
                className="text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">CNPJ do Órgão</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={orgForm.cnpj || ""}
                    onChange={(e) => setOrgForm((p) => ({ ...p, cnpj: e.target.value }))}
                    placeholder="00.000.000/0001-00"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={lookingUpCnpj}
                    onClick={() => void handleCnpjConsult()}
                    className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {lookingUpCnpj ? "Consultando..." : "Consultar Receita"}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Esfera Administrativa</label>
                <select
                  value={orgForm.esfera || "Municipal"}
                  onChange={(e) =>
                    setOrgForm((p) => ({ ...p, esfera: e.target.value as PublicOrgEsfera }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  {ESFERAS.map((esf) => (
                    <option key={esf} value={esf}>
                      {esf}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Razão Social *</label>
                <input
                  type="text"
                  required
                  value={orgForm.razaoSocial || ""}
                  onChange={(e) => setOrgForm((p) => ({ ...p, razaoSocial: e.target.value }))}
                  placeholder="Ex: Prefeitura Municipal de Salvador"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Município</label>
                <input
                  type="text"
                  value={orgForm.municipio || ""}
                  onChange={(e) => setOrgForm((p) => ({ ...p, municipio: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">UF</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={orgForm.uf || ""}
                    onChange={(e) => setOrgForm((p) => ({ ...p, uf: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 uppercase"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Cód. UASG</label>
                  <input
                    type="text"
                    value={orgForm.uasgCodigo || ""}
                    onChange={(e) => setOrgForm((p) => ({ ...p, uasgCodigo: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Endereço Completo</label>
                <input
                  type="text"
                  value={orgForm.endereco || ""}
                  onChange={(e) => setOrgForm((p) => ({ ...p, endereco: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Telefone Institucional</label>
                <input
                  type="text"
                  value={orgForm.telefoneInstitucional || ""}
                  onChange={(e) =>
                    setOrgForm((p) => ({ ...p, telefoneInstitucional: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">E-mail Institucional</label>
                <input
                  type="email"
                  value={orgForm.emailInstitucional || ""}
                  onChange={(e) => setOrgForm((p) => ({ ...p, emailInstitucional: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Relevância Comercial</label>
                <select
                  value={orgForm.relevancia || "Prospecção"}
                  onChange={(e) =>
                    setOrgForm((p) => ({
                      ...p,
                      relevancia: e.target.value as PublicOrgRelevance,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  {RELEVANCES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Observações</label>
                <input
                  type="text"
                  value={orgForm.observacoes || ""}
                  onChange={(e) => setOrgForm((p) => ({ ...p, observacoes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowOrgModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
              >
                Salvar Órgão
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
