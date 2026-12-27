import { useId, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Modal } from '@/components/Modal';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import type { Purchase } from './api';
import { balanceMoney } from './balance-format';
import { inventoryTimeDisplay } from './inventory-time';
import { useReconcilePurchase } from './purchase-settlement-api';
import { useLeaveQuestion } from '@/components/LeaveFormQuestion';

export function PurchaseSettlementPanel({ purchase, canReconcile, onReconciled }: {
  purchase: Purchase;
  canReconcile: boolean;
  onReconciled: () => void;
}) {
  const [open, setOpen] = useState(false);
  const historical = purchase.payments?.filter(payment => payment.reversedAt || payment.note) ?? [];
  return <>
    {purchase.paymentStatus === 'untracked' && <div className="space-y-2">
      <p className="text-sm text-text-muted">По этой поставке нет подтверждённых данных об оплате.</p>
      {canReconcile && <button type="button" className="supply-payment-add" onClick={() => setOpen(true)}>Сверить оплату</button>}
    </div>}
    {!!purchase.returnedAmount && <p className="mt-2 text-sm text-text-muted">
      Возвращено поставщику на {balanceMoney(purchase.returnedAmount)}
      {!!purchase.creditAmount && `. Поставщик должен вам ${balanceMoney(purchase.creditAmount)}`}
    </p>}
    {purchase.reconciliation && <p className="mt-2 text-xs text-text-muted">
      Сверка {inventoryTimeDisplay(purchase.reconciliation.createdAt)} · {balanceMoney(purchase.reconciliation.paidAmount)}
      {' · '}{purchase.reconciliation.description}
      {purchase.reconciliation.userName && ' · ' + purchase.reconciliation.userName}
    </p>}
    {!!historical.length && <details className="mt-2 space-y-2 text-xs text-text-muted">
      <summary className="cursor-pointer text-primary">История платежей</summary>
      {historical.map(payment => <div key={payment.id}>
        <p>{inventoryTimeDisplay(payment.occurredAt)} · {payment.accountName} · {balanceMoney(payment.amount)}
          {payment.actorName && ' · ' + payment.actorName}</p>
        {payment.note && <p>{payment.note}</p>}
        {payment.reversedAt && <p>Отменён {inventoryTimeDisplay(payment.reversedAt)}{payment.reversalReason && ' · ' + payment.reversalReason}</p>}
      </div>)}
    </details>}
    {open && createPortal(<ReconcileDialog purchase={purchase} onClose={() => setOpen(false)}
      onSaved={() => { setOpen(false); onReconciled(); }} />, document.body)}
  </>;
}

function ReconcileDialog({ purchase, onClose, onSaved }: { purchase: Purchase; onClose: () => void; onSaved: () => void }) {
  const formId = useId();
  const [paid, setPaid] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const dirty = !!paid || !!reason;
  const { markSaved } = useEditorDirty(dirty);
  const reconcile = useReconcilePurchase(purchase.id);
  const push = useNotifications(state => state.push);
  const pending = reconcile.isPending;

  const { leave, question } = useLeaveQuestion(dirty);
  function close() {
    if (!pending) leave(() => { markSaved(); onClose(); });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !reason.trim()) return;
    setError('');
    try {
      await reconcile.mutateAsync({ paidAmount: Number(paid), reason: reason.trim() });
      push({ type: 'success', at: new Date().toISOString(), message: 'Оплата сверена' });
      markSaved();
      onSaved();
    } catch (failure) {
      setError(apiError(failure));
    }
  }

  return <><Modal open kind="screen" title="Сверка оплаты" onClose={close} panelClassName="max-w-md" footer={
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="btn-secondary btn-sm" onClick={close} disabled={pending}>Закрыть</button>
      <button type="submit" form={formId} className="btn-primary btn-sm" disabled={pending}>{pending ? 'Сохранение…' : 'Сохранить'}</button>
    </div>}>
    <form id={formId} onSubmit={submit} className="space-y-4 text-sm">
      <p>Укажите, сколько уже оплатили по документам. Сверка фиксирует историю оплаты без движения денег по счетам.</p>
      <label className="block space-y-1"><span>Подтверждённая сумма, сом</span><input className="input w-full" type="number"
        min="0" max={purchase.totalAmount} step="0.01" inputMode="decimal" required disabled={pending} value={paid}
        onChange={event => setPaid(event.target.value)} /></label>
      <label className="block space-y-1"><span>Основание сверки</span>
        <textarea className="input min-h-20 w-full" required maxLength={500} disabled={pending} value={reason}
          onChange={event => setReason(event.target.value)} />
      </label>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </form>
  </Modal>{question}</>;
}
