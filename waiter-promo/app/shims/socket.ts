import { connectSocket, reply } from '../backend';
type Listener = (payload?: unknown) => void;
/** Живая связь с сервером: отвечает подставной сервер на той же странице. */
export class Socket {
  connected = false; active = false; id = 'film'; auth: unknown; io = { opts: {}, on() {}, off() {}, engine: {} };
  private listeners = new Map<string, Set<Listener>>(); private any = new Set<(event: string, payload?: unknown) => void>();
  on(event: string, listener: Listener) { if (!this.listeners.has(event)) this.listeners.set(event, new Set()); this.listeners.get(event)!.add(listener); return this; }
  off(event?: string, listener?: Listener) { if (!event) this.listeners.clear(); else if (listener) this.listeners.get(event)?.delete(listener); else this.listeners.delete(event); return this; }
  once(event: string, listener: Listener) { const run = (payload?: unknown) => { this.off(event, run); listener(payload); }; return this.on(event, run); }
  onAny(l: (event: string, payload?: unknown) => void) { this.any.add(l); return this; } offAny() { this.any.clear(); return this; }
  receive(event: string, payload?: unknown) { const data = payload === undefined ? undefined : structuredClone(payload); this.any.forEach(l => l(event, data)); this.listeners.get(event)?.forEach(l => l(data)); }
  setConnected(value: boolean) { if (value === this.connected) return; this.connected = value; this.receive(value ? 'connect' : 'disconnect'); }
  connect() { this.active = true; setTimeout(() => connectSocket(this), 60); return this; } open() { return this.connect(); }
  disconnect() { this.active = false; connectSocket(this, false); this.connected = false; return this; } close() { return this.disconnect(); }
  /** С `timeout` ответ приходит вторым, первым — ошибка: так делает socket.io. */
  private strict = false;
  timeout(): Socket { const s = Object.create(this) as Socket; s.strict = true; return s; }
  emit(event: string, ...args: unknown[]) { const done = args.at(-1), answer = reply(event, args[0]); if (typeof done === 'function') setTimeout(() => (this.strict ? (done as (e: null, a: unknown) => void)(null, answer) : (done as Listener)(answer)), 40); return this; }
  async emitWithAck(event: string, payload?: unknown) { await new Promise((r) => setTimeout(r, 40)); return reply(event, payload); }
  removeAllListeners() { this.listeners.clear(); return this; }
}
export const io = () => new Socket();
