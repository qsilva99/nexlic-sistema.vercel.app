import { useState, type FormEvent } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { ROLE_LABELS } from "../data/seed";
import type { ActiveRole, CompanyProfile, RbacUser } from "../types";

interface CompanyViewProps {
  company: CompanyProfile;
  users: RbacUser[];
  currentAuthUser: RbacUser;
  onUpdateCompany: (patch: Partial<CompanyProfile>) => void;
  onCreateUser: (payload: {
    nome: string;
    email: string;
    password: string;
    whatsapp: string;
    cargo: string;
    role: ActiveRole;
  }) => Promise<boolean>;
  onDeleteUser: (userId: string) => Promise<void>;
}

export function CompanyView({
  company,
  users,
  currentAuthUser,
  onUpdateCompany,
  onCreateUser,
  onDeleteUser,
}: CompanyViewProps) {
  const [newUser, setNewUser] = useState<{
    nome: string;
    email: string;
    password: string;
    whatsapp: string;
    cargo: string;
    role: ActiveRole;
  }>({
    nome: "",
    email: "",
    password: "",
    whatsapp: "",
    cargo: "",
    role: "tecnico",
  });
  const [creating, setCreating] = useState(false);

  const handleSubmitUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!newUser.nome.trim() || !newUser.email.trim() || newUser.password.length < 6) return;
    setCreating(true);
    try {
      const ok = await onCreateUser(newUser);
      if (ok) {
        setNewUser({
          nome: "",
          email: "",
          password: "",
          whatsapp: "",
          cargo: "",
          role: "tecnico",
        });
      }
    } finally {
      setCreating(false);
    }
  };

  const isRealAdmin = currentAuthUser.role === "admin";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Perfil da Empresa & Usuários (RBAC)
        </h1>
        <p className="text-sm text-slate-600">
          Dados institucionais utilizados nas Propostas Comerciais e Declarações Lei 14.133/2021.
        </p>
      </div>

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

      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Equipe & Credenciais de Acesso (Login/Senha)
            </h3>
            <p className="text-xs text-slate-500">
              Cadastre novos usuários com e-mail, senha e perfil RBAC para acesso ao sistema.
            </p>
          </div>
        </div>

        {isRealAdmin && (
          <form onSubmit={handleSubmitUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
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
              placeholder="E-mail de login *"
              value={newUser.email}
              onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Senha (mín. 6) *"
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <input
              type="text"
              placeholder="WhatsApp"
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
              {creating ? "Salvando..." : "Criar Usuário"}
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
                        Você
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
                          title="Remover usuário"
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
