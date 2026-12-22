/**
 * The map of the browser, where the app is looked at while it is being made; phones have their own (RestaurantMap.tsx). MapLibre
 * in an iframe. It says {type: 'ready'} once, {type: 'drawn'} when the streets have come and {type: 'select', id} on a tap;
 * the app sends it MapState.
 */
import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import type { nameLayers, namesOf } from '@/lib/map';
import type { MapProps } from './RestaurantMap.types';

const MAPLIBRE = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl';

export interface MapState extends Pick<MapProps, 'places' | 'selectedId' | 'dark' | 'top' | 'bottom'> {
  /** Changes together with `style`. */
  look: string;
  style: StyleSpecification;
  names: ReturnType<typeof namesOf>;
  layers: ReturnType<typeof nameLayers>;
}

export type MapMessage = { type: 'ready' } | { type: 'drawn' } | { type: 'select'; id: string };

export const mapPage = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="${MAPLIBRE}.css">
<style>
html,body,#map{margin:0;height:100%;background:#f2f3f0}
body{-webkit-tap-highlight-color:transparent}
.pin{width:44px;height:44px;padding:0;border:0;background:none;color:#181818;cursor:pointer}
.logo{position:absolute;inset:0;box-sizing:border-box;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:15px;
 border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.22),0 0 1px rgba(0,0,0,.35);font:600 18px/1 Roboto,system-ui,sans-serif;transition:transform .25s cubic-bezier(.3,1.6,.5,1),border-color .2s}
.logo img{position:absolute;width:100%;height:100%;object-fit:cover;background:#fff;opacity:0}
.logo img.ready{opacity:1}
.on .logo{transform:scale(1.25);border-color:#181818}
.dark,.dark body,.dark #map{background:#121213}
.dark .pin{color:#f4f4f5}
.dark .logo{border-color:#2f2f33;box-shadow:0 2px 8px rgba(0,0,0,.55)}
.dark .on .logo{border-color:#f4f4f5}
.pin:focus-visible{outline:3px solid currentColor;outline-offset:4px;border-radius:15px}
</style></head><body><div id="map"></div>
<script src="${MAPLIBRE}.js"></script>
<script>
var send = function (m) { parent.postMessage(JSON.stringify(m), '*'); };
var map, pins = {}, shown = null, look = '', last;
var names = function () {
  if (map.getSource('places')) { map.getSource('places').setData(last.names); return; }
  map.addSource('places', { type: 'geojson', data: last.names });
  last.layers.forEach(function (layer) { map.addLayer(Object.assign({ source: 'places' }, layer)); });
};
var draw = function () {
  var state = last;
  state.places.forEach(function (p) {
    var pin = pins[p.id];
    if (!pin) {
      pin = pins[p.id] = document.createElement('button');
      pin.className = 'pin';
      pin.innerHTML = '<span class="logo"><span></span></span>';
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
    pin.setAttribute('aria-label', p.name);
    pin.classList.toggle('on', p.id === state.selectedId);
    pin.style.zIndex = p.id === state.selectedId ? 2 : 1;
  });
  var place = state.places.find(function (p) { return p.id === state.selectedId; });
  if (shown !== null && state.selectedId !== shown && place) {
    map.easeTo({ center: [place.lng, place.lat], zoom: Math.max(map.getZoom(), 13.5), duration: 500, offset: [0, (state.top - state.bottom) / 2] });
  }
  shown = state.selectedId;
};
window.addEventListener('message', function (e) {
  if (e.source !== parent || !e.data || !e.data.places || !window.maplibregl) return;
  last = e.data;
  document.documentElement.className = last.dark ? 'dark' : '';
  if (!map) {
    look = last.look;
    var box = new maplibregl.LngLatBounds();
    last.places.forEach(function (p) { box.extend([p.lng, p.lat]); });
    map = new maplibregl.Map(Object.assign({ container: 'map', style: last.style, attributionControl: false, dragRotate: false, pitchWithRotate: false },
      last.places.length ? { bounds: box, fitBoundsOptions: { padding: { top: last.top + 40, bottom: last.bottom + 70, left: 60, right: 60 }, maxZoom: 14 } }
        : { center: [74.6, 42.8746], zoom: 12 }));
    map.touchZoomRotate.disableRotation();
    // Also after every new look: it comes without the names.
    map.on('style.load', names);
    map.once('idle', function () { send({ type: 'drawn' }); });
  } else if (last.look !== look) {
    look = last.look;
    map.setStyle(last.style, { diff: false });
  } else if (map.getSource('places')) names();
  draw();
});
send({ type: 'ready' });
</script></body></html>`;
