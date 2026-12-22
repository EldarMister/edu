import { useLayoutEffect } from 'react';
import { create } from 'zustand';

/**
 * Признак, что у официанта открыт «Личный кабинет» (внутренний экран вкладки
 * «Профиль», не отдельный маршрут). PttOverlay прячет кнопку рации, пока кабинет
 * открыт. Остальные экраны (меню, подробный заказ) определяются по навигации.
 */
type RadioVisibilityState = {
  cabinetOpen: boolean;
  shiftGateOpen: boolean;
  adminTablesOpen: boolean;
  blockingOverlays: number;
  /** Lift of the radio button above the bottom of the screen for a page with its own bar there; null — the usual place. */
  floatingBottom: number | null;
  setCabinetOpen: (open: boolean) => void;
  setShiftGateOpen: (open: boolean) => void;
};

export const useRadioVisibility = create<RadioVisibilityState>((set) => ({
  cabinetOpen: false,
  shiftGateOpen: false,
  adminTablesOpen: false,
  blockingOverlays: 0,
  floatingBottom: null,
  setCabinetOpen: (cabinetOpen) => set({ cabinetOpen }),
  setShiftGateOpen: (shiftGateOpen) => set({ shiftGateOpen }),
}));

/** PWA --edu-ptt-floating-bottom set by a page: the radio button stands above its bottom bar, not on it. */
export function useRadioFloatingBottom(value: number | null) {
  useLayoutEffect(() => {
    if (value == null) return;
    useRadioVisibility.setState({ floatingBottom: value });
    return () => useRadioVisibility.setState({ floatingBottom: null });
  }, [value]);
}

/** Tracks overlays outside the shared BottomPanel lifecycle. */
export function useRadioOverlayBlocker(open: boolean) {
  useLayoutEffect(() => {
    if (!open) return;
    useRadioVisibility.setState(state => ({ blockingOverlays: state.blockingOverlays + 1 }));
    return () => {
      useRadioVisibility.setState(state => ({ blockingOverlays: state.blockingOverlays - 1 }));
    };
  }, [open]);
}
