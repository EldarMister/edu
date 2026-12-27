// The link between the phone and the car it is mounted in. Both pages come from the same origin, so they share one object.
export type GnssFix = { latitude: number; longitude: number; accuracy: number; altitude: number; speed: number; heading: number | null; headingAccuracy: number | null; timestamp: number };
type Place = { latitude: number; longitude: number; address: string };
export type PhoneOrder = { id: string; status: string; pickup: Place; dropoff: Place; passenger: string; price: number; distanceMeters: number; durationSeconds: number };
export type Phone = {
  fix(next: GnssFix): void;
  setOnline(value: boolean): void;
  /** What the passenger does in the 3D world: writes to the driver. */
  message(text: string): void;
  /** Ask the server for the next order now instead of waiting for it. */
  offerNow(): void;
  /** The same route service the navigator asks. */
  route(from: { latitude: number; longitude: number }, to: { latitude: number; longitude: number }, course?: number): { geometry: unknown[] };
  back(): void;
  state(): { driverOnline: boolean; order: PhoneOrder | null; earned: number; trips: number };
};
export type World = { cityUrl: string; phoneReady(phone: Phone): void; orderChanged(order: PhoneOrder | null, event: string): void };

const fixes = new Set<(fix: GnssFix) => void>(), networks = new Set<() => void>(), bars = new Set<(style: string) => void>();
let latest: GnssFix | null = null, online = true;
export const latestFix = () => latest;
export const onFix = (listener: (fix: GnssFix) => void) => { fixes.add(listener); return () => { fixes.delete(listener); }; };
export function pushFix(next: GnssFix) { latest = next; [...fixes].forEach(listener => listener(next)); }
export const networkOnline = () => online;
export const onNetwork = (listener: () => void) => { networks.add(listener); return () => { networks.delete(listener); }; };
export function setNetwork(value: boolean) { if (online === value) return; online = value; [...networks].forEach(listener => listener()); }
export const onStatusBar = (listener: (style: string) => void) => { bars.add(listener); };
export const setStatusBar = (style: string) => bars.forEach(listener => listener(style));
/** The 3D page, or nothing when the phone is opened on its own. */
export function world(): World | null {
  try { return window.parent !== window ? (window.parent as unknown as { atlasWorld?: World }).atlasWorld ?? null : null; } catch { return null; }
}
