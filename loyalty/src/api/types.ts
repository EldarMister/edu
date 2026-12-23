/** The contract between this app and EDU POS: its side is `backend/src/loyalty/guest`, see README, «Связь с EDU POS». */
export interface LoyaltyCard {
  /** Either may be empty: the customer fills them in on the profile screen. */
  firstName: string;
  lastName: string;
  /** «2001-05-31». The customer gives it once; null — not given. */
  birthday?: string | null;
  /** Eight digits, shown under the QR so the cashier can type them in. */
  number: string;
  /** What the QR code says. Digits only: a scanner types them the same way on any keyboard layout. */
  qr: string;
  /** Cashback of all restaurants together, in som. */
  balance: number;
}

/** What the guest tells about themselves; a birthday is sent only when it is being given. */
export type CustomerName = Pick<LoyaltyCard, 'firstName' | 'lastName'> & { birthday?: string };

export interface Restaurant {
  id: string;
  name: string;
  /** Address of the picture or a data URL; without it the restaurant is shown by its letter. */
  logo: string | null;
  address: string;
  /** null — the restaurant has not said where it is: it is in the list, but not on the map. */
  lat: number | null;
  lng: number | null;
  cashbackPercent: number;
  /** Not 0 — the guest gets a discount there at once instead of cashback. */
  discountPercent: number;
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

/** What Apple has given to the phone. The name comes only with the first sign-in. */
export interface AppleProof {
  identityToken: string;
  /** By it EDU POS can take the app out of the guest's Apple account when they delete the card. */
  authorizationCode?: string;
  firstName?: string;
  lastName?: string;
}

/** Where to bring the notifications: an address of Firebase on Android, of Apple on iPhone. */
export interface Device {
  token: string;
  platform: 'android' | 'ios';
  language: 'ru' | 'ky';
}

export interface LoyaltyApi {
  /** Trades the ID token of Google for a token of EDU POS; a guest who comes for the first time gets a card. */
  signInGoogle(idToken: string): Promise<string>;
  signInApple(proof: AppleProof): Promise<string>;
  setDevice(device: Device): Promise<void>;
  forgetDevice(token: string): Promise<void>;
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
