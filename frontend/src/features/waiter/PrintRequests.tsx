import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { usePublicSettings } from '@/features/settings/api';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { displayOrderNumber, money, timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import type { ReceiptPrintRequest } from '@/types';
import { useReceiptPrintActions, useReceiptPrintRequests } from './receiptRequests';
import { useOrderReceiptPrinter } from './useOrderReceiptPrinter';

const isRequest = (row: ReceiptPrintRequest) => row.source !== 'order';

/** «Счёт · Стол 4»: what is asked for and where it is taken. */
function requestSubject(row: ReceiptPrintRequest, t: (text: string) => string) {
  const place = row.orderSource === 'delivery' ? t('Доставка') : row.orderSource === 'pickup' ? t('Самовывоз') : `${t('Стол')} ${row.tableNumber}`;
  return `${t(row.type === 'preliminary' ? 'Счёт' : 'Чек')} · ${place}`;
}

/** The strip above the till while waiters wait for paper: it opens the list. */
export function PrintRequestsStrip({ requests, onOpen }: { requests: ReceiptPrintRequest[]; onOpen: () => void }) {
  const t = useT();
  if (!requests.length) return null;
  const [first] = requests;
  const text = requests.length === 1
    ? `${t('Заявка на печать')}: ${[requestSubject(first, t), displayOrderNumber(first.orderNumber), first.waiterName].filter(Boolean).join(' · ')}`
    : `${t('Заявки на печать')}: ${requests.length}`;
  return (
    <button type="button" className="w-full shrink-0 truncate bg-primary px-4 py-2 text-center text-sm font-medium text-white" onClick={onOpen}>
      {text} · {t('Нажмите, чтобы напечатать')}
    </button>
  );
}

/** «Печать чека» of the till: the waiters' requests, and under them the other bills and receipts it may print. */
export function PrintRequestsWindow({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { canAction } = usePermissions();
  const list = useReceiptPrintRequests();
  const settings = usePublicSettings();
  const { approve, printed, reject } = useReceiptPrintActions();
  const print = useOrderReceiptPrinter();
  const push = useNotifications((state) => state.push);
  const [printing, setPrinting] = useState(false);
  const pos = document.documentElement.hasAttribute('data-pos');
  const rows = list.data ?? [];
  const busy = !canAction('printReceipts') || printing || approve.isPending || reject.isPending;
  const automatic = settings.data?.receiptPrintRegister;
  const say = (message: string, type: 'success' | 'error') => push({ message, type, at: new Date().toISOString() });

  async function refuse(row: ReceiptPrintRequest) {
    try {
      await reject.mutateAsync(row.id);
      say(t('Заявка отклонена'), 'success');
    } catch (error) {
      say(apiError(error), 'error');
    }
  }

  async function send(row: ReceiptPrintRequest) {
    if (busy) return;
    // Opened by the press itself: a browser does not let a page do it later.
    const printWindow = window.open('', '_blank', 'width=380,height=640');
    if (!printWindow) return say(t('Разрешите всплывающие окна и повторите печать.'), 'error');
    setPrinting(true);
    try {
      if (isRequest(row) && row.status !== 'approved') await approve.mutateAsync(row.id);
      await print(row.orderId, printWindow, {
        preliminary: row.type === 'preliminary',
        requestId: isRequest(row) ? row.id : undefined,
        onAfterPrint: async () => {
          try {
            // The waiter hears that the paper is ready; the fiscal register is asked once, however often this is repeated.
            if (isRequest(row)) await printed.mutateAsync(row.id);
            say(`${t(row.type === 'preliminary' ? 'Счёт' : 'Чек')} ${displayOrderNumber(row.orderNumber)} ${t('распечатан')}`, 'success');
          } catch (error) {
            say(apiError(error), 'error');
          }
        },
      });
    } catch (error) {
      printWindow.close();
      say(apiError(error), 'error');
    } finally {
      setPrinting(false);
    }
  }

  const section = (title: string, shown: ReceiptPrintRequest[], empty: string) => (
    <section className="space-y-2">
      <h4 className={pos ? 'pos-menu-group' : 'px-1 text-sm font-semibold text-text-secondary'}>{title}</h4>
      {!shown.length ? <p className="py-4 text-center text-sm text-text-muted">{empty}</p> : (
        <ul className="print-requests">
          {shown.map((row) => {
            const subject = requestSubject(row, t);
            return <li key={row.id}>
              <span className="print-request-about">
                <b>{subject}</b>
                <small>{[displayOrderNumber(row.orderNumber), row.waiterName, timeHM(row.createdAt)].filter(Boolean).join(' · ')}</small>
              </span>
              <strong>{money(row.amount)}</strong>
              <span className="print-request-actions">
                {isRequest(row) && row.status !== 'approved' && <button type="button" className={pos ? 'pos-tile pos-tile--dark' : 'btn-secondary btn-md'} disabled={busy}
                  aria-label={`${t('Отклонить')}: ${subject}`} onClick={() => void refuse(row)}>{t('Отклонить')}</button>}
                <button type="button" className={pos ? `pos-tile ${isRequest(row) ? 'pos-tile--accent' : 'pos-tile--dark'}` : `${isRequest(row) ? 'btn-primary' : 'btn-secondary'} btn-md`} disabled={busy}
                  aria-label={`${t('Напечатать')}: ${subject}`} onClick={() => void send(row)}>{t('Напечатать')}</button>
              </span>
            </li>;
          })}
        </ul>
      )}
    </section>
  );

  return (
    <Modal open kind="screen" title={t('Печать чека')} onClose={onClose} panelClassName="max-w-3xl max-h-[90dvh]">
      <div className={`space-y-5 py-1${pos ? ' print-requests-till' : ''}`}>
        {automatic && <p className="text-sm text-text-muted">
          {`${t('Заявки официантов сразу печатает')} «${automatic.name}». ${t('Здесь остаётся то, что не напечаталось.')}`}
        </p>}
        {list.isPending ? <Spinner className="mx-auto my-6 h-6 w-6" /> : list.isError ? <p role="alert" className="text-danger">{apiError(list.error)}</p> : <>
          {section(t('Заявки официантов'), rows.filter(isRequest), t('Заявок на печать нет'))}
          {settings.isSuccess && !settings.data.receiptPrintRequestsOnly
            && section(t('Доступные к печати'), rows.filter((row) => !isRequest(row)), t('Доступных заказов к печати нет'))}
        </>}
      </div>
    </Modal>
  );
}
