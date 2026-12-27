// Лист кадров: node lib/sheet.mjs выход.png столбцов ширина файл...
import sharp from 'sharp';
const [out, cols, w, ...files] = process.argv.slice(2);
const C = +cols, W = +w; let H = 0; const parts = [];
for (const [i, f] of files.entries()) {
  const r = await sharp(f).resize(W).png().toBuffer({ resolveWithObject: true }); H ||= r.info.height;
  const x = (i % C) * (W + 6), y = Math.floor(i / C) * (H + 6);
  parts.push({ input: r.data, left: x, top: y });
}
await sharp({ create: { width: C * (W + 6), height: Math.ceil(files.length / C) * (H + 6), channels: 3, background: '#888' } }).composite(parts).png().toFile(out);
