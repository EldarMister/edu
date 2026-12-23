/** What a notification is about; the server writes it (EDU POS, src/loyalty/guest-push.ts). */
export interface News {
  kind: 'purchase' | 'refund' | 'bonuses' | 'welcome' | 'birthday';
  purchaseId?: string;
}

export interface Push {
  /** This build can receive them: on Android it takes google-services.json (README, «Уведомления»). */
  ready: boolean;
  /** The phone can notify by itself, without a server. */
  local: boolean;
  platform: 'android' | 'ios';
  /** Does the phone let the app show them; `undecided` — the guest has not been asked yet. */
  permission(): Promise<'yes' | 'no' | 'undecided'>;
  ask(): Promise<boolean>;
  /** Where Firebase or Apple brings the notifications for this phone. */
  address(): Promise<string>;
  /** The address stops working: the next guest of this phone gets another one. */
  leave(): Promise<void>;
  /** Notifies by itself `after` so many seconds, even if the app is closed by then. */
  show(what: { title: string; body: string; news: News; after: number }): Promise<void>;
  /** What the settings of an Android phone call these notifications. */
  setName(name: string): Promise<void>;
  /** `quiet` — the app shows the news itself, so the phone should not. */
  listen(on: { moved: () => void; came: () => void; opened: (news: News) => void; quiet: (news: News) => boolean }): () => void;
}
