// Writes assets/sounds/wheel_tick.wav: the click of a picker wheel passing a row.
// It is the click the PWA synthesizes in lib/sound.ts (wheelTick), kept as a file because the app plays files.
// Run: node scripts/make-wheel-tick.cjs
const fs = require('node:fs');
const path = require('node:path');

const RATE = 44_100;
const CLICK_SECONDS = 0.016;
// The click is followed by silence: some players drop a file that ends within a few milliseconds.
const TOTAL_SECONDS = 0.05;
const GAIN = 0.3;

const total = Math.round(RATE * TOTAL_SECONDS);
const click = Math.round(RATE * CLICK_SECONDS);
const data = Buffer.alloc(total * 2);
for (let i = 0; i < click; i++) {
  const t = i / RATE;
  // A dry wooden click: two tones that die out within a few milliseconds, with a soft start.
  const tone = Math.sin(2 * Math.PI * 1500 * t) + 0.45 * Math.sin(2 * Math.PI * 3400 * t);
  const sample = (tone / 1.45) * Math.min(1, t / 0.0006) * Math.exp(-t * 420) * GAIN;
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), i * 2);
}

const header = Buffer.alloc(44);
header.write('RIFF', 0, 'ascii');
header.writeUInt32LE(36 + data.length, 4);
header.write('WAVE', 8, 'ascii');
header.write('fmt ', 12, 'ascii');
header.writeUInt32LE(16, 16);        // PCM header size
header.writeUInt16LE(1, 20);         // PCM
header.writeUInt16LE(1, 22);         // mono
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);  // bytes per second
header.writeUInt16LE(2, 32);         // bytes per sample
header.writeUInt16LE(16, 34);        // bits per sample
header.write('data', 36, 'ascii');
header.writeUInt32LE(data.length, 40);

const file = path.join(__dirname, '../assets/sounds/wheel_tick.wav');
fs.writeFileSync(file, Buffer.concat([header, data]));
console.log(`${path.relative(process.cwd(), file)}: ${44 + data.length} bytes`);
