import { useEffect, useId, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/*
 * One look for the «Действие» column of every admin table: borderless outline icons
 * (Просмотр, Редактировать, Копировать) that turn blue on hover with a dark hint above,
 * and «⋯» with the secondary and dangerous actions (Экспорт, Архивировать, Удалить…).
 */

const ICON = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

const icons = {
  view: <svg {...ICON}><path d="M2.4 12.3a1 1 0 0 1 0-.6C3.9 7.9 7.6 5.3 12 5.3s8.1 2.6 9.6 6.4a1 1 0 0 1 0 .6c-1.5 3.8-5.2 6.4-9.6 6.4s-8.1-2.6-9.6-6.4Z" /><circle cx="12" cy="12" r="2.8" /></svg>,
  edit: <svg {...ICON}><path d="M16.6 3.9a2.2 2.2 0 0 1 3.1 3.1L8.1 18.6l-4.4 1.4a.4.4 0 0 1-.5-.5l1.4-4.4Z" /><path d="m14.6 5.9 3.5 3.5" /></svg>,
  copy: <svg {...ICON}><rect x="8.5" y="8.5" width="12" height="12" rx="2.2" /><path d="M15.5 5.6V5.2a1.7 1.7 0 0 0-1.7-1.7H5.2a1.7 1.7 0 0 0-1.7 1.7v8.6a1.7 1.7 0 0 0 1.7 1.7h.4" /></svg>,
  more: <svg {...ICON} stroke="none" fill="currentColor"><circle cx="5.5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="18.5" cy="12" r="1.6" /></svg>,
};

export type RowActionKind = 'view' | 'edit' | 'copy';
const hints: Record<RowActionKind, string> = { view: 'Просмотр', edit: 'Редактировать', copy: 'Копировать' };

/** The row's action cell: icons in a line, right-aligned; clicks never reach the row itself. */
export function RowActions({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    // The menu is a portal, but React still bubbles its clicks through here.
    <div className={'row-actions ' + className} onClick={(event) => event.stopPropagation()}>{children}</div>
  );
}

/** Просмотр / Редактировать / Копировать. `label` is the full name for screen readers, `hint` the short tooltip. */
export function RowActionButton({ kind, label, hint, expanded, disabled, onClick }: {
  kind: RowActionKind;
  label: string;
  hint?: string;
  expanded?: boolean;
  disabled?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <button type="button" className="row-action-icon" aria-label={label} aria-expanded={expanded} disabled={disabled}
      data-tooltip={hint ?? hints[kind]} data-tooltip-tone="dark" onClick={onClick}>
      {icons[kind]}
    </button>
  );
}

export type RowMenuAction = { label: string; onAction: () => void; danger?: boolean; disabled?: boolean };

function menuPosition(anchor: HTMLButtonElement | null, count: number) {
  const rect = anchor?.getBoundingClientRect();
  if (!rect || rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) return null;
  const height = count * 44 + 16;
  return {
    top: rect.bottom + 6 + height < window.innerHeight ? rect.bottom + 6 : Math.max(8, rect.top - 6 - height),
    left: Math.max(8, Math.min(window.innerWidth - 216, rect.right - 208)),
  };
}

/** «⋯» with the row's secondary and dangerous actions. Renders nothing when there are none. */
export function RowActionsMenu({ label, actions, disabled }: { label: string; actions: RowMenuAction[]; disabled?: boolean }) {
  const count = actions.length;
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const open = position !== null;

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    const close = () => setPosition(null);
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !menu.current?.contains(event.target)) close();
    };
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
        trigger.current?.focus({ preventScroll: true });
      }
      if (event.key === 'Tab') close();
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !menu.current?.contains(document.activeElement)) return;
      event.preventDefault();
      const items = Array.from(menu.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
      const current = items.findIndex((item) => item === document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (current + items.length + (event.key === 'ArrowDown' ? 1 : -1)) % items.length;
      items[next]?.focus({ preventScroll: true });
    };
    const reposition = () => setPosition((current) => {
      if (!current) return current;
      const next = menuPosition(trigger.current, count);
      return next?.top === current.top && next.left === current.left ? current : next;
    });
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keys, true);
    window.addEventListener('scroll', reposition, { capture: true, passive: true });
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', keys, true);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, count]);

  if (count === 0) return null;
  return <>
    <button ref={trigger} type="button" className="row-action-icon" disabled={disabled}
      aria-label={'Другие действия: ' + label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      data-tooltip="Ещё" data-tooltip-tone="dark"
      onClick={() => setPosition(open ? null : menuPosition(trigger.current, count))}>
      {icons.more}
    </button>
    {position && createPortal(
      <div ref={menu} id={id} role="menu" aria-label={label} style={position} className="row-actions-menu">
        {actions.map((action) => <button key={action.label} type="button" role="menuitem" tabIndex={-1}
          disabled={action.disabled} data-danger={action.danger || undefined}
          onClick={() => {
            setPosition(null);
            trigger.current?.focus({ preventScroll: true });
            action.onAction();
          }}>{action.label}</button>)}
      </div>,
      document.body,
    )}
  </>;
}
