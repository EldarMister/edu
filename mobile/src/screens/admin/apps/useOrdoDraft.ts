// Port of PWA features/admin/pages/apps/useOrdoDraft.ts.
import { useOrdoCabinet, useOrdoMutations, type OrdoCabinet, type OrdoCafeInput } from '@/services/api/ordo';
import { useCabinetDraft } from '../qr/useQrSettingsDraft';

/** Черновик вкладки кабинета ordo +. */
export function useOrdoDraft<F extends object>(read: (data: OrdoCabinet) => F, toInput: (changes: Partial<F>) => OrdoCafeInput | null) {
  return useCabinetDraft(useOrdoCabinet(), useOrdoMutations().saveCafe, read, toInput);
}
