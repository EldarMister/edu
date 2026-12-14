import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@/components/Modal';
import { useT } from '@/lib/i18n';
import { money } from '@/lib/format';

/**
 * The payment QR code. On the phone it unfolds in place; on the till (`modal`) the button opens
 * it large in the middle of the screen, with the amount to pay, so the guest can scan it.
 */
export function PaymentQrPreview({ url, modal = false, amount }: { url: string; modal?: boolean; amount?: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!modal) return <details className="mt-3 rounded-lg border border-border px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium text-primary">{t('Показать QR-код для оплаты')}</summary>
    <img src={url} alt={t('QR-код для оплаты')} className="mx-auto mt-3 size-48 max-w-full rounded-md bg-paper object-contain p-2" />
  </details>;
  return <>
    <button type="button" className="mt-3 flex w-full items-center rounded-lg border border-border px-3 py-2 text-left text-sm font-medium text-primary hover:bg-background"
      aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {t('Показать QR-код для оплаты')}
    </button>
    {open && createPortal(<Modal open onClose={() => setOpen(false)} title={t('QR-код для оплаты')} manageFocus
      panelClassName="max-w-md" contentClassName="flex flex-col items-center gap-4 px-6 pb-6 pt-5">
      {amount != null && amount > 0 && <p className="text-3xl font-semibold tabular-nums text-text-primary">{money(amount)}</p>}
      <img src={url} alt={t('QR-код для оплаты')} className="aspect-square w-full max-w-[22rem] rounded-xl bg-paper object-contain p-3" />
      <button type="button" className="btn-secondary btn-lg w-full" data-dialog-initial-focus onClick={() => setOpen(false)}>{t('Закрыть')}</button>
    </Modal>, document.body)}
  </>;
}
