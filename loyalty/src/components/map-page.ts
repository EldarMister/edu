/**
 * The map page. It runs in a WebView on the phone and in an iframe in the browser: MapLibre with free OpenFreeMap tiles,
 * so no map keys are needed. It says {type: 'ready'} once and {type: 'select', id} on a tap; the app answers through
 * window.receive(state).
 */
import type { Lang } from '@/lib/strings';

const MAPLIBRE = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl';

export interface MapState {
  /** `tile` — the colour and letter shown until the logo loads, or instead of it. */
  places: { id: string; name: string; logo: string | null; tile: { letter: string; back: string; front: string }; lat: number; lng: number }[];
  selectedId: string | null;
  dark: boolean;
  lang: Lang;
  /** What to say when the map cannot load. */
  failText: string;
  /** Height of what floats over the map at its top and bottom, in px. */
  top: number;
  bottom: number;
}

export const mapPage = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="${MAPLIBRE}.css">
<style>
html,body,#map{margin:0;height:100%;background:#f2f3f0}
body{font-family:Roboto,system-ui,sans-serif;-webkit-tap-highlight-color:transparent}
.pin{width:44px;height:44px;padding:0;border:0;background:none;color:#181818;cursor:pointer}
.logo{position:absolute;inset:0;box-sizing:border-box;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:15px;
 border:2.5px solid #fff;box-shadow:0 3px 12px rgba(0,0,0,.22),0 0 1px rgba(0,0,0,.35);font:600 18px/1 Roboto,system-ui,sans-serif;transition:transform .25s cubic-bezier(.3,1.6,.5,1),border-color .2s}
.logo img{position:absolute;width:100%;height:100%;object-fit:cover;background:#fff;opacity:0}
.logo img.ready{opacity:1}
.name{position:absolute;top:47px;left:50%;width:max-content;max-width:104px;transform:translateX(-50%);font:600 12.5px/1.15 Roboto,system-ui,sans-serif;text-align:center;
 pointer-events:none;text-shadow:0 0 2px #fff,0 0 2px #fff,0 0 3px #fff,0 0 4px #fff,0 0 5px #fff;transition:opacity .2s,top .2s}
.name.off{opacity:0}
.on .logo{transform:scale(1.25);border-color:#181818}
.on .name{top:54px;font-weight:700}
.dark,.dark body,.dark #map{background:#121213}
.dark .pin{color:#f4f4f5}
.dark .logo{border-color:#2f2f33;box-shadow:0 3px 12px rgba(0,0,0,.55)}
.dark .on .logo{border-color:#fff}
.dark .name{text-shadow:0 0 2px #121213,0 0 2px #121213,0 0 3px #121213,0 0 4px #121213,0 0 5px #121213}
.dark #credits a{color:#8c8c92;text-shadow:0 0 2px #121213,0 0 3px #121213}
.pin:focus-visible{outline:3px solid currentColor;outline-offset:4px;border-radius:15px}
#fail{position:absolute;inset:0;display:none;align-items:center;justify-content:center;color:#6b6b6b;font-size:15px;text-align:center;padding:24px}
/* The map's licence asks for these two links. */
#credits{position:absolute;right:18px;bottom:calc(var(--bottom,0px) + 5px);font-size:8.5px;line-height:1}
#credits a{padding:6px 0 6px 5px;color:#7d7d7d;text-decoration:none;text-shadow:0 0 2px #fff,0 0 3px #fff}
</style></head><body><div id="map"></div><div id="fail"></div>
<div id="credits"><a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>
<script src="${MAPLIBRE}.js"></script>
<script>
var host = window.ReactNativeWebView || { postMessage: function (m) { parent.postMessage(m, '*'); } };
var send = function (m) { host.postMessage(JSON.stringify(m)); };
var map, pins = {}, shown = null, fitted = false, styled = '', last;
var fail = function () {
  var note = document.getElementById('fail');
  note.textContent = last.failText;
  note.style.display = 'flex';
};
// The ready-made dark style is almost black: its streets and their names are raised a little.
var DARK = {
  background: { 'background-color': '#121213' }, building: { 'fill-color': '#19191b' }, water: { 'fill-color': '#1d2a33' },
  highway_path: { 'line-color': '#232326' }, highway_minor: { 'line-color': '#2b2b2e' }, highway_major_inner: { 'line-color': '#3a3a3e' },
  highway_major_subtle: { 'line-color': '#3a3a3e' }, highway_motorway_inner: { 'line-color': '#48484d' },
  highway_name_other: { 'text-color': '#a3a3a9' }, highway_name_motorway: { 'text-color': '#a3a3a9' }
};
var prepare = function (style, state) {
  style.layers.forEach(function (layer) {
    if (state.dark) Object.assign(layer.paint = layer.paint || {}, DARK[layer.id]);
    if (layer.type !== 'symbol' || !layer.layout || !layer.layout['text-field'] || /shield|ref/.test(layer.id)) return;
    // No city name: the pins would cover it.
    if (/^(label|place)_(city|state|country)/.test(layer.id)) layer.layout.visibility = 'none';
    layer.layout['text-field'] = ['coalesce', ['get', 'name:' + state.lang], ['get', 'name']];
  });
  return style;
};
var draw = function () {
  var state = last;
  var room = { top: state.top + 40, bottom: state.bottom + 70, left: 60, right: 60 };
  state.places.forEach(function (p) {
    var pin = pins[p.id];
    if (!pin) {
      pin = pins[p.id] = document.createElement('button');
      pin.className = 'pin';
      pin.innerHTML = '<span class="logo"><span></span></span><span class="name"></span>';
      pin.addEventListener('click', function () { send({ type: 'select', id: p.id }); });
      new maplibregl.Marker({ element: pin }).setLngLat([p.lng, p.lat]).addTo(map);
    }
    var logo = pin.firstChild;
    logo.firstChild.textContent = p.tile.letter;
    logo.style.background = p.tile.back;
    logo.style.color = p.tile.front;
    if (p.logo && pin.dataset.logo !== p.logo) {
      pin.dataset.logo = p.logo;
      var old = logo.querySelector('img');
      if (old) old.remove();
      var image = new Image();
      image.alt = '';
      image.onload = function () { this.className = 'ready'; };
      image.src = p.logo;
      logo.appendChild(image);
    }
    pin.lastChild.textContent = p.name;
    pin.classList.toggle('on', p.id === state.selectedId);
    pin.style.zIndex = p.id === state.selectedId ? 2 : 1;
  });
  if (!fitted && state.places.length) {
    fitted = true;
    var box = new maplibregl.LngLatBounds();
    state.places.forEach(function (p) { box.extend([p.lng, p.lat]); });
    map.fitBounds(box, { padding: room, maxZoom: 14, duration: 0 });
  } else if (state.selectedId !== shown) {
    var place = state.places.find(function (p) { return p.id === state.selectedId; });
    if (place) map.easeTo({ center: [place.lng, place.lat], zoom: Math.max(map.getZoom(), 13.5), duration: 500, offset: [0, (state.top - state.bottom) / 2] });
  }
  shown = state.selectedId;
  tidy();
};
// Where restaurants stand close, a name that would cover another one or a logo is hidden until the map is closer.
// The chosen restaurant always keeps its name.
var tidy = function () {
  var order = last.places.slice().sort(function (a, b) { return (b.id === last.selectedId) - (a.id === last.selectedId); });
  var taken = order.map(function (p) {
    var at = map.project([p.lng, p.lat]);
    return { id: p.id, x: at.x, y: at.y, box: [at.x - 22, at.y - 22, at.x + 22, at.y + 22] };
  });
  taken.slice().forEach(function (pin) {
    var name = pins[pin.id].lastChild, half = name.offsetWidth / 2, top = pin.y - 22 + name.offsetTop;
    // A touch of a few px is still easy to read.
    var box = [pin.x - half + 5, top + 2, pin.x + half - 5, top + name.offsetHeight - 2];
    var covers = pin.id !== last.selectedId && taken.some(function (other) {
      return other.id !== pin.id && box[0] < other.box[2] && box[2] > other.box[0] && box[1] < other.box[3] && box[3] > other.box[1];
    });
    name.classList.toggle('off', covers);
    if (!covers) taken.push({ id: pin.id, box: box });
  });
};
window.receive = function (state) {
  last = state;
  document.documentElement.className = state.dark ? 'dark' : '';
  document.documentElement.style.setProperty('--bottom', state.bottom + 'px');
  if (!window.maplibregl) { fail(); return; }
  if (map) draw();
  var wanted = state.lang + state.dark;
  if (wanted === styled) return;
  styled = wanted;
  fetch('https://tiles.openfreemap.org/styles/' + (state.dark ? 'dark' : 'positron')).then(function (r) { return r.json(); }).then(function (style) {
    if (wanted !== styled) return;
    prepare(style, state);
    if (map) { map.setStyle(style); return; }
    map = new maplibregl.Map({ container: 'map', style: style, center: [74.6, 42.8746], zoom: 12,
      attributionControl: false, dragRotate: false, pitchWithRotate: false });
    map.touchZoomRotate.disableRotation();
    map.on('move', tidy);
    draw();
  }).catch(fail);
};
window.addEventListener('message', function (e) { if (e.source === parent && e.data && e.data.places) window.receive(e.data); });
send({ type: 'ready' });
</script></body></html>`;

export type MapMessage = { type: 'ready' } | { type: 'select'; id: string };
