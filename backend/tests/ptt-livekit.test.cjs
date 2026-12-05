require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const media = require('../src/realtime/ptt-livekit.ts');
const { PttGateway } = require('../src/realtime/ptt.gateway.ts');

function decode(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
}

test('LiveKit issues cafe-scoped listen-only tokens and grants the microphone only during an approved talk', async () => {
  const original = media.liveKitRadio;
  const permissions = [];
  const broadcasts = [];
  const client = (id, channel, ready) => ({
    id, connected: true,
    data: { user: { id, role: 'WAITER', cafeId: 'cafe-a' }, pttChannel: channel, pttLiveKitChannel: channel, pttLiveKitReady: ready },
    handshake: { auth: { token: id } }, emit() {},
  });
  const speaker = client('speaker', 'waiters', false);
  const listener = client('listener', 'waiters', true);
  const legacy = client('old', 'waiters', false);
  const talkId = randomUUID();
  const audience = [speaker, listener, legacy];
  media.liveKitRadio = () => ({
    url: 'wss://radio.example.test/', key: 'test', secret: 'test-secret-for-local-token-tests-only',
    rooms: { async updateParticipant(room, id, options) { permissions.push({ room, id, permission: options.permission }); } },
  });
  try {
    const gateway = new PttGateway({ verifyAsync: async (id) => ({ sub: id }) }, {
      user: { findUnique: async () => ({ id: speaker.id, role: 'WAITER', cafeId: 'cafe-a', isActive: true }) },
      cafe: { findUnique: async () => ({ status: 'active' }) },
    });
    gateway.server = {
      in: () => ({ fetchSockets: async () => audience }),
      to: (rooms) => ({ emit: (event, payload) => broadcasts.push({ rooms, event, payload }) }),
    };
    const enrolled = await gateway.connectLiveKit(speaker, { channel: 'waiters' });
    assert.equal(enrolled.ok, true);
    assert.deepEqual(enrolled.channels.map(({ channel }) => channel), ['general', 'waiters']);
    for (const { channel, token } of enrolled.channels) {
      const claims = decode(token);
      assert.equal(claims.sub, speaker.id);
      assert.equal(claims.video.room, `edu-pos:ptt:cafe-a:${channel}`);
      assert.equal(claims.video.canPublish, false);
      assert.equal(claims.video.canPublishData, false);
    }
    assert.equal(gateway.readyLiveKit(speaker, { channel: 'waiters', ready: true }).ok, true);
    const request = { channel: 'waiters', talkId, codec: 'livekit' };
    assert.equal((await gateway.handleStartTalk(speaker, { channel: 'waiters', talkId })).reason, 'update_required',
      'a client without LiveKit cannot take the channel');
    assert.equal(permissions.length, 0);
    // A listener that has not connected LiveKit does not hold the speaker back.
    const ack = await gateway.handleStartTalk(speaker, request);
    assert.equal(ack.codec, 'livekit');
    assert.equal(broadcasts.at(-1).payload.codec, 'livekit');
    assert.equal(permissions[0].permission.canPublish, true);
    assert.equal(permissions[0].permission.canPublishData, false);
    assert.deepEqual(permissions[0].permission.canPublishSources, radioSources());
    assert.equal((await gateway.handleStartTalk(listener, { ...request, talkId: randomUUID() })).reason, 'busy');
    const trackSid = 'TR_radio123';
    assert.equal(gateway.subscribedLiveKit(legacy, { channel: 'waiters', publisher: 'speaker', trackSid }).ok, false);
    assert.equal(gateway.subscribedLiveKit(listener, { channel: 'waiters', publisher: 'wrong', trackSid }).ok, false);
    const ready = gateway.waitForLiveKitTrack(speaker, { ...request, trackSid });
    assert.equal(gateway.subscribedLiveKit(listener, { channel: 'waiters', publisher: 'speaker', trackSid }).ok, true);
    assert.deepEqual(await ready, { ok: true });
    assert.equal(gateway.keepLiveKitTalk(speaker, request).ok, true);
    await gateway.handleStopTalk(speaker, request);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(permissions[1].permission.canPublish, false);
    assert.equal(broadcasts.at(-1).event, 'ptt_channel_free');
    assert.equal(gateway.keepLiveKitTalk(speaker, request).ok, false);
  } finally {
    media.liveKitRadio = original;
  }
});

function radioSources() {
  const { TrackSource } = require('livekit-server-sdk');
  return [TrackSource.MICROPHONE];
}

