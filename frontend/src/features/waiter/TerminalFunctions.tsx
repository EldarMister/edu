import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { IconCash, IconCart, IconClock, IconJournal, IconLogout, IconMenu, IconMoney, IconOrders, IconPrinter, IconSettings, IconStaff, IconStats, IconTables,
  IconWarehouse } from '@/features/admin/components/icons';
import { WAREHOUSE_NAV, warehouseViewAllowed } from '@/features/admin/pages/warehouse/navigation';
import { cashRegisterName, useCashShiftAccess, useCashShiftState, type CashShiftEditor } from '@/features/settings/CashShiftControls';
import { useT } from '@/lib/i18n';
import { hasPermission, OFFICE_KEYS, OFFICE_LABELS } from '@/lib/permissions';
import { canOpenWorkspace, OFFICE_PATH, workspacePermissions } from '@/lib/workspaces';
import type { OfficeKey } from '@/types';
import { useAuth } from '@/store/auth';
import { useTerminalLock } from '@/store/terminalLock';
import { usePublicSettings } from '@/features/settings/api';
import { autoLockLabel } from './AutoLockDialog';
import { leaveTerminal } from './lockTerminal';

export function TerminalFunctionsButton({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t('Функции')}
      title={t('Функции')}
      aria-haspopup="dialog"
      aria-expanded={open}
      className="btn-secondary btn-md shrink-0 px-2.5"
      onClick={onOpen}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" aria-hidden="true">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    </button>
  );
}

type FunctionAction = {
  label: string;
  icon: typeof IconPrinter;
  disabled?: boolean;
} & ({ onClick: () => void } | { href: string; /** Opens in place of the terminal, not beside it. */ here?: boolean });

/** Where each part of the cash desk's back office opens. */
const OFFICE_PAGES: Record<OfficeKey, { icon: typeof IconPrinter; query: string }> = {
  cashShifts: { icon: IconCash, query: 'section=finance&view=cashShifts' },
  transactions: { icon: IconMoney, query: 'section=finance&view=transactions' },
  supplies: { icon: IconWarehouse, query: 'section=warehouse&view=supplies' },
  warehouse: { icon: IconWarehouse, query: 'section=warehouse&view=balances' },
  menu: { icon: IconMenu, query: 'section=menu&view=goods' },
  tables: { icon: IconTables, query: 'section=tables' },
  staff: { icon: IconStaff, query: 'section=staff&view=employees' },
  shifts: { icon: IconClock, query: 'section=staff&view=shifts' },
  statistics: { icon: IconStats, query: 'section=stats&view=overview' },
  journal: { icon: IconJournal, query: 'section=audit' },
};

