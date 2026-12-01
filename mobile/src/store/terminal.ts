import React from 'react';
import { create } from 'zustand';

export type TerminalWarehouseView = 'supplies' | 'inventory';

/**
 * Общее состояние терминала, которое в PWA живёт в WaiterApp:
 * «Все заказы» (реестр вместо моих активных) включается и из меню «Функции».
 */
type TerminalUiState = {
  showAllOrders: boolean;
  /** Открытые оплаты и разделения счёта (PWA WaiterApp paymentOrder / splitOrder). */
  checkoutOpen: number;
  warehouseTarget: { userId: string; view: TerminalWarehouseView; importInvoice?: boolean } | null;
  setShowAllOrders: (value: boolean) => void;
};

export const useTerminalUi = create<TerminalUiState>((set) => ({
  showAllOrders: false,
  checkoutOpen: 0,
  warehouseTarget: null,
  setShowAllOrders: (showAllOrders) => set({ showAllOrders }),
}));

/** Marks a payment or bill split as open while `active`; the cash shift prompt waits for it like PWA promptOnEntry. */
export function useTerminalCheckoutOpen(active: boolean) {
  React.useEffect(() => {
    if (!active) return;
    useTerminalUi.setState((state) => ({ checkoutOpen: state.checkoutOpen + 1 }));
    return () => useTerminalUi.setState((state) => ({ checkoutOpen: Math.max(0, state.checkoutOpen - 1) }));
  }, [active]);
}
