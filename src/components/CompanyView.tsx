import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  Check,
  Cloud,
  Copy,
  Database,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import { ROLE_LABELS } from "../data/seed";
import {
  SUPABASE_SETUP_SQL,
  clearSupabaseConfig,
  getSupabaseConfig,
  saveSupabaseConfig,
} from "../lib/supabaseClient";
import type { ActiveRole, CompanyProfile, RbacUser } from "../types";
import { BrandLogo } from "./BrandLogo";

interface CompanyViewProps {
  company: CompanyProfile;
  users: RbacUser[];
  currentAuthUser: RbacUser;
  activeRole?: ActiveRole;
  supabaseConnected?: boolean;
  supabaseUserEmail?: string | null;
  supabaseProfiles?: RbacUser[];
  loadingSupabaseProfiles?: boolean;
  onRefreshSupabaseProfiles?: () => Promise<void>;
  onToggleSupabaseUserAtivo?: (userId: string, currentAtivo: boolean) => Promise<void>;
  onUpdateOwnPassword?: (newPassword: string) => Promise<void>;
  onSyncLocalToSupabase?: () => Promise<void>;
  onOpenSupabaseAuth?: () => void;
  onUpdateCompany: (patch: Partial<CompanyProfile>) => void;
  onCreateUser: (payload: {
    nome: string;
    email: string;
    whatsapp: string;
    cargo: string;
    role: ActiveRole;
  }) => Promise<boolean>;
  onDeleteUser: (userId: string) => Promise<void>;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

async function processLogoFile(file: File): Promise<string> {
  const isSvg = file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg");
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo selecionado."));
    reader.readAsDataURL(file);
  });

  if (isSvg) {
    if (rawDataUrl.length > 220000) {
      throw new Error("Arquivo SVG excede 200 KB. Envie uma versão otimizada.");
    }
    return rawDataUrl;
  }

  // Resize PNG/JPG/WebP cleanly on canvas to keep sharp quality and safe Firestore document size
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Arquivo de imagem inválido."));
    el.src = rawDataUrl;
  });

  const maxWidth = 560;
  const maxHeight = 260;
  const ratio = Math.min(1, maxWidth / img.width, maxHeight / img.height);
  const targetW = Math.max(1, Math.round(img.width * ratio));
  const targetH = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return rawDataUrl;

  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Preserve transparency via PNG if small enough; fallback to WebP/JPEG if large
  const pngUrl = canvas.toDataURL("image/png");
  if (pngUrl.length <= 220000) return pngUrl;

  const webpUrl = canvas.toDataURL("image/webp", 0.88);
  if (webpUrl.length <= 220000) return webpUrl;

  return canvas.toDataURL("image/jpeg", 0.85);
}

