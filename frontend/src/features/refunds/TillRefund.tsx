import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { displayOrderNumber, money, orderItemDisplayName, paymentMethodLabel, timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Order } from '@/types';
import { useRefundHistory, useTillRefundMode, type OrderRefund, type RefundApproval, type RefundQuote } from './api';
import { isWaiterRefundDay } from './refundDay';
import { REFUND_STATUS_LABELS } from './refund-labels';
import { refundByMethod, useRefundForm, useRefundReview, type RefundFormProps } from './useRefundForm';

const REASONS = ['Гость отказался', 'Ошибка в заказе', 'Гостю не понравилось', 'Другое'] as const;
const PANEL = 'receipt-modal max-w-2xl';

/** «Возврат» of a check on the till: the form at once, or what was already returned and asked for. */
export function TillRefunds({ order, onClose }: { order: Order; onClose: () => void }) {
  const t = useT();
  const mode = useTillRefundMode() ?? 'request';
  const history = useRefundHistory(order.id);
  const [step, setStep] = useState<'list' | 'form' | 'review'>('list');
  const pending = history.data?.find((refund) => refund.status === 'pending');
  const refundable = history.isSuccess && !pending && order.paymentStatus !== 'refunded' && order.paymentStatus !== 'cancelled'
    && (mode === 'manage' || isWaiterRefundDay(order));
  if (refundable && (step === 'form' || !history.data.length)) return <TillRefundForm order={order} mode={mode} onClose={onClose} />;
  if (step === 'review' && pending) return <TillRefundReview refund={pending} onClose={() => setStep('list')} onDone={onClose} />;

  return <Modal open kind="screen" title={`${t('Возврат')} · ${displayOrderNumber(order.orderNumber)}`} onClose={onClose} panelClassName={PANEL}
    footer={<div className="pos-refund-actions">
      <button type="button" className="pos-tile" onClick={onClose}>{t('Закрыть')}</button>
      {refundable && <button type="button" className="pos-tile pos-tile--accent" onClick={() => setStep('form')}>
        {t(mode === 'request' ? 'Запросить ещё возврат' : 'Оформить ещё возврат')}</button>}
      {pending && mode === 'manage' && <button type="button" className="pos-tile pos-tile--accent" onClick={() => setStep('review')}>
        {t('Рассмотреть заявку')}</button>}
    </div>}>
    {history.isPending && <Spinner className="mx-auto my-6 h-6 w-6" />}
    {history.error && <div className="space-y-2">
      <p role="alert" className="text-danger">{apiError(history.error)}</p>
      <button type="button" className="pos-tile" onClick={() => void history.refetch()}>{t('Повторить')}</button>
    </div>}
    {!!history.data?.length && <ul className="pos-refund-list">
      {history.data.map((refund) => <li key={refund.id} data-status={refund.status}>
        <span className="pos-refund-state">{t(REFUND_STATUS_LABELS[refund.status])}</span>
        <strong>{money(refund.amount)}</strong>
        <span className="pos-refund-note">{refundSubject(refund, t)}</span>
        <span className="pos-refund-note">{refund.reason}</span>
        <span className="pos-refund-note">{refund.requestedByName} · {timeHM(refund.createdAt)}
          {refund.decidedByName && refund.decidedAt && refund.decidedByName !== refund.requestedByName
            && ` → ${refund.decidedByName} · ${timeHM(refund.decidedAt)}`}</span>
        {refund.fiscalRefundReference && <span className="pos-refund-note">{t('Номер чека возврата ККМ')} · {refund.fiscalRefundReference}</span>}
      </li>)}
    </ul>}
  </Modal>;
}

function refundSubject(refund: OrderRefund, t: ReturnType<typeof useT>) {
  const [item] = refund.items;
  return refund.itemId && item ? `${item.quantity} × ${item.name}` : t('Возврат остатка заказа');
}

