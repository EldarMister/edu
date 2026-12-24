require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { resolvePermissions } = require('../src/common/permissions.ts');
const { AuditService } = require('../src/audit/audit.service.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { MenuModifiersService } = require('../src/warehouse/menu-modifiers.ts');
const { MenuEntryService } = require('../src/admin/menu-entry.service.ts');
const { PurchasesService } = require('../src/warehouse/purchases.service.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');
const { WarehousePackagesService } = require('../src/warehouse/packages.ts');
const { PreparationProductionService } = require('../src/warehouse/preparation-production.ts');
const { InvoiceMatchingService } = require('../src/warehouse/invoice-matching.service.ts');
const { finishInvoice } = require('../src/warehouse/invoice-validation.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { StatisticsService } = require('../src/admin/statistics.service.ts');
const { BillingService } = require('../src/billing/billing.service.ts');
const { readEduAiConfig } = require('../src/edu-ai/edu-ai.config.ts');
const { AiBillingService } = require('../src/edu-ai/ai-billing.service.ts');
const { AiActionsService } = require('../src/edu-ai/ai-actions.service.ts');
const { CatalogService } = require('../src/admin/catalog.service.ts');
const { AdminOrdersService } = require('../src/admin/admin-orders.service.ts');
const { FinanceService } = require('../src/finance/finance.service.ts');
const { WarehouseDocumentsService } = require('../src/warehouse/documents.service.ts');
const { WarehouseSuppliersService } = require('../src/warehouse/suppliers.ts');
const { AiCatalogService } = require('../src/edu-ai/ai-catalog.service.ts');
const { AiInvoiceService } = require('../src/edu-ai/ai-invoice.service.ts');
const { AiProposalsService } = require('../src/edu-ai/ai-proposals.service.ts');
const { AiReportsService } = require('../src/edu-ai/ai-reports.service.ts');
const { AiDataService } = require('../src/edu-ai/ai-data.service.ts');
const { AiChatService } = require('../src/edu-ai/ai-chat.service.ts');
const { AiProviderError, OpenAiProvider } = require('../src/edu-ai/ai-provider.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Use an isolated local test database');
}

const BASIC = 'gpt-6.1-terra';
const COMPLEX = 'gpt-6.2-sol';
const usage = { inputTokens: 1200, cachedInputTokens: 200, outputTokens: 150 };
const say = (text) => ({ model: BASIC, text, toolCalls: [], output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }], usage });
const call = (...calls) => {
  const toolCalls = calls.map(([name, args]) => ({ callId: `call_${randomUUID()}`, name, arguments: JSON.stringify(args) }));
  return { model: BASIC, text: '', toolCalls, usage,
    output: toolCalls.map((item) => ({ type: 'function_call', call_id: item.callId, name: item.name, arguments: item.arguments })) };
};
const toolOutputs = (request) => request.input.filter((item) => item.type === 'function_call_output').map((item) => JSON.parse(item.output));

/**
 * Поддельный провайдер OpenAI: отвечает по сценарию теста и записывает все запросы.
 * Автотесты не обращаются к OpenAI и не расходуют баланс API.
 */
class FakeProvider {
  constructor() { this.requests = []; this.failures = []; this.script = () => say('Готово.'); }
  async respond(request) {
    this.requests.push(request);
    let answer;
    // Проверка внутри сценария не должна потеряться в обработке ошибок чата: тест увидит её в failures.
    try { answer = await this.script(request, this.requests.filter((item) => item.purpose === request.purpose).length - 1); } catch (error) { this.failures.push(error); throw error; }
    if (answer instanceof Error) throw answer;
    return answer;
  }
  models(purpose) { return this.requests.filter((item) => !purpose || item.purpose === purpose).map((item) => item.model); }
}

async function setup() {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const events = new Proxy({}, { get: () => () => undefined });
  const config = readEduAiConfig({ OPENAI_API_KEY: 'test-key', OPENAI_MODEL: BASIC, OPENAI_INVOICE_FALLBACK_MODEL: COMPLEX });
  const provider = new FakeProvider();
  const recognition = { next: null, calls: 0, imagePages: [],
    async recognize() { this.calls++; if (this.fail) throw new Error(this.fail); return JSON.parse(JSON.stringify(this.next)); },
    async pageImages(_files, pages) { this.imagePages.push([...pages]); return { pageCount: this.next?.pageCount ?? this.pageCount ?? 1, images: pages.map((page) => ({ page, mime: 'image/png', data: Buffer.from(`page-${page}`) })) }; } };
  const audit = new AuditService(db);
  const recipes = new RecipesService(db, events);
  const menu = new MenuEntryService(db, recipes, new MenuModifiersService(db, events), events, audit);
  const purchases = new PurchasesService(db);
  const ingredients = new IngredientsService(db, purchases);
  const billingCore = new BillingService(db);
  const billing = new AiBillingService(db, billingCore, config);
  const invoices = new AiInvoiceService(db, recognition, new InvoiceMatchingService(db), purchases, config);
  const finance = new FinanceService(db, audit);
  const actions = new AiActionsService(db, new CatalogService(db, events, audit), new WarehouseSuppliersService(db), finance, new WarehouseDocumentsService(db), audit);
  const proposals = new AiProposalsService(db, recipes, menu, ingredients, new WarehousePackagesService(db), new PreparationProductionService(db), invoices, actions, audit);
  const reports = new AiReportsService(new StatisticsService(db, new SettingsService(db, audit, events)), recipes, ingredients, purchases, new AdminOrdersService(db), finance);
  const chat = new AiChatService(db, billing, new AiCatalogService(db, recipes), proposals, invoices, reports, new AiDataService(db), provider, config);

  const cafe = await db.cafe.create({ data: { name: `Ак-Булак ${randomUUID().slice(0, 8)}` } });
  const user = (role, name) => db.user.create({ data: { cafeId: cafe.id, name, role, phone: `+996${Math.floor(1e8 + Math.random() * 9e8)}`, passwordHash: 'x' } });
  const ownerRow = await user('OWNER', 'Владелец');
  const actor = (row, permissions) => ({ id: row.id, name: row.name, role: row.role, cafeId: row.cafeId, phone: row.phone,
    permissions: permissions ?? resolvePermissions(row.role, null) });
  const owner = actor(ownerRow);
  const inCafe = (fn) => runWithTenant({ cafeId: cafe.id }, fn);
  /** Отправляет сообщение и ждёт, пока фоновый ответ будет готов. */
  const ask = async (who, text, extra = {}) => {
    const sent = await runWithTenant({ cafeId: who.cafeId }, () => chat.send(who, { text, clientKey: randomUUID(), ...extra }));
    await chat.background;
    if (provider.failures.length) throw provider.failures.shift();
    const conversation = await runWithTenant({ cafeId: who.cafeId }, () => chat.get(who, sent.conversationId));
    return { ...sent, conversation, reply: conversation.messages.at(-1) };
  };
  return { db, cafe, owner, ownerRow, user, actor, inCafe, ask, provider, recognition, config, chat, proposals, billing, billingCore, recipes, menu, ingredients, purchases, reports, audit };
}

/** Меню и склад «Ак-Булака» для сценариев: пицца с техкартой, пепперони и мука на складе. */
async function seedMenu(env) {
  const { db, owner, inCafe, ingredients, menu } = env;
  return inCafe(async () => {
    await db.warehouse.create({ data: { cafeId: env.cafe.id, name: 'Основной склад', isDefault: true } }).catch(() => undefined);
    const category = await db.category.create({ data: { name: 'Пицца', sortOrder: 1 } });
    const flour = await ingredients.create({ name: 'Мука', unit: 'kg', kind: 'raw', stock: 10, avgCost: 60 }, owner);
    const cheese = await ingredients.create({ name: 'Сыр моцарелла', unit: 'kg', kind: 'raw', stock: 5, avgCost: 700 }, owner);
    const pepperoni = await ingredients.create({ name: 'Пепперони', unit: 'kg', kind: 'raw', stock: 2, avgCost: 1200 }, owner);
    const entry = (name, price, items) => menu.save(null, { catalogKind: 'recipe', dish: { name, categoryId: category.id, price },
      recipe: { items }, requestKey: randomUUID() }, owner);
    const pizza = await entry('Пицца Пепперони', 520, [{ ingredientId: flour.id, amount: 200, unit: 'g' }, { ingredientId: cheese.id, amount: 120, unit: 'g' }]);
    const margarita = await entry('Пицца Маргарита', 450, [{ ingredientId: flour.id, amount: 200, unit: 'g' }, { ingredientId: cheese.id, amount: 150, unit: 'g' }]);
    return { category, flour, cheese, pepperoni, pizza: pizza.dish, margarita: margarita.dish };
  });
}

const connect = (env) => env.inCafe(() => env.billing.connect(env.cafe.id));

test('OpenAI request: Responses API with store: false, strict tools and no personal data', async () => {
  const provider = new OpenAiProvider(readEduAiConfig({ OPENAI_API_KEY: 'test-key' }));
  let sent;
  provider.client = { responses: { create: async (body) => { sent = body; return { model: BASIC, output_text: 'ok', output: [], usage: { input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 3 } } }; } } };
  const answer = await provider.respond({ purpose: 'chat', model: BASIC, instructions: 'x', input: [{ role: 'user', content: 'привет' }],
    tools: [{ name: 'search_catalog', description: 'd', parameters: { type: 'object', properties: {}, required: [], additionalProperties: false } }],
    maxOutputTokens: 100, timeoutMs: 1000, safetyKey: 'edu-1' });
  assert.equal(sent.store, false, 'the dialogue is not stored at OpenAI');
  assert.equal(sent.model, BASIC);
  assert.deepEqual(sent.tools.map((tool) => [tool.type, tool.strict]), [['function', true]]);
  assert.deepEqual(answer.usage, { inputTokens: 10, cachedInputTokens: 4, cacheWriteTokens: 3, outputTokens: 2 });

  const missing = new OpenAiProvider(readEduAiConfig({}));
  await assert.rejects(() => missing.respond({ purpose: 'chat', model: BASIC, instructions: '', input: [], maxOutputTokens: 1, timeoutMs: 1 }), AiProviderError);
});

