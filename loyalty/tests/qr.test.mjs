import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsQR from 'jsqr';
import sharp from 'sharp';
import { qrPath } from '../src/lib/qr-path.ts';

// A scanner must read the code we draw — also small and out of focus.
for (const value of ['41820937', '00000000', '99999999', 'https://edupos.example/receipt/7700418209365517']) {
  // `glare` — a white spot on the screen, an eighth of the code wide: where it is. Not over the small square near the
  // lower right corner of a longer code: without it this reader gives up.
  for (const [px, blur, glare] of [[600, 0], [300, 1.2], [160, 0.6], [300, 0, [0.35, 0.75]], [300, 0, [0.62, 0.3]]]) {
    test(`scanner reads ${value} at ${px}px, blur ${blur}${glare ? `, glare at ${glare}` : ''}`, async () => {
      const { size, path } = qrPath(value);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="-4 -4 ${size + 8} ${size + 8}">
        <rect x="-4" y="-4" width="${size + 8}" height="${size + 8}" fill="#fff"/>
        <path d="${path}" fill="#181818"/>
        ${glare ? `<circle cx="${glare[0] * size}" cy="${glare[1] * size}" r="${size / 16}" fill="#fff"/>` : ''}</svg>`;
      let image = sharp(Buffer.from(svg)).ensureAlpha();
      if (blur) image = image.blur(blur);
      const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
      assert.equal(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data, value);
    });
  }
}
