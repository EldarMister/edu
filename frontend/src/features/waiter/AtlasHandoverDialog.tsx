import { useEffect, useState } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { AtlasHandover } from './api';

const LENGTH = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'] as const;

/**
 * Выдача заказа курьеру Atlas: курьер называет четырёхзначный код, кассир вводит его. Atlas проверяет код и отдаёт
 * заказ курьеру этого заказа; с оплатой курьеру его наличные в том же шаге идут в ящик этой кассы.
 * Запрос (handover) держит касса: итог переживает повторный монтаж окна.
 */
export function AtlasHandoverDialog({ handover, onClose }: { handover: AtlasHandover; onClose: () => void }) {
  const t = useT();
  const [code, setCode] = useState('');
  const result = handover.data ?? null;
  const error = handover.isError ? apiError(handover.error) : null;
  const ready = code.length === LENGTH && !handover.isPending;

  const press = (key: (typeof KEYS)[number]) => {
    if (handover.isError) handover.reset();
    if (key === 'clear') setCode('');
    else if (key === 'back') setCode((value) => value.slice(0, -1));
    else setCode((value) => (value.length < LENGTH ? value + key : value));
  };

  const submit = () => {
    if (ready) handover.mutate(code, { onError: () => setCode('') });
  };

  // Код можно набрать и на клавиатуре кассы.
  useEffect(() => {
    if (result) return;
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) press(event.key as (typeof KEYS)[number]);
      else if (event.key === 'Backspace') press('back');
      else if (event.key === 'Enter') submit();
      else return;
      // Иначе Enter ещё и нажмёт кнопку цифры, на которой стоит фокус.
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (result) {
    return (
      <Modal open kind="sheet" title={t('Заказ выдан курьеру')} onClose={onClose} panelClassName="max-w-sm"
        footer={<button type="button" className="btn-primary btn-lg w-full font-semibold" onClick={onClose}>{t('Готово')}</button>}>
        <div className="space-y-3 text-center" role="status">
          <p className="text-lg font-semibold text-text-primary">{t('Заказ')} {result.order.kitchen?.orderNumber ?? result.order.number}</p>
          {result.cash !== null
            ? <p className="text-text-secondary">{t('Курьер оплатил')}: <span className="font-semibold text-success">{money(result.cash)}</span> {t('наличными')}</p>
            : !result.paymentError && <p className="text-text-secondary">{t(result.order.paymentMethod === 'ONLINE' ? 'Оплачен онлайн' : 'Курьер Atlas везёт заказ')}</p>}
          {result.paymentError && (
            <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
              {t('Деньги не приняты')}: {result.paymentError}. {t('Примите их кнопкой «Курьер оплатил» в заказе.')}
            </p>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal open kind="sheet" title={t('Выдать по коду')} onClose={onClose} panelClassName="max-w-sm"
      footer={
        <button type="button" className="btn-primary btn-lg w-full font-semibold" disabled={!ready} onClick={submit}>
          {handover.isPending ? <Spinner /> : t('Выдать заказ')}
        </button>
      }>
      <div className="space-y-4">
        <p className="text-center text-sm text-text-secondary">{t('Курьер Atlas называет код выдачи из своего приложения')}</p>
        <div className="flex justify-center gap-3" aria-label={t('Код выдачи')} aria-live="polite">
          {Array.from({ length: LENGTH }, (_, index) => (
            <span key={index}
              className={`flex size-14 items-center justify-center rounded-xl border-2 text-2xl font-semibold tabular-nums text-text-primary ${index === code.length ? 'border-primary' : 'border-border'}`}>
              {code[index] ?? ''}
            </span>
          ))}
        </div>
        {error && <p className="text-center text-sm text-danger" role="alert">{error}</p>}
        <div className="grid grid-cols-3 gap-2">
          {KEYS.map((key) => (
            <button key={key} type="button" disabled={handover.isPending}
              aria-label={key === 'clear' ? t('Очистить') : key === 'back' ? t('Стереть') : key}
              className="h-14 rounded-xl border border-border text-xl font-medium text-text-primary active:bg-background disabled:opacity-40"
              onClick={() => press(key)}>
              {key === 'clear' ? t('Сброс') : key === 'back' ? '⌫' : key}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
