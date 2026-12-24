const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule, plain } = require('./helpers/plain-module.cjs');

const { generalForm, generalPatch, parseLocation, parseRadius } = loadModule('features/settings/generalForm.ts');
const saved = { cafeName: 'EDU', address: '', phone: '', phone2: '', qrGeoLat: null, qrGeoLng: null, workShiftGeoEnabled: false, workShiftGeoRadius: 150 };

test('coordinates come as copied from a map, the distance is a whole number from 20 to 5000 metres', () => {
  assert.deepEqual(plain(parseLocation(' 42.874600, 74.612200 ')), { lat: 42.8746, lng: 74.6122 });
  assert.deepEqual(plain(parseLocation('42.8746;74.6122')), { lat: 42.8746, lng: 74.6122 });
  assert.equal(parseLocation('42.8746'), null);
  assert.equal(parseLocation('91, 10'), null);
  assert.equal(parseLocation('север, юг'), null);
  assert.deepEqual(['20', '5000', '19', '5001', '10.5', ''].map(parseRadius), [20, 5000, null, null, null, null]);
});

test('the shared logo is sent as it is, an empty one removes it', () => {
  assert.deepEqual(plain(generalPatch({ logoData: '' }, saved)), { logoData: '' });
  assert.deepEqual(plain(generalPatch({ cafeName: 'Кафе' }, saved)), { cafeName: 'Кафе' });
});

test('the check of the place is not switched on without the coordinates of the cafe', () => {
  assert.equal(generalPatch({ workShiftGeoEnabled: true }, saved), null);
  assert.deepEqual(plain(generalPatch({ workShiftGeoEnabled: true, cafeLocation: '42.8746, 74.6122' }, saved)),
    { workShiftGeoEnabled: true, qrGeoLat: 42.8746, qrGeoLng: 74.6122 });
  const located = { ...saved, qrGeoLat: 42.8, qrGeoLng: 74.6, workShiftGeoEnabled: true };
  assert.deepEqual(plain(generalPatch({ workShiftGeoRadius: '300' }, located)), { workShiftGeoRadius: 300 });
  assert.equal(generalPatch({ workShiftGeoRadius: '5' }, located), null);
  assert.equal(generalPatch({ cafeLocation: '' }, located), null);
  assert.deepEqual(plain(generalPatch({ cafeLocation: '', workShiftGeoEnabled: false }, located)),
    { workShiftGeoEnabled: false, qrGeoLat: null, qrGeoLng: null });
});

test('settings of an older server open without the new fields', () => {
  const form = generalForm({ cafeName: 'EDU', address: '', phone: '', phone2: '' });
  assert.deepEqual([form.logoData, form.workShiftGeoEnabled, form.workShiftGeoRadius, form.cafeLocation], ['', false, '150', '']);
});
