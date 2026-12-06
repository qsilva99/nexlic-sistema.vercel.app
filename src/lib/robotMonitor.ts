import type {
  ActiveRole,
  ArpContract,
  CoreEvent,
  CoreNotification,
  EventSeverityDb,
  NotificationChannelPrefs,
  RadarOpportunity,
  RobotChangeDiff,
  RobotMonitoredStage,
  RobotMonitoredTender,
  RobotSnapshot,
  Tender,
} from "../types";

export const ROBOT_READ_ONLY_GUARD = true as const;

export const ROBOT_FORBIDDEN_ACTIONS = [
  "envio_proposta",
  "envio_lance",
  "aceite_convocacao",
  "assinatura_contrato",
  "envio_recurso",
  "pagamento",
] as const;

export const DEFAULT_NOTIFICATION_PREFS: NotificationChannelPrefs = {
  receberCritico: true,
  receberImportante: true,
  receberInformativo: true,
  canais: {
    inApp: true,
    emailOficial: false,
    whatsappOficial: false,
    emailProvedor: "Resend",
    whatsappProvedor: "WhatsApp Business Cloud API (Meta)",
    emailDestino: "",
    whatsappDestino: "",
  },
  categoriasSilenciadas: [],
  licitacoesSilenciadas: [],
};

export interface RobotDetectionClassification {
  tipoEvento:
    | "novo_edital"
    | "retificacao"
    | "alteracao_edital_data"
    | "suspensao"
    | "revogacao"
    | "anulacao"
    | "reabertura"
    | "nova_sessao"
    | "resultado"
    | "homologacao"
    | "adjudicacao"
    | "convocacao"
    | "ata"
    | "contrato"
    | "alteracao_contratual"
    | "atualizacao_geral";
  gravidade: EventSeverityDb;
  categoria: string;
  titulo: string;
  resumo: string;
}

export function normalizeSnapshotForHash(
  snapshot: Omit<RobotSnapshot, "verificadoEm"> | RobotSnapshot
): string {
  const clean = {
    situacaoNome: String(snapshot.situacaoNome || "").trim(),
    situacaoEdital: String(snapshot.situacaoEdital || "").trim(),
    dataSessao: String(snapshot.dataSessao || "").trim(),
    dataAberturaProposta: String(snapshot.dataAberturaProposta || "").trim(),
    dataEncerramentoProposta: String(snapshot.dataEncerramentoProposta || "").trim(),
    valorEstimado: Number(snapshot.valorEstimado || 0),
    arquivosAssinatura: String(snapshot.arquivosAssinatura || "").trim(),
    arquivosCount: Number(snapshot.arquivosCount || 0),
    resultadoHomologado: String(snapshot.resultadoHomologado || "").trim(),
    ataOuContratoRef: String(snapshot.ataOuContratoRef || "").trim(),
    objetoResumo: String(snapshot.objetoResumo || "").trim(),
    observacaoManual: String(snapshot.observacaoManual || "").trim(),
  };
  return JSON.stringify(clean);
}

/**
 * Deterministic SHA-like FNV-1a/64-bit hex fingerprint over normalized snapshot fields.
 * Explicitly ignores `verificadoEm` so identical states never produce false events.
 */
