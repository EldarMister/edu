import { connectSocket } from '../backend';
type Listener = (payload?: unknown) => void;
/** The app's live connection to the server, answered by the simulated server in the same page. */
export class Socket {
  connected = false; auth: unknown; io = { opts: {}, on() {}, off() {} };
  private listeners = new Map<string, Set<Listener>>();
  constructor() { this.connect(); }
  on(event: string, listener: Listener) { if (!this.listeners.has(event)) this.listeners.set(event, new Set()); this.listeners.get(event)!.add(listener); return this; }
  off(event: string, listener?: Listener) { if (listener) this.listeners.get(event)?.delete(listener); else this.listeners.delete(event); return this; }
  once(event: string, listener: Listener) { const run = (payload?: unknown) => { this.off(event, run); listener(payload); }; return this.on(event, run); }
  receive(event: string, payload?: unknown) { this.listeners.get(event)?.forEach(listener => listener(payload === undefined ? undefined : structuredClone(payload))); }
  setConnected(value: boolean) { if (value === this.connected) return; this.connected = value; this.receive(value ? 'connect' : 'disconnect'); }
  connect() { setTimeout(() => connectSocket(this), 60); return this; }
  disconnect() { connectSocket(this, false); this.connected = false; return this; }
  emit() { return this; }
  removeAllListeners() { this.listeners.clear(); return this; }
}
export const io = () => new Socket();
