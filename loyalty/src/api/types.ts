/** The contract between this app and EDU POS. The server part does not exist yet — see README, «Связь с EDU POS». */
export interface LoyaltyCard {
  /** Either may be empty: the customer fills them in on the profile screen. */
  firstName: string;
  lastName: string;
  /** Eight digits, shown under the QR so the cashier can type them in. */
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

/** A paid check with the customer's card shown at the till. Sums are in som and never negative. */
export interface Purchase {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantLogo: string | null;
  createdAt: string;
  /** The whole check. */
  total: number;
  /** Cashback earned with it, and cashback it was partly paid with. */
  earned: number;
  spent: number;
}

/** What the till got back from the tax service for a check. In EDU POS these are the `fiscal…` fields of an order. */
export interface FiscalReceipt {
  number: string;
  /** Фискальный признак. */
  sign: string | null;
  /** What the QR of the tax service says; the check is verified by it. */
  qr: string | null;
  /** ИНН of the seller. */
  inn: string | null;
  issuedAt: string;
}

export interface PurchaseDetails extends Purchase {
  restaurantAddress: string | null;
  /** As the till numbered the order. */
  orderNumber: string;
  /** `price` is for one, before discounts. */
  items: { name: string; quantity: number; price: number }[];
  /** What was added to the dishes or, below zero, taken off. Together with them it makes `total`. */
  extras: { kind: 'discount' | 'service' | 'packaging' | 'rounding'; amount: number }[];
  /** How the part not covered by cashback was paid; null — not known. */
  paidBy: 'cash' | 'card' | 'qr' | 'mixed' | null;
  /** null — the restaurant's till has not issued one. */
  receipt: FiscalReceipt | null;
}

export interface History {
  /** All purchases of the period, newest first. */
  items: Purchase[];
  /** There are purchases before this period. */
  hasEarlier: boolean;
}

export interface LoyaltyApi {
  /** Trades the ID token of Google for a token of EDU POS; a guest who comes for the first time gets a card. */
  signIn(idToken: string): Promise<string>;
  getCard(): Promise<LoyaltyCard>;
  getRestaurants(): Promise<Restaurant[]>;
  /** Whole days, both included: «2026-12-01», «2026-12-31»; null — no limit. */
  getHistory(from: string | null, to: string | null): Promise<History>;
  getPurchase(id: string): Promise<PurchaseDetails>;
  /** The newest one; null — there have been none. Asked again and again while the card is open at the till. */
  getLastPurchase(): Promise<PurchaseDetails | null>;
  setJoined(restaurantId: string, joined: boolean): Promise<void>;
  setName(name: CustomerName): Promise<void>;
  /** Deletes the customer with the card, the cashback and the history. */
  deleteAccount(): Promise<void>;
}
