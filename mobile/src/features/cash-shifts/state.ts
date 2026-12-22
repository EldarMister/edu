import { useQuery } from '@tanstack/react-query';
import { cashShiftKey } from '@/features/finance/api';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useTerminalLock } from '@/store/terminalLock';

export type CurrentCashShift = {
  id: string; openingAmount: number; expectedAmount: number; collectionAccountName?: string | null;
  openedById?: string; openedByName?: string | null; registerId?: string | null;
};
/** A till of the cafe («Персонал → Кассы»). */
export type CashRegisterRef = { id: string; number: number; name: string };
export type CashShiftState = {
  enabled: boolean; requireClosedOrders?: boolean;
  /** The open shift of this device's till. */
  current: CurrentCashShift | null;
  /** The till of this device (X-EDU-Register, or the cafe's main one); `registers` are all the cafe's tills. */
  register?: CashRegisterRef; registers?: CashRegisterRef[];
};
export const cashShiftEndpoint = '/cash-shifts';

export function useCashShift(enabled = true) {
  const userId = useAuth((state) => state.user?.id);
  const workspace = useAuth((state) => state.workspace);
  // The answer depends on the till the device works at (X-EDU-Register): another till is another shift.
  const registerId = useTerminalLock((state) => state.register?.id ?? null);
  return useQuery({
    queryKey: [...cashShiftKey, 'state', userId, workspace, registerId], enabled: enabled && !!userId, retry: false,
    refetchInterval: 15_000,
    queryFn: async () => (await api.get<CashShiftState>(cashShiftEndpoint)).data,
  });
}

/** PWA cashRegisterName: the till's name when the cafe has more than one; with a single till nothing changes on screen. */
export function cashRegisterName(state: Pick<CashShiftState, 'register' | 'registers'> | undefined) {
  return state?.register && (state.registers?.length ?? 0) > 1 ? state.register.name : null;
}
