require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const XLSX = require('xlsx');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');
const { WarehouseLocationsService } = require('../src/warehouse/locations.service.ts');
const { PurchasesService } = require('../src/warehouse/purchases.service.ts');
const { WarehouseDocumentsService } = require('../src/warehouse/documents.service.ts');
const { ProcessingService } = require('../src/warehouse/processing.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { writeRecipeWorkbook } = require('../src/warehouse/recipe-export-workbook.ts');
const { InputVatController } = require('../src/warehouse/input-vat.controller.ts');
const { listIngredientCategoriesWithStock } = require('../src/warehouse/ingredient-categories.ts');
const { redactWarehouseCosts } = require('../src/warehouse/warehouse-cost.interceptor.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost','127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) throw Error('A dedicated local test database is required');

test('stock input VAT is traced by invoice, location, conversion, reversal and documented opening balance', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url }); db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'EDU QA VAT ' + randomUUID() } });
  const foreign = await db.cafe.create({ data: { name: 'EDU QA VAT ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const owner = await db.user.create({ data: { role: 'OWNER', name: 'EDU QA', passwordHash: 'test', phone: randomUUID() } });
      const locations = new WarehouseLocationsService(db, { emitBroadcast() {} });
      const common = (await locations.list(cafe.id)).locations.find((location) => location.isDefault);
      const other = await locations.save(cafe.id, 'Склад сверки', undefined, 'Склад');
      await db.settings.create({ data: { taxesEnabled: true } });
      const vat = await db.menuTax.create({ data: { name: 'НДС 20%', type: 'vat', rate: 20 } });
      const category = await db.category.create({ data: { name: 'Блюда', prepStation: 'none', taxId: vat.id } });
      const ingredients = new IngredientsService(db), recipes = new RecipesService(db), purchases = new PurchasesService(db);
      const docs = new WarehouseDocumentsService(db), processing = new ProcessingService(db), report = new InputVatController(db);
      const flour = await ingredients.create({ name: 'Мука', unit: 'kg', category: 'Мука' });
      const opening = await ingredients.create({ name: 'Остаток', unit: 'kg', category: 'Начальный', stock: 2, avgCost: 120 });
      const preview = (id) => recipes.preview({ categoryId: category.id, price: 240, items: [{ ingredientId: id, unit: 'g', amount: 250 }] });
      const balance = async (id, key) => (await report.report({ ingredientId: id })).balances.find((row) => row.warehouseKey === key);
      const summary = async (id, key) => {
        const row = await balance(id, key);
        return row ? [row.quantity, row.knownNet, row.knownVat, row.gross, row.unconfirmedQuantity] : null;
      };
      const receipt = await purchases.create({ complete: true, warehouseId: common.id, supplier: 'Тест', items: [
        { ingredientId: flour.id, quantity: 2, unit: 'kg', purchasePrice: 100, taxId: vat.id },
      ] }, owner);
      assert.deepEqual([receipt.items[0].total, receipt.items[0].taxAmount, receipt.totalAmount], [200,40,240]);
      assert.deepEqual(await summary(flour.id, 'default'), [2,200,40,240,0]);
      const cost = await preview(flour.id); assert.deepEqual([cost.foodCost, cost.foodCostExcludingVat, cost.taxAmount], [25,25,40]);
      const oldCost = await preview(opening.id); assert.deepEqual([oldCost.foodCost, oldCost.foodCostExcludingVat], [30,null]);
      const ratedStock = (await ingredients.balances({ warehouseId: common.id, columns: 'name,costWithVat,totalWithVat' }))
        .rows.find(({ id }) => id === flour.id);
      assert.deepEqual([ratedStock.avgCost, ratedStock.avgCostWithVat, ratedStock.stockValue, ratedStock.stockValueWithVat], [100, 120, 200, 240]);

      const createRecipe = async (name, ingredientId) => {
        const dish = await db.dish.create({ data: { name, categoryId: category.id, price: 240 } });
        await recipes.saveDraft(dish.id, { expectedVersion: 1, items: [{ ingredientId, unit: 'g', amount: 250 }] });
        return dish;
      };
      const knownRecipe = await createRecipe('Техкарта с подтверждённым НДС', flour.id);
      const unconfirmedRecipe = await createRecipe('Техкарта без подтверждения', opening.id);
      const recipeIds = [knownRecipe.id, unconfirmedRecipe.id];
      const savedCosts = (await recipes.costSummary({ dishIds: recipeIds.join(',') })).rows;
      const rowCosts = (dish) => {
        const { foodCost, foodCostExcludingVat } = savedCosts.find(({ dishId }) => dish.id === dishId);
        return [foodCost, foodCostExcludingVat];
      };
      assert.deepEqual(rowCosts(knownRecipe), [25, 25]);
      assert.deepEqual(rowCosts(unconfirmedRecipe), [30, null]);

      const recipeBook = XLSX.read(writeRecipeWorkbook(await recipes.exportCards(recipeIds, true), 'recipes', true, true));
      const [columns, ...recipeRows] = XLSX.utils.sheet_to_json(recipeBook.Sheets['Техкарты'], { header: 1, defval: null });
      const bookColumn = columns.indexOf('Себестоимость, сом');
      const netColumn = columns.indexOf('Себестоимость без НДС, сом');
      assert.deepEqual(recipeRows.map((row) => [row[bookColumn], row[netColumn]]), [[25, 25], [30, null]]);

      assert.deepEqual(await summary(opening.id,'default'), [2,0,0,null,2]);
      let categories = await listIngredientCategoriesWithStock(db);
      assert.deepEqual(categories.find((row)=>row.name==='Мука').stockValueWithVat, 240);
      assert.equal(categories.find((row)=>row.name==='Начальный').stockValueWithVat, null);
      assert.equal(redactWarehouseCosts(categories).find((row)=>row.name==='Мука').stockValueWithVat, null);

      await purchases.create({ complete: true, warehouseId: common.id, supplier: 'Тест', items: [
        { ingredientId: flour.id, quantity: 2, unit: 'kg', purchasePrice: 100, taxId: null },
      ] }, owner);
      assert.deepEqual(await summary(flour.id,'default'), [4,400,40,440,0]);
      const transfer = await docs.create(owner,{ warehouseId: common.id, destinationWarehouseId: other.id, kind: 'transfer',
        finalize: 'post', items: [{ ingredientId: flour.id, quantity: 1 }] });
      assert.deepEqual(await summary(flour.id,'default'), [3,300,30,330,0]);
      assert.deepEqual(await summary(flour.id,other.id), [1,100,10,110,0]);
      const { movementSummary } = require('../src/warehouse/movement-summary.ts');
      const movementValue = (warehouseId) => movementSummary(db,{warehouseId,ingredientId:flour.id}).then(({rows})=> {
        const row=rows[0];return [row.closingQuantity,row.closingValue,row.closingValueWithVat,row.closingValueWithoutVat];
      });
      assert.deepEqual(await movementValue(common.id),[3,300,330,300]);
      assert.deepEqual(await movementValue(other.id),[1,100,110,100]);
      assert.deepEqual(await movementValue(undefined),[4,400,440,400]);
      const valuesByLocation = await locations.valuation(cafe.id);
      const amounts = (id) => { const row = valuesByLocation.find((entry) => entry.warehouseId === id); return [row.inputVatKnown, row.stockValueWithVat, row.stockValueWithoutVat, row.knownStockValueWithVat, row.knownStockValueWithoutVat]; };
      assert.deepEqual(amounts(other.id), [true,110,100,110,100]);
      assert.deepEqual(amounts(common.id), [false,null,null,330,300]);
      const warehouseRows = await ingredients.balances({ warehouseId:other.id, columns:'name,costWithVat,totalWithVat' });
      const transferred = warehouseRows.rows.find((row) => row.id === flour.id);
      assert.deepEqual([transferred.avgCost,transferred.avgCostWithVat,transferred.stockValue,transferred.stockValueWithVat],[100,110,100,110]);
      const detail = await docs.get(transfer.id);
      assert.deepEqual([detail.amountWithVat,detail.amountWithoutVat,detail.items[0].amountWithVat],[110,100,110]);
      const register = await docs.list(undefined,'transfer',undefined,[transfer.id]);
      assert.deepEqual([register[0].amountWithVat,register[0].amountWithoutVat],[110,100]);
      const act = XLSX.read(await docs.transferAct(transfer.id,true));
      const actRows=XLSX.utils.sheet_to_json(act.Sheets['Акт перемещения'],{header:1});
      assert.deepEqual(actRows.find((r)=>r[0]==='Мука').slice(3),[100,110,100]);
      const logBook = XLSX.read(await docs.transferRegister({ids:[transfer.id],columns:['date','amountWithVat','amountWithoutVat']},true));
      assert.deepEqual(XLSX.utils.sheet_to_json(logBook.Sheets['Перемещения'],{header:1})[1].slice(1),[110,100]);
      const restrictedBook=XLSX.read(await docs.transferRegister({ids:[transfer.id],columns:['date','amountWithVat','amountWithoutVat']},false));
      assert.deepEqual(XLSX.utils.sheet_to_json(restrictedBook.Sheets['Перемещения'],{header:1})[0],['Дата']);
      const exported = await ingredients.exportXlsx({ warehouseId:other.id, columns:'name,costWithVat,totalWithVat', search:'Мука' });
      const workbook = XLSX.read(exported);
      const values = XLSX.utils.sheet_to_json(workbook.Sheets['Остатки'],{ header:1 });
      assert.deepEqual(values.slice(0,2),[['Название','Себестоимость с НДС','Сумма с НДС'],['Мука',110,110]]);
      assert.equal(values[2][2],110);

      const bread = await ingredients.create({ name: 'Хлеб', unit: 'pcs', kind: 'prepared_dish' });
      const crumbs = await ingredients.create({ name: 'Крошка', unit: 'pcs', kind: 'prepared_dish' });
      const draft = await processing.create(owner,{ requestKey: randomUUID(), inputs: [{ ingredientId: flour.id, warehouseId: other.id, quantity: 1, unit: 'kg' }],
        outputs: [{ ingredientId: bread.id, warehouseId: common.id, quantity: 2, unit: 'pcs', costSharePercent: 80 },
          { ingredientId: crumbs.id, warehouseId: other.id, quantity: 1, unit: 'pcs', costSharePercent: 20 }] });
      const posted = await processing.post(owner,draft.id,draft.revision);
      assert.deepEqual(await summary(bread.id,'default'),[2,80,8,88,0]);
      assert.deepEqual(await summary(crumbs.id,other.id),[1,20,2,22,0]);
      await processing.reverse(owner,draft.id,{ revision:posted.revision, note:'Сверка' });
      assert.deepEqual(await summary(flour.id,other.id), [1,100,10,110,0]);
      await docs.reverse(owner, transfer.id, 'Сверка', transfer.revision);
      assert.deepEqual(await summary(flour.id,'default'), [4,400,40,440,0]);

      const credit = await docs.create(owner,{ warehouseId: common.id, sourcePurchaseId: receipt.id, kind:'supplier_return', finalize:'post',
        items:[{ingredientId:flour.id,quantity:1}] });
      const creditJournal = () => report.report({ingredientId:flour.id}).then((r) => r.movements.filter((m) => m.sourceId === credit.id));
      // The credit adjusts 20 from its invoice. Cost carried out of the mixed stock contains 10.
      assert.deepEqual((await creditJournal()).map((m) => [m.invoiceTax,m.knownVat]),[[-20,-10]]);
      await docs.reverse(owner,credit.id,'Сверка',credit.revision);
      assert.deepEqual((await creditJournal()).map((m) => [m.invoiceTax,m.knownVat]),[[20,10],[-20,-10]]);
      assert.deepEqual(await summary(flour.id,'default'),[4,400,40,440,0]);

      // Restating just the invoice's tax must flow through already transferred stock.
      const moved = await docs.create(owner,{warehouseId:common.id,destinationWarehouseId:other.id,kind:'transfer',finalize:'post',
        items:[{ingredientId:flour.id,quantity:1}]});
      await purchases.update(receipt.id,{expectedUpdatedAt:receipt.updatedAt.toISOString(),items:[
        {purchaseItemId:receipt.items[0].id, ingredientId:flour.id,quantity:2,unit:'kg',purchasePrice:100,taxId:null},
      ]},owner);
      assert.deepEqual(await summary(flour.id,'default'),[3,300,0,300,0]);
      assert.deepEqual(await summary(flour.id,other.id),[1,100,0,100,0]);
      await docs.reverse(owner,moved.id,'Сверка',moved.revision);
      assert.deepEqual(await summary(flour.id,'default'),[4,400,0,400,0]);

      const boxed=await ingredients.create({name:'Товар для возврата',unit:'pcs',kind:'goods'});
      await purchases.create({complete:true,warehouseId:common.id,items:[
        {ingredientId:boxed.id,quantity:2,unit:'pcs',purchasePrice:100,taxId:vat.id}]},owner);
      const dish=await db.dish.create({data:{name:'Товар для возврата',categoryId:category.id,price:120,prepStation:'none',
        stockIngredientId:boxed.id,stockAmount:1}});
      const hall=await db.hall.create({data:{name:'Сверка'}});
      const table=await db.table.create({data:{number:1,hallId:hall.id}});
      const ticket=await db.order.create({data:{orderNumber:'1',tableId:table.id,waiterId:owner.id,status:'paid',paymentStatus:'paid',totalAmount:120}});
      const line=await db.orderItem.create({data:{orderId:ticket.id,dishId:dish.id,dishNameSnapshot:dish.name,priceSnapshot:120,finalPrice:120,quantity:1,prepStation:'none'}});
      const stock = new (require('../src/warehouse/ingredient-stock.service.ts').IngredientStockService)();
      await db.$transaction((tx)=>stock.applyDishSale(tx,ticket.id,[line]));
      assert.deepEqual(await summary(boxed.id,'default'),[1,100,20,120,0]);
      await purchases.create({complete:true,warehouseId:common.id,items:[
        {ingredientId:boxed.id,quantity:1,unit:'pcs',purchasePrice:200,taxId:null}]},owner);
      assert.deepEqual(await summary(boxed.id,'default'),[2,300,20,320,0]);
      assert.equal(await db.$transaction((tx)=>stock.restockPaidGoods(tx,ticket.id,randomUUID(),[{item:line,quantity:1}],'Возврат товара')),true);
      assert.deepEqual(await summary(boxed.id,'default'),[3,400,40,440,0]);
      const sale=await db.stockMovement.findFirstOrThrow({where:{sourceId:ticket.id,type:'sale'}});
      const refund=await db.stockMovement.findFirstOrThrow({where:{sourceId:ticket.id,type:'return'}});
      assert.deepEqual([Number(sale.costAtMoment),Number(refund.costAtMoment)],[100,100]);

      const historic = await ingredients.create({name:'Старая товарная строка',unit:'kg'});
      const tax10=await db.menuTax.create({data:{name:'НДС 10%',type:'vat',rate:10}});
      const oldInvoice=await purchases.create({complete:true,warehouseId:common.id,items:[
        {ingredientId:historic.id,quantity:1,unit:'kg',purchasePrice:100,taxId:vat.id}]}, owner);
      await purchases.update(oldInvoice.id,{expectedUpdatedAt:oldInvoice.updatedAt.toISOString(),items:[
        {purchaseItemId:oldInvoice.items[0].id,ingredientId:historic.id,quantity:1,unit:'kg',purchasePrice:100,taxId:tax10.id}]}, owner);
      await db.stockMovement.updateMany({where:{sourceId:oldInvoice.id},data:{inputVatEvidence:require('@prisma/client').Prisma.DbNull}});
      assert.deepEqual(await summary(historic.id,'default'),[1,100,10,110,0]);

      // The older API recorded one invoice snapshot for a correction involving several ingredients.
      const multi = await Promise.all(['Строка А', 'Строка Б'].map(name => ingredients.create({name, unit:'kg'})));
      const paired = await purchases.create({complete:true,warehouseId:common.id,items:multi.map(item => ({
        ingredientId:item.id, quantity:2, unit:'kg', purchasePrice:100, taxId:vat.id,
      }))}, owner);
      await docs.create(owner, {warehouseId:common.id,destinationWarehouseId:other.id,kind:'transfer',finalize:'post',
        items:multi.map(item => ({ingredientId:item.id,quantity:1}))});
      await purchases.update(paired.id,{expectedUpdatedAt:paired.updatedAt.toISOString(),items:paired.items.map(line => ({
        purchaseItemId:line.id, ingredientId:line.ingredientId, quantity:2, unit:'kg',
        purchasePrice:line.ingredientId === multi[0].id ? 110 : 100, taxId:tax10.id,
      }))},owner);
      const changes = await db.stockMovement.findMany({where:{sourceId:paired.id,type:'correction'}});
      const carrier = changes.find(row => row.recipeSnapshot?.before);
      const sibling = changes.find(row => !row.recipeSnapshot?.before);
      assert.ok(carrier && sibling && carrier.recordedAt.getTime() === sibling.recordedAt.getTime());
      await db.stockMovement.updateMany({where:{sourceId:paired.id},data:{inputVatEvidence:require('@prisma/client').Prisma.DbNull}});
      const net = sibling.ingredientId === multi[0].id ? 110 : 100;
      const all = (await report.report({})).balances.filter(row => row.ingredientId === sibling.ingredientId);
      const filtered = (await report.report({ingredientId:sibling.ingredientId})).balances;
      assert.deepEqual(filtered, all);
      assert.deepEqual(await summary(sibling.ingredientId,other.id),[1,net,net/10,net+net/10,0]);
      const siblingPreview = await preview(sibling.ingredientId);
      assert.equal(siblingPreview.foodCostExcludingVat, net / 4);
      // The current invoice alone cannot prove what its lines contained before the correction.
      const { before: oldVersion, after: newVersion, ...remaining } = carrier.recipeSnapshot;
      await db.stockMovement.update({where:{id:carrier.id},data:{recipeSnapshot:remaining}});
      assert.equal((await balance(sibling.ingredientId,other.id)).gross,null);

      // A later edit's "before" document is not the original invoice if an earlier version is missing.
      const earlierEdit = await db.stockMovement.findFirstOrThrow({where:{sourceId:oldInvoice.id,type:'correction'}});
      const latest = await db.purchase.findUniqueOrThrow({where:{id:oldInvoice.id},include:{items:true}});
      await purchases.update(oldInvoice.id,{expectedUpdatedAt:latest.updatedAt.toISOString(),items:[{
        purchaseItemId:latest.items[0].id,ingredientId:historic.id,quantity:1,unit:'kg',purchasePrice:100,taxId:null,
      }]},owner);
      await db.stockMovement.updateMany({where:{sourceId:oldInvoice.id},data:{inputVatEvidence:require('@prisma/client').Prisma.DbNull}});
      await db.stockMovement.update({where:{id:earlierEdit.id},data:{recipeSnapshot:require('@prisma/client').Prisma.DbNull}});
      const original = (await report.report({ingredientId:historic.id})).movements.find(row => row.kind === 'purchase');
      assert.deepEqual([original.knownNet, original.knownVat, original.gross], [0,0,null]);

      const source=(await report.report({ ingredientId:opening.id })).origins[0];
      const payload={ ingredientId:opening.id,warehouseKey:source.warehouseKey,sourceKey:source.sourceKey,
        expectedQuantity:source.baseQuantity,expectedBookAmount:source.bookAmount,expectedRevision:0,netAmount:200,vatAmount:40,documentRef:'Накладная QA-75 от 05.12.2026' };
      await assert.rejects(report.confirm({...payload,netAmount:180},owner),/Учётная стоимость/);
      await assert.rejects(runWithTenant({ cafeId:foreign.id },()=>report.confirm(payload,owner)),/недоступен/);
      const first=await report.confirm(payload,owner); assert.deepEqual(await report.confirm(payload,owner),first);
      await assert.rejects(report.confirm({...payload,documentRef:'Другой документ'},owner),/уже изменена/);
      assert.equal(await db.auditLog.count({where:{actionType:'STOCK_INPUT_VAT_CONFIRMED'}}),1);
      assert.deepEqual(await summary(opening.id,'default'),[2,200,40,240,0]);
      const verified=await preview(opening.id); assert.deepEqual([verified.foodCost,verified.foodCostExcludingVat],[30,25]);
      const withoutVat = await purchases.create({complete:true,warehouseId:common.id,items:[{ingredientId:opening.id,quantity:2,unit:'kg',purchasePrice:100}]},owner);
      assert.deepEqual([withoutVat.items[0].inputVatKnown, withoutVat.items[0].taxAmount], [true, 0]);
      assert.deepEqual(await summary(opening.id,'default'),[4,400,40,440,0]);
      const unpriced=await ingredients.create({name:'Неоценённый остаток',unit:'kg',stock:2});
      const pending=(await report.report({ingredientId:unpriced.id})).origins[0];
      assert.equal(pending.bookKnown,false);
      await report.confirm({ingredientId:unpriced.id,warehouseKey:pending.warehouseKey,sourceKey:pending.sourceKey,
        expectedQuantity:pending.baseQuantity,expectedBookAmount:0,expectedRevision:0,netAmount:200,vatAmount:40,documentRef:'Старая накладная 56'},owner);
      const restored=await preview(unpriced.id);
      assert.deepEqual([restored.foodCost,restored.foodCostExcludingVat],[null,25]);
      assert.deepEqual(await summary(unpriced.id,'default'),[2,200,40,240,0]);
      const mixed=await preview(opening.id); assert.deepEqual([mixed.foodCost,mixed.foodCostExcludingVat],[27.5,25]);
      categories=await listIngredientCategoriesWithStock(db);
      assert.equal(categories.find((row)=>row.name==='Начальный').knownStockValueWithVat,440);
    });
  } finally {
    try {
      const where={cafeId:cafe.id};
      await db.$transaction([db.auditLog.deleteMany({where}),db.stockMovement.deleteMany({where}),db.processingDocument.deleteMany({where}),
        db.warehouseDocument.deleteMany({where}),db.orderItem.deleteMany({where}),db.order.deleteMany({where}),db.table.deleteMany({where}),
        db.hall.deleteMany({where}),db.dish.deleteMany({where}),db.purchase.deleteMany({where}),db.ingredient.deleteMany({where}),db.category.deleteMany({where}),
        db.user.deleteMany({where}),db.menuTax.deleteMany({where}),db.settings.deleteMany({where}),db.ingredientCategory.deleteMany({where}),
        db.cafe.deleteMany({where:{id:{in:[cafe.id,foreign.id]}}})]);
    } finally { await db.$disconnect(); }
  }
});
