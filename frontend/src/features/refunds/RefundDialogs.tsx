import { Modal } from '@/components/Modal';
import { Select } from '@/components/Select';
import { apiError } from '@/lib/api';
import { displayOrderNumber, money, orderItemDisplayName, paymentMethodLabel } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { OrderRefund, RefundApproval, RefundQuote } from './api';
import { TillRefundForm, TillRefundReview } from './TillRefund';
import { refundByMethod, useRefundForm, useRefundReview, type RefundFormProps } from './useRefundForm';

/** On the till the same dialogs are drawn in its flat tiles. */
const onTill = () => document.documentElement.hasAttribute('data-pos');

function ConfirmationFields({ fiscal, monetary, hasItems, value, onChange, disabled }: {
  fiscal: boolean;
  monetary: boolean;
  hasItems: boolean;
  value: RefundApproval;
  onChange: (next: RefundApproval) => void;
  disabled: boolean;
}) {
  const t = useT();
  return (
    <fieldset className="space-y-3 text-sm" disabled={disabled}>
      {monetary && <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
          checked={value.fundsReturned ?? false} onChange={(event) => onChange({ ...value, fundsReturned: event.target.checked })} />
        {t('Деньги возвращены гостю указанными способами')}
      </label>}
      {fiscal && <label className="grid gap-1.5">
        {t('Номер чека возврата ККМ')}
        <input className="input" value={value.fiscalRefundReference ?? ''} maxLength={120}
          onChange={(event) => onChange({ ...value, fiscalRefundReference: event.target.value })} />
        <span className="text-text-muted">{t('Проведите фискальный возврат на ККМ и укажите номер полученного чека.')}</span>
      </label>}
      {hasItems && <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
          checked={value.restockGoods ?? false} onChange={(event) => onChange({ ...value, restockGoods: event.target.checked })} />
        {t('Вернуть на склад пригодные к продаже товары')}
      </label>}
      {hasItems && <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
          checked={value.restockIngredients ?? false} onChange={(event) => onChange({ ...value, restockIngredients: event.target.checked })} />
        <span>
          {t('Вернуть на склад и ингредиенты блюд')}
          <span className="block text-text-muted">{t('Если блюдо не готовили или его не съели: склад вернётся как до продажи, по себестоимости момента продажи.')}</span>
        </span>
      </label>}
    </fieldset>
  );
}

function RefundAmount({ refund }: { refund: Pick<RefundQuote, 'amount' | 'paymentParts'> }) {
  const t = useT();
  return <div className="space-y-2 rounded-xl border border-border bg-background px-3 py-2 text-sm">
    <div className="flex justify-between gap-2 font-semibold">
      <span>{t('К возврату')}</span><span>{money(refund.amount)}</span>
    </div>
    {refundByMethod(refund).map(([method, amount]) => <div key={method} className="flex justify-between gap-2 text-text-secondary">
      <span>{t(paymentMethodLabel(method))}</span><span>{money(amount)}</span>
    </div>)}
  </div>;
}

export function OrderRefundForm(props: RefundFormProps) {
  return onTill() ? <TillRefundForm {...props} /> : <PlainRefundForm {...props} />;
}

