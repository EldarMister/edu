import React from 'react';
import { create } from 'zustand';
import type { RootStackParamList } from '@/navigation/types';

export type TerminalWarehouseView = 'supplies' | 'inventory';
/** A page of the cash desk's back office (PWA /office?section=…&view=…). */
export type OfficeTarget = Pick<NonNullable<RootStackParamList['Admin']>, 'section' | 'view'>;

/**
 * Общее состояние терминала, которое в PWA живёт в WaiterApp:
 * «Все заказы» (реестр вместо моих активных) включается и из меню «Функции».
 */
type TerminalUiState = {
  showAllOrders: boolean;
  /** Открытые оплаты и разделения счёта (PWA WaiterApp paymentOrder / splitOrder). */
  checkoutOpen: number;
  warehouseTarget: { userId: string; view: TerminalWarehouseView; importInvoice?: boolean } | null;
  /** The back-office page the cash desk is opening; RootNavigator hands it to the office and clears it. */
  officeTarget: ({ userId: string } & OfficeTarget) | null;
  /** An order whose notification was opened in the back office: the cash desk opens it on the way back. */
  orderTarget: { userId: string; orderId?: string } | null;
  /** The phone menu opens with its cart: the picked table has an order and dishes that are not sent yet (PWA showCart). */
  cartRequested: boolean;
  setShowAllOrders: (value: boolean) => void;
};

export const useTerminalUi = create<TerminalUiState>((set) => ({
  showAllOrders: false,
  checkoutOpen: 0,
  warehouseTarget: null,
  officeTarget: null,
  orderTarget: null,
  cartRequested: false,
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