export function TillRefundForm(props: RefundFormProps) {
  const t = useT();
  const { order } = props;
  const form = useRefundForm(props);
  const { requesting, eligible, itemId, maxQuantity, refund, approval, saving } = form;
  const [choice, setChoice] = useState<(typeof REASONS)[number]>();
  const count = Number(form.quantity);
  const missing = !form.reason.trim() ? choice === 'Другое' ? 'Укажите причину' : 'Выберите причину возврата'
    : !requesting && refund && !form.canSubmit && !form.calculating && !saving
      ? refund.requireFiscalReference && !approval.fiscalRefundReference?.trim() ? 'Укажите номер чека возврата ККМ' : 'Отметьте, что деньги возвращены гостю'
      : undefined;
  const tile = (chosen: boolean) => `pos-tile${chosen ? ' pos-tile--accent' : ''}`;

  return <Modal open kind="screen" title={`${form.label} · ${displayOrderNumber(order.orderNumber)}`} onClose={form.close} panelClassName={PANEL}
    footer={<>
      {form.saveError ? <p role="alert" className="pos-refund-missing text-danger">{apiError(form.saveError)}</p>
        : missing && refund && <p className="pos-refund-missing">{t(missing)}</p>}
      <div className="pos-refund-actions">
        <button type="button" className="pos-tile" disabled={saving} onClick={form.close}>{t('Отмена')}</button>
        <button type="button" className={`pos-tile ${requesting ? 'pos-tile--accent' : 'pos-tile--green'}`} disabled={!form.canSubmit} onClick={() => void form.submit()}>
          {saving ? t('Сохраняем…') : t(requesting ? 'Отправить заявку' : 'Вернуть деньги')}</button>
      </div>
    </>}>
    <fieldset disabled={saving} className="pos-refund">
      <h4 className="pos-menu-group">{t('Что вернуть')}</h4>
      <div role="group" aria-label={t('Что вернуть')} className="pos-people">
        <button type="button" aria-pressed={!itemId} className={tile(!itemId)} onClick={() => { if (itemId) form.selectItem(''); }}>
          {t('Весь остаток заказа')}</button>
        {eligible.map((item) => {
          const left = item.quantity - (item.refundedQuantity ?? 0);
          return <button key={item.id} type="button" aria-pressed={item.id === itemId} className={tile(item.id === itemId)}
            onClick={() => { if (item.id !== itemId) form.selectItem(item.id); }}>{orderItemDisplayName(item)}{left > 1 && ` × ${left}`}</button>;
        })}
      </div>
      {itemId && maxQuantity > 1 && <div className="pos-refund-count">
        <span>{t('Количество для возврата')}</span>
        <div className="pos-pick-count">
          <button type="button" aria-label={t('Меньше')} disabled={count <= 1} onClick={() => form.changeQuantity(String(count - 1))}>−</button>
          <output>{count} / {maxQuantity}</output>
          <button type="button" aria-label={t('Больше')} disabled={count >= maxQuantity} onClick={() => form.changeQuantity(String(count + 1))}>+</button>
        </div>
      </div>}

      <h4 className="pos-menu-group">{t('Причина возврата')}</h4>
      <div role="group" aria-label={t('Причина возврата')} className="pos-people pos-refund-reasons">
        {REASONS.map((reason) => <button key={reason} type="button" aria-pressed={choice === reason} className={tile(choice === reason)}
          onClick={() => { if (choice !== reason) { setChoice(reason); form.setReason(reason === 'Другое' ? '' : reason); } }}>{t(reason)}</button>)}
      </div>
      {choice === 'Другое' && <input className="input" autoFocus aria-label={t('Укажите причину')} placeholder={t('Укажите причину')} maxLength={300}
        value={form.reason} onChange={(event) => form.setReason(event.target.value)} />}

      {form.quoteError ? <p role="alert" className="text-danger">{apiError(form.quoteError)}</p> : <TillRefundAmount refund={refund} />}
      {!requesting && refund && <TillConfirmation refund={refund} value={approval} onChange={form.setApproval} disabled={form.calculating} />}
      {requesting && <p className="pos-refund-note">{t('Деньги возвращают гостю после подтверждения администратора.')}</p>}
    </fieldset>
  </Modal>;
}

