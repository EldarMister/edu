// Время обучения: из чего складывается каждая съёмка и когда она стоит в ролике. Опорные миги — слова диктора.
import { BEATS, PLAN } from './plan.mjs';

export const TEMPO = 0.94; // Голос чуть медленнее записи: это обучение.
const GAP = 0.6, LEAD = 0.8, TAIL = 0.55, CARD = 2.3;
/** Съёмки по порядку: имя, фразы, сколько ещё держать кадр после фразы, сколько ждать до первой. */
export const CLIPS = [
  { name: 'login', beats: ['start1', 'start2', 'start3'], hold: { start1: 0.9, start2: 0.4, start3: 0.5 } },
  { name: 'tables', beats: ['tables1', 'tables2', 'tables3'], hold: { tables1: 0.5, tables3: 1.0 } },
  { name: 'order', beats: ['order1', 'order2', 'order3', 'order4'], hold: { order1: 0.4, order2: 0.5, order3: 0.7, order4: 0.5 } },
  { name: 'size', beats: ['spec1'], hold: { spec1: 0.7 } },
  { name: 'weight', beats: ['spec2'], hold: { spec2: 0.9 } },
  { name: 'extras', beats: ['spec3'], hold: { spec3: 0.9 } },
  { name: 'set', beats: ['spec4'], hold: { spec4: 1.0 } },
  { name: 'cart', beats: ['cart1', 'cart2', 'cart3', 'cart4'], hold: { cart2: 0.5, cart3: 0.4, cart4: 1.0 } },
  { name: 'more', beats: ['cart5'], hold: { cart5: 1.1 } },
  { name: 'guests', beats: ['cart6'], hold: { cart6: 0.7 } },
  { name: 'offline', beats: ['cart7'], hold: { cart7: 0.9 } },
  { name: 'ready', beats: ['cook1', 'cook2', 'cook3'], hold: { cook1: 0.4, cook2: 0.4, cook3: 0.9 } },
  { name: 'reject', beats: ['cook4'], hold: { cook4: 0.9 } },
  { name: 'qr', beats: ['cook5'], hold: { cook5: 0.9 } },
  { name: 'dish', beats: ['dish1', 'dish2'], hold: { dish2: 1.2 } },
  { name: 'pack', beats: ['dish3'], hold: { dish3: 1.4 } },
  { name: 'carry', beats: ['dish4'], hold: { dish4: 1.6 } },
  { name: 'many', beats: ['dish5'], hold: { dish5: 1.2 } },
  { name: 'edit', beats: ['change1'], hold: { change1: 1.3 } },
  { name: 'cancel', beats: ['change2'], hold: { change2: 1.0 } },
  { name: 'ask', beats: ['change3'], hold: { change3: 1.2 } },
  { name: 'pencil', beats: ['move1', 'move2'], hold: { move2: 2.4 } },
  { name: 'join', beats: ['move3'], hold: { move3: 1.4 } },
  { name: 'bill', beats: ['pay1'], hold: { pay1: 0.7 } },
  { name: 'pay', beats: ['pay2', 'pay3'], hold: { pay2: 0.6, pay3: 0.5 } },
  { name: 'cash', beats: ['pay4'], hold: { pay4: 0.9 } },
  { name: 'mixed', beats: ['pay5'], hold: { pay5: 0.8 } },
  { name: 'split', beats: ['pay6'], hold: { pay6: 1.2 } },
  { name: 'register', beats: ['pay7'], hold: { pay7: 0.6 } },
  { name: 'closed', beats: ['after1'], hold: { after1: 0.9 } },
  { name: 'refund', beats: ['after2'], hold: { after2: 0.7 } },
  { name: 'radio', beats: ['fin1'], hold: { fin1: 1.3 } },
  { name: 'cabinet', beats: ['fin2'], hold: { fin2: 0.6 } },
  { name: 'finish', beats: ['fin3'], hold: { fin3: 0.9 } },
];

/** `words` — voice/words.json. Возвращает все отметки ролика. */
export function timeline(words) {
  const long = (id) => words[id].at(-1)[2] / TEMPO;
  const chapters = [], clips = [], beats = [];
  const say = (id, at) => { const b = BEATS.find((x) => x.id === id); const x = { ...b, at, to: at + long(id), words: words[id].map(([w, a, z]) => [w, at + a / TEMPO, at + z / TEMPO]) }; beats.push(x); return x; };
  let t = 0.9; t = say('intro', t).to + 1.1; const opening = t;
  let number = 0;
  for (const c of PLAN) {
    if (!c.title) continue;
    const chapter = { id: c.id, title: c.title, number: ++number, at: t }; chapters.push(chapter); t += CARD; chapter.open = t;
    for (const clip of CLIPS.filter((x) => c.beats.some(([id]) => id === x.beats[0]))) {
      const from = t; t += clip.lead ?? (from === chapter.open ? LEAD : 0.55);
      clip.beats.forEach((id, i) => { const b = say(id, t); b.clip = clip.name; t = b.to + (clip.hold?.[id] ?? 0) + (i < clip.beats.length - 1 ? GAP : TAIL); });
      clips.push({ name: clip.name, chapter: c.id, from, to: t });
    }
    chapter.to = t;
  }
  const ending = t; t = say('end', t + 0.9).to + 1.9;
  const beat = (id) => beats.find((b) => b.id === id);
  /** Когда звучит слово: word('order1', 'коснитесь'); третьим — которое по счёту из одинаковых. */
  const word = (id, text, n = 0) => { const w = beat(id).words.filter(([x]) => x.toLowerCase().replace(/[^а-яёa-z]/g, '').startsWith(text)); if (!w[n]) throw new Error(`нет слова ${text} в ${id}`); return w[n][1]; };
  return { length: t, opening, ending, chapters, clips, beats, beat, word };
}
