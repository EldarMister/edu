import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsQR from 'jsqr';
import sharp from 'sharp';
import { qrPath } from '../src/lib/qr-path.ts';

// A scanner must read the code we draw — also small and out of focus.
for (const value of ['7700418209365517', '7700000000000001', 'https://edupos.example/card/7700418209365517']) {
  for (const [px, blur] of [[600, 0], [300, 1.2], [160, 0.6]]) {
    test(`scanner reads ${value} at ${px}px, blur ${blur}`, async () => {
      const { size, path } = qrPath(value);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="-4 -4 ${size + 8} ${size + 8}">
        <rect x="-4" y="-4" width="${size + 8}" height="${size + 8}" fill="#fff"/>
        <path d="${path}" fill="#181818"/></svg>`;
      let image = sharp(Buffer.from(svg)).ensureAlpha();
      if (blur) image = image.blur(blur);
      const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
      assert.equal(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data, value);
    });
  }
}