function PlainRefundForm(props: RefundFormProps) {
  const t = useT();
  const { label, requesting, eligible, itemId, maxQuantity, quantity, reason, setReason, refund, approval, canSubmit, submit,
    selectItem, changeQuantity, setApproval, calculating, quoteError, saving, saveError, close } = useRefundForm(props);
  return <Modal open kind="screen" title={label} onClose={close} panelClassName="receipt-modal max-w-lg"
    footer={<div className="flex flex-wrap justify-end gap-2">
      <button type="button" disabled={saving} className="btn-secondary btn-md" onClick={close}>{t('Отмена')}</button>
      <button type="button" disabled={!canSubmit} className="btn-primary btn-md" onClick={() => void submit()}>
        {saving ? t('Сохраняем…') : label}
      </button>
    </div>}>
    <div className="space-y-4">
      <fieldset disabled={saving} className="min-w-0 space-y-3 text-sm">
        <div className="grid gap-1.5">
          <span>{t('Что вернуть')}</span>
          <Select ariaLabel={t('Что вернуть')} className="h-9 w-full" value={itemId} onChange={selectItem}
            options={[{ value: '', label: t('Весь остаток заказа') }, ...eligible.map((item) => ({
              value: item.id, label: orderItemDisplayName(item),
            }))]} />
        </div>
        {itemId && <label className="grid gap-1.5">
          {t('Количество для возврата')}
          <input className="input" type="number" min={1} max={maxQuantity} step={1} value={quantity}
            onChange={(event) => changeQuantity(event.target.value)} />
          <span className="text-text-muted">{t('Доступно для возврата')} · {maxQuantity}</span>
        </label>}
        <label className="grid gap-1.5">
          {t('Причина возврата')}
          <textarea className="input min-h-20 py-2" value={reason} maxLength={300} required
            onChange={(event) => setReason(event.target.value)} />
        </label>
      </fieldset>
      {calculating && <p role="status" className="text-sm text-text-muted">{t('Рассчитываем сумму возврата…')}</p>}
      {!!quoteError && <p role="alert" className="text-sm text-danger">{apiError(quoteError)}</p>}
      {refund && <RefundAmount refund={refund} />}
      {!requesting && refund && <ConfirmationFields
        fiscal={refund.requireFiscalReference} monetary={!!refund.paymentParts.length} hasItems={!!refund.items.length}
        value={approval} onChange={setApproval} disabled={saving || calculating} />}
      {!!saveError && <p role="alert" className="text-sm text-danger">{apiError(saveError)}</p>}
    </div>
  </Modal>;
}

interface RefundReviewProps { refund: OrderRefund; onClose: () => void; onDone: () => void }

export function ReviewOrderRefund(props: RefundReviewProps) {
  return onTill() ? <TillRefundReview {...props} /> : <PlainRefundReview {...props} />;
}

function PlainRefundReview({ refund, onClose, onDone }: RefundReviewProps) {
  const t = useT();
  const { approval, setApproval, decide, saving, saveError, canApprove, close } = useRefundReview(refund, onClose, onDone);

  return <Modal open kind="screen" title={t('Заявка на возврат') + ' · ' + displayOrderNumber(refund.orderNumber)} onClose={close}
    panelClassName="receipt-modal max-w-lg"
    footer={<div className="flex flex-wrap justify-end gap-2">
      <button type="button" disabled={saving} className="btn-secondary btn-md" onClick={close}>{t('Назад')}</button>
      <button type="button" className="btn-secondary btn-md text-danger" disabled={saving} onClick={() => void decide('reject')}>{t('Отклонить')}</button>
      <button type="button" className="btn-primary btn-md" disabled={!canApprove}
        onClick={() => void decide('approve')}>{t('Подтвердить возврат')}</button>
    </div>}>
    <div className="space-y-3">
      <p className="text-sm text-text-muted">{refund.requestedByName} · {refund.source === 'delivery' ? t('Доставка') : t('Стол') + ' ' + refund.tableNumber}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{refund.reason}</p>
      <p className="text-sm font-medium">{t(refund.itemId ? 'Возврат позиции' : 'Возврат остатка заказа')}</p>
      {!!refund.items.length && <ul className="space-y-1 text-sm text-text-secondary">
        {refund.items.map((item) => <li key={item.itemId}>{item.quantity} × {item.name}</li>)}
      </ul>}
      <RefundAmount refund={refund} />
      <ConfirmationFields fiscal={refund.requireFiscalReference} monetary={!!refund.paymentParts.length}
        hasItems={!!refund.items.length} value={approval} onChange={setApproval} disabled={saving} />
      {!!saveError && <p role="alert" className="text-sm text-danger">{apiError(saveError)}</p>}
    </div>
  </Modal>;
}
