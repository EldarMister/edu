import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/store/auth';
import { hasPermission } from '@/lib/permissions';
import { workspaceForPath, workspacePermissions, workspaceRole } from '@/lib/workspaces';
import type { ActionKey, EmployeePermissions, OfficeKey, OfficeLevel, OwnerOperations, SectionKey } from '@/types';

/**
 * Итоговые права текущего пользователя + хелперы проверки.
 * Если permissions ещё не пришли (старая сессия) — берём дефолты по роли.
 */
export function usePermissions() {
  const user = useAuth((s) => s.user);
  const { pathname } = useLocation();

  return useMemo(() => {
    const workspace = workspaceForPath(pathname, user);
    const perms: EmployeePermissions | null = user ? workspacePermissions(user, workspace) : null;
    const effectiveRole = user ? workspaceRole(user, workspace) : null;
    const isOwner = effectiveRole === 'OWNER';

    return {
      permissions: perms,
      /** Level of a part of the cash desk's back office; elsewhere other rights decide, so it reads as full. */
      officeLevel: (key: OfficeKey): OfficeLevel | undefined => workspace === 'office' ? perms?.office?.[key] : 'full',
      isOwner,
      effectiveRole,
      /** Доступен ли раздел (владельцу — всегда). */
      canSection: (key: SectionKey) => isOwner || (!!perms && perms.sections[key] === true),
      canEditSection: (key: SectionKey) => isOwner || (!!perms && perms.sections[key] === true && !perms.readOnlySections?.includes(key)),
      /** Разрешено ли действие (владельцу — всегда). */
      canAction: (key: ActionKey) => isOwner || (!!perms && perms.actions[key] === true),
      canOwnerOperation: (key: keyof OwnerOperations) => user?.role !== 'OWNER' || user.permissions?.ownerOperations?.[key] !== false,
      /** Универсальная проверка по строке "sections.warehouse" / "actions.editMenu". */
      can: (path: string) => isOwner || (!!perms && hasPermission(perms, path)),
    };
  }, [user, pathname]);
}
