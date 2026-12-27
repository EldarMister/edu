// Голос навигатора: в ролике его читает диктор, поэтому здесь он молчит, но приложение видит, что фраза прозвучала.
type Options = { language?: string; voice?: string; rate?: number; volume?: number; onStart?: () => void; onDone?: () => void; onStopped?: () => void; onError?: (error: Error) => void };
let current: { options: Options; timer: ReturnType<typeof setTimeout> } | null = null;
const said: { at: number; text: string }[] = []; Object.assign(window, { __said: said });
export const getAvailableVoicesAsync = async () => [{ identifier: 'film-ru', name: 'Русский', language: 'ru-RU', quality: 'Enhanced' }];
export function speak(text: string, options: Options = {}) {
  said.push({ at: performance.now(), text }); setTimeout(() => options.onStart?.(), 20);
  const item = { options, timer: setTimeout(() => { if (current === item) current = null; options.onDone?.(); }, 300 + text.length * 60) }; current = item;
}
export async function stop() { if (!current) return; clearTimeout(current.timer); const { options } = current; current = null; options.onStopped?.(); }
export const isSpeakingAsync = async () => !!current;
