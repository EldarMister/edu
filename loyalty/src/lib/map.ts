import type { SymbolLayerSpecification } from '@maplibre/maplibre-gl-style-spec';

export interface Spot {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

/** The screen of the map, in px, and how much of it is covered from above and from below. */
export interface Room {
  width: number;
  height: number;
  top: number;
  bottom: number;
}

export interface View {
  center: [lng: number, lat: number];
  zoom: number;
}

/** The whole world at zoom 0, in px. */
const WORLD = 512;
/** A logo is 44 px across and has a name under it: how far they keep from the edges of the room. */
const ASIDE = { top: 40, bottom: 70, side: 60 };
/** Closer than this the first view does not come, even to a single restaurant. */
const CLOSEST = 14;
/** The town, for a map with nothing on it. */
const BISHKEK: View = { center: [74.6, 42.8746], zoom: 12 };

/** Web Mercator: both from 0 to 1. */
const project = ({ lat, lng }: Pick<Spot, 'lat' | 'lng'>) => ({
  x: (lng + 180) / 360,
  y: (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2,
});
const unproject = (x: number, y: number): View['center'] => [
  x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
];

/** The camera looks at the middle of the screen, and a point has to stand in the middle of what is not covered. */
const lookAt = (x: number, y: number, zoom: number, { top, bottom }: Room): View => ({
  center: unproject(x, y - (top - bottom) / 2 / (WORLD * 2 ** zoom)), zoom,
});

/** All the spots at once, as close as they allow. */
export function viewOfAll(spots: Spot[], room: Room): View {
  if (!spots.length) return BISHKEK;
  const points = spots.map(project);
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const free = { ...room, top: room.top + ASIDE.top, bottom: room.bottom + ASIDE.bottom };
  const fits = (px: number, part: number) => Math.log2(Math.max(px, 1) / (part * WORLD));
  const zoom = Math.min(CLOSEST, fits(room.width - ASIDE.side * 2, right - left), fits(room.height - free.top - free.bottom, bottom - top));
  return lookAt((left + right) / 2, (top + bottom) / 2, zoom, free);
}

export function viewOf(spot: Spot, zoom: number, room: Room): View {
  const { x, y } = project(spot);
  return lookAt(x, y, zoom, room);
}

/** The names under the logos are drawn by the map itself: it hides those that would cover another one or a logo. */
export const namesOf = (spots: Spot[], selectedId: string | null) => ({
  type: 'FeatureCollection' as const,
  features: spots.map(({ id, name, lat, lng }) => ({
    type: 'Feature' as const, properties: { name, on: id === selectedId }, geometry: { type: 'Point' as const, coordinates: [lng, lat] },
  })),
});

type NameLayer = Pick<SymbolLayerSpecification, 'id' | 'type' | 'layout' | 'paint'>;

/** The first layer lies below the second one, and the map finds room for the upper one first. */
export const nameLayers = (dark: boolean): [names: NameLayer, logos: NameLayer] => [
  {
    id: 'names',
    type: 'symbol',
    layout: {
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12.5,
      'text-line-height': 1.15,
      'text-max-width': 8.4,
      'text-anchor': 'top',
      'text-offset': ['case', ['get', 'on'], ['literal', [0, 2.45]], ['literal', [0, 2]]],
      // The chosen restaurant is the first to get its name.
      'symbol-sort-key': ['case', ['get', 'on'], 0, 1],
    },
    paint: { 'text-color': dark ? '#f4f4f5' : '#181818', 'text-halo-color': dark ? '#121213' : '#ffffff', 'text-halo-width': 1.8 },
  },
  {
    // An unseen square as large as a logo (the icon is 21 px, and the map adds 2 px around it): the names keep clear of it.
    id: 'logos',
    type: 'symbol',
    layout: { 'icon-image': 'bank', 'icon-size': 1.9, 'icon-allow-overlap': true },
    paint: { 'icon-opacity': 0 },
  },
];