export function TerminalFunctions({ pos = false, onClose, onArchive, onAllOrders, onPrintQueue, onReport, onAutoLock, canWork, onCashShift, onDelivery, onProfile }: {
  /** The cash desk on a wide screen: the functions are tiles. */
  pos?: boolean;
  onClose: () => void;
  onArchive?: () => void;
  onAllOrders?: () => void;
  onPrintQueue?: () => void;
  /** The cashier's report for a period. */
  onReport?: () => void;
  /** The register's own lock after a time without a touch. */
  onAutoLock?: () => void;
  canWork: boolean;
  onCashShift: (editor: CashShiftEditor) => void;
  onDelivery?: () => void;
  onProfile: () => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const autoLockMinutes = useTerminalLock((s) => s.autoLockMinutes);
  const lightTheme = useTerminalLock((s) => s.lightTheme);
  const setLightTheme = useTerminalLock((s) => s.setLightTheme);
  const setRegister = useTerminalLock((s) => s.setRegister);
  const ownRegisterId = useTerminalLock((s) => s.register?.id);
  const autoPrintRegisterId = usePublicSettings().data?.receiptPrintRegister?.id;
  const queryClient = useQueryClient();
  const { canManage } = useCashShiftAccess();
  const { data: cashShift } = useCashShiftState(canManage);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    menu.current?.querySelector<HTMLElement>('button:not([disabled]), a')?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  const receipts: FunctionAction[] = [];
  if (onAllOrders) receipts.push({ label: 'Все заказы', icon: IconOrders, onClick: onAllOrders });
  if (onArchive) receipts.push({ label: 'Архив заказов', icon: IconJournal, onClick: onArchive });
  if (onPrintQueue) receipts.push({ label: 'Печать чека', icon: IconPrinter, onClick: onPrintQueue, disabled: !canWork });

  const cash: FunctionAction[] = [];
  if (onReport) cash.push({ label: 'Отчёт за период', icon: IconStats, onClick: onReport });
  if (canManage && cashShift?.enabled) {
    const current = cashShift.current;
    cash.push({
      label: current ? 'Закрыть кассовую смену' : 'Открыть кассовую смену',
      icon: IconCash,
      onClick: () => onCashShift(current ? 'close' : 'open'),
    });
    if (current) cash.push({ label: 'Операция с наличными', icon: IconCash, onClick: () => onCashShift('operation') });
  }

  if (onAutoLock) cash.push({ label: 'Автоблокировка: ' + autoLockLabel(autoLockMinutes), icon: IconClock, onClick: onAutoLock });
  if (onAutoLock) cash.push({ label: lightTheme ? 'Тема: светлая' : 'Тема: тёмная', icon: IconSettings, onClick: () => setLightTheme(!lightTheme) });

  // With several tills the device picks the one it stands at: its sales, refunds and cash shift go there from now on.
  const registers = cashShift?.registers ?? [];
  // Auto print of waiters' requests needs the device to name its till, so with it on the choice shows even for one till.
  // Then only an explicit choice is ticked: an unbound device stands at the main till but prints nothing by itself.
  const pickedId = autoPrintRegisterId ? ownRegisterId : cashShift?.register?.id;
  const tills: FunctionAction[] = registers.length > 1 || (autoPrintRegisterId && registers.length) ? registers.map(({ id, number, name }) => ({
    label: (id === pickedId ? '✓ ' : '') + name + (id === autoPrintRegisterId ? ' · ' + t('автопечать заявок') : ''),
    icon: IconCash,
    onClick: () => {
      setRegister({ id, number, name });
      void queryClient.invalidateQueries();
    },
  })) : [];

  const warehouse: FunctionAction[] = [];
  if (user && canOpenWorkspace(user, 'admin')) {
    const admin = workspacePermissions(user, 'admin');
    const owner = user.role === 'OWNER';
    if (owner || admin.sections.warehouse) {
      const views = WAREHOUSE_NAV.filter(({ key }) => key === 'inventory' || key === 'supplies');
      for (const view of views.filter((view) => warehouseViewAllowed(view, {
        canSection: (key) => owner || admin.sections[key],
        canEditSection: (key) => owner || (admin.sections[key] && !admin.readOnlySections?.includes(key)),
        canAction: (key) => owner || admin.actions[key],
        can: (key) => owner || hasPermission(admin, key),
      }))) {
        warehouse.push({
          label: view.label,
          icon: IconWarehouse,
          href: (owner ? '/owner' : '/admin') + '?section=warehouse&view=' + view.key,
        });
      }
    }
  }

  const office: FunctionAction[] = [];
  if (user && canOpenWorkspace(user, 'office')) {
    const granted = workspacePermissions(user, 'office').office ?? {};
    for (const key of OFFICE_KEYS) {
      if (granted[key]) office.push({ label: OFFICE_LABELS[key], icon: OFFICE_PAGES[key].icon, href: `${OFFICE_PATH}?${OFFICE_PAGES[key].query}`, here: true });
    }
  }

  const workspace: FunctionAction[] = [];
  if (onDelivery) workspace.push({ label: 'Новая доставка', icon: IconCart, onClick: onDelivery, disabled: !canWork });
  workspace.push(
    { label: 'Профиль', icon: IconStaff, onClick: onProfile },
    { label: 'Выйти', icon: IconLogout, onClick: leaveTerminal },
  );

  const groups = [
    { label: 'Чеки', actions: receipts },
    // With several tills the group names the one this device works at.
    { label: 'Касса', actions: cash, suffix: cashRegisterName(cashShift) },
    { label: 'Эта касса', actions: tills },
    { label: 'Склад', actions: warehouse },
    { label: 'Бэк-офис', actions: office },
    { label: 'Рабочее место', actions: workspace },
  ].filter(({ actions }) => actions.length > 0);

  if (pos) {
    return (
      <Modal open title={t('Функции')} onClose={onClose} panelClassName="max-w-3xl">
        <div ref={menu} className="space-y-4 py-2">
          {groups.map(({ label, actions, suffix }) => (
            <section key={label} className="space-y-2">
              <h4 className="pos-menu-group">{t(label)}{suffix && ' · ' + suffix}</h4>
              <div className="pos-menu-grid">
                {actions.map(({ label, icon: Icon, disabled, ...action }) => 'href' in action
                  ? <a key={label} href={action.href} className="pos-tile" {...(action.here ? {} : { target: '_blank', rel: 'noopener' })}
                    onClick={onClose}><Icon />{t(label)}</a>
                  : <button key={label} type="button" disabled={disabled} className="pos-tile"
                    onClick={() => { onClose(); action.onClick(); }}><Icon />{t(label)}</button>)}
              </div>
            </section>
          ))}
        </div>
      </Modal>
    );
  }

  return (
    <Modal open title={t('Функции')} onClose={onClose} panelClassName="max-w-3xl">
      <div ref={menu} className="space-y-5 py-2">
        {groups.map(({ label, actions, suffix }) => (
          <section key={label} className="space-y-2.5">
            <h4 className="px-1 text-sm font-semibold text-text-secondary">{t(label)}{suffix && ' · ' + suffix}</h4>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {actions.map(({ label, icon: Icon, disabled, ...action }) => {
                const style = 'flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-background p-2.5 text-left text-sm font-medium hover:border-primary/30 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50';
                const content = <>
                  <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-link">
                    <Icon />
                  </span>
                  <span>{t(label)}</span>
                </>;
                return <li key={label}>
                  {'href' in action
                    ? <a href={action.href} {...(action.here ? {} : { target: '_blank', rel: 'noopener' })} className={style} onClick={onClose}>{content}</a>
                    : <button type="button" disabled={disabled} className={style} onClick={() => { onClose(); action.onClick(); }}>{content}</button>}
                </li>;
              })}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
