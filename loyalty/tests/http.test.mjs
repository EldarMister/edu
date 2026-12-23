import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { httpApi } from '../src/api/http.ts';

const history = { items: [], hasEarlier: false };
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
      if (req.url.startsWith('/api/loyalty/auth/')) { res.end('{"token":"of EDU POS"}'); return; }
      if (req.method !== 'GET') { res.statusCode = 204; res.end(); return; }
      res.setHeader('Content-Type', 'application/json');
      const answers = { '/api/loyalty/card': { balance: 50 }, '/api/loyalty/last-purchase': { purchase: null } };
      res.end(JSON.stringify(answers[req.url] ?? history));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  api = httpApi(`http://127.0.0.1:${server.address().port}/`, () => 'token');
});
after(() => server.close());

test('calls the addresses described in the README', async () => {
  assert.deepEqual(await api.getCard(), { balance: 50 });
  assert.deepEqual(await api.getHistory('2026-12-01', '2026-12-31'), history);
  assert.deepEqual(await api.getHistory(null, null), history);
  await api.getPurchase('a/1');
  assert.equal(await api.getLastPurchase(), null);
  await api.getMenu('cafe 1');
  await api.setJoined('cafe 1', true);
  await api.setName({ firstName: 'Айбек', lastName: '' });
  await api.deleteAccount();
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), [
    'GET /api/loyalty/card', 'GET /api/loyalty/history?from=2026-12-01&to=2026-12-31', 'GET /api/loyalty/history',
    'GET /api/loyalty/history/a%2F1', 'GET /api/loyalty/last-purchase', 'GET /api/loyalty/restaurants/cafe%201/menu',
    'PUT /api/loyalty/restaurants/cafe%201/membership', 'PUT /api/loyalty/profile', 'DELETE /api/loyalty/profile',
  ]);
  assert.equal(calls[0].auth, 'Bearer token');
  assert.equal(calls[6].body, '{"joined":true}');
  assert.deepEqual(JSON.parse(calls[7].body), { firstName: 'Айбек', lastName: '' });
});

test('trades the token of Google or Apple for one of EDU POS', async () => {
  assert.equal(await api.signInApple({ identityToken: 'of Apple', firstName: 'Айбек' }), 'of EDU POS');
  assert.deepEqual([calls.at(-1).url, JSON.parse(calls.at(-1).body)], ['/api/loyalty/auth/apple', { identityToken: 'of Apple', firstName: 'Айбек' }]);
  assert.equal(await api.signInReview('review', 'secret'), 'of EDU POS');
  assert.deepEqual([calls.at(-1).url, JSON.parse(calls.at(-1).body)], ['/api/loyalty/auth/review', { login: 'review', password: 'secret' }]);
  assert.equal(await api.signInGoogle('of Google'), 'of EDU POS');
  const { method, url, body } = calls.at(-1);
  assert.deepEqual([method, url, body], ['POST', '/api/loyalty/auth/google', '{"idToken":"of Google"}']);
});

test('a refusal is an error, not empty data', async () => {
  await assert.rejects(api.getRestaurants(), /401/);
});
