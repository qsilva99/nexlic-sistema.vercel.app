import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageSquare,
  Send,
  UserCheck,
} from "lucide-react";
import { formatDate, resolvePortalUrl, sanitizeHttpUrl } from "../data/seed";
import { getSupabaseClient } from "../lib/supabaseClient";
import type {
  CompanyProfile,
  PregoeiroChatMessage,
  PregoeiroChatTemplateType,
  Tender,
} from "../types";

interface PregoeiroChatPanelProps {
  tender: Tender;
  company: CompanyProfile;
  activeEmpresaId?: string;
  currentUserId?: string;
  currentUserName?: string;
  onSavePregoeiroChat: (tenderId: string, nextChat: PregoeiroChatMessage[]) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const TEMPLATE_OPTIONS: Array<{
  id: PregoeiroChatTemplateType;
  label: string;
}> = [
  { id: "envio_anexo", label: "Envio de anexo / proposta readequada" },
  { id: "negociacao_lance", label: "Negociação de valor / lance" },
  { id: "esclarecimento_item", label: "Esclarecimento de item / marca" },
  { id: "intencao_recurso", label: "Intenção de recurso" },
  { id: "envio_amostra_doc", label: "Envio de amostra / documentação" },
];

function buildTemplateDraft(params: {
  template: PregoeiroChatTemplateType;
  tender: Tender;
  company: CompanyProfile;
  operadorNome: string;
}): string {
  const { template, tender, company, operadorNome } = params;
  const empresaStr = `${company.razaoSocial}${company.cnpj ? ` (CNPJ ${company.cnpj})` : ""}`;
  const pregaoStr = tender.numeroPregao || "Processo em andamento";
  const orgaoStr = tender.orgao || "Órgão Licitante";
  const repStr = operadorNome || company.representante || "Representante Legal";

  switch (template) {
    case "envio_anexo":
      return `Prezado(a) Sr(a). Pregoeiro(a) do(a) ${orgaoStr}, referente ao ${pregaoStr}, a licitante ${empresaStr}, por seu representante ${repStr}, informa que a proposta comercial readequada e os documentos complementares convocados foram devidamente anexados no portal ${tender.portal}. Colocamo-nos à disposição para diligências.`;
    case "negociacao_lance":
      return `Prezado(a) Sr(a). Pregoeiro(a), referente ao ${pregaoStr} (${orgaoStr}), a empresa ${empresaStr} manifesta disponibilidade de negociação de valor conforme solicitação desta Comissão/Pregoeiro, mantendo integral atendimento às especificações do Termo de Referência. Aguardamos confirmação do valor final no chat.`;
    case "esclarecimento_item":
      return `Prezado(a) Sr(a). Pregoeiro(a), referente ao ${pregaoStr}, a licitante ${empresaStr} solicita esclarecimento objetivo quanto ao descritivo técnico / marca de referência do(s) item(ns) em disputa, para assegurar total conformidade do produto ofertado ao Termo de Referência.`;
    case "intencao_recurso":
      return `Prezado(a) Sr(a). Pregoeiro(a), nos termos do art. 165 da Lei nº 14.133/2021, a empresa ${empresaStr} manifesta de forma imediata e motivada sua intenção de interpor recurso administrativo no ${pregaoStr}, apontando divergência objetiva na análise de aceitabilidade/habilitação registrada em sessão, cujas razões serão protocoladas no prazo legal de 3 dias úteis.`;
    case "envio_amostra_doc":
      return `Prezado(a) Sr(a). Pregoeiro(a), referente ao ${pregaoStr} (${orgaoStr}), a empresa ${empresaStr} confirma o encaminhamento da documentação técnica / catálogo / comprovante de amostra dentro do prazo estabelecido no edital, sob responsabilidade de ${repStr} (${company.telefone || company.email || "contato cadastrado"}).`;
  }
}

export function PregoeiroChatPanel({
  tender,
  company,
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  currentUserId = "",
  currentUserName = "Operador",
  onSavePregoeiroChat,
  onNotifyToast,
}: PregoeiroChatPanelProps) {
  const portalConnection = useMemo(() => {
    const connections = company.portalConnections || [];
    const targetPortal = (tender.portal || "").toLowerCase();
    return (
      connections.find((c) => c.ativo && targetPortal.includes(c.portal.toLowerCase())) ||
      connections.find((c) => c.ativo) ||
      null
    );
  }, [company.portalConnections, tender.portal]);

  const operadorNome =
    portalConnection?.operadorNome ||
    company.representante ||
    currentUserName ||
    "Representante Legal";

  const [template, setTemplate] = useState<PregoeiroChatTemplateType>("envio_anexo");
  const [draft, setDraft] = useState<string>(() =>
    buildTemplateDraft({
      template: "envio_anexo",
      tender,
      company,
      operadorNome,
    })
  );
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setDraft(
      buildTemplateDraft({
        template,
        tender,
        company,
        operadorNome,
      })
    );
  }, [tender.id, template, operadorNome, company.razaoSocial, company.cnpj]);

  const chatHistory = tender.pregoeiroChat || [];
  const portalUrl = sanitizeHttpUrl(
    resolvePortalUrl(tender.portal, tender.linkDisputa || portalConnection?.urlPortal)
  );

  const handleCopyMessage = () => {
    if (!draft.trim()) return;
    navigator.clipboard?.writeText(draft);
    onNotifyToast("Mensagem copiada! Cole diretamente no chat do portal.");
  };

  const handleLogSentMessage = async () => {
    const cleanText = draft.trim();
    if (!cleanText) {
      onNotifyToast("Escreva ou selecione uma mensagem antes de registrar.", "error");
      return;
    }

    const entry: PregoeiroChatMessage = {
      id: `pgmsg-${crypto.randomUUID()}`,
      tenderId: tender.id,
      templateTipo: template,
      portal: tender.portal,
      mensagemEnviada: cleanText,
      enviadoPor: currentUserName || operadorNome,
      enviadoEm: new Date().toISOString(),
    };

    const nextList = [entry, ...chatHistory];
    onSavePregoeiroChat(tender.id, nextList);

    const client = getSupabaseClient();
    if (client) {
      try {
        await client.from("tender_portal_bidding_logs").insert({
          id: entry.id,
          empresa_id: activeEmpresaId,
          licitacao_id: tender.id,
          tipo_registro: "pregoeiro_chat",
          portal: tender.portal,
          payload_json: entry,
          autor_id: currentUserId,
          autor_nome: entry.enviadoPor,
          criado_em: entry.enviadoEm,
        });
      } catch {
        // Silencioso: principal está persistido no registro da licitação
      }
    }

    onNotifyToast("Comunicação com o Pregoeiro registrada no histórico!");
  };

  const handleSaveReply = (msgId: string) => {
    const replyText = (replyDrafts[msgId] || "").trim();
    if (!replyText) return;
    const nextList = chatHistory.map((m) =>
      m.id === msgId
        ? {
            ...m,
            retornoPregoeiro: replyText,
            retornoRegistradoEm: new Date().toISOString(),
          }
        : m
    );
    onSavePregoeiroChat(tender.id, nextList);
    setReplyDrafts((prev) => ({ ...prev, [msgId]: "" }));
    onNotifyToast("Retorno do Pregoeiro registrado!");
  };

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#0077FF]" /> Contato com o Pregoeiro (Chat da
            Sessão)
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {tender.numeroPregao} · Operador: <strong>{operadorNome}</strong>
            {portalConnection
              ? ` (${portalConnection.portal} • ${portalConnection.tipoAutenticacao.replace("_", " ").toUpperCase()})`
              : ""}
          </p>
        </div>

        {portalUrl && (
          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3 h-3" /> Abrir Chat no Portal
          </a>
        )}
      </div>

      <div className="space-y-2">
        <label className="block text-[11px] font-bold uppercase text-slate-500">
          Modelo Rápido de Mensagem
        </label>
        <select
          value={template}
          onChange={(e) => setTemplate(e.target.value as PregoeiroChatTemplateType)}
          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
        >
          {TEMPLATE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        <textarea
          rows={4}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="w-full p-3 rounded-xl border border-slate-300 bg-slate-50 text-xs leading-relaxed text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
        />

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCopyMessage}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Copiar p/ Chat do Portal
          </button>
          <button
            type="button"
            onClick={() => void handleLogSentMessage()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" /> Registrar Envio no Histórico
          </button>
        </div>
      </div>

      <div className="space-y-2 pt-2 border-t border-slate-100">
        <span className="block text-[11px] font-bold uppercase text-slate-500">
          Histórico de Comunicações ({chatHistory.length})
        </span>
        {chatHistory.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            Nenhuma mensagem protocolada com o Pregoeiro nesta licitação ainda.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
            {chatHistory.map((msg) => (
              <div
                key={msg.id}
                className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                    <UserCheck className="w-3 h-3 text-[#0077FF]" /> {msg.enviadoPor} ({msg.portal})
                  </span>
                  <span className="tabular-nums">{formatDate(msg.enviadoEm)}</span>
                </div>
                <p className="text-slate-800 whitespace-pre-wrap">{msg.mensagemEnviada}</p>

                {msg.retornoPregoeiro ? (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950">
                    <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-emerald-700">
                      <CheckCircle2 className="w-3 h-3" /> Retorno do Pregoeiro (
                      {msg.retornoRegistradoEm ? formatDate(msg.retornoRegistradoEm) : "Registrado"})
                    </div>
                    <p className="mt-0.5 text-[11px]">{msg.retornoPregoeiro}</p>
                  </div>
                ) : (
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={replyDrafts[msg.id] || ""}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [msg.id]: e.target.value }))
                      }
                      placeholder="Registrar retorno / decisão do Pregoeiro..."
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveReply(msg.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Salvar Retorno
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