export function TillRefundReview({ refund, onClose, onDone }: { refund: OrderRefund; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const { approval, setApproval, decide, saving, saveError, canApprove, close } = useRefundReview(refund, onClose, onDone);
  return <Modal open kind="screen" title={`${t('Заявка на возврат')} · ${displayOrderNumber(refund.orderNumber)}`} onClose={close} panelClassName={PANEL}
    footer={<>{!!saveError && <p role="alert" className="pos-refund-missing text-danger">{apiError(saveError)}</p>}<div className="pos-refund-actions">
      <button type="button" className="pos-tile" disabled={saving} onClick={close}>{t('Назад')}</button>
      <button type="button" className="pos-tile pos-tile--red" disabled={saving} onClick={() => void decide('reject')}>{t('Отклонить')}</button>
      <button type="button" className="pos-tile pos-tile--green" disabled={!canApprove} onClick={() => void decide('approve')}>{t('Вернуть деньги')}</button>
    </div></>}>
    <fieldset disabled={saving} className="pos-refund">
      <ul className="pos-refund-list">
        <li data-status="pending">
          <span className="pos-refund-state">{refundSubject(refund, t)}</span>
          <strong>{money(refund.amount)}</strong>
          <span className="pos-refund-note">{refund.reason}</span>
          <span className="pos-refund-note">{refund.requestedByName} · {timeHM(refund.createdAt)}</span>
        </li>
      </ul>
      <TillRefundAmount refund={refund} />
      <TillConfirmation refund={refund} value={approval} onChange={setApproval} />
    </fieldset>
  </Modal>;
}

function TillRefundAmount({ refund }: { refund: Pick<RefundQuote, 'amount' | 'paymentParts'> | undefined }) {
  const t = useT();
  return <dl className="pos-discount-totals">
    {refund && refundByMethod(refund).map(([method, amount]) => <div key={method}><dt>{t(paymentMethodLabel(method))}</dt><dd>{money(amount)}</dd></div>)}
    <div className="pos-discount-total"><dt>{t('К возврату')}</dt><dd>{refund ? money(refund.amount) : '…'}</dd></div>
  </dl>;
}

/** What is confirmed with the money: it was handed over, and what goes back to the stock. */
function TillConfirmation({ refund, value, onChange, disabled }: {
  refund: Pick<RefundQuote, 'requireFiscalReference' | 'paymentParts' | 'items'>;
  value: RefundApproval;
  onChange: (next: RefundApproval) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const check = (key: 'fundsReturned' | 'restockGoods' | 'restockIngredients', label: string, note?: string) => (
    <label className="pos-tile pos-discount-confirm">
      <input type="checkbox" disabled={disabled} checked={value[key] ?? false} onChange={(event) => onChange({ ...value, [key]: event.target.checked })} />
      <span>{t(label)}{note && <span className="pos-refund-note">{t(note)}</span>}</span>
    </label>
  );
  return <div className="pos-refund-checks">
    {!!refund.paymentParts.length && check('fundsReturned', 'Деньги возвращены гостю указанными способами')}
    {refund.requireFiscalReference && <label className="grid gap-1.5">
      <span className="pos-menu-group">{t('Номер чека возврата ККМ')}</span>
      <input className="input" value={value.fiscalRefundReference ?? ''} maxLength={120}
        onChange={(event) => onChange({ ...value, fiscalRefundReference: event.target.value })} />
      <span className="pos-refund-note">{t('Проведите фискальный возврат на ККМ и укажите номер полученного чека.')}</span>
    </label>}
    {!!refund.items.length && check('restockGoods', 'Вернуть на склад пригодные к продаже товары')}
    {!!refund.items.length && check('restockIngredients', 'Вернуть на склад и ингредиенты блюд', 'Если блюдо не готовили или его не съели.')}
  </div>;
}