export function CompanyView({
  company,
  users,
  currentAuthUser,
  activeRole = "admin",
  supabaseConnected = false,
  supabaseUserEmail,
  supabaseProfiles = [],
  loadingSupabaseProfiles = false,
  onRefreshSupabaseProfiles,
  onToggleSupabaseUserAtivo,
  onUpdateOwnPassword,
  onSyncLocalToSupabase,
  onOpenSupabaseAuth,
  onUpdateCompany,
  onCreateUser,
  onDeleteUser,
  onNotifyToast,
}: CompanyViewProps) {
  const [newUser, setNewUser] = useState<{
    nome: string;
    email: string;
    whatsapp: string;
    cargo: string;
    role: ActiveRole;
  }>({
    nome: "",
    email: "",
    whatsapp: "",
    cargo: "",
    role: "admin",
  });
  const [creating, setCreating] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [passwordStatusMsg, setPasswordStatusMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const initialSbCfg = getSupabaseConfig();
  const [sbUrl, setSbUrl] = useState(initialSbCfg.url);
  const [sbKey, setSbKey] = useState(initialSbCfg.anonKey);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [syncingSupabase, setSyncingSupabase] = useState(false);

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingLogo(true);
    try {
      const processedUrl = await processLogoFile(file);
      onUpdateCompany({ logoUrl: processedUrl });
      onNotifyToast?.("Logotipo atualizado! Aplicado no sistema, login e PDFs.");
    } catch (err) {
      onNotifyToast?.(
        err instanceof Error ? err.message : "Falha ao processar a imagem da logo.",
        "error"
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSubmitUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!newUser.nome.trim() || !newUser.email.trim()) return;
    setCreating(true);
    try {
      const ok = await onCreateUser({ ...newUser, role: "admin" });
      if (ok) {
        setNewUser({
          nome: "",
          email: "",
          whatsapp: "",
          cargo: "",
          role: "admin",
        });
      }
    } finally {
      setCreating(false);
    }
  };

  const adminUsers = users.filter((u) => u.role === "admin");

  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
          Identidade & Governança
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Empresa, Logotipo & Usuários (RBAC)
        </h1>
        <p className="text-sm text-slate-600">
          Personalize a logo exibida nos relatórios/PDFs, dados cadastrais da empresa e contatos da
          equipe.
        </p>
      </div>

      {/* LOGOTIPO DA EMPRESA */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="bg-[#041128] p-3.5 rounded-xl border border-[#132D5E] inline-flex items-center justify-center shrink-0">
            <BrandLogo
              logoUrl={company.logoUrl}
              companyName={company.nomeFantasia || company.razaoSocial}
              surface="dark"
            />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">
              Logotipo Oficial da Empresa
            </h2>
            <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
              Exibida na tela de acesso, no topo do menu lateral e no cabeçalho das Propostas
              Comerciais, Declarações da Lei 14.133/2021 e Relatórios em PDF. Aceita arquivos PNG,
              JPG ou SVG.
            </p>
            <p className="text-[11px] font-semibold text-slate-500">
              {company.logoUrl
                ? "Status: Logotipo personalizado salvo no perfil da empresa."
                : "Status: Utilizando identidade visual padrão NEXLIC."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer transition">
            <ImagePlus className="w-4 h-4" />
            <span>{uploadingLogo ? "Processando..." : "Enviar Nova Logo"}</span>
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.svg,.webp,image/png,image/jpeg,image/svg+xml,image/webp"
              disabled={uploadingLogo}
              onChange={(e) => void handleLogoUpload(e)}
              className="hidden"
            />
          </label>

          {company.logoUrl && (
            <button
              type="button"
              onClick={() => {
                onUpdateCompany({ logoUrl: "" });
                onNotifyToast?.("Logotipo padrão NEXLIC restaurado.", "info");
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Restaurar Padrão
            </button>
          )}
        </div>
      </div>

      {/* CONFIGURAÇÃO SUPABASE (NUVEM & TEMPO REAL) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                supabaseConnected
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-amber-100 text-amber-700"
              }`}
            >
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Supabase • Banco em Nuvem, Realtime & Storage
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    supabaseConnected
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {supabaseConnected
                    ? "Nuvem Conectada (Tempo Real)"
                    : "Modo Local / Aguardando Supabase"}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {supabaseConnected && supabaseUserEmail
                  ? `Autenticado como ${supabaseUserEmail} • Tabelas: licitacoes, estoque_itens, notas_fiscais, auditoria_logs • Bucket: documentos-nfs`
                  : "Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY para sincronizar licitações, estoque, NFs, auditoria e arquivos em tempo real."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSql((prev) => !prev)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              {showSql ? "Ocultar SQL" : "SQL das Tabelas & Bucket"}
            </button>
            {onOpenSupabaseAuth && (
              <button
                type="button"
                onClick={onOpenSupabaseAuth}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5 text-[#00D4AA]" />
                {supabaseConnected ? "Trocar Conta Supabase" : "Entrar no Supabase"}
              </button>
            )}
            {supabaseConnected && onSyncLocalToSupabase && (
              <button
                type="button"
                disabled={syncingSupabase}
                onClick={async () => {
                  setSyncingSupabase(true);
                  try {
                    await onSyncLocalToSupabase();
                  } finally {
                    setSyncingSupabase(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                {syncingSupabase ? "Enviando..." : "Enviar Base Local → Supabase"}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs">
          <div className="md:col-span-5">
            <label className="block font-bold text-slate-600 mb-1">VITE_SUPABASE_URL</label>
            <input
              type="url"
              placeholder="https://seu-projeto.supabase.co"
              value={sbUrl}
              onChange={(e) => setSbUrl(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
            />
          </div>
          <div className="md:col-span-5">
            <label className="block font-bold text-slate-600 mb-1">VITE_SUPABASE_ANON_KEY</label>
            <input
              type="password"
              placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
              value={sbKey}
              onChange={(e) => setSbKey(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
            />
          </div>
          <div className="md:col-span-2 flex gap-2">
            <button
              type="button"
              onClick={() => {
                try {
                  saveSupabaseConfig(sbUrl, sbKey);
                  onNotifyToast?.("Configuração Supabase salva! Faça login para sincronizar.");
                } catch (err) {
                  onNotifyToast?.(
                    err instanceof Error ? err.message : "Erro ao salvar URL/Key.",
                    "error"
                  );
                }
              }}
              className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
            >
              Salvar
            </button>
            {getSupabaseConfig().source === "local" && (
              <button
                type="button"
                onClick={() => {
                  clearSupabaseConfig();
                  setSbUrl("");
                  setSbKey("");
                  onNotifyToast?.("Credenciais locais removidas.", "info");
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 font-bold cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {showSql && (
          <div className="space-y-2 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                Execute este script no SQL Editor do Supabase para criar tabelas, RLS, Realtime e o
                bucket <code className="font-mono">documentos-nfs</code>:
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(SUPABASE_SETUP_SQL);
                  setCopiedSql(true);
                  setTimeout(() => setCopiedSql(false), 2500);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#041128] text-white text-xs font-bold cursor-pointer"
              >
                {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSql ? "Copiado!" : "Copiar Script SQL"}
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] max-h-56 overflow-y-auto whitespace-pre-wrap">
              {SUPABASE_SETUP_SQL}
            </pre>
          </div>
        )}
      </div>

      {/* DADOS DA EMPRESA */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div>
          <label className="block font-bold text-slate-600 mb-1">Razão Social</label>
          <input
            type="text"
            value={company.razaoSocial}
            onChange={(e) => onUpdateCompany({ razaoSocial: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">CNPJ</label>
          <input
            type="text"
            value={company.cnpj}
            onChange={(e) => onUpdateCompany({ cnpj: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">Enquadramento ME / EPP</label>
          <input
            type="text"
            value={company.enquadramento}
            onChange={(e) => onUpdateCompany({ enquadramento: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block font-bold text-slate-600 mb-1">Endereço Completo</label>
          <input
            type="text"
            value={company.endereco}
            onChange={(e) => onUpdateCompany({ endereco: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">Chave PIX / Conta Empenho</label>
          <input
            type="text"
            value={company.pix}
            onChange={(e) => onUpdateCompany({ pix: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">Representante Legal</label>
          <input
            type="text"
            value={company.representante}
            onChange={(e) => onUpdateCompany({ representante: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">CPF do Representante</label>
          <input
            type="text"
            value={company.cpfRepresentante}
            onChange={(e) => onUpdateCompany({ cpfRepresentante: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">WhatsApp de Alertas</label>
          <input
            type="text"
            value={company.whatsapp}
            onChange={(e) => onUpdateCompany({ whatsapp: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
      </div>

      {/* MINHA CONTA — ALTERAR PRÓPRIA SENHA */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0077FF] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Minha Conta • Alterar Senha
              </h3>
              <p className="text-xs text-slate-500">
                Usuário logado:{" "}
                <strong className="text-slate-700">
                  {currentAuthUser.nome} ({supabaseUserEmail || currentAuthUser.email})
                </strong>
              </p>
            </div>
          </div>
        </div>

        {!supabaseConnected ? (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <span>
              Entre com sua conta Supabase para atualizar sua senha diretamente na nuvem.
            </span>
            {onOpenSupabaseAuth && (
              <button
                type="button"
                onClick={onOpenSupabaseAuth}
                className="px-3 py-1.5 rounded-lg bg-[#041128] text-white font-bold cursor-pointer"
              >
                Entrar no Supabase
              </button>
            )}
          </div>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPasswordStatusMsg(null);
              if (newPassword.length < 6) {
                setPasswordStatusMsg({
                  type: "error",
                  text: "A nova senha deve ter pelo menos 6 caracteres.",
                });
                return;
              }
              if (newPassword !== confirmPassword) {
                setPasswordStatusMsg({
                  type: "error",
                  text: "A confirmação não confere com a nova senha digitada.",
                });
                return;
              }
              if (!onUpdateOwnPassword) return;
              setUpdatingPassword(true);
              try {
                await onUpdateOwnPassword(newPassword);
                setNewPassword("");
                setConfirmPassword("");
                setPasswordStatusMsg({
                  type: "success",
                  text: "Senha atualizada no Supabase com sucesso!",
                });
              } catch (err) {
                setPasswordStatusMsg({
                  type: "error",
                  text:
                    err instanceof Error
                      ? err.message
                      : "Não foi possível atualizar a senha no Supabase.",
                });
              } finally {
                setUpdatingPassword(false);
              }
            }}
            className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs"
          >
            <div className="md:col-span-4">
              <label className="block font-bold text-slate-600 mb-1">Nova Senha *</label>
              <div className="relative">
                <input
                  type={showNewPassword ? "text" : "password"}
                  required
                  minLength={6}
                  placeholder="Mínimo 6 caracteres"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Mostrar ou ocultar senha"
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="md:col-span-4">
              <label className="block font-bold text-slate-600 mb-1">
                Confirmar Nova Senha *
              </label>
              <input
                type={showNewPassword ? "text" : "password"}
                required
                minLength={6}
                placeholder="Repita a nova senha"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
              />
            </div>

            <div className="md:col-span-4">
              <button
                type="submit"
                disabled={updatingPassword}
                className="w-full md:w-auto px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {updatingPassword ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <KeyRound className="w-3.5 h-3.5" />
                )}
                {updatingPassword ? "Atualizando..." : "Salvar Nova Senha"}
              </button>
            </div>

            {passwordStatusMsg && (
              <div
                className={`md:col-span-12 p-3 rounded-xl border text-xs font-semibold ${
                  passwordStatusMsg.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-rose-50 border-rose-200 text-rose-800"
                }`}
              >
                {passwordStatusMsg.text}
              </div>
            )}
          </form>
        )}
      </div>

      {/* GESTÃO DE USUÁRIOS & CARGOS (SUPABASE perfis_usuarios) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0077FF]" />
              <h3 className="text-base font-bold text-slate-900">
                Controle de Acesso & Cargos (Supabase • perfis_usuarios)
              </h3>
              {supabaseConnected && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800">
                  {supabaseProfiles.filter((p) => p.ativo === true).length} ativo(s) /{" "}
                  {supabaseProfiles.length} registro(s)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Gerencie os perfis autenticados no Supabase. Usuários marcados como{" "}
              <strong>Vago / Inativo</strong> têm o login bloqueado automaticamente.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {supabaseConnected && onRefreshSupabaseProfiles && (
              <button
                type="button"
                disabled={loadingSupabaseProfiles}
                onClick={() => void onRefreshSupabaseProfiles()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#0077FF] ${
                    loadingSupabaseProfiles ? "animate-spin" : ""
                  }`}
                />
                {loadingSupabaseProfiles ? "Carregando..." : "Atualizar Lista"}
              </button>
            )}
          </div>
        </div>

        {!supabaseConnected ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <span>
              Conecte-se com sua conta Supabase para visualizar todos os registros de{" "}
              <code className="font-mono font-bold">perfis_usuarios</code> e alternar status{" "}
              <strong>Ativo</strong> / <strong>Vago / Inativo</strong>.
            </span>
            {onOpenSupabaseAuth && (
              <button
                type="button"
                onClick={onOpenSupabaseAuth}
                className="px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
              >
                Entrar no Supabase
              </button>
            )}
          </div>
        ) : loadingSupabaseProfiles && supabaseProfiles.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#0077FF]" />
            Consultando tabela perfis_usuarios no Supabase...
          </div>
        ) : supabaseProfiles.length === 0 ? (
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-center">
            Nenhum registro retornado na tabela{" "}
            <code className="font-mono font-bold">perfis_usuarios</code>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-3">Nome</th>
                  <th className="p-3">Cargo</th>
                  <th className="p-3">Perfil</th>
                  <th className="p-3">E-mail</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Ação do Administrador</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {supabaseProfiles.map((u) => {
                  const isAtivo = u.ativo === true;
                  const isSelf = u.id === currentAuthUser.id;
                  const isUpdating = togglingUserId === u.id;
                  const shortRole =
                    u.role === "admin"
                      ? "Admin"
                      : u.role === "financeiro"
                        ? "Financeiro"
                        : "Técnico";
                  const roleBadgeStyle =
                    u.role === "admin"
                      ? "bg-[#041128] text-white"
                      : u.role === "financeiro"
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        : "bg-blue-50 text-[#0062D6] border border-blue-200";

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="p-3 font-bold text-slate-900">
                        {u.nome}
                        {isSelf && (
                          <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-[#0062D6] border border-blue-200">
                            Você
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-slate-700">{u.cargo || "-"}</td>
                      <td className="p-3">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-md text-[11px] font-bold ${roleBadgeStyle}`}
                        >
                          {shortRole}
                        </span>
                      </td>
                      <td className="p-3 text-slate-600">{u.email || "-"}</td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                            isAtivo
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : "bg-rose-50 text-rose-800 border border-rose-200"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isAtivo ? "bg-emerald-500" : "bg-rose-500"
                            }`}
                          />
                          {isAtivo ? "Ativo" : "Vago / Inativo"}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        {activeRole === "admin" && onToggleSupabaseUserAtivo ? (
                          <button
                            type="button"
                            disabled={isUpdating || (isSelf && isAtivo)}
                            title={
                              isSelf && isAtivo
                                ? "Você não pode inativar o próprio usuário logado."
                                : isAtivo
                                  ? "Alterar status para Vago / Inativo no Supabase"
                                  : "Ativar acesso deste usuário no Supabase"
                            }
                            onClick={async () => {
                              setTogglingUserId(u.id);
                              try {
                                await onToggleSupabaseUserAtivo(u.id, isAtivo);
                              } finally {
                                setTogglingUserId(null);
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition disabled:opacity-50 cursor-pointer ${
                              isAtivo
                                ? "bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200"
                                : "bg-emerald-600 hover:bg-emerald-700 text-white"
                            }`}
                          >
                            {isUpdating ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isAtivo ? (
                              <UserX className="w-3.5 h-3.5" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5" />
                            )}
                            {isUpdating
                              ? "Salvando..."
                              : isAtivo
                                ? "Marcar Vago / Inativo"
                                : "Ativar Usuário"}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-semibold">
                            Somente Admin
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* DIRETÓRIO DE EQUIPE PARA NOTIFICAÇÕES WHATSAPP */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Contatos da Equipe & Aprovadores (WhatsApp)
            </h3>
            <p className="text-xs text-slate-500">
              Cadastre administradores para recebimento de aprovações e registro de auditoria.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmitUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            required
            placeholder="Nome completo *"
            value={newUser.nome}
            onChange={(e) => setNewUser({ ...newUser, nome: e.target.value })}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <input
            type="email"
            required
            placeholder="E-mail *"
            value={newUser.email}
            onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <input
            type="text"
            placeholder="WhatsApp (5575...)"
            value={newUser.whatsapp}
            onChange={(e) => setNewUser({ ...newUser, whatsapp: e.target.value })}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <input
            type="text"
            placeholder="Cargo (ex: Diretor)"
            value={newUser.cargo}
            onChange={(e) => setNewUser({ ...newUser, cargo: e.target.value })}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <button
            type="submit"
            disabled={creating}
            className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {creating ? "Salvando..." : "Adicionar Membro"}
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[600px]">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="p-3">Nome</th>
                <th className="p-3">E-mail</th>
                <th className="p-3">Cargo</th>
                <th className="p-3">WhatsApp</th>
                <th className="p-3">Perfil</th>
                <th className="p-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {adminUsers.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="p-3 font-bold text-slate-900">
                    {u.nome}
                    {u.id === currentAuthUser.id && (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-[#0062D6] border border-blue-200">
                        Ativo
                      </span>
                    )}
                  </td>
                  <td className="p-3">{u.email}</td>
                  <td className="p-3 text-slate-600">{u.cargo || "-"}</td>
                  <td className="p-3 tabular-nums">{u.whatsapp || "-"}</td>
                  <td className="p-3">
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                        ROLE_LABELS[u.role].color
                      }`}
                    >
                      {ROLE_LABELS[u.role].title}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    {u.id !== currentAuthUser.id && (
                      <button
                        type="button"
                        onClick={() => onDeleteUser(u.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-rose-700 hover:bg-rose-50 font-bold"
                        title="Remover membro"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remover
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
