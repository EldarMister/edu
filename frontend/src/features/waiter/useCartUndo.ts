import { useMemo } from 'react';
import { useT } from '@/lib/i18n';
import { isWideTerminal } from '@/lib/terminal-layout';
import { useNotifications } from '@/store/notifications';
import type { CartLine } from '@/types';
import { cartLineKey, cartLineName, useCart } from './cart';

/** Taking a dish away or emptying the cart happens at once, with no question: on a phone «Вернуть» stands on the screen for a while. */
export function useCartUndo() {
  const t = useT();
  const push = useNotifications((state) => state.push);
  return useMemo(() => {
    const undoable = (message: string, take: () => void) => {
      const before = useCart.getState();
      take();
      const after = useCart.getState();
      const kept = new Set(after.lines.map(cartLineKey));
      const removed = before.lines.flatMap((line, index) => kept.has(cartLineKey(line)) ? [] : [{ line, index }]);
      if (!removed.length || !before.target || isWideTerminal()) return;
      const { target, comment, editingOrderId } = before;
      push({
        message, type: 'info', at: new Date().toISOString(),
        action: { label: 'Вернуть', run: () => useCart.getState().putBack(target, removed, comment, editingOrderId) },
      });
    };
    return {
      dec(lineKey: string) {
        const line = useCart.getState().lines.find((row: CartLine) => cartLineKey(row) === lineKey);
        if (!line || line.quantity > 1) useCart.getState().dec(lineKey);
        else undoable(`${t('Убрано')}: ${cartLineName(line)}`, () => useCart.getState().dec(lineKey));
      },
      clear: () => undoable(t('Корзина очищена'), () => useCart.getState().clear()),
    };
  }, [push, t]);
}
