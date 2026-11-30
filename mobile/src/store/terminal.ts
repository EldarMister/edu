import { create } from 'zustand';

export type TerminalWarehouseView = 'supplies' | 'inventory';

/**
 * Общее состояние терминала, которое в PWA живёт в WaiterApp:
 * «Все заказы» (реестр вместо моих активных) включается и из меню «Функции».
 */
type TerminalUiState = {
  showAllOrders: boolean;
  warehouseTarget: { userId: string; view: TerminalWarehouseView } | null;
  setShowAllOrders: (value: boolean) => void;
};

export const useTerminalUi = create<TerminalUiState>((set) => ({
  showAllOrders: false,
  warehouseTarget: null,
  setShowAllOrders: (showAllOrders) => set({ showAllOrders }),
}));
