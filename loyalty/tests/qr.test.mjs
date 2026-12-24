import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsQR from 'jsqr';
import { qrPath } from '../src/lib/qr-path.ts';

const MARGIN = 4, INK = 0x18, PAPER = 0xff, FINE = 4;

/** The path as a screen shows it: every pixel is the average of FINE × FINE points. The bars are read from the path itself. */
function draw({ size, path }, px, glare) {
  const bars = [...path.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)H([\d.]+)Z/g)];
  assert.equal(bars.map(([bar]) => bar).join(''), path, 'the path has something besides bars');
  const side = px * FINE, scale = side / (size + MARGIN * 2), at = (unit) => Math.round((Number(unit) + MARGIN) * scale);
  const dark = new Uint8Array(side * side);
  for (const [, x1, y1, x2, y2] of bars) for (let y = at(y1); y < at(y2); y++) dark.fill(1, y * side + at(x1), y * side + at(x2));
  if (glare) {
    const cx = at(glare[0] * size), cy = at(glare[1] * size), r = (size / 16) * scale;
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) dark[y * side + x] = 0;
  }
  const grey = new Float64Array(px * px);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    grey[Math.floor(y / FINE) * px + Math.floor(x / FINE)] += (dark[y * side + x] ? INK : PAPER) / FINE ** 2;
  }
  return grey;
}

/** Gaussian, first along the rows and then along the columns. */
function outOfFocus(grey, px, sigma) {
  const reach = Math.ceil(sigma * 3), weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma ** 2)));
  const sum = weights.reduce((a, b) => a + b);
  const inside = (i) => Math.min(px - 1, Math.max(0, i));
  const pass = (from, index) => from.map((_, i) => {
    const x = i % px, y = Math.floor(i / px);
    return weights.reduce((total, weight, k) => total + weight * from[index(x, y, k - reach)], 0) / sum;
  });
  return pass(pass(grey, (x, y, d) => y * px + inside(x + d)), (x, y, d) => inside(y + d) * px + x);
}

// A scanner must read the code we draw — also small and out of focus.
for (const value of ['41820937', '00000000', '99999999', 'https://edupos.example/receipt/7700418209365517']) {
  // `glare` — a white spot on the screen, an eighth of the code wide: where it is. Not over the small square near the
  // lower right corner of a longer code: without it this reader gives up.
  for (const [px, blur, glare] of [[600, 0], [300, 1.2], [160, 0.6], [300, 0, [0.35, 0.75]], [300, 0, [0.62, 0.3]]]) {
    test(`scanner reads ${value} at ${px}px, blur ${blur}${glare ? `, glare at ${glare}` : ''}`, () => {
      let grey = draw(qrPath(value), px, glare);
      if (blur) grey = outOfFocus(grey, px, blur);
      const data = new Uint8ClampedArray(px * px * 4);
      grey.forEach((level, i) => data.set([level, level, level, 255], i * 4));
      assert.equal(jsQR(data, px, px)?.data, value);
    });
  }
}
