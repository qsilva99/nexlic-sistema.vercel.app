import { useCallback, useMemo, useState, type MutableRefObject } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import type {
  StockEntryPayload,
  StockExitPayload,
  StockReservePayload,
} from "../components/InventoryView";
import type {
  CatalogMaterialSavePayload,
  SupplierDraftProduct,
} from "../components/SuppliersView";
import { INITIAL_INVENTORY, INITIAL_SUPPLIERS } from "../data/seed";
import {
  deleteInventoryItemInSupabase,
  deleteSupplierInSupabase,
  upsertInventoryItemInSupabase,
  upsertSupplierInSupabase,
} from "../services/supabaseSync";
import { todayLocalISO } from "../lib/dates";
import type {
  InventoryItem,
  InventoryMovement,
  Supplier,
  Tender,
} from "../types";

export interface UseInventoryParams {
  tendersRef: MutableRefObject<Tender[]>;
}

export function useInventory({ tendersRef }: UseInventoryParams) {
  const { supabaseUserIdRef, currentActorName, emitAuthAudit } = useAuth();
  const { showToast } = useToast();

  const [suppliers, setSuppliers] = useState<Supplier[]>(INITIAL_SUPPLIERS);
  const [inventory, setInventory] = useState<InventoryItem[]>(INITIAL_INVENTORY);

  const mirrorInventoryToSupabase = useCallback(
    (item: InventoryItem) => {
      if (!supabaseUserIdRef.current) return;
      void upsertInventoryItemInSupabase(item, supabaseUserIdRef.current).catch((e) =>
        showToast(
          e instanceof Error ? e.message : "Erro ao sincronizar estoque no Supabase.",
          "error"
        )
      );
    },
    [showToast, supabaseUserIdRef]
  );

  const mirrorSupplierToSupabase = useCallback(
    (supplier: Supplier) => {
      if (!supabaseUserIdRef.current) return;
      void upsertSupplierInSupabase(supplier).catch((e) =>
        showToast(
          e instanceof Error ? e.message : "Erro ao sincronizar fornecedor no Supabase.",
          "error"
        )
      );
    },
    [showToast, supabaseUserIdRef]
  );

  const lowStockCount = useMemo(
    () =>
      inventory.filter((item) => {
        const reserved = (item.reservas || []).reduce(
          (acc, r) => acc + (Number(r.qtd) || 0),
          0
        );
        const disponivel = Math.max(0, (Number(item.quantidadeAtual) || 0) - reserved);
        return disponivel <= (Number(item.estoqueMinimo) || 0);
      }).length,
    [inventory]
  );

  const handleSaveInventoryItem = useCallback(
    (
      itemData: Omit<InventoryItem, "id" | "ultimaAtualizacao" | "reservas" | "movimentacoes">,
      editingId?: string
    ) => {
      const nowIso = new Date().toISOString();
      if (editingId) {
        let updatedTarget: InventoryItem | null = null;
        setInventory((prev) =>
          prev.map((it) => {
            if (it.id !== editingId) return it;
            updatedTarget = {
              ...it,
              ...itemData,
              ultimaAtualizacao: nowIso,
            };
            return updatedTarget;
          })
        );
        if (updatedTarget) {
          mirrorInventoryToSupabase(updatedTarget);
        }
        emitAuthAudit(
          "Estoque",
          `Atualizou cadastro do material ${itemData.sku} (${itemData.nome}).`,
          { modulo: "Estoque", operacao: "UPDATE", registro_id: editingId }
        );
        showToast("Item do estoque atualizado!");
      } else {
        const created: InventoryItem = {
          id: `inv-${Date.now()}`,
          ...itemData,
          ultimaAtualizacao: nowIso,
          reservas: [],
          movimentacoes:
            itemData.quantidadeAtual > 0
              ? [
                  {
                    id: `mov-${Date.now()}`,
                    tipo: "entrada",
                    motivo: "Saldo Inicial de Cadastro",
                    qtd: itemData.quantidadeAtual,
                    custoUnitario: itemData.custoMedioUnitario,
                    nfCompra: itemData.nfCompra,
                    licitacaoId: itemData.licitacaoId,
                    numeroPregao: itemData.numeroPregao,
                    usuario: currentActorName,
                    data: nowIso,
                  },
                ]
              : [],
        };
        setInventory((prev) => [created, ...prev]);
        mirrorInventoryToSupabase(created);
        emitAuthAudit(
          "Estoque",
          `Cadastrou "${created.nome}" (SKU ${created.sku}) com ${created.quantidadeAtual} ${created.unidade}.`,
          { modulo: "Estoque", operacao: "CREATE", registro_id: created.id }
        );
        showToast("Item cadastrado no estoque!");
      }
    },
    [currentActorName, emitAuthAudit, mirrorInventoryToSupabase, showToast]
  );

  const handleDeleteInventoryItem = useCallback(
    (itemId: string) => {
      const target = inventory.find((it) => it.id === itemId);
      setInventory((prev) => prev.filter((it) => it.id !== itemId));
      if (supabaseUserIdRef.current) {
        void deleteInventoryItemInSupabase(itemId).catch((e) =>
          showToast(
            e instanceof Error ? e.message : "Erro ao excluir item no Supabase.",
            "error"
          )
        );
      }
      emitAuthAudit("Estoque", `Excluiu o material ${target?.nome || itemId} do estoque.`, {
        modulo: "Estoque",
        operacao: "DELETE",
        registro_id: itemId,
        antes: target
          ? {
              sku: target.sku,
              nome: target.nome,
              quantidadeAtual: target.quantidadeAtual,
              custoMedioUnitario: target.custoMedioUnitario,
            }
          : null,
        depois: null,
      });
      showToast("Item removido do estoque.", "info");
    },
    [emitAuthAudit, inventory, showToast, supabaseUserIdRef]
  );

  const handleStockEntry = useCallback(
    (payload: StockEntryPayload) => {
      const target = inventory.find((it) => it.id === payload.itemId);
      if (!target || payload.qtd <= 0) return;

      const nowIso = new Date().toISOString();
      const oldQty = Number(target.quantidadeAtual) || 0;
      const oldCost = Number(target.custoMedioUnitario) || 0;
      const addQty = Number(payload.qtd) || 0;
      const newQty = oldQty + addQty;
      const entryCost =
        payload.custoUnitario !== undefined && payload.custoUnitario > 0
          ? Number(payload.custoUnitario)
          : oldCost;
      const nextAvgCost =
        newQty > 0
          ? Number(((oldQty * oldCost + addQty * entryCost) / newQty).toFixed(2))
          : oldCost;

      const linkedTender = payload.licitacaoId
        ? tendersRef.current.find((t) => t.id === payload.licitacaoId)
        : undefined;

      const mov: InventoryMovement = {
        id: `mov-${Date.now()}`,
        tipo: "entrada",
        motivo: payload.motivo,
        qtd: addQty,
        custoUnitario: entryCost,
        nfCompra: payload.nfCompra,
        licitacaoId: linkedTender?.id,
        numeroPregao: linkedTender?.numeroPregao,
        usuario: currentActorName,
        data: nowIso,
        observacao: payload.observacao,
      };

      const updatedItem: InventoryItem = {
        ...target,
        quantidadeAtual: newQty,
        custoMedioUnitario: nextAvgCost,
        nfCompra: payload.nfCompra || target.nfCompra,
        ultimaAtualizacao: nowIso,
        movimentacoes: [mov, ...(target.movimentacoes || [])].slice(0, 200),
      };

      setInventory((prev) => prev.map((it) => (it.id === target.id ? updatedItem : it)));
      mirrorInventoryToSupabase(updatedItem);

      emitAuthAudit(
        "Estoque • Entrada",
        `+${addQty} ${target.unidade} de "${target.nome}" (${payload.motivo}). Novo saldo: ${newQty} ${target.unidade}.`,
        { modulo: "Estoque", operacao: "UPDATE", registro_id: target.id }
      );
      showToast(`Entrada de +${addQty} ${target.unidade} registrada!`);
    },
    [currentActorName, emitAuthAudit, inventory, mirrorInventoryToSupabase, showToast, tendersRef]
  );

  const handleStockExit = useCallback(
    (payload: StockExitPayload) => {
      const target = inventory.find((it) => it.id === payload.itemId);
      if (!target || payload.qtd <= 0) return;

      const deductQty = Math.min(Number(payload.qtd) || 0, Number(target.quantidadeAtual) || 0);
      if (deductQty <= 0) {
        showToast("Saldo físico insuficiente para dar baixa.", "error");
        return;
      }

      const nowIso = new Date().toISOString();
      const newQty = Math.max(0, (Number(target.quantidadeAtual) || 0) - deductQty);
      const linkedTender = payload.licitacaoId
        ? tendersRef.current.find((t) => t.id === payload.licitacaoId)
        : undefined;

      let nextReservas = [...(target.reservas || [])];
      if (payload.consumirReserva && payload.licitacaoId) {
        let remainingToRelease = deductQty;
        nextReservas = nextReservas
          .map((r) => {
            if (r.licitacaoId !== payload.licitacaoId || remainingToRelease <= 0) return r;
            const used = Math.min(r.qtd, remainingToRelease);
            remainingToRelease -= used;
            return { ...r, qtd: r.qtd - used };
          })
          .filter((r) => r.qtd > 0);
      } else {
        const totalRes = nextReservas.reduce((acc, r) => acc + r.qtd, 0);
        if (totalRes > newQty) {
          let excess = totalRes - newQty;
          nextReservas = nextReservas
            .map((r) => {
              if (excess <= 0) return r;
              const cut = Math.min(r.qtd, excess);
              excess -= cut;
              return { ...r, qtd: r.qtd - cut };
            })
            .filter((r) => r.qtd > 0);
        }
      }

      const mov: InventoryMovement = {
        id: `mov-${Date.now()}`,
        tipo: "saida",
        motivo: payload.motivo,
        qtd: deductQty,
        licitacaoId: linkedTender?.id,
        numeroPregao: linkedTender?.numeroPregao,
        usuario: currentActorName,
        data: nowIso,
        observacao: payload.observacao,
      };

      const updatedItem: InventoryItem = {
        ...target,
        quantidadeAtual: newQty,
        reservas: nextReservas,
        ultimaAtualizacao: nowIso,
        movimentacoes: [mov, ...(target.movimentacoes || [])].slice(0, 200),
      };

      setInventory((prev) => prev.map((it) => (it.id === target.id ? updatedItem : it)));
      mirrorInventoryToSupabase(updatedItem);

      emitAuthAudit(
        linkedTender?.numeroPregao || "Estoque • Saída",
        `-${deductQty} ${target.unidade} de "${target.nome}" (${payload.motivo}). Saldo atual: ${newQty} ${target.unidade}.`,
        { modulo: "Estoque", operacao: "UPDATE", registro_id: target.id }
      );
      showToast(`Baixa de -${deductQty} ${target.unidade} registrada!`);
    },
    [currentActorName, emitAuthAudit, inventory, mirrorInventoryToSupabase, showToast, tendersRef]
  );

  const handleReserveStock = useCallback(
    (payload: StockReservePayload) => {
      const target = inventory.find((it) => it.id === payload.itemId);
      const tender = tendersRef.current.find((t) => t.id === payload.licitacaoId);
      if (!target || !tender || payload.qtd <= 0) return;

      const reservedTotal = (target.reservas || []).reduce(
        (acc, r) => acc + (Number(r.qtd) || 0),
        0
      );
      const available = Math.max(0, (Number(target.quantidadeAtual) || 0) - reservedTotal);
      const reserveQty = Math.min(Number(payload.qtd) || 0, available);
      if (reserveQty <= 0) {
        showToast("Não há saldo disponível para reserva neste material.", "error");
        return;
      }

      const nowIso = new Date().toISOString();
      const existingIdx = (target.reservas || []).findIndex(
        (r) => r.licitacaoId === tender.id
      );
      const nextReservas = [...(target.reservas || [])];
      if (existingIdx >= 0) {
        nextReservas[existingIdx] = {
          ...nextReservas[existingIdx],
          qtd: nextReservas[existingIdx].qtd + reserveQty,
          dataReserva: nowIso.slice(0, 10),
          observacao: payload.observacao || nextReservas[existingIdx].observacao,
        };
      } else {
        nextReservas.push({
          id: `res-${Date.now()}`,
          licitacaoId: tender.id,
          numeroPregao: tender.numeroPregao,
          orgao: tender.orgao,
          qtd: reserveQty,
          dataReserva: nowIso.slice(0, 10),
          observacao: payload.observacao,
        });
      }

      const mov: InventoryMovement = {
        id: `mov-${Date.now()}`,
        tipo: "reserva",
        motivo: "Reserva para Licitação",
        qtd: reserveQty,
        licitacaoId: tender.id,
        numeroPregao: tender.numeroPregao,
        usuario: currentActorName,
        data: nowIso,
        observacao: payload.observacao,
      };

      const updatedItem: InventoryItem = {
        ...target,
        reservas: nextReservas,
        ultimaAtualizacao: nowIso,
        movimentacoes: [mov, ...(target.movimentacoes || [])].slice(0, 200),
      };

      setInventory((prev) => prev.map((it) => (it.id === target.id ? updatedItem : it)));
      mirrorInventoryToSupabase(updatedItem);

      emitAuthAudit(
        tender.numeroPregao,
        `Reservou ${reserveQty} ${target.unidade} de "${target.nome}" no estoque para esta disputa.`,
        { modulo: "Estoque", operacao: "UPDATE", registro_id: target.id }
      );
      showToast(`${reserveQty} ${target.unidade} reservado(s) para ${tender.numeroPregao}!`);
    },
    [currentActorName, emitAuthAudit, inventory, mirrorInventoryToSupabase, showToast, tendersRef]
  );

  const handleReleaseReservation = useCallback(
    (itemId: string, reservationId: string) => {
      const target = inventory.find((it) => it.id === itemId);
      if (!target) return;
      const resObj = (target.reservas || []).find((r) => r.id === reservationId);
      if (!resObj) return;

      const nowIso = new Date().toISOString();
      const nextReservas = (target.reservas || []).filter((r) => r.id !== reservationId);
      const mov: InventoryMovement = {
        id: `mov-${Date.now()}`,
        tipo: "liberacao",
        motivo: "Liberação de Reserva",
        qtd: resObj.qtd,
        licitacaoId: resObj.licitacaoId,
        numeroPregao: resObj.numeroPregao,
        usuario: currentActorName,
        data: nowIso,
        observacao: "Reserva devolvida ao saldo disponível",
      };

      const updatedItem: InventoryItem = {
        ...target,
        reservas: nextReservas,
        ultimaAtualizacao: nowIso,
        movimentacoes: [mov, ...(target.movimentacoes || [])].slice(0, 200),
      };

      setInventory((prev) => prev.map((it) => (it.id === target.id ? updatedItem : it)));
      mirrorInventoryToSupabase(updatedItem);

      emitAuthAudit(
        resObj.numeroPregao,
        `Liberou reserva de ${resObj.qtd} ${target.unidade} de "${target.nome}" para saldo livre.`,
        { modulo: "Estoque", operacao: "UPDATE", registro_id: target.id }
      );
      showToast("Reserva liberada para o saldo disponível!", "info");
    },
    [currentActorName, emitAuthAudit, inventory, mirrorInventoryToSupabase, showToast]
  );

  const handleSaveCatalogMaterial = useCallback(
    (payload: CatalogMaterialSavePayload) => {
      const today = todayLocalISO();
      const matchKey = (payload.originalMaterialKey || payload.nome).trim().toLowerCase();
      const updatedSuppliers: Supplier[] = [];

      const nextList = suppliers.map((sup) => {
        const isSelected = payload.supplierIds.includes(sup.id);
        const existingMatchIdx = (sup.produtos || []).findIndex(
          (p) =>
            p.nome.trim().toLowerCase() === matchKey ||
            p.nome.trim().toLowerCase() === payload.nome.trim().toLowerCase()
        );

        let nextProdutos = [...(sup.produtos || [])];
        let changed = false;

        if (isSelected) {
          const chosenPrice = payload.perSupplierPrices?.[sup.id] ?? payload.preco;
          const entry = {
            id:
              existingMatchIdx >= 0
                ? nextProdutos[existingMatchIdx].id
                : `p-${Date.now()}-${sup.id.slice(-4)}`,
            nome: payload.nome,
            sku: payload.sku,
            unidade: payload.unidade,
            categoria: payload.categoria,
            prazoEntrega: payload.prazoEntrega,
            preco: Number(chosenPrice) || 0,
            dataCotacao: today,
            link: payload.link,
          };
          if (existingMatchIdx >= 0) {
            nextProdutos[existingMatchIdx] = entry;
          } else {
            nextProdutos = [entry, ...nextProdutos];
          }
          changed = true;
        } else if (payload.originalMaterialKey && existingMatchIdx >= 0) {
          nextProdutos = nextProdutos.filter((_, idx) => idx !== existingMatchIdx);
          changed = true;
        }

        if (changed) {
          const updatedSup = { ...sup, produtos: nextProdutos };
          updatedSuppliers.push(updatedSup);
          return updatedSup;
        }
        return sup;
      });

      setSuppliers(nextList);
      for (const sup of updatedSuppliers) {
        mirrorSupplierToSupabase(sup);
      }

      emitAuthAudit(
        "Catálogo de Materiais",
        `Vinculou "${payload.nome}" (${payload.unidade}) a ${payload.supplierIds.length} fornecedor(es).`,
        { modulo: "Fornecedores", operacao: "UPDATE" }
      );
      showToast(`Material "${payload.nome}" salvo e disponível com 1 clique na Cotação!`);
    },
    [emitAuthAudit, mirrorSupplierToSupabase, showToast, suppliers]
  );

  const handleAddSupplier = useCallback(
    (
      sup: Omit<Supplier, "id" | "produtos" | "ocorrencias">,
      initialProducts?: SupplierDraftProduct[]
    ) => {
      const today = todayLocalISO();
      const created: Supplier = {
        ...sup,
        id: `sup-${Date.now()}`,
        produtos: (initialProducts || []).map((ip, idx) => ({
          id: `p-${Date.now()}-${idx}`,
          nome: ip.nome,
          sku: ip.sku,
          unidade: ip.unidade,
          categoria: ip.categoria || sup.categoria,
          prazoEntrega: ip.prazoEntrega || sup.prazoEntrega,
          preco: ip.preco,
          dataCotacao: today,
          link: ip.link,
        })),
        ocorrencias: [],
      };
      setSuppliers((prev) => [created, ...prev]);
      mirrorSupplierToSupabase(created);
      emitAuthAudit(
        "Fornecedores",
        `Cadastrou fornecedor ${sup.nomeFantasia} com ${created.produtos.length} item(ns) no catálogo.`,
        { modulo: "Fornecedores", operacao: "CREATE", registro_id: created.id }
      );
      showToast("Fornecedor cadastrado e pronto para cotação!");
    },
    [emitAuthAudit, mirrorSupplierToSupabase, showToast]
  );

  const handleUpdateSupplier = useCallback(
    (supId: string, patch: Partial<Supplier>) => {
      const existing = suppliers.find((s) => s.id === supId);
      if (!existing) return;
      const updated: Supplier = { ...existing, ...patch };
      setSuppliers((prev) => prev.map((s) => (s.id === supId ? updated : s)));
      mirrorSupplierToSupabase(updated);
      emitAuthAudit("Fornecedores", `Atualizou dados do fornecedor ${supId}.`, {
        modulo: "Fornecedores",
        operacao: "UPDATE",
        registro_id: supId,
      });
      showToast("Dados do fornecedor atualizados!");
    },
    [emitAuthAudit, mirrorSupplierToSupabase, showToast, suppliers]
  );

  const handleDeleteSupplier = useCallback(
    (supId: string) => {
      setSuppliers((prev) => prev.filter((s) => s.id !== supId));
      if (supabaseUserIdRef.current) {
        void deleteSupplierInSupabase(supId).catch((e) =>
          showToast(
            e instanceof Error ? e.message : "Erro ao excluir fornecedor no Supabase.",
            "error"
          )
        );
      }
      emitAuthAudit("Fornecedores", `Removeu fornecedor ${supId}.`, {
        modulo: "Fornecedores",
        operacao: "DELETE",
        registro_id: supId,
      });
      showToast("Fornecedor excluído.", "info");
    },
    [emitAuthAudit, showToast, supabaseUserIdRef]
  );

  const handleAddProductToSupplier = useCallback(
    (supId: string, product: SupplierDraftProduct) => {
      const target = suppliers.find((s) => s.id === supId);
      if (!target) return;
      const nextProdutos = [
        ...target.produtos,
        {
          id: `p-${Date.now()}`,
          nome: product.nome,
          sku: product.sku,
          unidade: product.unidade,
          categoria: product.categoria || target.categoria,
          prazoEntrega: product.prazoEntrega || target.prazoEntrega,
          preco: product.preco,
          dataCotacao: todayLocalISO(),
          link: product.link,
        },
      ];
      const updated: Supplier = { ...target, produtos: nextProdutos };
      setSuppliers((prev) => prev.map((s) => (s.id === supId ? updated : s)));
      mirrorSupplierToSupabase(updated);
      showToast("Material salvo e disponível na Cotação!");
    },
    [mirrorSupplierToSupabase, showToast, suppliers]
  );

  const handleDeleteProductFromSupplier = useCallback(
    (supId: string, productId: string) => {
      const target = suppliers.find((s) => s.id === supId);
      if (!target) return;
      const nextProdutos = target.produtos.filter((p) => p.id !== productId);
      const updated: Supplier = { ...target, produtos: nextProdutos };
      setSuppliers((prev) => prev.map((s) => (s.id === supId ? updated : s)));
      mirrorSupplierToSupabase(updated);
      showToast("Material removido do fornecedor.", "info");
    },
    [mirrorSupplierToSupabase, showToast, suppliers]
  );

  const handleAddSupplierIncident = useCallback(
    (supId: string, tipo: string, obs: string) => {
      const target = suppliers.find((s) => s.id === supId);
      if (!target) return;
      const safeTipo: "atraso" | "avaria" | "elogio" =
        tipo === "avaria" || tipo === "elogio" ? tipo : "atraso";
      const nextOcorrencias = [
        ...(target.ocorrencias || []),
        {
          id: `oc-${Date.now()}`,
          tipo: safeTipo,
          data: todayLocalISO(),
          edital: "Registro Interno",
          observacao: obs,
        },
      ];
      const updated: Supplier = { ...target, ocorrencias: nextOcorrencias };
      setSuppliers((prev) => prev.map((s) => (s.id === supId ? updated : s)));
      mirrorSupplierToSupabase(updated);
      showToast("Ocorrência registrada no histórico do fornecedor.", "info");
    },
    [mirrorSupplierToSupabase, showToast, suppliers]
  );

  return {
    inventory,
    setInventory,
    suppliers,
    setSuppliers,
    lowStockCount,
    mirrorInventoryToSupabase,
    mirrorSupplierToSupabase,
    handleSaveInventoryItem,
    handleDeleteInventoryItem,
    handleStockEntry,
    handleStockExit,
    handleReserveStock,
    handleReleaseReservation,
    handleSaveCatalogMaterial,
    handleAddSupplier,
    handleUpdateSupplier,
    handleDeleteSupplier,
    handleAddProductToSupplier,
    handleDeleteProductFromSupplier,
    handleAddSupplierIncident,
  };
}
