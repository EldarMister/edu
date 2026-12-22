import type { CustomerName } from '@/api/types';

export interface Google {
  /** The keys of Google Cloud are in this build (README, «Вход через Google»). */
  ready: boolean;
  /** Opens the list of accounts. What EDU POS is to check the guest by; null — the guest has closed the list. */
  ask(): Promise<string | null>;
  /** What Google calls the guest who has just signed in. */
  name(): CustomerName | null;
  /** The next sign-in asks for an account again. */
  leave(): Promise<void>;
  /** Also takes the app out of the guest's Google account. */
  revoke(): Promise<void>;
}
