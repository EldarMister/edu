// Короткий звуковой сигнал. Если есть файл в public/sounds, используем его.
import { AudioPlayer, getAudioContext, resumeAudioContext } from './audio';

const player = new AudioPlayer();

type SoundKind = 'notify' | 'newOrder' | 'payment' | 'accept';

export function beep(kind: SoundKind = 'notify') {
  const file =
    kind === 'newOrder'
      ? '/sounds/new-order.mp3'
      : kind === 'payment'
        ? '/sounds/payment%20sound.mp3'
        : kind === 'accept'
          ? '/sounds/accept.mp3'
          : '/sounds/notify.mp3';
  void player.play(file).catch(() => playGeneratedBeep(kind));
}

let tick: { context: AudioContext; buffer: AudioBuffer } | null = null;
let lastTickAt = 0;

/** The click of a picker wheel passing a row, as in a phone's alarm clock. It is made here, not loaded: it must sound at once. */
export function wheelTick() {
  try {
    const ctx = getAudioContext();
    // A context that is not running would keep the clicks and play them together on the next touch.
    if (ctx.state !== 'running') return;
    // A fast spin passes rows quicker than separate clicks can be told apart.
    const now = performance.now();
    if (now - lastTickAt < 28) return;
    lastTickAt = now;
    if (tick?.context !== ctx) {
      const length = Math.round(ctx.sampleRate * 0.016);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        const t = i / ctx.sampleRate;
        // A dry wooden click: two tones that die out within a few milliseconds, with a soft start.
        const tone = Math.sin(2 * Math.PI * 1500 * t) + 0.45 * Math.sin(2 * Math.PI * 3400 * t);
        samples[i] = (tone / 1.45) * Math.min(1, t / 0.0006) * Math.exp(-t * 420);
      }
      tick = { context: ctx, buffer };
    }
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = 0.3;
    source.buffer = tick.buffer;
    source.connect(gain);
    gain.connect(ctx.destination);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start();
  } catch {
    /* звук не критичен */
  }
}

async function playGeneratedBeep(kind: SoundKind = 'notify') {
  try {
    const ctx = await resumeAudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.type = 'sine';
    o.frequency.value = kind === 'newOrder' ? 880 : kind === 'payment' ? 740 : 660;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.start();
    o.stop(ctx.currentTime + 0.36);
    if (kind === 'newOrder' || kind === 'payment') {
      // второй тон для заметности на кухне
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      o2.connect(g2);
      g2.connect(ctx.destination);
      o2.type = 'sine';
      o2.frequency.value = kind === 'payment' ? 988 : 1100;
      g2.gain.setValueAtTime(0.0001, ctx.currentTime + 0.2);
      g2.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.22);
      g2.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.55);
      o2.start(ctx.currentTime + 0.2);
      o2.stop(ctx.currentTime + 0.56);
    }
  } catch {
    /* звук не критичен */
  }
}
