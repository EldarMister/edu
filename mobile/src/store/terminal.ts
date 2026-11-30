import { create } from 'zustand';

/**
 * Общее состояние терминала, которое в PWA живёт в WaiterApp:
 * «Все заказы» (реестр вместо моих активных) включается и из меню «Функции».
 */
type TerminalUiState = {
  showAllOrders: boolean;
  setShowAllOrders: (value: boolean) => void;
};

export const useTerminalUi = create<TerminalUiState>((set) => ({
  showAllOrders: false,
  setShowAllOrders: (showAllOrders) => set({ showAllOrders }),
}));
