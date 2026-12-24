// Сборка сервисов EDU AI для тестов на локальной базе: настоящие сервисы EDU POS, поддельная модель и распознавание.
require('ts-node/register/transpile-only');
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
const { AiBatchService } = require('../src/edu-ai/ai-batch.service.ts');
const { AiMenuService } = require('../src/edu-ai/ai-menu.service.ts');
const { AiMemoryService } = require('../src/edu-ai/ai-memory.service.ts');
const { AiInsightsService } = require('../src/edu-ai/ai-insights.service.ts');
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
  const catalog = new CatalogService(db, events, audit);
  const actions = new AiActionsService(db, catalog, new WarehouseSuppliersService(db), finance, new WarehouseDocumentsService(db), audit);
  const proposals = new AiProposalsService(db, recipes, menu, ingredients, new WarehousePackagesService(db), new PreparationProductionService(db), invoices, actions, new AiBatchService(db, menu, catalog, finance), audit);
  const reports = new AiReportsService(new StatisticsService(db, new SettingsService(db, audit, events)), recipes, ingredients, purchases, new AdminOrdersService(db), finance);
  const memory = new AiMemoryService(db);
  const insights = new AiInsightsService(db, reports);
  const chat = new AiChatService(db, billing, new AiCatalogService(db, recipes), proposals, invoices, reports, new AiDataService(db), new AiMenuService(recognition, config), memory, insights, recognition, provider, config);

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
  return { db, cafe, owner, ownerRow, user, actor, inCafe, ask, provider, recognition, config, chat, proposals, billing, billingCore, recipes, menu, ingredients, purchases, reports, audit, memory, insights, finance };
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

module.exports = { url, BASIC, COMPLEX, usage, say, call, toolOutputs, FakeProvider, setup, seedMenu, connect };