test('«Добавь в техкарту пепперони» ends with a clarifying question, not with a change', { skip: !url }, async () => {
  const env = await setup();
  try {
    const seed = await seedMenu(env);
    await connect(env);
    env.provider.script = (request, index) => {
      if (index === 0) return call(['search_catalog', { query: 'пепперони', types: ['dish'] }], ['search_catalog', { query: 'пепперони', types: ['ingredient', 'preparation'] }]);
      const [dishes, stock] = toolOutputs(request);
      assert.deepEqual(dishes.results.map((hit) => hit.name), ['Пицца Пепперони']);
      assert.deepEqual(stock.results.map((hit) => [hit.name, hit.match]), [['Пепперони', 'exact']]);
      return { ...call(['offer_choices', { options: ['Пицца Пепперони, 50 г', 'Создай блюдо Пепперони'] }]), text: '' };
    };
    const original = env.provider.script;
    let turn = 0;
    env.provider.script = (request, index) => index < 2 ? original(request, index) : (turn++, say('В какое блюдо добавить пепперони и сколько граммов?'));
    const { conversation, reply } = await env.ask(env.owner, 'Добавь в техкарту пепперони.');
    assert.equal(reply.status, 'done');
    assert.match(reply.text, /В какое блюдо/);
    assert.deepEqual(reply.blocks, [{ type: 'choices', options: ['Пицца Пепперони, 50 г', 'Создай блюдо Пепперони'] }]);
    assert.equal(conversation.proposals.length, 0, 'nothing is proposed before the dish and the amount are known');
    assert.deepEqual([...new Set(env.provider.models())], [BASIC], 'an ordinary request is served by the main model only');
    const first = env.provider.requests[0];
    assert.ok(first.tools.some((tool) => tool.name === 'propose_recipe_change'));
    assert.match(first.instructions, /Ак-Булак/);
    const recipe = await env.inCafe(() => env.recipes.getMenuRecipe(seed.pizza.id));
    assert.equal(recipe.items.length, 2, 'the recipe is untouched');
    const metrics = await env.db.aiUsage.findMany({ where: { cafeId: env.cafe.id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(metrics.map((row) => [row.model, row.purpose, row.inputTokens, row.ok]), Array(3).fill([BASIC, 'chat', 1200, true]));
    assert.ok(metrics.every((row) => Number(row.costUsd) > 0));
    const status = await env.inCafe(() => env.billing.status(env.cafe.id));
    const { _sum: spent } = await env.db.aiUsage.aggregate({ where: { cafeId: env.cafe.id }, _sum: { costUsd: true } });
    assert.equal(status.state, 'trial');
    assert.equal(status.usedPercent, Math.floor(Number(spent.costUsd) / 0.6 * 1000) / 10, 'the answer takes exactly what its model calls cost');

    // The next turn carries the earlier findings to the model as text, without the earlier tool traffic.
    env.provider.script = () => say('Понял.');
    await env.ask(env.owner, 'Пицца Пепперони, 50 г', { conversationId: conversation.id });
    const followUp = env.provider.requests.at(-1).input;
    assert.equal(followUp.length, 3);
    assert.match(followUp[1].content, new RegExp(seed.pizza.id));
    assert.match(followUp[1].content, /Показаны кнопки/);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('a clear request gives an editable preview that is applied exactly once after the confirmation', { skip: !url }, async () => {
  const env = await setup();
  try {
    const seed = await seedMenu(env);
    await connect(env);
    env.provider.script = (_request, index) => [
      () => call(['search_catalog', { query: 'Пицца Пепперони', types: ['dish', 'ingredient'] }]),
      () => call(['get_recipe', { dishId: seed.pizza.id }]),
      () => call(['propose_recipe_change', { dishId: seed.pizza.id, changes: [{ action: 'add', ingredientId: seed.pepperoni.id, newIngredientName: null, gross: 50, net: null, unit: 'g' }],
        outputQuantity: null, outputUnit: null, instructions: null, estimated: false }]),
      () => say('Подготовил изменение техкарты — проверьте и подтвердите.'),
    ][index]();
    const { conversation, reply } = await env.ask(env.owner, 'Добавь 50 г пепперони в техкарту Пиццы Пепперони');
    assert.equal(reply.statusText, 'Готово к проверке');
    assert.equal(conversation.proposals.length, 1);
    let proposal = conversation.proposals[0];
    assert.deepEqual([proposal.kind, proposal.status], ['recipe_change', 'pending']);
    const added = proposal.preview.rows.find((row) => row.change === 'added');
    assert.deepEqual([added.name, added.gross, added.unit, added.lineCost], ['Пепперони', 50, 'g', 60], 'the cost is calculated by EDU POS: 50 g × 1200 сом/кг');
    assert.equal(proposal.preview.rows.filter((row) => row.change === 'same').length, 2);
    assert.ok(proposal.preview.foodCost > proposal.preview.before.foodCost);
    const before = await env.db.dish.findUnique({ where: { id: seed.pizza.id } });
    assert.equal((await env.inCafe(() => env.recipes.getMenuRecipe(seed.pizza.id))).items.length, 2, 'nothing is written before the confirmation');

    // The user edits the preview: 60 g instead of 50. The server recalculates the cost.
    proposal = await env.inCafe(() => env.proposals.update(env.owner, proposal.id, { items: proposal.payload.items.map((row) => row.ingredientId === seed.pepperoni.id ? { ...row, gross: 60 } : row) }));
    assert.equal(proposal.preview.rows.find((row) => row.change === 'added').lineCost, 72);

    const [first, second] = await Promise.allSettled([
      env.inCafe(() => env.proposals.confirm(env.owner, proposal.id)), env.inCafe(() => env.proposals.confirm(env.owner, proposal.id)),
    ]);
    const outcomes = [first, second].map((result) => result.status === 'fulfilled' ? result.value.outcome : result.reason.status);
    assert.ok(outcomes.includes('applied') && outcomes.every((value) => value === 'applied' || value === 409), `two simultaneous confirmations: ${outcomes}`);
    const again = await env.inCafe(() => env.proposals.confirm(env.owner, proposal.id));
    assert.deepEqual([again.outcome, again.proposal.status], ['applied', 'applied'], 'a repeated confirmation returns the saved result');
    assert.match(again.proposal.result.links[0].href, new RegExp(`view=recipes&editor=entry&id=${seed.pizza.id}`));

    const after = await env.db.dish.findUnique({ where: { id: seed.pizza.id } });
    assert.equal(after.recipeVersion, before.recipeVersion + 1, 'the recipe is saved once');
    const recipe = await env.inCafe(() => env.recipes.getMenuRecipe(seed.pizza.id));
    assert.deepEqual(recipe.items.map((item) => [item.name, item.amount]).sort(), [['Мука', 200], ['Пепперони', 60], ['Сыр моцарелла', 120]]);
    const log = await env.db.auditLog.findMany({ where: { cafeId: env.cafe.id, actionType: 'AI_PROPOSAL_APPLIED' } });
    assert.equal(log.length, 1);
    assert.equal(log[0].entityId, proposal.id);
    await assert.rejects(() => env.inCafe(() => env.proposals.update(env.owner, proposal.id, { items: [] })), /уже сохранено/);
    await assert.rejects(() => env.inCafe(() => env.proposals.cancel(env.owner, proposal.id)), /уже сохранено/);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('a card changed by someone else refreshes the preview instead of overwriting their work', { skip: !url }, async () => {
  const env = await setup();
  try {
    const seed = await seedMenu(env);
    await connect(env);
    const where = await env.inCafe(async () => {
      const conversation = await env.db.aiConversation.create({ data: { cafeId: env.cafe.id, userId: env.owner.id } });
      const message = await env.db.aiMessage.create({ data: { cafeId: env.cafe.id, conversationId: conversation.id, role: 'assistant' } });
      return { conversationId: conversation.id, messageId: message.id };
    });
    const proposal = await env.inCafe(() => env.proposals.proposeRecipeChange(env.owner, where, { dishId: seed.pizza.id,
      changes: [{ action: 'add', ingredientId: seed.pepperoni.id, newIngredientName: null, gross: 50, net: null, unit: 'g' }, { action: 'update', ingredientId: seed.cheese.id, newIngredientName: null, gross: 100, net: null, unit: 'g' }],
      outputQuantity: null, outputUnit: null, instructions: null, estimated: true }));
    assert.deepEqual(proposal.preview.rows.filter((row) => row.estimated).map((row) => row.name).sort(), ['Пепперони', 'Сыр моцарелла'], 'what the assistant suggested is marked for review');
    const changed = proposal.preview.rows.find((row) => row.change === 'changed');
    assert.deepEqual([changed.before.gross, changed.gross], [120, 100], 'a changed row shows before and after');

    // Meanwhile a colleague removes flour from the same recipe in the regular editor.
    await env.inCafe(async () => {
      const draft = await env.recipes.getDraft(seed.pizza.id);
      const dish = await env.db.dish.findUnique({ where: { id: seed.pizza.id } });
      await env.recipes.saveDraft(seed.pizza.id, { expectedVersion: dish.recipeVersion,
        items: draft.recipe.items.filter((item) => item.ingredientId !== seed.flour.id).map((item) => ({ ingredientId: item.ingredientId, amount: item.amount, unit: item.amountUnit })) }, env.owner);
    });
    const stale = await env.inCafe(() => env.proposals.confirm(env.owner, proposal.id));
    assert.equal(stale.outcome, 'stale');
    assert.equal(stale.proposal.status, 'pending');
    assert.deepEqual(stale.proposal.preview.rows.map((row) => [row.name, row.change]).sort(), [['Пепперони', 'added'], ['Сыр моцарелла', 'changed']], 'the preview is rebuilt on the current recipe');
    const applied = await env.inCafe(() => env.proposals.confirm(env.owner, proposal.id));
    assert.equal(applied.outcome, 'applied');
    const recipe = await env.inCafe(() => env.recipes.getMenuRecipe(seed.pizza.id));
    assert.deepEqual(recipe.items.map((item) => [item.name, item.amount]).sort(), [['Пепперони', 50], ['Сыр моцарелла', 100]], 'the colleague\'s removal of flour is kept');

    // An ingredient archived after the preview was shown blocks the save with a clear reason.
    const second = await env.inCafe(() => env.proposals.proposeMenuItem(env.owner, where, { kind: 'dish', name: 'Пицца Острая', categoryId: seed.category.id, price: 600, description: null,
      items: [{ ingredientId: seed.pepperoni.id, newIngredientName: null, gross: 80, net: null, unit: 'g' }, { ingredientId: null, newIngredientName: 'Халапеньо', gross: 20, net: null, unit: 'g' }],
      outputQuantity: null, outputUnit: null, instructions: null, estimated: false }));
    assert.deepEqual(second.preview.creates.map((item) => item.name), ['Халапеньо'], 'a missing ingredient is a separate item of the proposal');
    await env.db.ingredient.update({ where: { id: seed.pepperoni.id }, data: { isActive: false } });
    const blocked = await env.inCafe(() => env.proposals.confirm(env.owner, second.id));
    assert.equal(blocked.outcome, 'stale');
    assert.match(blocked.proposal.preview.problems.join(' '), /в архиве/);
    assert.equal(await env.db.dish.count({ where: { cafeId: env.cafe.id, name: 'Пицца Острая' } }), 0);
    await env.db.ingredient.update({ where: { id: seed.pepperoni.id }, data: { isActive: true } });
    assert.equal((await env.inCafe(() => env.proposals.confirm(env.owner, second.id))).outcome, 'stale', 'the card changed back: the preview is refreshed once more');
    const created = await env.inCafe(() => env.proposals.confirm(env.owner, second.id));
    assert.equal(created.outcome, 'applied');
    assert.equal(await env.db.dish.count({ where: { cafeId: env.cafe.id, name: 'Пицца Острая' } }), 1);
    assert.equal(await env.db.ingredient.count({ where: { cafeId: env.cafe.id, name: 'Халапеньо' } }), 1);
    assert.equal(created.proposal.result.links.length, 2, 'links to the dish and to the new ingredient');

    // A semi-finished product with an ingredient that has no card: the card is created together with it.
    const dough = await env.inCafe(() => env.proposals.proposeStockItem(env.owner, where, { kind: 'preparation', name: 'Тесто для пиццы', unit: 'kg', category: null, packageQuantity: null,
      items: [{ ingredientId: seed.flour.id, newIngredientName: null, gross: 3020, net: null, unit: 'g' }, { ingredientId: null, newIngredientName: 'Дрожжи сухие', gross: 12, net: null, unit: 'g' }],
      outputQuantity: 5000, outputUnit: 'g', instructions: null, estimated: false }));
    assert.deepEqual([dough.preview.problems, dough.preview.creates.map((item) => item.name)], [[], ['Дрожжи сухие']]);
    const made = await env.inCafe(() => env.proposals.confirm(env.owner, dough.id));
    assert.equal(made.outcome, 'applied');
    assert.match(made.message, /Новые ингредиенты: Дрожжи сухие/);
    assert.equal(await env.db.ingredient.count({ where: { cafeId: env.cafe.id, name: { in: ['Дрожжи сухие', 'Тесто для пиццы'] } } }), 2);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('actions with a form: nothing is written before the confirmation; each is applied by the regular service', { skip: !url }, async () => {
  const env = await setup();
  try {
    const seed = await seedMenu(env);
    await connect(env);
    const where = await env.inCafe(async () => {
      const conversation = await env.db.aiConversation.create({ data: { cafeId: env.cafe.id, userId: env.owner.id, title: 'Действия' } });
      const message = await env.db.aiMessage.create({ data: { cafeId: env.cafe.id, conversationId: conversation.id, role: 'assistant' } });
      return { conversationId: conversation.id, messageId: message.id };
    });
    const propose = (action, args) => env.inCafe(() => env.proposals.proposeAction(env.owner, where, action, args));
    const confirm = (id) => env.inCafe(() => env.proposals.confirm(env.owner, id));

    // Цена и стоп-лист блюда.
    let card = await propose('dish_update', { dishId: seed.pizza.id, name: null, price: 590, categoryId: null, description: null, inStopList: true, hidden: null });
    assert.equal(card.kind, 'action');
    assert.deepEqual(card.preview.fields.filter((field) => field.was !== undefined).map((field) => field.key), ['price', 'inStopList'], 'only the requested fields are marked as changed');
    assert.equal(Number((await env.db.dish.findUnique({ where: { id: seed.pizza.id } })).price), 520, 'nothing is written before the confirmation');
    card = await env.inCafe(() => env.proposals.update(env.owner, card.id, { values: { price: 600, dishId: 'someone-else' } }));
    assert.equal(card.payload.dishId ?? card.payload.values.dishId, seed.pizza.id, 'the target of the action cannot be replaced from the form');
    assert.equal((await confirm(card.id)).outcome, 'applied');
    const dish = await env.db.dish.findUnique({ where: { id: seed.pizza.id } });
    assert.equal(Number(dish.price), 600);
    assert.equal(dish.isAvailable, false);
    assert.equal(dish.name, 'Пицца Пепперони', 'untouched fields stay as they were');

    // Без изменений подтверждать нечего.
    const same = await propose('dish_update', { dishId: seed.pizza.id, name: null, price: null, categoryId: null, description: null, inStopList: null, hidden: null });
    assert.match(same.preview.problems.join(' '), /Изменений нет/);
    assert.equal((await confirm(same.id)).outcome, 'invalid');
    await assert.rejects(() => propose('dish_update', { dishId: 'made-up' }), /не найдена/);

    // Категория, поставщик, акция.
    const category = await propose('category_save', { categoryId: null, name: 'Десерты' });
    assert.equal((await confirm(category.id)).outcome, 'applied');
    assert.ok(await env.db.category.findFirst({ where: { cafeId: env.cafe.id, name: 'Десерты' } }));
    assert.match((await propose('category_save', { categoryId: null, name: 'десерты' })).preview.problems.join(' '), /уже есть/);

    const supplier = await propose('supplier_create', { name: 'ОсОО Молоко', phone: '+996 555 000 111', address: null, note: null });
    assert.equal((await confirm(supplier.id)).outcome, 'applied');
    assert.equal((await env.db.warehouseSupplier.findFirst({ where: { cafeId: env.cafe.id, name: 'ОсОО Молоко' } })).phone, '+996 555 000 111');

    const promo = await propose('promotion_create', { name: 'Счастливые часы', type: 'percent', value: 150, startDate: null, endDate: null, birthday: false, automatic: true, minAmount: null, roundTotal: false });
    assert.match(promo.preview.problems.join(' '), /100%/);
    await env.inCafe(() => env.proposals.update(env.owner, promo.id, { values: { value: 10 } }));
    assert.equal((await confirm(promo.id)).outcome, 'applied');
    const saved = await env.db.promotion.findFirst({ where: { cafeId: env.cafe.id, name: 'Счастливые часы' } });
    assert.equal(Number(saved.value), 10);
    assert.deepEqual([saved.enabled, saved.automatic, saved.weekdays.length], [true, true, 7]);

    // Расход: счёт и категория подбираются по названию; повторное подтверждение не создаёт вторую операцию.
    const account = await env.db.financeAccount.create({ data: { cafeId: env.cafe.id, name: 'Касса', type: 'cash', isDefault: true } });
    const rent = await env.db.financeCategory.create({ data: { cafeId: env.cafe.id, name: 'Аренда', kind: 'expense' } });
    const expense = await propose('finance_entry', { kind: 'expense', amount: 2000, accountName: null, categoryName: 'аренда', note: 'за декабрь', date: null });
    assert.deepEqual([expense.payload.values.accountId, expense.payload.values.categoryId], [account.id, rent.id]);
    const pair = await Promise.allSettled([confirm(expense.id), confirm(expense.id)]);
    assert.ok(pair.some((result) => result.status === 'fulfilled' && result.value.outcome === 'applied'));
    assert.equal((await confirm(expense.id)).outcome, 'applied');
    const entries = await env.db.financeEntry.findMany({ where: { cafeId: env.cafe.id, kind: 'expense' } });
    assert.equal(entries.length, 1);
    assert.equal(Number(entries[0].amount), -2000);

    // Списание уменьшает остаток.
    const writeoff = await propose('stock_writeoff', { ingredientId: seed.flour.id, quantity: 1.5, reason: 'spoilage', note: null });
    assert.equal(writeoff.preview.problems.length, 0, writeoff.preview.problems.join('; '));
    const before = (await env.inCafe(() => env.ingredients.balances({ search: 'Мука' }))).rows[0].stock;
    assert.equal((await confirm(writeoff.id)).outcome, 'applied');
    const after = (await env.inCafe(() => env.ingredients.balances({ search: 'Мука' }))).rows[0].stock;
    assert.equal(Math.round((before - after) * 1000) / 1000, 1.5);

    // Стол в единственном зале.
    const hall = await env.db.hall.create({ data: { cafeId: env.cafe.id, name: 'Зал' } });
    const table = await propose('table_create', { hallName: null, number: null, seats: 6, name: null });
    assert.equal(table.payload.values.hallId, hall.id);
    assert.equal((await confirm(table.id)).outcome, 'applied');
    assert.equal((await env.db.table.findFirst({ where: { hallId: hall.id } })).seats, 6);

    // Упаковка — это не фасовка: карточка склада вида packaging, в штуках, с ценой для гостя.
    const box = await env.inCafe(() => env.proposals.proposeStockItem(env.owner, where, { kind: 'packaging', name: 'Контейнер малый', unit: 'kg', category: null, packageQuantity: null,
      chargePrice: 15, items: [], outputQuantity: null, outputUnit: null, instructions: null, estimated: false }));
    assert.equal((await confirm(box.id)).outcome, 'applied');
    const packaging = await env.db.ingredient.findFirst({ where: { cafeId: env.cafe.id, name: 'Контейнер малый' } });
    assert.deepEqual([packaging.kind, packaging.displayUnit, Number(packaging.chargePrice)], ['packaging', 'pcs', 15]);
    assert.equal(await env.db.warehousePackage.count({ where: { cafeId: env.cafe.id } }), 0, 'no supplier pack is created for a packaging request');

    // Удаление — тоже только после подтверждения.
    const removal = await propose('dish_delete', { dishId: seed.margarita.id });
    assert.equal(removal.preview.danger, true);
    assert.ok(await env.db.dish.findFirst({ where: { id: seed.margarita.id, archivedAt: null } }));
    assert.equal((await confirm(removal.id)).outcome, 'applied');
    assert.equal(await env.db.dish.findFirst({ where: { id: seed.margarita.id, archivedAt: null } }), null);

    // Права: администратор без раздела «Финансы» и без права менять меню.
    const adminRow = await env.user('ADMIN', 'Админ');
    const permissions = resolvePermissions('ADMIN', null);
    const limited = env.actor(adminRow, { ...permissions, sections: { ...permissions.sections, finance: false, marketing: false }, actions: { ...permissions.actions, editMenu: false } });
    const deny = (action, args) => env.inCafe(() => env.proposals.proposeAction(limited, where, action, args));
    await assert.rejects(() => deny('finance_entry', { kind: 'expense', amount: 1 }), /нет права изменять финансы/);
    await assert.rejects(() => deny('promotion_create', { name: 'x' }), /нет права изменять акции/);
    await assert.rejects(() => deny('dish_update', { dishId: seed.pizza.id, price: 1 }), /нет права изменять меню/);

    // Сводка и новые отчёты считаются без ошибок и на пустых продажах.
    for (const report of ['summary', 'payments', 'staff', 'categories', 'abc', 'orders', 'finance', 'profit_loss']) {
      const view = await env.inCafe(() => env.reports.run(env.owner, { report, period: 'today', from: null, to: null, search: null, sort: null, limit: null,
        minFoodCostPercent: null, maxFoodCostPercent: null, stockFilter: null }));
      assert.equal(view.kind, report);
      assert.ok(view.totals.length > 0, report);
    }
  } finally {
    await env.db.$disconnect();
  }
});

const invoiceLine = (name, quantity, price, total, page) => ({ name, unit: 'кг', quantity, price, total, page, confidence: 0.9 });
const invoice = (lines, over = {}) => finishInvoice({ lines, supplier: 'ОсОО Продукты', invoiceDate: '2026-12-18', number: '1045', currency: 'KGS',
  total: lines.reduce((sum, row) => sum + (row.total ?? 0), 0), lineCount: null, discount: null, warnings: [], issues: [], method: 'ocr', pageCount: 1, emptyPages: [], ...over }, true);

async function attach(env, who = env.owner) {
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from(randomUUID())]);
  const [file] = await runWithTenant({ cafeId: who.cafeId }, () => env.chat.upload(who, [{ originalname: 'nakladnaya.pdf', mimetype: 'application/pdf', size: pdf.length, buffer: pdf }]));
  return file;
}

test('a good invoice is read by the regular recognition alone; the draft is saved once', { skip: !url }, async () => {
  const env = await setup();
  try {
    const seed = await seedMenu(env);
    await connect(env);
    env.recognition.next = invoice([invoiceLine('Мука', 10, 60, 600, 1), invoiceLine('Пепперони', 2, 1200, 2400, 1)]);
    const file = await attach(env);
    env.provider.script = (request, index) => {
      if (index === 0) {
        assert.doesNotMatch(JSON.stringify(request.input), /%PDF/, 'the file content is not sent to the chat model');
        return call(['recognize_invoice', { attachmentIds: [file.id] }]);
      }
      const [result] = toolOutputs(request);
      assert.deepEqual([result.lines, result.matchedLines, result.linesToReview, result.totalMatchesDocument, result.rereadPages], [2, 2, 0, true, []]);
      assert.doesNotMatch(JSON.stringify(result), /Продукты|Мука/, 'the document text does not come back to the chat model');
      return say('Накладная распознана, готово к проверке.');
    };
    const { conversation, reply } = await env.ask(env.owner, 'Распознай накладную', { attachmentIds: [file.id] });
    assert.equal(reply.status, 'done', reply.error);
    assert.deepEqual(env.provider.models('invoice_fallback'), [], 'the fallback model is not called for a clean invoice');
    assert.deepEqual(env.provider.models('invoice_structure'), [], 'every line was matched by the regular matching');
    assert.deepEqual([...new Set(env.provider.models())], [BASIC]);
    assert.equal(env.recognition.imagePages.length, 0);
    const proposal = conversation.proposals[0];
    assert.deepEqual(proposal.payload.rows.map((row) => [row.ingredientId, row.quantity, row.unit, row.total, row.readBy, row.review.length]),
      [[seed.flour.id, 10, 'kg', 600, 'ocr', 0], [seed.pepperoni.id, 2, 'kg', 2400, 'ocr', 0]]);
    assert.deepEqual([proposal.payload.number, proposal.payload.date, proposal.preview.rowsTotal, proposal.preview.totalMatches, proposal.preview.readyRows], ['1045', '2026-12-18', 3000, true, 2]);

    const stockBefore = await env.inCafe(() => env.ingredients.balances({ search: 'Мука' }));
    const saved = await env.inCafe(() => env.proposals.confirm(env.owner, proposal.id));
    assert.equal(saved.outcome, 'applied');
    await env.inCafe(() => env.proposals.confirm(env.owner, proposal.id));
    const drafts = await env.db.purchase.findMany({ where: { cafeId: env.cafe.id }, include: { items: true } });
    assert.equal(drafts.length, 1, 'a repeated confirmation does not create a second document');
    assert.deepEqual([drafts[0].status, drafts[0].items.length, drafts[0].note], ['draft', 2, 'Накладная № 1045']);
    assert.match(saved.proposal.result.links[0].href, new RegExp(`view=supplies&editor=purchase&id=${drafts[0].id}`));
    const stockAfter = await env.inCafe(() => env.ingredients.balances({ search: 'Мука' }));
    assert.equal(stockAfter.rows[0].stock, stockBefore.rows[0].stock, 'a draft does not change the stock; posting is a separate action');

    // The same invoice again: the duplicate is shown before anything is saved.
    env.provider.requests.length = 0;
    env.provider.script = (_request, index) => index === 0 ? call(['recognize_invoice', { attachmentIds: [] }]) : say('Готово.');
    const copy = await attach(env);
    const next = await env.ask(env.owner, 'Ещё раз', { attachmentIds: [copy.id] });
    assert.match(next.conversation.proposals[0].preview.duplicates[0].reason, /Похожая поставка уже есть/);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('a hard invoice: the fallback model gets only the problem pages; disputed fields are left to the user', { skip: !url }, async () => {
  const env = await setup();
  try {
    const seed = await seedMenu(env);
    await connect(env);
    // Page 1 is clean. On page 2 the quantity of one line is unreadable and another line does not add up. Page 3 is clean.
    env.recognition.next = invoice([invoiceLine('Мука', 10, 60, 600, 1), invoiceLine('Пепперони', null, 1200, 2400, 2), invoiceLine('Сыр моцарелла', 3, 700, 2800, 2),
      invoiceLine('Сахар песок', 5, 80, 400, 3)], { pageCount: 3, total: 5500 });
    const file = await attach(env);
    let fallbackRequest;
    env.provider.script = (request, index) => {
      if (request.purpose === 'invoice_fallback') {
        fallbackRequest = request;
        return { model: COMPLEX, toolCalls: [], output: [], usage: { inputTokens: 5200, cachedInputTokens: 0, outputTokens: 900 }, text: JSON.stringify({
          supplier: null, number: null, date: null, total: null,
          pages: [{ page: 2, lines: [
            { rowNumber: null, name: 'Пепперони', unit: 'кг', quantity: 2, price: 1200, total: 2400, sourceText: 'Пепперони кг 2 1200 2400' },
            { rowNumber: null, name: 'Сыр моцарелла', unit: 'кг', quantity: 3, price: 700, total: 2100, sourceText: 'Сыр моцарелла кг 3 700 2100' }] },
          // A page nobody asked about is ignored even if the model returns it.
          { page: 1, lines: [{ rowNumber: null, name: 'Подделка', unit: 'кг', quantity: 1, price: 1, total: 1, sourceText: '' }] }],
        }) };
      }
      if (request.purpose === 'invoice_structure') return { model: BASIC, toolCalls: [], output: [], usage, text: JSON.stringify({ matches: [{ line: 0, candidate: null }] }) };
      return index === 0 ? call(['recognize_invoice', { attachmentIds: [file.id] }]) : say('Готово к проверке: проверьте отмеченные строки.');
    };
    const { conversation } = await env.ask(env.owner, 'Распознай накладную', { attachmentIds: [file.id] });
    assert.deepEqual(env.provider.models('invoice_fallback'), [COMPLEX], 'the fallback model is called once');
    assert.deepEqual(env.recognition.imagePages, [[2]], 'only the problem page is rendered and sent');
    const images = fallbackRequest.input[0].content.filter((part) => part.type === 'input_image');
    assert.equal(images.length, 1);
    assert.match(fallbackRequest.input[0].content.filter((part) => part.type === 'input_text').map((part) => part.text).join('\n'), /Страница 2/);
    assert.ok(fallbackRequest.schema, 'the fallback answer is a structured output');
    assert.equal(fallbackRequest.tools, undefined, 'the fallback model has no functions to call');

    const metric = await env.db.aiUsage.findFirst({ where: { cafeId: env.cafe.id, purpose: 'invoice_fallback' } });
    assert.deepEqual([metric.model, metric.reason, metric.pages, metric.inputTokens, metric.outputTokens], [COMPLEX, 'unreadable_numbers', '2', 5200, 900]);
    assert.equal(Number(metric.costUsd), 0.0194, '5200 in × $2 + 900 out × $10 per million');

    const proposal = conversation.proposals[0];
    const rows = Object.fromEntries(proposal.payload.rows.map((row) => [row.sourceName, row]));
    assert.deepEqual(Object.keys(rows), ['Мука', 'Пепперони', 'Сыр моцарелла', 'Сахар песок'], 'the ignored page added nothing');
    assert.deepEqual([rows['Пепперони'].quantity, rows['Пепперони'].readBy, rows['Пепперони'].page, rows['Пепперони'].sourceText], [2, 'fallback', 2, 'Пепперони кг 2 1200 2400']);
    assert.deepEqual(rows['Пепперони'].review, [], 'the re-read line passed the regular check: 2 × 1200 = 2400');
    assert.deepEqual([rows['Сыр моцарелла'].total, rows['Сыр моцарелла'].review.map((mark) => mark.field)], [2100, ['total']], 'the two readings disagree: the field is flagged');
    assert.deepEqual([rows['Мука'].readBy, rows['Мука'].review.length], ['ocr', 0], 'clean pages are left as recognised');
    assert.equal(rows['Сахар песок'].ingredientId, null, 'there is no such product in the warehouse: the user chooses');
    assert.deepEqual(proposal.payload.fallback, [{ page: 2, reason: 'не прочитаны количество или сумма' }]);
    assert.equal(proposal.preview.reviewRows, 1);
    assert.equal(proposal.preview.totalMatches, true, 'after the re-read the lines add up to the printed total');

    // The user confirms the disputed sum and picks the product; the draft keeps every row.
    const fixed = await env.inCafe(() => env.proposals.update(env.owner, proposal.id, { rows: proposal.payload.rows.map((row) =>
      row.sourceName === 'Сыр моцарелла' ? { ...row, reviewed: true } : row.sourceName === 'Сахар песок' ? { ...row, ingredientId: seed.flour.id, unit: 'kg' } : row) }));
    assert.equal(fixed.preview.reviewRows, 0);
    assert.equal(fixed.payload.rows.find((row) => row.sourceName === 'Сахар песок').matchSource, 'user');
    assert.equal(fixed.payload.rows.find((row) => row.sourceName === 'Пепперони').readBy, 'fallback', 'service fields cannot be rewritten from the client');
    const saved = await env.inCafe(() => env.proposals.confirm(env.owner, proposal.id));
    assert.equal(saved.outcome, 'applied');
    const draft = await env.db.purchase.findFirst({ where: { cafeId: env.cafe.id }, include: { items: true } });
    assert.deepEqual([draft.status, draft.items.length, draft.draftData.rows.length], ['draft', 4, 4]);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('a photo the regular recognition cannot read at all goes to the fallback model instead of being refused', { skip: !url }, async () => {
  const env = await setup();
  try {
    await seedMenu(env);
    await connect(env);
    env.recognition.fail = 'Не удалось выделить позиции. Загрузите более чёткое фото или таблицу с количеством и ценой.';
    env.recognition.pageCount = 2;
    const file = await attach(env);
    const read = { supplier: 'ОсОО Мельница', number: '17', date: '2026-12-20', total: 3000, pages: [
      { page: 1, lines: [{ rowNumber: 1, name: 'Мука', unit: 'кг', quantity: 10, price: 60, total: 600, sourceText: '1 Мука кг 10 60 600' }] },
      { page: 2, lines: [{ rowNumber: 2, name: 'Пепперони', unit: 'кг', quantity: 2, price: 1200, total: 2400, sourceText: '2 Пепперони кг 2 1200 2400' }] }] };
    let answer = read;
    env.provider.script = (request, index) => request.purpose === 'invoice_fallback'
      ? { model: COMPLEX, toolCalls: [], output: [], usage: { inputTokens: 5200, cachedInputTokens: 0, outputTokens: 900 }, text: JSON.stringify(answer) }
      : request.purpose === 'invoice_structure' ? { model: BASIC, toolCalls: [], output: [], usage, text: JSON.stringify({ matches: [] }) }
      : request.input.some((item) => item.type === 'function_call_output') ? say('Готово.') : call(['recognize_invoice', { attachmentIds: [file.id] }]);
    const { conversation } = await env.ask(env.owner, 'Распознай накладную', { attachmentIds: [file.id] });
    assert.deepEqual(env.recognition.imagePages.at(-1), [1, 2], 'both pages are sent to the fallback model');
    const payload = conversation.proposals[0].payload;
    assert.deepEqual(payload.rows.map((row) => [row.sourceName, row.quantity, row.total, row.readBy]), [['Мука', 10, 600, 'fallback'], ['Пепперони', 2, 2400, 'fallback']]);
    assert.deepEqual([payload.supplierName, payload.number, payload.total], ['ОсОО Мельница', '17', 3000]);

    // The model read nothing either: the user gets the plain request for a better photo, and no empty draft.
    answer = { supplier: null, number: null, date: null, total: null, pages: [] };
    const second = await env.ask(env.owner, 'Распознай ещё раз', { attachmentIds: [(await attach(env)).id] });
    assert.equal(second.conversation.proposals.length, 0, 'no empty preview');
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('a fallback failure or an exhausted limit leaves the regular result for manual correction', { skip: !url }, async () => {
  const env = await setup();
  try {
    await seedMenu(env);
    await connect(env);
    env.recognition.next = invoice([invoiceLine('Мука', null, 60, 600, 1)]);
    const file = await attach(env);
    env.provider.script = (request, index) => request.purpose === 'invoice_fallback' ? new AiProviderError('503', 'Сервис временно недоступен', true)
      : index === 0 ? call(['recognize_invoice', { attachmentIds: [file.id] }]) : say('Готово к проверке.');
    const { conversation, reply } = await env.ask(env.owner, 'Распознай', { attachmentIds: [file.id] });
    assert.equal(reply.status, 'done');
    const proposal = conversation.proposals[0];
    assert.equal(proposal.payload.rows[0].quantity, null, 'the unreadable value stays empty');
    assert.deepEqual(proposal.payload.rows[0].review.map((mark) => mark.field), ['quantity']);
    assert.match(proposal.payload.warnings.join(' '), /Повторное чтение/);
    const failed = await env.db.aiUsage.findFirst({ where: { cafeId: env.cafe.id, purpose: 'invoice_fallback' } });
    assert.deepEqual([failed.ok, Number(failed.costUsd)], [false, 0]);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('an OpenAI error is shown as a clear message and does not use up an action; the dialogue goes on', { skip: !url }, async () => {
  const env = await setup();
  try {
    await seedMenu(env);
    await connect(env);
    env.provider.script = () => new AiProviderError('429 rate limit', 'Помощник сейчас перегружен. Попробуйте через минуту.', true);
    const failed = await env.ask(env.owner, 'Покажи выручку');
    assert.deepEqual([failed.reply.status, failed.reply.error, failed.reply.text], ['failed', 'Помощник сейчас перегружен. Попробуйте через минуту.', '']);
    assert.equal((await env.inCafe(() => env.billing.status(env.cafe.id))).usedPercent, 0, 'a call OpenAI did not answer costs nothing');
    assert.equal((await env.db.aiUsage.findFirst({ where: { cafeId: env.cafe.id } })).ok, false);

    // An endless chain of function calls is cut off by the per-action limit.
    env.provider.script = () => call(['search_catalog', { query: 'пицца', types: ['dish'] }]);
    env.provider.requests.length = 0;
    const looped = await env.ask(env.owner, 'Найди пиццу', { conversationId: failed.conversationId });
    assert.equal(env.provider.requests.length, env.config.limits.maxModelCallsPerAction);
    assert.equal(env.provider.requests.at(-1).tools, undefined, 'the last allowed call has no functions: the model must answer');
    assert.equal(looped.reply.status, 'done');
    assert.match(looped.reply.text, /слишком сложным/);

    // A reply that never finished (the server restarted) is closed on the next read.
    const stuck = await env.db.aiMessage.create({ data: { cafeId: env.cafe.id, conversationId: failed.conversationId, role: 'assistant', status: 'running' } });
    await assert.rejects(() => env.inCafe(() => env.chat.send(env.owner, { conversationId: failed.conversationId, text: 'ещё' })), /Дождитесь ответа/);
    await env.db.$executeRaw`UPDATE ai_messages SET updated_at = (now() at time zone 'utc') - interval '1 hour' WHERE id = ${stuck.id}`;
    const reread = await env.inCafe(() => env.chat.get(env.owner, failed.conversationId));
    assert.equal(reread.messages.find((message) => message.id === stuck.id).status, 'failed');

    // The server is stopped in the middle of a reply: the reply is closed at once with a clear message.
    let release;
    env.provider.script = () => new Promise((resolve) => { release = () => resolve(new AiProviderError('aborted', 'Прервано', true)); });
    const cut = await env.inCafe(() => env.chat.send(env.owner, { text: 'Покажи выручку', clientKey: randomUUID() }));
    await env.chat.drain(50);
    const halted = await env.inCafe(() => env.chat.get(env.owner, cut.conversationId));
    assert.deepEqual([halted.messages.at(-1).status, /Сервер обновился/.test(halted.messages.at(-1).error)], ['failed', true]);
    release?.();
    await env.chat.background;
    await env.chat.drain(50);

    // The same message sent twice (a retry after a network error) is answered once.
    env.provider.script = () => say('Ответ.');
    env.provider.requests.length = 0;
    const key = randomUUID();
    await env.inCafe(() => env.chat.send(env.owner, { conversationId: failed.conversationId, text: 'привет', clientKey: key }));
    await env.chat.background;
    const repeated = await env.inCafe(() => env.chat.send(env.owner, { conversationId: failed.conversationId, text: 'привет', clientKey: key }));
    assert.equal(repeated.repeated, true);
    assert.equal(env.provider.requests.length, 1);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('other users and other cafes cannot reach a dialogue, an attachment or a proposal', { skip: !url }, async () => {
  const env = await setup();
  const other = await setup();
  try {
    const seed = await seedMenu(env);
    await seedMenu(other);
    await connect(env);
    await connect(other);
    env.recognition.next = invoice([invoiceLine('Мука', 10, 60, 600, 1)]);
    const file = await attach(env);
    env.provider.script = (_request, index) => index === 0 ? call(['recognize_invoice', { attachmentIds: [file.id] }]) : say('Готово.');
    const mine = await env.ask(env.owner, 'Распознай', { attachmentIds: [file.id] });
    const proposalId = mine.conversation.proposals[0].id;

    const colleague = env.actor(await env.user('ADMIN', 'Администратор'));
    const stranger = other.owner;
    for (const [who, cafeId] of [[colleague, env.cafe.id], [stranger, other.cafe.id]]) {
      const as = (fn) => runWithTenant({ cafeId }, fn);
      await assert.rejects(() => as(() => env.chat.get(who, mine.conversationId)), /Диалог не найден/);
      await assert.rejects(() => as(() => env.chat.remove(who, mine.conversationId)), /Диалог не найден/);
      await assert.rejects(() => as(() => env.chat.send(who, { conversationId: mine.conversationId, text: 'покажи' })), /Диалог не найден/);
      await assert.rejects(() => as(() => env.proposals.get(who, proposalId)), /Предложение не найдено/);
      await assert.rejects(() => as(() => env.proposals.confirm(who, proposalId)), /Предложение не найдено/);
      await assert.rejects(() => as(() => env.proposals.update(who, proposalId, {})), /Предложение не найдено/);
      await assert.rejects(() => as(() => env.chat.send(who, { text: 'Распознай', attachmentIds: [file.id] })), /Вложение не найдено/);
      assert.deepEqual(await as(() => env.chat.list(who)), []);
    }
    assert.equal(await env.db.purchase.count({ where: { cafeId: { in: [env.cafe.id, other.cafe.id] } } }), 0);

    // The model cannot make the server read someone else's file or card by passing its id.
    const foreign = await attach(other);
    other.provider.script = (request, index) => {
      if (index === 0) return call(['recognize_invoice', { attachmentIds: [file.id] }], ['get_recipe', { dishId: seed.pizza.id }],
        ['propose_recipe_change', { dishId: seed.pizza.id, changes: [{ action: 'remove', ingredientId: seed.flour.id, newIngredientName: null, gross: null, net: null, unit: null }],
          outputQuantity: null, outputUnit: null, instructions: null, estimated: false }]);
      const outputs = toolOutputs(request);
      assert.match(outputs[0].error, /нет вложения/);
      assert.match(outputs[1].error, /не найдено/);
      assert.match(outputs[2].error, /не найдено/);
      return say('Не нашёл.');
    };
    const attempt = await other.ask(other.owner, 'Открой чужое');
    assert.equal(attempt.conversation.proposals.length, 0);
    assert.ok(foreign.id);

    // An employee without warehouse rights: no invoice function for the model, no upload, no confirmation.
    const none = resolvePermissions('ADMIN', null);
    const limited = env.actor(await env.user('ADMIN', 'Кассир'), { ...none,
      sections: Object.fromEntries(Object.keys(none.sections).map((key) => [key, key === 'statistics'])),
      actions: Object.fromEntries(Object.keys(none.actions).map((key) => [key, false])) });
    await assert.rejects(() => attach(env, limited), /нет права принимать поставки/);
    env.provider.requests.length = 0;
    env.provider.script = () => say('Могу показать отчёты.');
    await env.ask(limited, 'Распознай накладную');
    assert.deepEqual(env.provider.requests[0].tools.map((tool) => tool.name), ['run_report', 'calculate', 'show_table', 'offer_choices', 'hand_to_expert']);
    await assert.rejects(() => env.inCafe(() => env.proposals.proposeRecipeChange(limited, { conversationId: mine.conversationId, messageId: mine.assistantMessageId }, { dishId: seed.pizza.id, changes: [] })), /нет права/);

    // Rights are checked again at the confirmation: the owner's rights at the time of the preview do not count.
    const demoted = { ...env.owner, role: 'ADMIN', permissions: limited.permissions };
    await assert.rejects(() => env.inCafe(() => env.proposals.confirm(demoted, proposalId)), /нет права принимать поставки/);
    assert.equal(await env.db.purchase.count({ where: { cafeId: env.cafe.id } }), 0);
  } finally {
    for (const item of [env, other]) {
      await item.db.cafe.delete({ where: { id: item.cafe.id } }).catch(() => undefined);
      await item.db.$disconnect();
    }
  }
});

test('paid app: trial limit, spend cap, invoice for the paid month and monthly limit', { skip: !url }, async () => {
  const env = await setup();
  try {
    await seedMenu(env);
    const product = await env.db.billingProduct.findUnique({ where: { code: 'edu_ai' } });
    assert.deepEqual([product.appKey, product.isAvailable, Number(product.priceMonthly), product.trialDays], ['ai', true, 660, 14]);

    await assert.rejects(() => env.inCafe(() => env.chat.send(env.owner, { text: 'привет' })), /Подключите EDU AI/);
    let status = await connect(env);
    assert.deepEqual([status.state, status.allowed, status.usedPercent, status.price], ['trial', true, 0, '660.00']);
    assert.deepEqual([status.used, status.limit], [0, 20], 'the mobile app of the previous version still gets numbers');
    assert.equal((await env.billingCore.connectedApps(env.cafe.id)).has('ai'), true, 'the app is listed as connected for billing');

    // The number of answers does not matter: only what they cost. $0.60 of the trial, then the assistant asks to switch to the paid plan.
    const conversation = await env.db.aiConversation.create({ data: { cafeId: env.cafe.id, userId: env.owner.id } });
    await env.db.aiMessage.createMany({ data: Array.from({ length: 50 }, () => ({ cafeId: env.cafe.id, conversationId: conversation.id, role: 'assistant', billable: true })) });
    const spend = (costUsd) => env.db.aiUsage.create({ data: { cafeId: env.cafe.id, purpose: 'chat', model: BASIC, costUsd, durationMs: 1 } });
    await spend(0.138);
    status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.state, status.allowed, status.usedPercent, status.used], ['trial', true, 23, 4]);
    await spend(0.462);
    status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.state, status.allowed, status.usedPercent, status.used], ['payment_required', false, 100, 20]);
    assert.ok(!('spentUsd' in status) && !('capUsd' in status), 'the cafe never sees what the platform pays');
    await assert.rejects(() => env.inCafe(() => env.chat.send(env.owner, { text: 'привет' })), /Пробный лимит EDU AI исчерпан/);
    assert.equal(env.provider.requests.length, 0, 'no model call is made past the limit');

    const first = await env.inCafe(() => env.billing.subscribe(env.cafe.id, 'Владелец'));
    const second = await env.inCafe(() => env.billing.subscribe(env.cafe.id, 'Владелец'));
    assert.equal(second.invoice.id, first.invoice.id, 'asking twice does not issue two invoices');
    assert.equal(Number(first.invoice.total), 660);
    assert.equal(first.status.pendingInvoice.id, first.invoice.id);
    assert.equal(first.status.allowed, false, 'an unpaid invoice does not open the assistant');

    await env.billingCore.payInvoice(first.invoice.id, {});
    status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.state, status.allowed, status.limit, status.pendingInvoice], ['active', true, 100, null]);
    assert.equal(status.usedPercent, 0, 'the paid month starts with its own limit: the trial spend is not carried over');
    await assert.rejects(() => env.inCafe(() => env.billing.subscribe(env.cafe.id)), /уже оплачен/);

    // The spend cap: heavy requests cannot cost more than the price leaves after the platform's share.
    const cap = 660 * 0.4 / 87.5;
    await env.db.aiUsage.create({ data: { cafeId: env.cafe.id, purpose: 'invoice_fallback', model: COMPLEX, costUsd: cap - 0.01, durationMs: 1 } });
    status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.allowed, status.usedPercent], [true, 99.6]);
    assert.ok(Math.abs((await env.inCafe(() => env.billing.assertCanAct(env.cafe.id))).leftUsd - 0.01) < 1e-3);
    await env.db.aiUsage.create({ data: { cafeId: env.cafe.id, purpose: 'invoice_fallback', model: COMPLEX, costUsd: 0.02, durationMs: 1 } });
    status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.state, status.allowed], ['active', false]);
    assert.match(status.reason, /Лимит EDU AI на этот период исчерпан/);

    // The platform changes the tariff: the catalogue price follows the formula.
    const overview = await env.billing.updateTariff({ budgetUsd: 5 });
    assert.deepEqual([overview.calculation.basic.price, overview.calculation.basic.recommendedPrice], [1100, 1100]);
    assert.equal(Number((await env.db.billingProduct.findUnique({ where: { code: 'edu_ai' } })).priceMonthly), 1100);
    const own = overview.cafes.find((row) => row.cafeId === env.cafe.id);
    assert.ok(own.costUsd > 3);
    assert.deepEqual([own.state, own.plan, own.usedPercent, own.paidSom], ['active', 'basic', 100, 660]);
    assert.ok(Math.abs(own.profitSom - (660 - own.spentUsd * 87.5)) < 0.01, 'what is left is the paid price minus the real spend');

    // Manual prices: the limits follow them, so the margin is kept at any price.
    const manual = await env.billing.updateTariff({ autoPrice: false, priceMonthly: 500, proPriceMonthly: 1500, feePercent: 4 });
    assert.equal(manual.product.price, '500.00');
    for (const [plan, price] of [['basic', 500], ['pro', 1500]]) {
      const view = manual.calculation[plan];
      assert.equal(view.price, price);
      assert.ok(Math.abs(view.capUsd - price * 0.4 / 91) < 1e-3 && view.marginPercent >= 60);
      assert.ok(Math.abs(view.costSom + view.profitSom - price) < 0.01, 'the price is the spend plus what the platform keeps');
    }
    const restored = await env.billing.updateTariff({ autoPrice: true, budgetUsd: 3, proBudgetUsd: 9, proPriceMonthly: null, feePercent: 0 });
    assert.equal(restored.product.price, '660.00');

    // Disconnecting closes the section; connecting again does not restart the trial.
    await env.inCafe(() => env.billing.disconnect(env.cafe.id));
    assert.equal((await env.inCafe(() => env.billing.status(env.cafe.id))).state, 'not_connected');
    assert.equal((await connect(env)).state, 'active');
  } finally {
    await env.db.platformAiSettings.deleteMany({}).catch(() => undefined);
    await env.db.billingProduct.update({ where: { code: 'edu_ai' }, data: { priceMonthly: 660 } }).catch(() => undefined);
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('the limit ends in the middle of an answer: no more data is collected, the answer is given from what was found', { skip: !url }, async () => {
  const env = await setup();
  try {
    await seedMenu(env);
    await connect(env);
    await env.db.aiUsage.create({ data: { cafeId: env.cafe.id, purpose: 'chat', model: BASIC, costUsd: 0.5995, durationMs: 1 } });
    env.provider.script = (request) => request.tools ? call(['search_catalog', { query: 'пицца', types: ['dish'] }]) : say('Нашёл две пиццы.');
    const { reply } = await env.ask(env.owner, 'Найди пиццу');
    assert.deepEqual([reply.status, reply.text, env.provider.requests.length], ['done', 'Нашёл две пиццы.', 2], 'one search, then the answer instead of an endless chain');
    const status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.state, status.usedPercent], ['payment_required', 100]);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('the platform sees what every kind of answer really costs, and the parts add up to the whole spend', { skip: !url }, async () => {
  const env = await setup();
  try {
    await seedMenu(env);
    await connect(env);
    const before = (await env.billing.platformOverview()).last30Days;
    const conversation = await env.db.aiConversation.create({ data: { cafeId: env.cafe.id, userId: env.owner.id } });
    const reply = async (mode, billable, usages) => {
      const message = await env.db.aiMessage.create({ data: { cafeId: env.cafe.id, conversationId: conversation.id, role: 'assistant', status: billable ? 'done' : 'failed', billable,
        blocks: mode ? [{ type: 'meta', mode, auto: true, model: 'x' }] : [] } });
      await env.db.aiUsage.createMany({ data: usages.map(([purpose, model, costUsd, extra]) => ({ cafeId: env.cafe.id, conversationId: conversation.id, messageId: message.id, purpose, model, costUsd, durationMs: 1, ...extra })) });
      return message;
    };
    // 24 smart answers: a routing call and two chat calls each.
    for (let i = 0; i < 24; i++) await reply('smart', true, [['route', BASIC, 0.001], ['chat', COMPLEX, 0.05], ['chat', COMPLEX, i < 20 ? 0.049 : 0.149]]);
    await reply('fast', true, [['chat', BASIC, 0.02]]);
    await reply('fast', true, [['chat', BASIC, 0.02], ['invoice_structure', BASIC, 0.01], ['invoice_fallback', COMPLEX, 0.04]]);
    await reply(null, true, [['chat', BASIC, 0.03]]); // answered before the modes appeared
    await reply('deep', false, [['chat', COMPLEX, 0.2]]);
    const deleted = await reply('smart', true, [['chat', COMPLEX, 0.1]]);
    await env.db.aiMessage.delete({ where: { id: deleted.id } });
    // Voice: a minute of recording and the correction of the Kyrgyz text.
    for (let i = 0; i < 20; i++) await env.db.aiUsage.createMany({ data: [
      { cafeId: env.cafe.id, purpose: 'voice', model: 'gpt-transcribe', reason: 'ky', costUsd: 0.0045, durationMs: 1 },
      { cafeId: env.cafe.id, purpose: 'voice', model: BASIC, reason: 'polish', costUsd: 0.0015, durationMs: 1 }] });

    const { last30Days: now, cafes } = await env.billing.platformOverview();
    const kind = (name) => now.kinds.find((row) => row.kind === name);
    const added = (name, field) => Math.round((kind(name)[field] - before.kinds.find((row) => row.kind === name)[field]) * 1e6) / 1e6;
    assert.deepEqual(['fast', 'smart', 'deep', 'invoice'].map((name) => [added(name, 'count'), added(name, 'costUsd')]), [[2, 0.05], [25, 2.9], [0, 0], [1, 0.07]]);
    assert.ok(kind('smart').measured, 'enough answers: the calculator uses the real cost');
    assert.equal(kind('smart').usd, kind('smart').averageUsd);
    assert.ok(kind('smart').p90Usd >= kind('smart').averageUsd);
    if (kind('deep').count < now.sample) assert.deepEqual([kind('deep').measured, kind('deep').usd], [false, kind('deep').estimateUsd], 'too few answers: the estimate');
    assert.equal(Math.round((now.failed.costUsd - before.failed.costUsd) * 1e6) / 1e6, 0.2);
    if (!before.voice.count) assert.deepEqual([now.voice.count, now.voice.minuteUsd, now.voice.measured], [20, 0.006, true], 'the correction is a part of the minute');
    const parts = now.kinds.reduce((sum, row) => sum + row.costUsd, 0) + now.failed.costUsd + now.voice.costUsd + now.otherUsd;
    assert.ok(Math.abs(parts - now.costUsd) < 1e-4, 'nothing is lost');
    assert.ok(Math.abs(now.models.reduce((sum, row) => sum + row.costUsd, 0) - now.costUsd) < 1e-4);
    assert.ok(Math.abs(now.averageAnswerUsd - now.costUsd / now.answers) < 1e-5);
    assert.equal(cafes.find((row) => row.cafeId === env.cafe.id).answers, 27);
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('plans: Basic and Pro with their own limits and prices; the trial is given to a cafe once', { skip: !url }, async () => {
  const env = await setup();
  try {
    await seedMenu(env);
    const product = await env.db.billingProduct.findUnique({ where: { code: 'edu_ai' } });
    let status = await connect(env);
    assert.equal(status.state, 'trial');
    assert.deepEqual(status.plans.map((plan) => [plan.plan, plan.name, plan.times, plan.actionsPerMonth, plan.price]),
      [['basic', 'Базовый', 1, 100, '660.00'], ['pro', 'Про', 3, 300, '1970.00']]);

    // The platform resets the cafe's product row: connecting again still gives no second trial.
    await env.inCafe(() => env.billing.disconnect(env.cafe.id));
    await env.db.cafeBillingProduct.deleteMany({ where: { cafeId: env.cafe.id } });
    status = await connect(env);
    assert.deepEqual([status.state, status.allowed, status.plan], ['payment_required', false, null]);
    assert.match(status.reason, /уже был использован/);

    // A Pro invoice; choosing Basic instead cancels the unpaid Pro one, so nobody pays for both.
    const pro = await env.inCafe(() => env.billing.subscribe(env.cafe.id, 'Владелец', 'pro'));
    assert.equal(Number(pro.invoice.total), 1970);
    assert.deepEqual([pro.invoice.lines[0].title, pro.invoice.lines[0].variant, pro.status.pendingInvoice.plan], ['EDU AI · Про', 'pro', 'pro']);
    const basic = await env.inCafe(() => env.billing.subscribe(env.cafe.id, 'Владелец', 'basic'));
    assert.notEqual(basic.invoice.id, pro.invoice.id);
    assert.equal((await env.db.billingInvoice.findUnique({ where: { id: pro.invoice.id } })).status, 'cancelled');
    await env.billingCore.payInvoice(basic.invoice.id, {});
    status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.state, status.plan, status.limit, status.allowed], ['active', 'basic', 100, true]);
    await assert.rejects(() => env.inCafe(() => env.billing.subscribe(env.cafe.id, 'Владелец', 'basic')), /уже оплачен/);

    // Basic → Pro starts right after the payment with the Pro limit and the Pro spend cap.
    const up = await env.inCafe(() => env.billing.subscribe(env.cafe.id, 'Владелец', 'pro'));
    const upRow = await env.db.billingInvoice.findUnique({ where: { id: up.invoice.id } });
    assert.ok(Math.abs(upRow.periodStart.getTime() - Date.now()) < 60_000, 'the upgrade does not wait for the paid month to end');
    assert.equal(status.plan, 'basic', 'an unpaid upgrade changes nothing');
    await env.billingCore.payInvoice(up.invoice.id, {});
    status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.state, status.plan, status.limit, status.usedPercent], ['active', 'pro', 300, 0]);
    const cap = 1970 * 0.4 / 87.5;
    await env.db.aiUsage.create({ data: { cafeId: env.cafe.id, purpose: 'chat', model: BASIC, costUsd: 660 * 0.4 / 87.5 + 0.5, durationMs: 1 } });
    status = await env.inCafe(() => env.billing.status(env.cafe.id));
    assert.deepEqual([status.allowed, status.usedPercent], [true, 39], 'Pro spends past the Basic limit');
    await env.db.aiUsage.create({ data: { cafeId: env.cafe.id, purpose: 'chat', model: BASIC, costUsd: cap, durationMs: 1 } });
    assert.equal((await env.inCafe(() => env.billing.status(env.cafe.id))).allowed, false, 'but not past its own');

    // The regular invoice renews the plan paid last: Pro at the Pro price.
    const ai = (await env.billingCore.cafeProducts(env.cafe.id, new Date())).find((row) => row.id === product.id);
    assert.deepEqual([ai.name, ai.price, ai.variant], ['EDU AI · Про', '1970.00', 'pro']);

    // Pro → Basic waits for the paid Pro period to end.
    const paidUntil = (await env.db.cafeBillingProduct.findUnique({ where: { cafeId_productId: { cafeId: env.cafe.id, productId: product.id } } })).paidUntil;
    const down = await env.inCafe(() => env.billing.subscribe(env.cafe.id, 'Владелец', 'basic'));
    assert.equal((await env.db.billingInvoice.findUnique({ where: { id: down.invoice.id } })).periodStart.getTime(), paidUntil.getTime());
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('reports in the chat are the figures of the regular screens; missing data is not shown as zero', { skip: !url }, async () => {
  const env = await setup();
  try {
    const seed = await seedMenu(env);
    await connect(env);
    const waiters = [await env.user('WAITER', 'Айгуль'), await env.user('WAITER', 'Бакыт')];
    const hall = await env.db.hall.create({ data: { cafeId: env.cafe.id, name: 'Зал' } });
    const table = await env.db.table.create({ data: { cafeId: env.cafe.id, hallId: hall.id, number: 1 } });
    const sale = (waiter, dish, quantity, price, day) => env.db.order.create({ data: {
      cafeId: env.cafe.id, tableId: table.id, orderNumber: randomUUID(), status: 'paid', waiterId: waiter.id, closedAt: new Date(`${day}T13:00:00+06:00`), createdAt: new Date(`${day}T12:30:00+06:00`),
      totalAmount: quantity * price, finalAmount: quantity * price, paymentMethod: 'cash',
      items: { create: [{ cafeId: env.cafe.id, dishId: dish.id, dishNameSnapshot: dish.name, quantity, priceSnapshot: price, finalPrice: quantity * price, status: 'served' }] },
    } });
    // Sunday 20.12.2026 is «today»: the previous full week is 07.12—13.12.
    const now = new Date('2026-12-20T15:00:00+06:00');
    await env.inCafe(async () => {
      await sale(waiters[0], seed.pizza, 2, 520, '2026-12-08');
      await sale(waiters[1], seed.pizza, 1, 520, '2026-12-08');
      await sale(waiters[0], seed.margarita, 2, 450, '2026-12-10');
      await sale(waiters[0], seed.margarita, 5, 450, '2026-12-15'); // this week, not the previous one
    });
    const args = { period: 'last_week', from: null, to: null, search: null, sort: null, limit: null, minFoodCostPercent: null, maxFoodCostPercent: null, stockFilter: null };
    const dishes = await env.inCafe(() => env.reports.run(env.owner, { ...args, report: 'dish_sales' }, now));
    assert.deepEqual(dishes.rows.map((row) => [row.name, row.quantity, row.revenue]), [['Пицца Пепперони', 3, 1560], ['Пицца Маргарита', 2, 900]],
      'rows of one dish sold by different waiters are added up');
    assert.match(dishes.period, /Прошлая неделя: 07\.12\.2026 — 13\.12\.2026/);
    assert.deepEqual([dishes.currency, dishes.timezone], ['сом', 'Бишкек (UTC+6)']);
    assert.match(dishes.link.href, /section=stats&view=products&statsPeriod=custom&statsFrom=2026-12-07&statsTo=2026-12-13/);

    const revenue = await env.inCafe(() => env.reports.run(env.owner, { ...args, report: 'revenue' }, now));
    const screen = await env.inCafe(() => new StatisticsService(env.db, { enabledMethods: async () => ['cash'] }).reports({ period: 'custom', from: '2026-12-07', to: '2026-12-13' }, false));
    assert.deepEqual(revenue.rows.map((row) => [row.date, row.revenue]), screen.sales.map((row) => [row.date, row.revenue]), 'the same figures as the «Продажи» screen');
    assert.equal(revenue.totals[0].value, 2460);
    assert.match(revenue.gaps[0], /Дней без оплаченных заказов: 5 из 7/, 'days without sales are named, not drawn as rows');

    // Food cost: a dish without a known purchase price is reported apart, not as 0%.
    await env.inCafe(async () => {
      const mystery = await env.ingredients.create({ name: 'Трюфель', unit: 'kg', kind: 'raw' }, env.owner);
      await env.menu.save(null, { catalogKind: 'recipe', dish: { name: 'Пицца Трюфель', categoryId: seed.category.id, price: 900 }, recipe: { items: [{ ingredientId: mystery.id, amount: 10, unit: 'g' }] }, requestKey: randomUUID() }, env.owner);
    });
    const foodCost = await env.inCafe(() => env.reports.run(env.owner, { ...args, report: 'food_cost', period: null, minFoodCostPercent: 20 }));
    const summary = await env.inCafe(() => env.recipes.costSummary({ limit: 50 }));
    const expected = summary.rows.filter((row) => row.foodCostPercent != null && row.foodCostPercent > 20).map((row) => [row.dishName, row.foodCostPercent]).sort((a, b) => b[1] - a[1]);
    assert.deepEqual(foodCost.rows.map((row) => [row.name, row.percent]), expected, 'the same percentages as the recipes screen');
    assert.equal(foodCost.rows.some((row) => row.name === 'Пицца Трюфель'), false);
    assert.match(foodCost.gaps[0], /Фудкост не посчитан у 1 поз\. \(Пицца Трюфель\).*не ноль/);
    assert.deepEqual(foodCost.filters, ['Фудкост выше 20%']);

    const stock = await env.inCafe(() => env.reports.run(env.owner, { ...args, report: 'stock', period: null, search: 'Мука' }));
    assert.deepEqual(stock.rows.map((row) => [row.name, row.stock, row.unit, row.value]), [['Мука', 10, 'кг', 600]]);

    // A user who may not see costs gets the sales without them, and no food cost at all.
    const none = resolvePermissions('ADMIN', null);
    const viewer = env.actor(await env.user('ADMIN', 'Бухгалтер'), { ...none,
      sections: Object.fromEntries(Object.keys(none.sections).map((key) => [key, key === 'statistics'])),
      actions: Object.fromEntries(Object.keys(none.actions).map((key) => [key, false])) });
    const limited = await env.inCafe(() => env.reports.run(viewer, { ...args, report: 'dish_sales' }, now));
    assert.equal(limited.columns.some((column) => column.key === 'cost'), false);
    await assert.rejects(() => env.inCafe(() => env.reports.run(viewer, { ...args, report: 'food_cost' })), /нет доступа/);

    // In the chat the model gets the totals and the first rows; the table itself is drawn from the server data.
    env.provider.script = (request, index) => {
      if (index === 0) return call(['run_report', { ...args, report: 'dish_sales', period: 'today' }]);
      const [result] = toolOutputs(request);
      assert.deepEqual(result.columns.slice(0, 2), ['Блюдо', 'Категория']);
      return say('Сегодня продаж нет.');
    };
    const { reply } = await env.ask(env.owner, 'Что продали сегодня?');
    assert.deepEqual(reply.blocks.map((block) => block.type), ['report']);
    assert.equal(reply.blocks[0].report.kind, 'dish_sales');
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('modes: «Авто» starts with the fast model and calls the strong one only for a hard conclusion from real data', { skip: !url }, async () => {
  const env = await setup();
  try {
    await connect(env);
    const { provider } = env;
    const chats = () => provider.requests.filter((request) => request.purpose === 'chat');
    const offered = (request) => (request.tools ?? []).some((tool) => tool.name === 'hand_to_expert');
    const read = (dataset) => ['query_data', { dataset, period: 'today', from: null, to: null, fields: ['note', 'amount'], groupBy: null, metrics: null, filters: null, orderBy: null, limit: null }];

    const hello = await env.ask(env.owner, 'Салам!');
    assert.deepEqual([chats().length, chats().at(-1).model, hello.reply.meta], [1, BASIC, { mode: 'fast', auto: true, model: '6.1 Terra' }], 'one call, no separate choice of a model');
    assert.ok(hello.reply.durationMs >= 0);
    assert.ok(!hello.reply.blocks.some((block) => block.type === 'meta'), 'service notes are not shown as blocks');
    const id = hello.conversationId;

    // Данных нет: даже если быстрая модель просит помощи, сервер дорогую не подключает.
    let from = chats().length;
    provider.script = (request, index) => [() => call(['run_report', { report: 'summary', period: 'today', from: null, to: null, search: null, columns: null, sort: null, limit: null, stockFilter: null, minFoodCostPercent: null, maxFoodCostPercent: null }], ['hand_to_expert', { reason: 'review' }]),
      () => { assert.match(toolOutputs(request).at(-1).error, /Данных для сложного разбора мало/); return say('Сегодня чеков ещё не было.'); }][index - from]();
    const day = await env.ask(env.owner, 'Расскажи, как дела сегодня.', { conversationId: id });
    assert.deepEqual([chats().slice(from).map((request) => request.model), day.reply.meta.mode, day.reply.text], [[BASIC, BASIC], 'fast', 'Сегодня чеков ещё не было.']);
    assert.ok(chats().slice(from).every(offered));

    const account = await env.inCafe(() => env.db.financeAccount.create({ data: { cafeId: env.cafe.id, name: 'Касса', type: 'cash' } }));
    for (let i = 1; i <= 6; i++) await env.inCafe(() => env.db.financeEntry.create({ data: { cafeId: env.cafe.id, accountId: account.id, amount: -100 * i, kind: 'expense', note: `Расход ${i}`, actorId: env.owner.id, occurredAt: new Date() } }));
    from = chats().length;
    const thought = (answer) => ({ ...answer, output: [{ type: 'reasoning', id: 'rs_1', encrypted_content: 'secret' }, ...answer.output.map((item, index) => ({ ...item, id: `fc_${index}` }))] });
    provider.script = (request, index) => [() => thought(call(read('finance_transactions'))), () => thought(call(['hand_to_expert', { reason: 'cause' }])), () => {
      assert.equal(toolOutputs(request)[0].totalRows, 6, 'the strong model gets the data already collected');
      assert.ok(!request.input.some((item) => item.type === 'reasoning' || 'id' in item), 'reasoning of another model is not sent');
      assert.deepEqual([offered(request), /hand_to_expert/.test(request.instructions)], [false, false]);
      return say('Расходы выросли из-за последней покупки.');
    }][index - from]();
    const hard = await env.ask(env.owner, 'Почему сегодня такие расходы?', { conversationId: id });
    assert.deepEqual(chats().slice(from).map((request) => [request.model, request.effort]), [[BASIC, 'medium'], [BASIC, 'medium'], [COMPLEX, 'medium']]);
    assert.deepEqual([hard.reply.text, hard.reply.meta], ['Расходы выросли из-за последней покупки.', { mode: 'smart', auto: true, model: '6.2 Sol' }]);

    provider.script = () => say('Готово.');
    await env.ask(env.owner, 'да, давай', { conversationId: id });
    assert.equal(chats().at(-1).model, BASIC, 'the next message starts with the fast model again');

    const forced = await env.ask(env.owner, 'Составь прогноз закупок на две недели по расходу сырья', { conversationId: id, mode: 'fast' });
    assert.deepEqual([offered(chats().at(-1)), chats().at(-1).model, forced.reply.meta], [false, BASIC, { mode: 'fast', auto: false, model: '6.1 Terra' }]);

    // Весь предел вывода ушёл на рассуждения: вместо пустого «Готово.» запрос повторяется с короткими.
    const before = chats().length;
    provider.script = (request) => request.effort === 'low' ? say('Закупите 12 кг муки.') : { ...say(''), truncated: true };
    const cut = await env.ask(env.owner, 'Сколько муки нужно?', { conversationId: id, mode: 'smart' });
    assert.deepEqual([chats().length - before, cut.reply.text], [2, 'Закупите 12 кг муки.']);
    assert.equal(await env.db.aiMessage.count({ where: { cafeId: env.cafe.id, billable: true } }), 6, 'hand-overs and repeats are not separate answers');
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});

test('a hard question: the model reads the data itself, counts in the sandbox and shows a table with a chart', { skip: !url }, async () => {
  const env = await setup();
  try {
    await seedMenu(env);
    await connect(env);
    const account = await env.inCafe(() => env.db.financeAccount.create({ data: { cafeId: env.cafe.id, name: 'Касса', type: 'cash' } }));
    const entry = (amount, note) => env.db.financeEntry.create({ data: { cafeId: env.cafe.id, accountId: account.id, amount, kind: 'expense', note, actorId: env.owner.id, occurredAt: new Date() } });
    await Promise.all([entry(-1500, 'Такси'), entry(-4500, 'Аренда'), entry(-3000, 'Такси')]);
    env.provider.script = (request, index) => {
      const outputs = toolOutputs(request);
      if (index === 0) return call(['query_data', { dataset: 'finance_transactions', period: 'today', from: null, to: null, fields: ['note', 'amount'], groupBy: null, metrics: null,
        filters: [{ field: 'amount', op: 'lt', values: ['0'] }], orderBy: null, limit: null }]);
      if (index === 1) { assert.equal(outputs[0].totals.amount.sum, -9000); return call(['calculate', { code: "return sortBy(group(q1, 'note').map(g => ({ note: g.key, spent: -sum(g.rows, 'amount') })), 'note')" }]); }
      if (index === 2) { assert.deepEqual(outputs[1].value, [{ note: 'Аренда', spent: 4500 }, { note: 'Такси', spent: 4500 }]);
        return call(['show_table', { source: 'r1', title: 'Расходы за сегодня', columns: [{ key: 'note', label: 'На что', kind: 'text' }, { key: 'spent', label: 'Сумма', kind: 'money' }],
          totals: [{ label: 'Всего', column: 'spent' }], limit: null, chart: { type: 'bar', x: 'note', y: 'spent' } }]); }
      if (index === 3) return say('Расходы за сегодня — **9 000 сом**.');
      // Следующий вопрос: модель помнит и условия запроса, и строки показанной таблицы.
      assert.match(request.input[1].content, /finance_transactions/);
      assert.match(request.input[1].content, /Аренда \| 4500/);
      return say('Больше всего ушло на аренду и такси.');
    };
    const { conversationId, reply } = await env.ask(env.owner, 'Покажи все транзакции расходов за сегодня и на что ушло больше');
    assert.equal(reply.text, 'Расходы за сегодня — **9 000 сом**.');
    const report = reply.blocks.find((block) => block.type === 'report').report;
    assert.deepEqual([report.rows.length, report.totals[0].value, report.chart], [2, 9000, { type: 'bar', x: 'note', y: 'spent' }]);
    assert.match(env.provider.requests[0].instructions, /finance_transactions — Транзакции/);
    const next = await env.ask(env.owner, 'А на что больше всего?', { conversationId });
    assert.equal(next.reply.text, 'Больше всего ушло на аренду и такси.');
  } finally {
    await env.db.cafe.delete({ where: { id: env.cafe.id } }).catch(() => undefined);
    await env.db.$disconnect();
  }
});
