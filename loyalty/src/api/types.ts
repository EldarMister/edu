/** The contract between this app and EDU POS. The server part does not exist yet — see README, «Связь с EDU POS». */
export interface LoyaltyCard {
  /** Either may be empty: the customer fills them in on the profile screen. */
  firstName: string;
  lastName: string;
  /** Shown under the QR so the cashier can type it in. */
  number: string;
  /** What the QR code says. Digits only: a scanner types them the same way on any keyboard layout. */
  qr: string;
  /** Cashback of all restaurants together, in som. */
  balance: number;
}

export type CustomerName = Pick<LoyaltyCard, 'firstName' | 'lastName'>;

export interface Restaurant {
  id: string;
  name: string;
  /** Address of the picture or a data URL; without it the restaurant is shown by its letter. */
  logo: string | null;
  address: string;
  lat: number;
  lng: number;
  cashbackPercent: number;
  /** The customer has chosen this restaurant and earns cashback in it. */
  joined: boolean;
  /** Cashback earned in this restaurant, in som. */
  balance: number;
}

export interface CashbackEntry {
  id: string;
  restaurantName: string;
  restaurantLogo: string | null;
  /** Som; negative when the cashback was spent. */
  amount: number;
  checkTotal: number;
  createdAt: string;
}

export interface HistoryMonth {
  /** Newest first. */
  items: CashbackEntry[];
  /** Cashback earned and spent in the month, in som; both are positive. */
  earned: number;
  spent: number;
  /** There is something in the months before this one. */
  hasEarlier: boolean;
}

export interface LoyaltyApi {
  getCard(): Promise<LoyaltyCard>;
  getRestaurants(): Promise<Restaurant[]>;
  /** `month` — «2026-12». */
  getHistory(month: string): Promise<HistoryMonth>;
  setJoined(restaurantId: string, joined: boolean): Promise<void>;
  setName(name: CustomerName): Promise<void>;
  /** Deletes the customer with the card, the cashback and the history. */
  deleteAccount(): Promise<void>;
}
