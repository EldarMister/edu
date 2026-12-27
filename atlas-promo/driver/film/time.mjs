// Время обучения: из чего складывается каждая съёмка и когда она стоит в ролике. Опорные миги — слова диктора.
import { BEATS, PLAN } from './plan.mjs';

export const TEMPO = 0.94; // Голос чуть медленнее записи: это обучение.
const GAP = 0.6, LEAD = 0.8, TAIL = 0.55, CARD = 2.5;
/** Съёмки по порядку: имя, фразы, сколько ещё держать кадр после фразы, сколько ждать до первой. */
export const CLIPS = [
  { name: 'home', beats: ['line1', 'line2', 'line3'], hold: { line1: 0.3, line3: 1.0 } },
  { name: 'need', beats: ['line4'] },
  { name: 'offer', beats: ['offer1', 'offer2'], hold: { offer2: 0.9 }, lead: 1.0 },
  { name: 'skip', beats: ['offer3', 'offer4'], hold: { offer3: 0.5, offer4: 0.9 } },
  { name: 'pickup', beats: ['pickup1', 'pickup2', 'pickup3', 'pickup4'], hold: { pickup2: 0.5, pickup3: 0.6, pickup4: 0.6 }, lead: 0.6 },
  { name: 'arrive', beats: ['arrive1', 'arrive2', 'arrive3'], hold: { arrive1: 0.4, arrive3: 0.9 } },
  { name: 'start', beats: ['ride1'], hold: { ride1: 1.3 } },
  { name: 'stop', beats: ['ride2'], hold: { ride2: 1.9 }, lead: 0.6 },
  { name: 'finish', beats: ['ride3', 'ride4'], hold: { ride3: 0.5, ride4: 1.7 } },
  { name: 'next', beats: ['next1', 'next2', 'next3', 'next4', 'next5'], hold: { next2: 0.7, next5: 0.9 } },
  { name: 'nextdone', beats: ['next6'], hold: { next6: 1.6 } },
  { name: 'nextpause', beats: ['next7'], hold: { next7: 0.7 } },
  { name: 'nextoff', beats: ['next8'], hold: { next8: 0.5 } },
  { name: 'parcel', beats: ['parcel1'], hold: { parcel1: 0.7 } },
  { name: 'parcelget', beats: ['parcel2'], hold: { parcel2: 1.0 } },
  { name: 'parcelgive', beats: ['parcel3'], hold: { parcel3: 1.2 } },
  { name: 'offline', beats: ['trouble1'], hold: { trouble1: 1.2 }, lead: 0.7 },
  { name: 'cancel', beats: ['trouble2'], hold: { trouble2: 0.7 } },
  { name: 'money', beats: ['money1', 'money2', 'money3'], hold: { money3: 0.4 } },
  { name: 'settings', beats: ['settings1'], hold: { settings1: 1.4 } },
  { name: 'profile', beats: ['settings2'], hold: { settings2: 0.4 } },
];

/** `words` — driver/voice/words.json. Возвращает все отметки ролика. */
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
  /** Когда звучит слово: word('line1', 'вправо'); третьим — которое по счёту из одинаковых. */
  const word = (id, text, n = 0) => { const w = beat(id).words.filter(([x]) => x.toLowerCase().replace(/[^а-яёa-z]/g, '').startsWith(text)); if (!w[n]) throw new Error(`нет слова ${text} в ${id}`); return w[n][1]; };
  return { length: t, opening, ending, chapters, clips, beats, beat, word };
}