test('a room prefix keeps environments apart on a shared LiveKit server', () => {
  const saved = { ...process.env };
  Object.assign(process.env, { PTT_LIVEKIT_ENABLED: 'true', PTT_LIVEKIT_URL: 'wss://radio.example.test', PTT_LIVEKIT_API_KEY: 'k', PTT_LIVEKIT_API_SECRET: 's' });
  try {
    delete process.env.PTT_LIVEKIT_ROOM_PREFIX;
    assert.equal(media.radioRoom('cafe-a', 'general'), 'edu-pos:ptt:cafe-a:general', 'unset keeps the original names');
    assert.ok(media.liveKitRadio());
    process.env.PTT_LIVEKIT_ROOM_PREFIX = 'prod';
    assert.equal(media.radioRoom('cafe-a', 'general'), 'edu-pos:prod:ptt:cafe-a:general');
    process.env.PTT_LIVEKIT_ROOM_PREFIX = 'dev';
    assert.equal(media.radioRoom('cafe-a', 'general'), 'edu-pos:dev:ptt:cafe-a:general');
    assert.ok(media.liveKitRadio());
    for (const bad of ['Prod', 'pr:od', 'a'.repeat(40), '-dev']) {
      process.env.PTT_LIVEKIT_ROOM_PREFIX = bad;
      assert.equal(media.liveKitRadio(), null, `${bad} turns LiveKit off instead of sharing rooms`);
    }
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test('a warm speaker keeps its publish right and starts a talk without waiting for the media server', async () => {
  const original = media.liveKitRadio;
  const permissions = [];
  const client = (id, ready) => ({
    id, connected: true,
    data: { user: { id, role: 'WAITER', cafeId: 'cafe-a' }, pttChannel: 'waiters', pttLiveKitChannel: 'waiters', pttLiveKitReady: ready },
    handshake: { auth: { token: id } }, emit() {},
  });
  const speaker = client('speaker', false);
  const listener = client('listener', true);
  let slowGrant = false;
  media.liveKitRadio = () => ({
    url: 'wss://radio.example.test/', key: 'test', secret: 'test-secret-for-local-token-tests-only',
    rooms: { async updateParticipant(room, id, options) {
      permissions.push({ room, id, canPublish: options.permission.canPublish });
      if (slowGrant) await new Promise(() => {}); // never answers: a warm talk must not wait for it
    } },
  });
  try {
    const gateway = new PttGateway({ verifyAsync: async (id) => ({ sub: id }) }, {
      user: { findUnique: async () => ({ id: speaker.id, role: 'WAITER', cafeId: 'cafe-a', isActive: true }) },
      cafe: { findUnique: async () => ({ status: 'active' }) },
    });
    const events = [];
    gateway.server = { in: () => ({ fetchSockets: async () => [speaker, listener] }), to: () => ({ emit: (event) => events.push(event) }) };
    assert.deepEqual(gateway.readyLiveKit(speaker, { channel: 'waiters', ready: true }), { ok: true, warm: false }, 'old clients stay cold');
    assert.deepEqual(await gateway.readyLiveKit(speaker, { channel: 'waiters', ready: true, warm: true }), { ok: true, warm: true });
    assert.deepEqual(permissions, [{ room: 'edu-pos:ptt:cafe-a:waiters', id: 'speaker', canPublish: true }]);
    // The listener subscribed to the paused track before any talk.
    const trackSid = 'TR_warm1';
    gateway.subscribedLiveKit(listener, { channel: 'waiters', publisher: 'speaker', trackSid });
    slowGrant = true;
    const talk = { channel: 'waiters', talkId: randomUUID(), codec: 'livekit' };
    const ack = await gateway.handleStartTalk(speaker, talk);
    assert.equal(ack.ok, true);
    const started = Date.now();
    assert.deepEqual(await gateway.waitForLiveKitTrack(speaker, { ...talk, trackSid }), { ok: true });
    assert.ok(Date.now() - started < 100, 'listeners already subscribed count at once');
    await gateway.handleStopTalk(speaker, talk);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(events.at(-1), 'ptt_channel_free', 'the channel frees even while the media server is slow');
    slowGrant = false;
    assert.equal(permissions.filter((entry) => entry.canPublish === false).length, 0, 'the right is kept for the next talk');
    // Reconnecting LiveKit starts listen-only again until the client asks.
    await gateway.connectLiveKit(speaker, { channel: 'waiters' });
    assert.deepEqual(gateway.readyLiveKit(speaker, { channel: 'waiters', ready: true }), { ok: true, warm: false });
  } finally {
    media.liveKitRadio = original;
  }
});
