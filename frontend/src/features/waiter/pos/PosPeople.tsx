import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Spinner } from '@/components/Spinner';
import { useT } from '@/lib/i18n';
import type { ArchivePerson, useArchiveEmployees } from '../api';
import { Chevron } from './PosParts';

const WIDTH = 380;
const EDGE = 8;
const GAP = 6;

/** Whose checks the archive shows: a tile with a list under it — everyone, those who served, those who took the money. */
export function PosPeople({ person, employees, onPick }: {
  person: ArchivePerson | null;
  employees: ReturnType<typeof useArchiveEmployees>;
  onPick: (person: ArchivePerson | null) => void;
}) {
  const t = useT();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number; width: number; maxHeight: number }>();

  useLayoutEffect(() => {
    if (!open) return;
    const at = trigger.current!.getBoundingClientRect();
    const width = Math.min(WIDTH, window.innerWidth - EDGE * 2);
    setPlace({
      top: at.bottom + GAP, width, maxHeight: window.innerHeight - at.bottom - GAP - EDGE,
      left: Math.max(EDGE, Math.min(at.left + (at.width - width) / 2, window.innerWidth - width - EDGE)),
    });
    const chosen = list.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list.current?.querySelector<HTMLElement>('[role="option"]');
    chosen?.focus({ preventScroll: true });
    chosen?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    const keys = (event: KeyboardEvent) => {
      const options = [...list.current!.querySelectorAll<HTMLElement>('[role="option"]')];
      const now = options.indexOf(document.activeElement as HTMLElement);
      const next = { ArrowDown: now + 1, ArrowUp: now < 0 ? -1 : now - 1, Home: 0, End: options.length - 1 }[event.key];
      if (next === undefined && event.key !== 'Escape' && event.key !== 'Tab') return;
      event.preventDefault();
      event.stopPropagation();
      if (next === undefined) close();
      else options[(next + options.length) % options.length].focus();
    };
    const fold = () => setOpen(false);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keys, true);
    window.addEventListener('resize', fold);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', keys, true);
      window.removeEventListener('resize', fold);
    };
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  const row = (name: string, value: ArchivePerson | null) => {
    const chosen = value ? person?.kind === value.kind && person.id === value.id : !person;
    return <button key={value?.id ?? 'all'} type="button" role="option" aria-selected={chosen} className="pos-drop-row"
      onClick={() => { close(); onPick(value); }}>
      <span>{name}</span>
      {chosen && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>}
    </button>;
  };
  const { waiters = [], cashiers = [] } = employees.data ?? {};

  return <>
    <button ref={trigger} type="button" className="pos-tile pos-tile--grow" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="pos-info-title">{person ? `${t(person.kind === 'waiter' ? 'Официант' : 'Кассир')}: ${person.name}` : t('Все сотрудники')}</span>
      <Chevron direction="down" size={18} />
    </button>
    {open && createPortal(
      <div ref={list} role="listbox" aria-label={t('Чьи чеки показать')} className="pos-drop" style={place ?? { visibility: 'hidden' }}>
        {row(t('Все сотрудники'), null)}
        {([['waiter', 'Официанты: кто обслуживал', waiters], ['cashier', 'Кассиры: кто принял оплату', cashiers]] as const)
          .map(([kind, label, people]) => !!people.length && <div key={kind} role="group" aria-label={t(label)}>
            <p className="pos-drop-label" aria-hidden="true">{t(label)}</p>
            {people.map(({ id, name }) => row(name, { kind, id, name }))}
          </div>)}
        {employees.isPending && <div className="flex justify-center p-3 text-primary"><Spinner className="h-5 w-5" /></div>}
        {employees.isError && <p role="alert" className="pos-drop-label text-danger">{t('Не удалось загрузить сотрудников')}</p>}
        {employees.isSuccess && !waiters.length && !cashiers.length && <p className="pos-drop-label">{t('В чеках за этот период сотрудников нет')}</p>}
      </div>, document.body)}
  </>;
}
