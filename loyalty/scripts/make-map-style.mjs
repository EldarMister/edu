// Prepares the look of the map: `node scripts/make-map-style.mjs`. The styles go into the app, so that the map does not begin
// with two more trips over the network. They are those of OpenFreeMap, without what the app does not show.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// The ready-made dark style is almost black: its streets and their names are raised a little.
const DARK = {
  background: { 'background-color': '#121213' }, building: { 'fill-color': '#19191b' }, water: { 'fill-color': '#1d2a33' },
  highway_path: { 'line-color': '#232326' }, highway_minor: { 'line-color': '#2b2b2e' }, highway_major_inner: { 'line-color': '#3a3a3e' },
  highway_major_subtle: { 'line-color': '#3a3a3e' }, highway_motorway_inner: { 'line-color': '#48484d' },
  highway_name_other: { 'text-color': '#a3a3a9' }, highway_name_motorway: { 'text-color': '#a3a3a9' },
};

const folder = new URL('../assets/map/', import.meta.url);
await mkdir(folder, { recursive: true });
for (const [from, to] of [['positron', 'light'], ['dark', 'dark']]) {
  const response = await fetch(`https://tiles.openfreemap.org/styles/${from}`);
  if (!response.ok) throw new Error(`${from}: ${response.status}`);
  const style = await response.json();
  // Pictures of mountains for a view of the whole world.
  delete style.sources.ne2_shaded;
  style.layers = style.layers.filter((layer) => layer.source !== 'ne2_shaded'
    // No city name: the logos would cover it.
    && !/^(label|place)_(city|state|country)/.test(layer.id));
  for (const layer of style.layers) {
    if (to === 'dark') Object.assign(layer.paint ??= {}, DARK[layer.id]);
    if (layer.layout?.['text-field'] && !/shield|ref/.test(layer.id)) {
      layer.layout['text-field'] = ['coalesce', ['get', 'name:LANG'], ['get', 'name']];
    }
  }
  await writeFile(fileURLToPath(new URL(`${to}.json`, folder)), `${JSON.stringify(style)}\n`);
}
