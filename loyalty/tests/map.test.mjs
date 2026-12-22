import assert from 'node:assert/strict';
import { test } from 'node:test';
import { viewOf, viewOfAll } from '../src/lib/map.ts';

const room = { width: 390, height: 844, top: 100, bottom: 200 };
const spots = [
  { id: 'a', name: 'А', lat: 42.8746, lng: 74.5698 }, { id: 'b', name: 'Б', lat: 42.8401, lng: 74.6101 }, { id: 'c', name: 'В', lat: 42.8812, lng: 74.6402 },
];

/** Where a spot is seen, by the formula of the maps themselves. */
const seen = (spot, { center: [lng, lat], zoom }) => {
  const world = 512 * 2 ** zoom;
  const y = (v) => ((1 - Math.log(Math.tan((v * Math.PI) / 180) + 1 / Math.cos((v * Math.PI) / 180)) / Math.PI) / 2) * world;
  return { x: room.width / 2 + ((spot.lng - lng) / 360) * world, y: room.height / 2 + y(spot.lat) - y(lat) };
};

test('all restaurants stand between what covers the map', () => {
  const view = viewOfAll(spots, room);
  for (const { x, y } of spots.map((spot) => seen(spot, view))) {
    assert.ok(x >= 59.9 && x <= room.width - 59.9, `x ${x}`);
    assert.ok(y >= room.top + 39.9 && y <= room.height - room.bottom - 69.9, `y ${y}`);
  }
  assert.ok(view.zoom > 11 && view.zoom <= 14);
});

test('a single one is not shown from too close, and none at all shows the town', () => {
  assert.equal(viewOfAll([spots[0]], room).zoom, 14);
  assert.deepEqual(viewOfAll([], room).center, [74.6, 42.8746]);
});

test('the chosen one stands in the middle of the free part', () => {
  const { x, y } = seen(spots[1], viewOf(spots[1], 15, room));
  assert.ok(Math.abs(x - 195) < 0.01 && Math.abs(y - (100 + 844 - 200) / 2) < 0.01, `${x} ${y}`);
});
