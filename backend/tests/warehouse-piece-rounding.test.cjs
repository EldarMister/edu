require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { RecipeResolver } = require('../src/warehouse/recipe-resolution.ts');

const d = (value) => new Prisma.Decimal(value);
const ingredient = (id, extra = {}) => ({ id, name: id, cafeId: null, isActive: true, isPrepared: false, preparationMode: 'stocked',
  roundPieceWriteoff: false, unitType: 'count', ...extra });
const sausage = ingredient('sausage', { roundPieceWriteoff: true, pieceWeightGrams: d(400) });
const sandwichBase = ingredient('base', { isPrepared: true, preparationMode: 'virtual', unitType: 'mass' });
const rows = new Map([sausage, sandwichBase].map((row) => [row.id, row]));
const db = {
  ingredient: { findFirst: async ({ where }) => rows.get(where.id) ?? null },
  preparationRecipe: { findUnique: async ({ where }) => where.ingredientId === 'base' ? {
    ingredientId: 'base', outputAmount: d(100), outputUnit: 'g', instructions: null,
    items: [{ ingredientId: 'sausage', amount: d(0.5), unit: 'pcs', netAmount: null, lossPercent: d(0), processingMethod: null,
      processingStages: null, processingBasis: null, measuredNetWeightGrams: null }],
  } : null },
};
const amounts = (parts) => parts.map((part) => [part.ingredient.id, Number(part.amount), part.roundedFromAmount && Number(part.roundedFromAmount)]);

test('a fractional piece norm is written off whole when the card rounds, but costed by the norm as in Poster', async () => {
  const resolver = new RecipeResolver(db);
  assert.deepEqual(amounts(await resolver.expand('sausage', d(0.5), null)), [['sausage', 1, 0.5]]);
  assert.deepEqual(amounts(await resolver.expand('sausage', d(0.5), null, { roundPieces: false })), [['sausage', 0.5, undefined]]);
  // A direct sale keeps its exact quantity; nested preparations round only at the leaf they write off.
  assert.deepEqual(amounts(await resolver.expand('sausage', d(0.5), null, { exactStockQuantity: true })), [['sausage', 0.5, undefined]]);
  assert.deepEqual(amounts(await resolver.expand('base', d(50), null)), [['sausage', 1, 0.25]]);
  assert.deepEqual(amounts(await resolver.expand('base', d(50), null, { roundPieces: false })), [['sausage', 0.25, undefined]]);
  assert.deepEqual(amounts(await resolver.expand('base', d(50), null, { exactStockQuantity: true })), [['sausage', 1, 0.25]]);
});

test('without rounding the piece norm is the same for writeoff and cost', async () => {
  rows.set('sausage', { ...sausage, roundPieceWriteoff: false });
  try {
    const resolver = new RecipeResolver(db);
    assert.deepEqual(amounts(await resolver.expand('sausage', d(0.5), null)), [['sausage', 0.5, undefined]]);
    assert.deepEqual(amounts(await resolver.expand('sausage', d(0.5), null, { roundPieces: false })), [['sausage', 0.5, undefined]]);
  } finally {
    rows.set('sausage', sausage);
  }
});
