import { useCabinetDraft } from '../qr/useQrSettingsDraft';
import { useOrdoCabinet, useOrdoMutations, type OrdoCabinet, type OrdoCafeInput } from './ordo-api';

/** Черновик вкладки кабинета ordo +. */
export function useOrdoDraft<F extends object>(read: (data: OrdoCabinet) => F, toInput: (changes: Partial<F>) => OrdoCafeInput | null) {
  return useCabinetDraft(useOrdoCabinet(), useOrdoMutations().saveCafe, read, toInput);
}
