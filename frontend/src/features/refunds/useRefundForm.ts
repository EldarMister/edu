import { useState } from 'react';
import { clientId } from '@/lib/id';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import type { Order } from '@/types';
import { useCreateOrderRefund, useDecideOrderRefund, useRefundQuote, type OrderRefund, type RefundApproval, type RefundQuote } from './api';

export function canConfirmRefund(refund: Pick<RefundQuote, 'requireFiscalReference' | 'paymentParts'>, approval: RefundApproval) {
  return (!refund.paymentParts.length || approval.fundsReturned === true)
    && (!refund.requireFiscalReference || !!approval.fiscalRefundReference?.trim());
}

/** Money of a refund by the way it was paid. */
export function refundByMethod(refund: Pick<RefundQuote, 'paymentParts'>) {
  const perMethod = new Map<string, number>();
  for (const part of refund.paymentParts) perMethod.set(part.method, (perMethod.get(part.method) ?? 0) + Number(part.amount));
  return [...perMethod];
}

export interface RefundFormProps {
  order: Order;
  mode: 'request' | 'manage';
  onClose: () => void;
  /** Блюдо, выбранное заранее (панель «Изменить» у официанта); пусто — остаток заказа. */
  initialItemId?: string;
}

/** What is returned, why and for how much: the same form for the panel and for the till. */
export function useRefundForm({ order, mode, onClose, initialItemId }: RefundFormProps) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const [requestId, refreshRequestId] = useState(clientId);
  const [reason, setReason] = useState('');
  const [itemId, setItemId] = useState(initialItemId ?? '');
  const [quantity, setQuantity] = useState('1');
  const [approvalDraft, setApprovalDraft] = useState<{ version: string; value: RefundApproval }>();
  const eligible = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled'
    && item.quantity > (item.refundedQuantity ?? 0));
  const selected = eligible.find((item) => item.id === itemId);
  const maxQuantity = selected ? selected.quantity - (selected.refundedQuantity ?? 0) : 0;
  const enteredQuantity = Number(quantity);
  const validSelection = !itemId || !!selected && Number.isInteger(enteredQuantity) && enteredQuantity >= 1 && enteredQuantity <= maxQuantity;
  const selection = itemId ? { itemId, quantity: enteredQuantity } : {};
  const quote = useRefundQuote(order.id, selection, validSelection);
  const mutation = useCreateOrderRefund(order.id, mode);
  const requesting = mode === 'request';
  const refund = validSelection && !quote.error ? quote.data : undefined;
  const approval = approvalDraft && approvalDraft.version === refund?.version ? approvalDraft.value : {};
  const canSubmit = !mutation.isPending && !!reason.trim() && !!refund && !quote.isFetching && (requesting || canConfirmRefund(refund, approval));

  function restart() {
    setApprovalDraft(undefined);
    refreshRequestId(clientId());
    mutation.reset();
  }

  async function submit() {
    if (!canSubmit || !refund) return;
    try {
      await mutation.mutateAsync({ ...selection, reason: reason.trim(), requestId, quoteVersion: refund.version,
        approval: requesting ? undefined : approval });
      push({ message: t(requesting ? 'Заявка на возврат отправлена' : 'Возврат оформлен'), at: new Date().toISOString(), type: 'success' });
      onClose();
    } catch {
      // Keep the draft and show the API error inside the dialog.
    }
  }

  return {
    label: t(requesting ? 'Запросить возврат' : 'Оформить возврат'),
    requesting, eligible, itemId, maxQuantity, quantity, reason, setReason, refund, approval, canSubmit, submit,
    selectItem: (value: string) => { setItemId(value); setQuantity('1'); restart(); },
    changeQuantity: (value: string) => { setQuantity(value); restart(); },
    setApproval: (value: RefundApproval) => { if (refund) setApprovalDraft({ version: refund.version, value }); },
    calculating: validSelection && quote.isFetching,
    quoteError: validSelection ? quote.error : null,
    saving: mutation.isPending,
    saveError: mutation.error,
    close: () => { if (!mutation.isPending) onClose(); },
  };
}

/** The administrator's or the till's answer to a request. */
export function useRefundReview(refund: OrderRefund, onClose: () => void, onDone: () => void) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const [approval, setApproval] = useState<RefundApproval>({});
  const mutation = useDecideOrderRefund(refund.id);

  async function decide(decision: 'approve' | 'reject') {
    try {
      await mutation.mutateAsync({ decision, approval: decision === 'approve' ? approval : undefined });
      push({ message: t(decision === 'approve' ? 'Возврат оформлен' : 'Заявка на возврат отклонена'),
        at: new Date().toISOString(), type: 'success' });
      onDone();
    } catch {
      // Leave the request open if the decision could not be saved.
    }
  }

  return {
    approval, setApproval, decide, saving: mutation.isPending, saveError: mutation.error,
    canApprove: !mutation.isPending && canConfirmRefund(refund, approval),
    close: () => { if (!mutation.isPending) onClose(); },
  };
}
