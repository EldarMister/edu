import { useRef, useState, type PointerEvent } from 'react';
import { SlidingTabs } from '@/components/SlidingTabs';
import type { CartLine } from '@/types';
import { Modal } from '@/components/Modal';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { CartLinesList } from './CartItems';
import { cartLineAmounts } from './cart';

/**
 * The guest system on a waiter's phone (Настройки → Заказы → «Гостевая система»). The menu adds dishes to the guest
 * picked in the strip above it; the cart shows the new dishes guest by guest, as the till does.
 */
export interface PhoneGuests {
  /** Guests of the table, «Гость 1» at the least: with dishes sent or picked, and those just added. */
  list: number[];
  current: number;
  /** Guests with dishes already sent: they stay until those dishes are cancelled, so they have no bin here. */
  sent: ReadonlySet<number>;
  select: (guest: number) => void;
  add: () => void;
  remove: (guest: number) => void;
}

const guestOf = (line: CartLine) => line.guestNumber ?? 1;

const GuestAddIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M19 8v6m-3-3h6" />
  </svg>
);

const TrashIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.5 6.5h15M9.5 6.5V4.8c0-.4.3-.8.8-.8h3.4c.5 0 .8.4.8.8v1.7M6.5 6.5l.9 12.6c.1.8.7 1.4 1.5 1.4h6.2c.8 0 1.4-.6 1.5-1.4l.9-12.6" />
  </svg>
);

/** How long a guest is held to be deleted, as a dish is held to be picked in the order. */
const HOLD_MS = 500;

/** A guest can go while they have no dishes sent and are not the only one. */
const removable = (guests: PhoneGuests, number: number) => guests.list.length > 1 && !guests.sent.has(number);

/** «Удалить гостя?» as a sheet from the bottom, for the strip above the menu and for the cart alike. */
export function RemoveGuestSheet({ guest, onClose, onRemove }: { guest: number | null; onClose: () => void; onRemove: (guest: number) => void }) {
  const t = useT();
  if (guest === null) return null;
  return (
    <Modal open kind="sheet" everywhere aboveBottomNav title={`${t('Удалить гостя')} ${guest}?`} onClose={onClose} footer={
      <div className="flex gap-2">
        <button type="button" className="btn-secondary btn-lg flex-1" onClick={onClose}>{t('Отменить')}</button>
        <button type="button" className="btn-danger btn-lg flex-1 font-semibold" data-dialog-initial-focus onClick={() => {
          onRemove(guest);
          onClose();
        }}>{t('Удалить')}</button>
      </div>
    }>
      <p className="text-sm text-text-secondary">{t('Блюда, выбранные для этого гостя, уберутся из корзины.')}</p>
    </Modal>
  );
}

/**
 * The strip above the menu: whom the dishes go to, with each guest's count, and a new guest at the end. The picked
 * guest slides and can be dragged like the halls and the categories (SlidingTabs). A guest held for half a second
 * offers to be deleted in a sheet from the bottom, with no trip to the cart.
 */
