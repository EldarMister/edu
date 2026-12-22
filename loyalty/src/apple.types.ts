import type { AppleProof } from '@/api/types';

export interface Apple {
  /** «Sign in with Apple» is there only on an iPhone. */
  ready: boolean;
  /** Opens the window of Apple. What EDU POS is to check the guest by; null — the guest has closed the window. */
  ask(): Promise<AppleProof | null>;
}
