require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { readEduAiConfig } = require('../src/edu-ai/edu-ai.config.ts');
const { AiSpeechService } = require('../src/edu-ai/ai-speech.service.ts');
const { DEFAULT_TARIFF } = require('../src/edu-ai/ai-pricing.ts');
const { OpenAiProvider } = require('../src/edu-ai/ai-provider.ts');
const { modelLabel, obviousLevel, profileFor, readLevel } = require('../src/edu-ai/ai-modes.ts');

const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 1)]);
const actor = { id: 'user', name: 'Владелец', role: 'OWNER', cafeId: 'cafe' };

const OpenAI = require('openai');

/** Поддельный OpenAI: heard — ответы распознавания, fixed — ответы модели, которая правит орфографию. */
function service({ heard = [], fixed = [], allowed = true, env = { OPENAI_API_KEY: 'test-key' } } = {}) {
  const usage = [], heardCalls = [], fixCalls = [];
  const next = (answers, calls) => { const answer = answers[Math.min(calls.length, answers.length) - 1]; if (answer instanceof Error) throw answer; return answer; };
  const db = { dish: { findMany: async () => [{ name: 'Боорсок' }, { name: 'Пицца {Пепперони}' }, { name: 'Очень длинное название блюда из шести слов' }] } };
  const billing = { assertCanAct: async () => { if (!allowed) throw new Error('Лимит исчерпан'); }, tariff: async () => DEFAULT_TARIFF, record: async (entry) => { usage.push(entry); return 0; } };
  const provider = { respond: async (request) => { fixCalls.push(request); const answer = next(fixed, fixCalls); return { model: request.model, text: typeof answer === 'string' ? answer : JSON.stringify(answer), usage: { inputTokens: 400, cachedInputTokens: 0, outputTokens: 40 } }; } };
  const speech = new AiSpeechService(db, billing, readEduAiConfig(env), provider);
  speech.client = { audio: { transcriptions: { create: async (body) => { heardCalls.push(body); return next(heard, heardCalls); } } } };
  return { speech, usage, heardCalls, fixCalls };
}
const refused = (message) => new OpenAI.BadRequestError(400, { message }, message, new Headers());

test('Kyrgyz speech: gpt-transcribe with menu words, then a cheap model fixes the spelling', async () => {
  const { speech, usage, heardCalls, fixCalls } = service({
    heard: [{ text: ' Бугін қанша  сатылды 250 сом ', languages: [{ code: 'kk' }], usage: { type: 'duration', seconds: 60 } }], fixed: [{ text: 'Бүгүн канча сатылды 250 сом', language: 'ky' }],
  });
  assert.deepEqual(speech.info(), { enabled: true, maxSeconds: 180 });
  assert.deepEqual(await speech.transcribe(actor, WEBM, { language: 'ky' }), { text: 'Бүгүн канча сатылды 250 сом', language: 'ky' });
  const [body] = heardCalls;
  assert.deepEqual([body.model, body.languages, body.file.name, body.language], ['gpt-transcribe', ['ky'], 'voice.webm', undefined]);
  assert.match(body.prompt, /кыргыз/);
  assert.deepEqual(body.keywords.slice(-2), ['Боорсок', 'Пицца Пепперони'], 'forbidden characters are removed, long names are left out');
  assert.ok(body.keywords.every((word) => !/[<>\r\n]/.test(word)), 'the API refuses the whole request otherwise');
  assert.deepEqual([fixCalls[0].model, fixCalls[0].effort, JSON.parse(fixCalls[0].input[0].content).text], ['gpt-6.1-terra', 'low', 'Бугін қанша сатылды 250 сом']);
  assert.deepEqual(usage.map(({ purpose, model, reason, ok }) => [purpose, model, reason, ok]), [['voice', 'gpt-transcribe', 'ky', true], ['voice', 'gpt-6.1-terra', 'polish', true]]);
  assert.ok(Math.abs(usage[0].costUsd - 0.0045) < 1e-9, 'a minute costs $0.0045');
  assert.equal(usage[1].usage.inputTokens, 400, 'the correction is priced by tokens');
});

test('Russian needs no correction; in automatic mode anything else gets it', async () => {
  const russian = { text: 'Сколько продали сегодня?', languages: [{ code: 'ru' }], usage: { type: 'duration', seconds: 3 } };
  for (const language of ['ru', 'auto', undefined]) {
    const { speech, fixCalls, heardCalls } = service({ heard: [russian] });
    assert.deepEqual(await speech.transcribe(actor, WEBM, { language }), { text: 'Сколько продали сегодня?', language: 'ru' });
    assert.deepEqual([fixCalls.length, heardCalls[0].languages], [0, language === 'ru' ? ['ru'] : ['ky', 'ru']]);
  }
  for (const languages of [[{ code: 'tr' }], [], [{ code: 'ru' }]]) {
    const { speech, fixCalls } = service({ heard: [{ text: 'Бүгүн канча сатылды', languages }], fixed: [{ text: 'Бүгүн канча сатылды', language: 'ky' }] });
    assert.equal((await speech.transcribe(actor, WEBM, { language: 'auto' })).language, 'ky');
    assert.equal(fixCalls.length, 1);
  }
});