export function GuestStrip({ guests, lines, disabled }: { guests: PhoneGuests; lines: CartLine[]; disabled?: boolean }) {
  const t = useT();
  const [removing, setRemoving] = useState<number | null>(null);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const held = useRef(false);
  const guestAt = (target: EventTarget) => {
    const tab = target instanceof Element ? target.closest('[data-slide-tab]') : null;
    const index = tab?.parentElement ? Array.from(tab.parentElement.querySelectorAll(':scope > [data-slide-tab]')).indexOf(tab) : -1;
    return index >= 0 ? guests.list[index] : undefined;
  };
  const release = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const offer = (number: number) => {
    release();
    held.current = true;
    navigator.vibrate?.(15);
    setRemoving(number);
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    release();
    held.current = false;
    const number = guestAt(event.target);
    if (number === undefined || !removable(guests, number)) return;
    hold.current = { timer: window.setTimeout(() => offer(number), HOLD_MS), x: event.clientX, y: event.clientY };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (hold.current && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > 8) release();
  };
  return (
    <div className={`no-scrollbar mb-3 overflow-x-auto${disabled ? ' pointer-events-none opacity-50' : ''}`}>
      <div className="flex w-max select-none gap-2 [-webkit-touch-callout:none]"
        onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onPointerLeave={release}
        onContextMenu={(event) => {
          // A long press on a phone also opens the context menu: it is the same gesture.
          const number = guestAt(event.target);
          if (number === undefined) return;
          event.preventDefault();
          if (removable(guests, number) && removing === null) offer(number);
        }}
        onClickCapture={(event) => {
          // The finger let go after the hold: that is not a tap on the guest.
          if (!held.current) return;
          held.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}>
        <SlidingTabs
          label={t('Гости')}
          items={guests.list.map((number) => {
            const count = lines.filter((line) => guestOf(line) === number).reduce((sum, line) => sum + line.quantity, 0);
            const active = number === guests.current;
            return {
              key: String(number),
              label: `${t('Гость')} ${number}`,
              accessory: count > 0 ? <span className={`min-w-5 rounded-full px-1.5 text-center text-xs font-semibold leading-5 ${
                active ? 'bg-white/25 text-white' : 'bg-primary/10 text-primary'}`}>{count}</span> : undefined,
            };
          })}
          value={String(guests.current)}
          onChange={(key) => guests.select(Number(key))}
          pressed
          draggable
          className="flex w-max gap-2"
          pillClassName="rounded-lg bg-primary"
          itemClassName={(active) => `inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium motion-safe:transition-colors ${
            active ? 'border-transparent text-white' : 'border-border text-text-secondary hover:bg-background'}`}
        />
        <button type="button" disabled={disabled} onClick={guests.add} aria-label={t('Добавить гостя')} title={t('Добавить гостя')}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-dashed border-primary/50 px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/5">
          <GuestAddIcon />{t('Гость')}
        </button>
      </div>
      <RemoveGuestSheet guest={removing} onClose={() => setRemoving(null)} onRemove={guests.remove} />
    </div>
  );
}

/**
 * The cart guest by guest: a bar with the guest's sum (tap it to add to that guest), the dishes picked for them, and
 * a new guest at the end. Guests with nothing new are left out, except the one the menu adds to now.
 */
export function GuestCartLines({ guests, lines, inc, dec, onToggleTakeaway, priceWidth }: {
  guests: PhoneGuests;
  lines: CartLine[];
  inc: (lineKey: string) => void;
  dec: (lineKey: string) => void;
  onToggleTakeaway?: (lineKey: string, takeaway: boolean) => void;
  priceWidth?: string;
}) {
  const t = useT();
  const [removing, setRemoving] = useState<number | null>(null);
  const shown = guests.list.filter((number) => number === guests.current || lines.some((line) => guestOf(line) === number));
  return (
    <div className="space-y-3">
      {shown.map((number) => {
        const own = lines.filter((line) => guestOf(line) === number);
        const sum = own.reduce((total, line) => total + cartLineAmounts(line).final, 0);
        const current = number === guests.current;
        return (
          <section key={number} aria-label={`${t('Гость')} ${number}`}>
            <div className={`flex items-center rounded-lg ${current ? 'bg-primary text-white' : 'bg-background text-text-primary'}`}>
              <button type="button" aria-pressed={current} onClick={() => guests.select(number)}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-left text-sm font-semibold">
                <span>{t('Гость')} {number}</span>
                <span>{money(sum)}</span>
              </button>
              {removable(guests, number) && (
                <button type="button" onClick={() => setRemoving(number)} aria-label={`${t('Удалить гостя')} ${number}`} title={t('Удалить гостя')}
                  className={`grid size-9 shrink-0 place-items-center opacity-85 transition-opacity hover:opacity-100 ${current ? '' : 'hover:text-danger'}`}>
                  <TrashIcon />
                </button>
              )}
            </div>
            {own.length
              ? <CartLinesList lines={own} inc={inc} dec={dec} onToggleTakeaway={onToggleTakeaway} priceWidth={priceWidth} />
              : <p className="px-3 py-3 text-sm text-text-muted">{t('Выберите блюда в меню — они будут записаны на этого гостя')}</p>}
          </section>
        );
      })}
      <button type="button" onClick={guests.add}
        className="inline-flex h-10 items-center gap-2 rounded-lg px-1 text-sm font-medium text-primary hover:underline">
        <GuestAddIcon />{t('Добавить гостя')}
      </button>
      <RemoveGuestSheet guest={removing} onClose={() => setRemoving(null)} onRemove={guests.remove} />
    </div>
  );
}

/** The order already sent, guest by guest: the guest's number and sum above their dishes. */
export function guestGroups<T extends { guestNumber?: number | null; finalPrice: string | number; status: string }>(items: T[]) {
  if (!items.some((item) => item.guestNumber != null)) return null;
  const numbers = [...new Set(items.map((item) => item.guestNumber ?? 1))].sort((left, right) => left - right);
  return numbers.map((number) => {
    const own = items.filter((item) => (item.guestNumber ?? 1) === number);
    const sum = own.reduce((total, item) => total + (item.status === 'cancelled' || item.status === 'rejected' ? 0 : Number(item.finalPrice)), 0);
    return { number, sum, items: own };
  });
}
