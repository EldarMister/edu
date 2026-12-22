import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { httpApi } from '../src/api/http.ts';

const month = { items: [], earned: 0, spent: 0, hasEarlier: false };
const calls = [];
let server;
let api;

before(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (part) => { body += part; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      if (req.url === '/api/loyalty/restaurants') { res.statusCode = 401; res.end('{}'); return; }
      if (req.method !== 'GET') { res.statusCode = 204; res.end(); return; }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(req.url.startsWith('/api/loyalty/history') ? month : { balance: 50 }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  api = httpApi(`http://127.0.0.1:${server.address().port}/`, () => 'token');
});
after(() => server.close());

test('calls the addresses described in the README', async () => {
  assert.deepEqual(await api.getCard(), { balance: 50 });
  assert.deepEqual(await api.getHistory('2026-12'), month);
  await api.setJoined('cafe 1', true);
  await api.setName({ firstName: 'Айбек', lastName: '' });
  await api.deleteAccount();
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), [
    'GET /api/loyalty/card', 'GET /api/loyalty/history?month=2026-12', 'PUT /api/loyalty/restaurants/cafe%201/membership',
    'PUT /api/loyalty/profile', 'DELETE /api/loyalty/profile',
  ]);
  assert.equal(calls[0].auth, 'Bearer token');
  assert.equal(calls[2].body, '{"joined":true}');
  assert.deepEqual(JSON.parse(calls[3].body), { firstName: 'Айбек', lastName: '' });
});

test('a refusal is an error, not empty data', async () => {
  await assert.rejects(api.getRestaurants(), /401/);
});
