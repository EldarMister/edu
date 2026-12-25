import { useMemo } from 'react';
import { usePublicSettings } from '@/features/settings/api';
import { usePermissions } from '@/hooks/usePermissions';
import { DEFAULT_WAITER_PERMISSIONS, ORDER_PERMISSION_STAGES, type WaiterOrderPermissions } from '@/lib/order-permissions';

/** The venue's stages for cancelling and changing dishes; a power of the till lifts them for whoever has it (as the server does). */
export function useOrderPolicies(): WaiterOrderPermissions | undefined {
  const policies = usePublicSettings().data?.waiterOrderPermissions;
  const { canAction } = usePermissions();
  const cancel = canAction('tillCancel');
  const edit = canAction('tillEdit');
  return useMemo(() => {
    if (!cancel && !edit) return policies;
    return Object.fromEntries(ORDER_PERMISSION_STAGES.map(([stage]) => {
      const allowed = (policies ?? DEFAULT_WAITER_PERMISSIONS)[stage];
      return [stage, { cancel: cancel || allowed.cancel, edit: edit || allowed.edit }];
    })) as WaiterOrderPermissions;
  }, [policies, cancel, edit]);
}
