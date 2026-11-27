import { useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { ROLE_LABELS } from "../data/seed";
import type { ActiveRole, CompanyProfile, RbacUser } from "../types";

interface CompanyViewProps {
  company: CompanyProfile;
  users: RbacUser[];
  currentAuthUser: RbacUser;
  onUpdateCompany: (patch: Partial<CompanyProfile>) => void;
  onUpdatePin: (payload: {
    targetRole: ActiveRole;
    currentPin?: string;
    newPin: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onCreateUser: (payload: {
    nome: string;
    email: string;
    whatsapp: string;
    cargo: string;
    role: ActiveRole;
  }) => Promise<boolean>;
  onDeleteUser: (userId: string) => Promise<void>;
}

const ROLE_CARDS: Array<{ role: ActiveRole; title: string; subtitle: string }> = [
  { role: "admin", title: "Administrador", subtitle: "Acesso total a todos os módulos e governança" },
  { role: "financeiro", title: "Gestor Financeiro", subtitle: "DRE, aprovações, NFs e taxas de portais" },
  { role: "tecnico", title: "Gestor Técnico", subtitle: "Radar PNCP, cotações, lances e documentos" },
];

export function CompanyView({
  company,
  users,
  currentAuthUser,
  onUpdateCompany,
  onUpdatePin,
  onCreateUser,
  onDeleteUser,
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
    role: "tecnico",
  });
  const [creating, setCreating] = useState(false);

  const [pinForms, setPinForms] = useState<
    Record<ActiveRole, { currentPin: string; newPin: string; saving: boolean; error: string | null }>
  >({
    admin: { currentPin: "", newPin: "", saving: false, error: null },
    financeiro: { currentPin: "", newPin: "", saving: false, error: null },
    tecnico: { currentPin: "", newPin: "", saving: false, error: null },
  });

  const handleSubmitUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!newUser.nome.trim() || !newUser.email.trim()) return;
    setCreating(true);
    try {
      const ok = await onCreateUser(newUser);
      if (ok) {
        setNewUser({
          nome: "",
          email: "",
          whatsapp: "",
          cargo: "",
          role: "tecnico",
        });
      }
    } finally {
      setCreating(false);
    }
  };

  const handleSaveRolePin = async (role: ActiveRole, e: FormEvent) => {
    e.preventDefault();
    const state = pinForms[role];
    const cleanedNew = state.newPin.replace(/\D/g, "");
    const cleanedCurrent = state.currentPin.replace(/\D/g, "");

    if (cleanedNew.length < 4 || cleanedNew.length > 12) {
      setPinForms((prev) => ({
        ...prev,
        [role]: { ...prev[role], error: "Informe de 4 a 12 dígitos numéricos." },
      }));
      return;
    }

    const needsCurrent = currentAuthUser.role !== "admin" || role === currentAuthUser.role;
    if (needsCurrent && cleanedCurrent.length < 4) {
      setPinForms((prev) => ({
        ...prev,
        [role]: { ...prev[role], error: "Informe o PIN atual deste perfil." },
      }));
      return;
    }

    setPinForms((prev) => ({
      ...prev,
      [role]: { ...prev[role], saving: true, error: null },
    }));

    try {
      const res = await onUpdatePin({
        targetRole: role,
        currentPin: needsCurrent ? cleanedCurrent : undefined,
        newPin: cleanedNew,
      });

      if (!res.ok) {
        setPinForms((prev) => ({
          ...prev,
          [role]: { ...prev[role], saving: false, error: res.error || "Erro ao salvar PIN." },
        }));
        return;
      }

      setPinForms((prev) => ({
        ...prev,
        [role]: { currentPin: "", newPin: "", saving: false, error: null },
      }));
    } catch {
      setPinForms((prev) => ({
        ...prev,
        [role]: { ...prev[role], saving: false, error: "Erro de conexão ao salvar PIN." },
      }));
    }
  };

  const isRealAdmin = currentAuthUser.role === "admin";
  const visiblePinCards = isRealAdmin
    ? ROLE_CARDS
    : ROLE_CARDS.filter((c) => c.role === currentAuthUser.role);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Perfil da Empresa, PINs & Equipe (RBAC)
        </h1>
        <p className="text-sm text-slate-600">
          Dados institucionais utilizados nas Propostas Comerciais e gestão dos PINs de acesso por
          perfil.
        </p>
      </div>

      {/* DADOS DA EMPRESA */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div>
          <label className="block font-bold text-slate-600 mb-1">Razão Social</label>
          <input
            type="text"
            value={company.razaoSocial}
            onChange={(e) => onUpdateCompany({ razaoSocial: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">CNPJ</label>
          <input
            type="text"
            value={company.cnpj}
            onChange={(e) => onUpdateCompany({ cnpj: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">Enquadramento ME / EPP</label>
          <input
            type="text"
            value={company.enquadramento}
            onChange={(e) => onUpdateCompany({ enquadramento: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block font-bold text-slate-600 mb-1">Endereço Completo</label>
          <input
            type="text"
            value={company.endereco}
            onChange={(e) => onUpdateCompany({ endereco: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">Chave PIX / Conta Empenho</label>
          <input
            type="text"
            value={company.pix}
            onChange={(e) => onUpdateCompany({ pix: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">Representante Legal</label>
          <input
            type="text"
            value={company.representante}
            onChange={(e) => onUpdateCompany({ representante: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">CPF do Representante</label>
          <input
            type="text"
            value={company.cpfRepresentante}
            onChange={(e) => onUpdateCompany({ cpfRepresentante: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-600 mb-1">WhatsApp de Alertas</label>
          <input
            type="text"
            value={company.whatsapp}
            onChange={(e) => onUpdateCompany({ whatsapp: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
      </div>

      {/* PINS DE ACESSO EDITÁVEIS */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-600" />
              PINs de Acesso por Perfil
            </h3>
            <p className="text-xs text-slate-500">
              {isRealAdmin
                ? "Como Administrador, você pode redefinir o PIN de qualquer perfil ou atualizar o seu próprio PIN."
                : "Atualize o PIN de acesso do seu perfil. O PIN deve conter de 4 a 12 dígitos numéricos."}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {visiblePinCards.map((card) => {
            const state = pinForms[card.role];
            const needsCurrent = !isRealAdmin || card.role === currentAuthUser.role;
            return (
              <form
                key={card.role}
                onSubmit={(e) => void handleSaveRolePin(card.role, e)}
                className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      ROLE_LABELS[card.role].color
                    }`}
                  >
                    {card.title}
                  </span>
                  <ShieldCheck className="w-4 h-4 text-slate-400" />
                </div>
                <p className="text-[11px] text-slate-600">{card.subtitle}</p>

                {needsCurrent && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      PIN Atual *
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      required
                      maxLength={12}
                      value={state.currentPin}
                      onChange={(e) =>
                        setPinForms((prev) => ({
                          ...prev,
                          [card.role]: {
                            ...prev[card.role],
                            currentPin: e.target.value.replace(/\D/g, ""),
                            error: null,
                          },
                        }))
                      }
                      placeholder="PIN atual"
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold tracking-[0.2em] tabular-nums"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Novo PIN (4–12 dígitos) *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    minLength={4}
                    maxLength={12}
                    value={state.newPin}
                    onChange={(e) =>
                      setPinForms((prev) => ({
                        ...prev,
                        [card.role]: {
                          ...prev[card.role],
                          newPin: e.target.value.replace(/\D/g, ""),
                          error: null,
                        },
                      }))
                    }
                    placeholder="Novo PIN"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold tracking-[0.2em] tabular-nums"
                  />
                </div>

                {state.error && (
                  <p className="text-[11px] font-semibold text-rose-700">{state.error}</p>
                )}

                <button
                  type="submit"
                  disabled={state.saving}
                  className="w-full py-2 rounded-xl bg-slate-900 hover:bg-blue-700 text-white text-xs font-bold transition disabled:opacity-60"
                >
                  {state.saving ? "Atualizando..." : `Salvar PIN ${card.title}`}
                </button>
              </form>
            );
          })}
        </div>
      </div>

      {/* DIRETÓRIO DE EQUIPE PARA NOTIFICAÇÕES WHATSAPP */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Contatos da Equipe & Aprovadores (WhatsApp)
            </h3>
            <p className="text-xs text-slate-500">
              Cadastre membros da equipe para recebimento de aprovações e registro de auditoria.
            </p>
          </div>
        </div>

        {isRealAdmin && (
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
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value as ActiveRole })}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
            >
              <option value="tecnico">Gestor Técnico</option>
              <option value="financeiro">Gestor Financeiro</option>
              <option value="admin">Administrador</option>
            </select>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {creating ? "Salvando..." : "Adicionar Membro"}
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[600px]">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="p-3">Nome</th>
                <th className="p-3">E-mail</th>
                <th className="p-3">Cargo</th>
                <th className="p-3">WhatsApp</th>
                <th className="p-3">Perfil</th>
                {isRealAdmin && <th className="p-3 text-right">Ações</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="p-3 font-bold">
                    {u.nome}
                    {u.id === currentAuthUser.id && (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                        Ativo
                      </span>
                    )}
                  </td>
                  <td className="p-3">{u.email}</td>
                  <td className="p-3 text-slate-600">{u.cargo || "-"}</td>
                  <td className="p-3">{u.whatsapp || "-"}</td>
                  <td className="p-3">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        ROLE_LABELS[u.role].color
                      }`}
                    >
                      {ROLE_LABELS[u.role].title}
                    </span>
                  </td>
                  {isRealAdmin && (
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
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
