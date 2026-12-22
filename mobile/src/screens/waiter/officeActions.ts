import { useMemo } from 'react';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import type { PwaIconName } from '@/components/PwaIcon';
import { OFFICE_KEYS, OFFICE_LABELS } from '@/lib/permissions';
import { canOpenWorkspace, workspacePermissions } from '@/lib/workspaces';
import { useAuth } from '@/store/auth';
import { useTerminalUi, type OfficeTarget } from '@/store/terminal';
import type { AuthUser, OfficeKey } from '@/types';

/** Group title of these tiles in «Функции» (PWA TerminalFunctions). */
export const OFFICE_GROUP_LABEL = 'Бэк-офис';

/** One tile of the cash desk's «Функции»: a part of the administration panel the position may open. */
export interface OfficeAction { key: OfficeKey; label: string; icon: PwaIconName; open: () => void }

/** Where each part of the back office opens (PWA OFFICE_PAGES). */
const OFFICE_PAGES: Record<OfficeKey, { icon: PwaIconName; target: OfficeTarget }> = {
  cashShifts: { icon: 'cash', target: { section: 'finance', view: 'cashShifts' } },
  transactions: { icon: 'money', target: { section: 'finance', view: 'transactions' } },
  supplies: { icon: 'adminWarehouse', target: { section: 'warehouse', view: 'supplies' } },
  warehouse: { icon: 'adminWarehouse', target: { section: 'warehouse', view: 'balances' } },
  menu: { icon: 'menu', target: { section: 'menu', view: 'goods' } },
  tables: { icon: 'grid', target: { section: 'tables' } },
  staff: { icon: 'adminStaff', target: { section: 'staff', view: 'employees' } },
  shifts: { icon: 'clock', target: { section: 'staff', view: 'shifts' } },
  statistics: { icon: 'adminStats', target: { section: 'stats', view: 'overview' } },
  journal: { icon: 'adminJournal', target: { section: 'audit' } },
};

/** Leaves the cash desk for a page of its back office; unsaved forms are asked about first. */
export function openOffice(key: OfficeKey) {
  confirmEditorNavigation(() => {
    const { user, setWorkspace } = useAuth.getState();
    if (!user || !canOpenWorkspace(user, 'office')) return;
    useTerminalUi.setState({ officeTarget: { userId: user.id, ...OFFICE_PAGES[key].target } });
    setWorkspace('office');
  });
}

/** The tiles of the back office, in the PWA's order; empty when the position opens none of its parts. */
export function officeActions(user: AuthUser | null): OfficeAction[] {
  if (!user || !canOpenWorkspace(user, 'office')) return [];
  const granted = workspacePermissions(user, 'office').office ?? {};
  return OFFICE_KEYS.filter((key) => granted[key])
    .map((key) => ({ key, label: OFFICE_LABELS[key], icon: OFFICE_PAGES[key].icon, open: () => openOffice(key) }));
}

export function useOfficeActions(): OfficeAction[] {
  const user = useAuth((state) => state.user);
  return useMemo(() => officeActions(user), [user]);
}
