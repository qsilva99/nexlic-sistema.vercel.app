import { useState, type FormEvent } from "react";
import { ROLE_LABELS } from "../data/seed";
import type { ActiveRole, CompanyProfile, RbacUser } from "../types";

interface CompanyViewProps {
  company: CompanyProfile;
  users: RbacUser[];
  onUpdateCompany: (patch: Partial<CompanyProfile>) => void;
  onAddUser: (user: Omit<RbacUser, "id">) => void;
}

export function CompanyView({
  company,
  users,
  onUpdateCompany,
  onAddUser,
}: CompanyViewProps) {
  const [newUser, setNewUser] = useState<{
    nome: string;
    email: string;
    whatsapp: string;
    cargo: string;
    role: ActiveRole;
    isDefaultApprover: boolean;
  }>({
    nome: "",
    email: "",
    whatsapp: "",
    cargo: "",
    role: "tecnico",
    isDefaultApprover: false,
  });

  const handleSubmitUser = (e: FormEvent) => {
    e.preventDefault();
    if (!newUser.nome.trim() || !newUser.email.trim()) return;
    onAddUser(newUser);
    setNewUser({
      nome: "",
      email: "",
      whatsapp: "",
      cargo: "",
      role: "tecnico",
      isDefaultApprover: false,
    });
  };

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
        <h3 className="text-base font-bold text-slate-900">Equipe & Permissões</h3>
        <form onSubmit={handleSubmitUser} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            required
            placeholder="Nome"
            value={newUser.nome}
            onChange={(e) => setNewUser({ ...newUser, nome: e.target.value })}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <input
            type="email"
            required
            placeholder="E-mail"
            value={newUser.email}
            onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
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
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
          >
            + Adicionar Usuário
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[540px]">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="p-3">Nome</th>
                <th className="p-3">E-mail</th>
                <th className="p-3">WhatsApp</th>
                <th className="p-3">Perfil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="p-3 font-bold">{u.nome}</td>
                  <td className="p-3">{u.email}</td>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
