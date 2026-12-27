import { useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import type { Order } from '@/types';
import { useCreateOrderRefund, useDecideOrderRefund, useRefundQuote, type OrderRefund, type RefundApproval } from './api';
import { canConfirmRefund, confirmedRefundApproval, refundableQuantity } from './refundRules';

export interface RefundFormProps {
  order: Order;
  mode: 'request' | 'manage';
  onClose: () => void;
  /** Блюдо, выбранное заранее (панель «Изменить» у официанта); пусто — остаток заказа. */
  initialItemId?: string;
}

/** What is returned, why and for how much: the same form for the panel, the phone and the till. */
export function useRefundForm({ order, mode, onClose, initialItemId }: RefundFormProps) {
  const push = useNotifications((state) => state.push);
  const t = useT();
  const [requestId, setRequestId] = useState(randomUUID);
  const [reason, setReason] = useState('');
  const [itemId, setItemId] = useState(initialItemId ?? '');
  const [quantity, setQuantity] = useState('1');
  const [approvalDraft, setApprovalDraft] = useState<{ version: string; value: RefundApproval }>();
  const eligible = order.items.filter((item) => refundableQuantity(item) > 0);
  const selected = eligible.find((item) => item.id === itemId);
  const maxQuantity = selected ? refundableQuantity(selected) : 0;
  const enteredQuantity = Number(quantity);
  const validSelection = !itemId || (Number.isInteger(enteredQuantity) && enteredQuantity >= 1 && enteredQuantity <= maxQuantity);
  const selection = itemId ? { itemId, quantity: enteredQuantity } : {};
  const quote = useRefundQuote(order.id, selection, validSelection);
  const mutation = useCreateOrderRefund(order.id, mode);
  const requesting = mode === 'request';
  const refund = validSelection && !quote.error ? quote.data : undefined;
  const approval = approvalDraft && approvalDraft.version === refund?.version ? approvalDraft.value : {};
  const canSubmit = !mutation.isPending && !!reason.trim() && !!refund && !quote.isFetching && (requesting || canConfirmRefund(refund, approval));

  function restart() {
    setApprovalDraft(undefined);
    setRequestId(randomUUID());
    mutation.reset();
  }

  async function submit() {
    if (!canSubmit || !refund) return;
    try {
      await mutation.mutateAsync({
        ...selection,
        reason: reason.trim(),
        requestId,
        quoteVersion: refund.version,
        approval: requesting ? undefined : confirmedRefundApproval(approval),
      });
      push({ message: t(requesting ? 'Заявка на возврат отправлена' : 'Возврат оформлен'), type: 'success', at: new Date().toISOString() });
      onClose();
    } catch {
      // The draft stays; the sum may have changed under it.
      void quote.refetch();
    }
  }

  return {
    label: requesting ? 'Запросить возврат' : 'Оформить возврат',
    requesting, eligible, itemId, maxQuantity, quantity, reason, setReason, refund, approval, canSubmit, submit,
    selectItem: (value: string) => { setItemId(value); setQuantity('1'); restart(); },
    changeQuantity: (value: string) => { setQuantity(value); restart(); },
    setApproval: (value: RefundApproval) => { if (refund) setApprovalDraft({ version: refund.version, value }); },
    calculating: validSelection && quote.isFetching,
    quoteError: validSelection ? quote.error : null,
    retryQuote: () => void quote.refetch(),
    saving: mutation.isPending,
    saveError: mutation.error,
    close: () => { if (!mutation.isPending) onClose(); },
  };
}

/** The administrator's or the till's answer to a request. */
export function useRefundReview(refund: OrderRefund, onClose: () => void, onDone: () => void) {
  const [approval, setApproval] = useState<RefundApproval>({});
  const mutation = useDecideOrderRefund(refund.id);
  const push = useNotifications((state) => state.push);
  const t = useT();

  async function decide(decision: 'approve' | 'reject') {
    try {
      await mutation.mutateAsync({ decision, approval: decision === 'approve' ? confirmedRefundApproval(approval) : undefined });
      push({ message: t(decision === 'approve' ? 'Возврат оформлен' : 'Заявка на возврат отклонена'), type: 'success', at: new Date().toISOString() });
      onDone();
    } catch {
      // The request stays open so the error can be read.
    }
  }

  return {
    approval, setApproval, decide,
    saving: mutation.isPending,
    /** Which answer is on its way. */
    deciding: mutation.isPending ? mutation.variables?.decision : undefined,
    saveError: mutation.error,
    canApprove: !mutation.isPending && canConfirmRefund(refund, approval),
    close: () => { if (!mutation.isPending) onClose(); },
  };
}
