// Draws the icons: `npm run assets`. The sign is the letter o with a plus — the same shape as `Mark` in src/components/icons.tsx.
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const INK = '#181818';
const out = (name) => fileURLToPath(new URL(`../assets/${name}`, import.meta.url));

/** The sign fills `part` of the picture and stands in its middle. */
const picture = (part, color, back) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="1024" height="1024">
  ${back ? `<rect width="100" height="100" fill="${back}"/>` : ''}
  <g transform="translate(50 50) scale(${(part * 100) / 24}) translate(-12.85 -11.4)" fill="none" stroke="${color}">
    <circle cx="9.3" cy="14.6" r="5.4" stroke-width="3.6"/><path d="M19.6 2.2v5.6M16.8 5h5.6" stroke-width="2.4" stroke-linecap="round"/>
  </g></svg>`;

await Promise.all([
  sharp(Buffer.from(picture(0.76, '#FFFFFF', INK))).png().toFile(out('icon.png')),
  // Android cuts its own shape out of the picture: the sign keeps to the middle.
  sharp(Buffer.from(picture(0.5, '#FFFFFF'))).png().toFile(out('adaptive-foreground.png')),
  sharp(Buffer.from(picture(0.9, INK))).png().toFile(out('splash.png')),
  sharp(Buffer.from(picture(0.9, '#F4F4F5'))).png().toFile(out('splash-dark.png')),
  // Android takes only the outline of it and paints it itself.
  sharp(Buffer.from(picture(0.86, '#FFFFFF'))).resize(96).png().toFile(out('notification.png')),
]);
console.log('assets written');