export function computeRobotSnapshotHash(
  snapshot: Omit<RobotSnapshot, "verificadoEm"> | RobotSnapshot
): string {
  const input = normalizeSnapshotForHash(snapshot);
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `snap_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

export function resolveMonitoredStage(
  tender: Tender,
  arpContracts: ArpContract[],
  isFavorite: boolean
): RobotMonitoredStage | null {
  const hasLinkedArp = arpContracts.some(
    (c) =>
      c.licitacaoId === tender.id ||
      (tender.numeroPregao &&
        c.numeroPregao &&
        c.numeroPregao.trim().toLowerCase() === tender.numeroPregao.trim().toLowerCase())
  );
  if (hasLinkedArp || /homolog/i.test(tender.resultado || "")) {
    return hasLinkedArp ? "Contrato / Ata Vinculada" : "Homologada";
  }
  if (/ganho|venc/i.test(tender.resultado || "")) {
    return "Aguardando Resultado";
  }
  if (Array.isArray(tender.historicoLances) && tender.historicoLances.length > 0) {
    return "Em Disputa";
  }
  if (
    tender.dossieDisputa?.some((d) => d.status === "Enviado no Portal") ||
    /proposta enviada/i.test(tender.empenho?.statusExecucao || "")
  ) {
    return "Proposta Enviada";
  }
  if (tender.status === "Aprovado para Disputa") {
    return "Aprovada para Participar";
  }
  if (tender.status === "Em Cotação" || tender.status === "Aguardando Aprovação Financeira" || tender.status === "Ajuste Solicitado") {
    return "Em Análise";
  }
  if (isFavorite) {
    return "Favorita";
  }
  return null;
}

export function extractPncpControlFromUrlOrText(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const direct = trimmed.match(/\b(\d{14}-\d-\d{1,8}\/\d{4})\b/);
  if (direct?.[1]) return direct[1];
  const urlMatch = trimmed.match(/\/editais\/(\d{14})\/(\d{4})\/(\d+)/i);
  if (urlMatch) {
    return `${urlMatch[1]}-1-${urlMatch[3].padStart(6, "0")}/${urlMatch[2]}`;
  }
  return undefined;
}

export function buildMonitorListFromWorkspace(
  tenders: Tender[],
  favoriteOpportunities: RadarOpportunity[],
  arpContracts: ArpContract[],
  existingMonitors: RobotMonitoredTender[]
): RobotMonitoredTender[] {
  const byLicitacaoId = new Map<string, RobotMonitoredTender>();
  const byPncp = new Map<string, RobotMonitoredTender>();
  for (const m of existingMonitors) {
    if (m.licitacaoId) byLicitacaoId.set(m.licitacaoId, m);
    if (m.numeroControlePncp) byPncp.set(m.numeroControlePncp, m);
  }

  const nextList: RobotMonitoredTender[] = [];
  const seenKeys = new Set<string>();

  for (const tender of tenders) {
    const pncp = extractPncpControlFromUrlOrText(tender.linkDisputa);
    const existing =
      byLicitacaoId.get(tender.id) || (pncp ? byPncp.get(pncp) : undefined);
    const stage = resolveMonitoredStage(
      tender,
      arpContracts,
      favoriteOpportunities.some(
        (f) =>
          (pncp && f.numeroControlePNCP === pncp) ||
          (tender.numeroPregao &&
            tender.numeroPregao.includes(String(f.sequencialCompra || "")))
      )
    );
    if (!stage) continue;

    const initialSnapshot: RobotSnapshot = existing?.snapshotAtual || {
      situacaoNome: tender.resultado || tender.status || "Em acompanhamento",
      situacaoEdital: tender.status,
      dataSessao: tender.dataSessao || "",
      valorEstimado: Number(tender.valorEstimado || 0),
      arquivosAssinatura: "",
      arquivosCount: (tender.attachments || []).length,
      resultadoHomologado: tender.resultado || "",
      ataOuContratoRef:
        arpContracts.find((c) => c.licitacaoId === tender.id)?.numeroAta || "",
      objetoResumo: (tender.objeto || "").slice(0, 220),
      verificadoEm: new Date().toISOString(),
    };

    const monitor: RobotMonitoredTender = {
      id: existing?.id || `rob-ten-${tender.id}`,
      licitacaoId: tender.id,
      numeroControlePncp: pncp || existing?.numeroControlePncp,
      numeroPregao: tender.numeroPregao || existing?.numeroPregao || "Edital",
      orgao: tender.orgao || existing?.orgao || "Órgão Licitante",
      portal: tender.portal || existing?.portal || "PNCP",
      estagioMonitorado: stage,
      modoColeta: pncp || existing?.numeroControlePncp ? "api_pncp" : "manual_link_doc",
      urlManual: existing?.urlManual || tender.linkDisputa || "",
      ultimoHash: existing?.ultimoHash || computeRobotSnapshotHash(initialSnapshot),
      snapshotAtual: initialSnapshot,
      ativo: existing ? existing.ativo : true,
      ultimaExecucao: existing?.ultimaExecucao,
      proximaExecucao: existing?.proximaExecucao,
      ultimoErro: existing?.ultimoErro,
    };

    seenKeys.add(monitor.id);
    if (monitor.numeroControlePncp) seenKeys.add(monitor.numeroControlePncp);
    nextList.push(monitor);
  }

  // Also include favorited Radar opportunities not yet imported into workspace
  for (const fav of favoriteOpportunities) {
    const pncp = fav.numeroControlePNCP;
    if (pncp && seenKeys.has(pncp)) continue;
    const existing = pncp ? byPncp.get(pncp) : undefined;
    const snap: RobotSnapshot = existing?.snapshotAtual || {
      situacaoNome: fav.situacaoCompra || "Divulgada no PNCP",
      situacaoEdital: fav.modalidade || "Edital",
      dataSessao: fav.dataEncerramento || fav.dataAberturaProposta || "",
      dataAberturaProposta: fav.dataAberturaProposta || "",
      dataEncerramentoProposta: fav.dataEncerramento || "",
      valorEstimado: Number(fav.valorEstimado || 0),
      arquivosCount: 0,
      objetoResumo: (fav.objeto || "").slice(0, 220),
      verificadoEm: new Date().toISOString(),
    };

    const monitor: RobotMonitoredTender = {
      id: existing?.id || `rob-fav-${fav.id}`,
      numeroControlePncp: pncp,
      numeroPregao: `PNCP ${fav.sequencialCompra}/${fav.anoCompra}`,
      orgao: fav.orgao,
      portal: fav.portal || "PNCP",
      estagioMonitorado: "Favorita",
      modoColeta: pncp ? "api_pncp" : "manual_link_doc",
      urlManual: fav.linkPncp || fav.linkSistemaOrigem,
      ultimoHash: existing?.ultimoHash || computeRobotSnapshotHash(snap),
      snapshotAtual: snap,
      ativo: existing ? existing.ativo : true,
      ultimaExecucao: existing?.ultimaExecucao,
      proximaExecucao: existing?.proximaExecucao,
      ultimoErro: existing?.ultimoErro,
    };
    seenKeys.add(monitor.id);
    if (pncp) seenKeys.add(pncp);
    nextList.push(monitor);
  }

  // Keep any manually added monitors not matched above
  for (const m of existingMonitors) {
    if (!seenKeys.has(m.id) && (!m.numeroControlePncp || !seenKeys.has(m.numeroControlePncp))) {
      nextList.push(m);
    }
  }

  return nextList;
}

export function classifyRobotDiffs(
  diffs: RobotChangeDiff[],
  nextSnapshot: RobotSnapshot
): RobotDetectionClassification {
  const joined = [
    nextSnapshot.situacaoNome,
    nextSnapshot.situacaoEdital,
    nextSnapshot.resultadoHomologado,
    nextSnapshot.ataOuContratoRef,
    nextSnapshot.observacaoManual,
    ...diffs.map((d) => `${d.campo} ${d.antes} ${d.depois} ${d.trechoAlterado || ""}`),
  ]
    .join(" ")
    .toLowerCase();

  if (/\bsuspens|suspenso|suspensa\b/.test(joined)) {
    return {
      tipoEvento: "suspensao",
      gravidade: "CRITICO",
      categoria: "Suspensão / Paralisação",
      titulo: "Licitação SUSPENSA detectada pelo Robô",
      resumo: "Foi identificada alteração de situação indicando suspensão do certame.",
    };
  }
  if (/\brevogad|revogação|revogacao\b/.test(joined)) {
    return {
      tipoEvento: "revogacao",
      gravidade: "CRITICO",
      categoria: "Revogação",
      titulo: "Licitação REVOGADA detectada pelo Robô",
      resumo: "O órgão publicou revogação do processo licitatório.",
    };
  }
  if (/\banulad|anulação|anulacao|cancelad\b/.test(joined)) {
    return {
      tipoEvento: "anulacao",
      gravidade: "CRITICO",
      categoria: "Anulação / Cancelamento",
      titulo: "Anulação ou Cancelamento detectado pelo Robô",
      resumo: "Processo marcado como anulado ou cancelado na fonte oficial.",
    };
  }
  if (/\bconvoca[cç][aã]o|convocad|prazo de proposta|readequada\b/.test(joined)) {
    return {
      tipoEvento: "convocacao",
      gravidade: "CRITICO",
      categoria: "Convocação Oficial",
      titulo: "CONVOCAÇÃO detectada pelo Robô",
      resumo: "Há registro de convocação ou exigência de manifestação/envio no portal.",
    };
  }
  if (/\breabert|reabertura\b/.test(joined)) {
    return {
      tipoEvento: "reabertura",
      gravidade: "CRITICO",
      categoria: "Reabertura de Certame",
      titulo: "Reabertura de licitação detectada",
      resumo: "O certame foi reaberto; revise novas datas e condições antes de agir.",
    };
  }
  if (/\bnova sess[aã]o\b/.test(joined) || diffs.some((d) => d.campo === "dataSessao")) {
    return {
      tipoEvento: "nova_sessao",
      gravidade: "CRITICO",
      categoria: "Alteração de Sessão / Data",
      titulo: "Alteração na Data da Sessão / Nova Sessão",
      resumo: "Houve mudança na data de sessão ou abertura/encerramento de propostas.",
    };
  }
  if (/\bretifica[cç][aã]o|errata\b/.test(joined) || diffs.some((d) => d.campo === "arquivosAssinatura" || d.campo === "arquivosCount")) {
    return {
      tipoEvento: "retificacao",
      gravidade: "CRITICO",
      categoria: "Edital / Retificação",
      titulo: "Novo documento, retificação ou alteração de edital",
      resumo: "Foram detectados novos anexos ou retificação no edital/termo de referência.",
    };
  }
  if (/\bhomolog\b/.test(joined)) {
    return {
      tipoEvento: "homologacao",
      gravidade: "IMPORTANTE",
      categoria: "Homologação",
      titulo: "Homologação publicada",
      resumo: "Certame com atualização de homologação na fonte monitorada.",
    };
  }
  if (/\badjudic\b/.test(joined)) {
    return {
      tipoEvento: "adjudicacao",
      gravidade: "IMPORTANTE",
      categoria: "Adjudicação",
      titulo: "Adjudicação detectada",
      resumo: "Objeto adjudicado registrado no acompanhamento.",
    };
  }
  if (diffs.some((d) => d.campo === "ataOuContratoRef") || /\bata\b|\bcontrato\b|\baditivo\b/.test(joined)) {
    const isAditivo = /\baditivo|altera[cç][aã]o contratual\b/.test(joined);
    return {
      tipoEvento: isAditivo ? "alteracao_contratual" : /\bata\b/.test(joined) ? "ata" : "contrato",
      gravidade: isAditivo ? "CRITICO" : "IMPORTANTE",
      categoria: "Contrato / Ata",
      titulo: isAditivo ? "Alteração Contratual / Aditivo detectado" : "Ata ou Contrato publicado/vinculado",
      resumo: "Atualização nos instrumentos contratuais ou Ata de Registro de Preços.",
    };
  }
  if (diffs.some((d) => d.campo === "resultadoHomologado")) {
    return {
      tipoEvento: "resultado",
      gravidade: "IMPORTANTE",
      categoria: "Resultado de Disputa",
      titulo: "Atualização de Resultado do Certame",
      resumo: "Situação de resultado atualizada no monitoramento.",
    };
  }
  if (diffs.some((d) => d.campo === "dataAberturaProposta" || d.campo === "dataEncerramentoProposta" || d.campo === "valorEstimado")) {
    return {
      tipoEvento: "alteracao_edital_data",
      gravidade: "IMPORTANTE",
      categoria: "Alteração de Prazo / Valor",
      titulo: "Alteração de datas ou valor estimado no edital",
      resumo: "Parâmetros de prazo ou valor de referência sofreram modificação.",
    };
  }

  return {
    tipoEvento: "atualizacao_geral",
    gravidade: "INFORMATIVO",
    categoria: "Acompanhamento",
    titulo: "Atualização informativa registrada pelo Robô",
    resumo: "Alteração detectada no resumo ou observação do processo.",
  };
}

export function shouldDispatchNotificationForUser(
  prefs: NotificationChannelPrefs,
  gravidade: EventSeverityDb,
  categoria: string,
  licitacaoId?: string
): boolean {
  if (licitacaoId && prefs.licitacoesSilenciadas.includes(licitacaoId)) return false;
  if (prefs.categoriasSilenciadas.includes(categoria)) return false;
  if (gravidade === "CRITICO") return prefs.receberCritico;
  if (gravidade === "IMPORTANTE") return prefs.receberImportante;
  return prefs.receberInformativo;
}

export function prepareOfficialDispatchPayloads(
  notification: CoreNotification,
  prefs: NotificationChannelPrefs
): {
  emailPayload?: {
    provider: string;
    to: string;
    subject: string;
    text: string;
  };
  whatsappPayload?: {
    provider: string;
    to: string;
    templateName: string;
    variables: string[];
  };
} {
  const emailTo = prefs.canais.emailDestino?.trim() || "";
  const waTo = prefs.canais.whatsappDestino?.trim() || "";
  const emailPayload =
    prefs.canais.emailOficial && emailTo
      ? {
          provider: prefs.canais.emailProvedor || "Resend",
          to: emailTo,
          subject: `[NEXLIC ${notification.gravidade}] ${notification.titulo}`,
          text: `${notification.mensagem}${
            notification.numeroPregao ? `\nProcesso: ${notification.numeroPregao}` : ""
          }`,
        }
      : undefined;

  // Uses strictly authorized official WhatsApp Business Cloud API templates (never personal account scraping)
  const whatsappPayload =
    prefs.canais.whatsappOficial && waTo
      ? {
          provider: prefs.canais.whatsappProvedor || "WhatsApp Business Cloud API (Meta)",
          to: waTo,
          templateName: "nexlic_alerta_licitacao",
          variables: [
            notification.gravidade,
            notification.numeroPregao || "Processo NEXLIC",
            notification.titulo,
          ],
        }
      : undefined;

  return { emailPayload, whatsappPayload };
}

export interface CompareSnapshotsOutput {
  changed: boolean;
  nextHash: string;
  diffs: RobotChangeDiff[];
  classification?: RobotDetectionClassification;
  event?: CoreEvent;
  notification?: CoreNotification;
}

export function compareRobotSnapshots(params: {
  monitor: RobotMonitoredTender;
  prevSnapshot?: RobotSnapshot;
  prevHash?: string;
  nextSnapshot: RobotSnapshot;
  prefs: NotificationChannelPrefs;
  targetUserId?: string;
  targetUserName?: string;
  targetRole?: ActiveRole;
}): CompareSnapshotsOutput {
  const { monitor, prevSnapshot, prevHash, nextSnapshot, prefs, targetUserId, targetUserName } = params;
  const nextHash = computeRobotSnapshotHash(nextSnapshot);
  const baselineHash = prevHash || (prevSnapshot ? computeRobotSnapshotHash(prevSnapshot) : undefined);

  // Never emit false event when snapshot hash is identical
  if (baselineHash && baselineHash === nextHash) {
    return {
      changed: false,
      nextHash,
      diffs: [],
    };
  }

  const fieldsToCompare: Array<{ key: keyof Omit<RobotSnapshot, "verificadoEm">; label: string }> = [
    { key: "situacaoNome", label: "Situação Oficial" },
    { key: "situacaoEdital", label: "Status do Edital" },
    { key: "dataSessao", label: "Data da Sessão" },
    { key: "dataAberturaProposta", label: "Abertura de Propostas" },
    { key: "dataEncerramentoProposta", label: "Encerramento de Propostas" },
    { key: "valorEstimado", label: "Valor Estimado" },
    { key: "arquivosCount", label: "Qtd. de Anexos" },
    { key: "arquivosAssinatura", label: "Anexos / Documentos" },
    { key: "resultadoHomologado", label: "Resultado / Homologação" },
    { key: "ataOuContratoRef", label: "Ata / Contrato" },
    { key: "objetoResumo", label: "Objeto" },
    { key: "observacaoManual", label: "Observação Manual" },
  ];

  const diffs: RobotChangeDiff[] = [];
  if (prevSnapshot) {
    for (const f of fieldsToCompare) {
      const beforeVal = String(prevSnapshot[f.key] ?? "").trim();
      const afterVal = String(nextSnapshot[f.key] ?? "").trim();
      if (beforeVal !== afterVal) {
        diffs.push({
          campo: String(f.key),
          antes: beforeVal || "(vazio)",
          depois: afterVal || "(vazio)",
          trechoAlterado: `${f.label}: "${beforeVal || "(vazio)"}" → "${afterVal || "(vazio)"}"`,
        });
      }
    }
  } else {
    diffs.push({
      campo: "situacaoNome",
      antes: "(baseline inicial)",
      depois: nextSnapshot.situacaoNome || "Monitoramento iniciado",
      trechoAlterado: `Primeiro snapshot registrado (${nextSnapshot.situacaoNome || monitor.estagioMonitorado})`,
    });
  }

  if (diffs.length === 0) {
    return { changed: false, nextHash, diffs: [] };
  }

  const classification = classifyRobotDiffs(diffs, nextSnapshot);
  const nowIso = new Date().toISOString();
  const eventId = `evt-rob-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const detalheText = diffs.map((d) => d.trechoAlterado || `${d.campo}: ${d.antes} -> ${d.depois}`).join(" | ");

  const event: CoreEvent = {
    id: eventId,
    licitacaoId: monitor.licitacaoId,
    numeroPregao: monitor.numeroPregao,
    origem: "robo",
    tipoEvento: classification.tipoEvento,
    gravidade: classification.gravidade,
    titulo: `${classification.titulo} — ${monitor.numeroPregao}`,
    detalhe: `${monitor.orgao}: ${detalheText}`,
    hashVersao: nextHash,
    diffPayload: diffs,
    metadados: {
      monitorId: monitor.id,
      numeroControlePncp: monitor.numeroControlePncp,
      portal: monitor.portal,
      estagioMonitorado: monitor.estagioMonitorado,
      somenteLeitura: ROBOT_READ_ONLY_GUARD,
    },
    usuarioNome: "Robô NEXLIC",
    usuarioPerfil: "robo",
    visivelTecnico: true,
    criadoEm: nowIso,
  };

  const allowNotify = shouldDispatchNotificationForUser(
    prefs,
    classification.gravidade,
    classification.categoria,
    monitor.licitacaoId
  );

  let notification: CoreNotification | undefined;
  if (allowNotify) {
    const draftNotif: CoreNotification = {
      id: `notif-rob-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      usuarioId: targetUserId,
      usuarioNome: targetUserName,
      perfilDestino: "todos",
      licitacaoId: monitor.licitacaoId,
      numeroPregao: monitor.numeroPregao,
      eventoId: eventId,
      gravidade: classification.gravidade,
      categoria: classification.categoria,
      titulo: `${classification.titulo} (${monitor.numeroPregao})`,
      mensagem: `${monitor.orgao} • ${classification.resumo} Alterações: ${detalheText}`,
      responsavelNome: targetUserName || "Equipe NEXLIC",
      prazo: nextSnapshot.dataSessao ? String(nextSnapshot.dataSessao).slice(0, 10) : undefined,
      lida: false,
      resolvida: false,
      visivelTecnico: true,
      criadoEm: nowIso,
    };

    const prepared = prepareOfficialDispatchPayloads(draftNotif, prefs);
    draftNotif.canaisEnvio = {
      inApp: prefs.canais.inApp,
      emailOficial: Boolean(prepared.emailPayload),
      whatsappOficial: Boolean(prepared.whatsappPayload),
      destinoEmail: prepared.emailPayload?.to,
      destinoWhatsapp: prepared.whatsappPayload?.to,
      statusDespacho:
        prepared.emailPayload || prepared.whatsappPayload
          ? "preparado_provedor"
          : "pendente",
    };
    notification = draftNotif;
  }

  return {
    changed: true,
    nextHash,
    diffs,
    classification,
    event,
    notification,
  };
}