test('the correction never answers the question, changes a number or breaks the voice input', async () => {
  const heard = [{ text: 'Кечээ 1500 сом чыгым болдубу', languages: [] }];
  const answers = [{ text: 'Кечээ 1600 сом чыгым болдубу', language: 'ky' }, { text: 'Ооба, кечээ 1500 сом чыгым болгон, анын ичинде аренда, такси жана дагы көп башка нерселер бар', language: 'ky' }, { text: '', language: 'ky' }, 'не json', new Error('timeout')];
  for (const fixed of answers) {
    const { speech } = service({ heard, fixed: [fixed] });
    assert.deepEqual(await speech.transcribe(actor, WEBM, { language: 'ky' }), { text: 'Кечээ 1500 сом чыгым болдубу', language: 'ky' });
  }
});

test('a language code OpenAI does not know is dropped and not sent again', async () => {
  const fixed = [{ text: 'Салам', language: 'ky' }];
  const { speech, heardCalls } = service({ heard: [refused("Invalid value: 'ky'"), { text: 'Салам', languages: [] }], fixed });
  await speech.transcribe(actor, WEBM, { language: 'ky' });
  await speech.transcribe(actor, WEBM, { language: 'ky' });
  assert.deepEqual(heardCalls.map((body) => body.languages), [['ky'], undefined, undefined]);
  // Отказ по другой причине не отключает подсказку языка.
  const broken = service({ heard: [refused('Audio file might be corrupted'), refused('Audio file might be corrupted'), { text: 'Салам', languages: [] }], fixed });
  await assert.rejects(broken.speech.transcribe(actor, WEBM, { language: 'ky' }), /Не удалось распознать речь/);
  await broken.speech.transcribe(actor, WEBM, { language: 'ky' });
  assert.deepEqual(broken.heardCalls[2].languages, ['ky']);
});

test('voice: clear refusals, nothing is sent without a right to act', async () => {
  const { speech } = service();
  await assert.rejects(speech.transcribe(actor, undefined, {}), /Запись пустая/);
  await assert.rejects(speech.transcribe(actor, Buffer.from('это не звук, а текст'), {}), /неизвестном формате/);
  const failed = service({ heard: [new Error('HTTP 500')] });
  await assert.rejects(failed.speech.transcribe(actor, WEBM, { language: 'ru' }), /Не удалось распознать речь/);
  assert.deepEqual([failed.usage[0].ok, failed.usage[0].costUsd], [false, 0]);
  await assert.rejects(service({ heard: [{ text: '  ', languages: [] }] }).speech.transcribe(actor, WEBM, { language: 'ru' }), /Речь не слышна/);
  const closed = service({ allowed: false });
  await assert.rejects(closed.speech.transcribe(actor, WEBM, {}), /Лимит/);
  assert.equal(closed.heardCalls.length, 0);
  await assert.rejects(service({ env: {} }).speech.transcribe(actor, WEBM, {}), /не настроено/);
});

test('modes: limits grow with the level; reasoning effort is sent and dropped if the model refuses it', async () => {
  const config = readEduAiConfig({ OPENAI_API_KEY: 'test-key' });
  const [fast, smart, deep] = ['fast', 'smart', 'deep'].map((level) => profileFor(level, config));
  assert.deepEqual([fast.model, smart.model, deep.model, deep.effort], ['gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.2-sol', 'high']);
  assert.ok(fast.maxOutputTokens < smart.maxOutputTokens && smart.maxOutputTokens < deep.maxOutputTokens && deep.maxOutputTokens >= 25000);
  assert.equal(modelLabel('gpt-6.2-sol'), '6.2 Sol');
  assert.deepEqual([obviousLevel('Рахмат!', false, 'deep'), obviousLevel('за месяц', false, 'smart'), obviousLevel('', true), obviousLevel('Почему упала выручка на этой неделе?', false)], ['fast', 'smart', 'fast', null]);
  assert.equal(obviousLevel('да, давай', false, 'deep'), 'smart', 'the most expensive level is only ever chosen by the user');
  assert.deepEqual(['look', 'count', 'action', 'talk', 'why', 'plan', 'audit', 'review'].map((task) => readLevel(JSON.stringify({ task }))),
    ['fast', 'fast', 'fast', 'fast', 'smart', 'smart', 'smart', 'smart']);
  assert.deepEqual([readLevel('не json'), readLevel('{"task":"toString"}')], ['fast', 'fast'], 'an unclear choice stays on the cheap model');

  const provider = new OpenAiProvider(config), sent = [];
  const request = { purpose: 'chat', model: 'm', instructions: '', input: [], effort: 'high', maxOutputTokens: 100, timeoutMs: 1000 };
  provider.client = { responses: { create: async (body) => { sent.push(body); if (body.reasoning) throw new OpenAI.BadRequestError(400, { message: 'reasoning.effort is not supported' }, 'reasoning.effort is not supported', new Headers());
    return { model: 'm', output_text: '', output: [], status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }; } } };
  const answer = await provider.respond(request);
  assert.deepEqual([sent[0].reasoning, sent[1].reasoning, answer.truncated], [{ effort: 'high' }, undefined, true]);
});
