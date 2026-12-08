-- Упаковки: отдельный тип складской позиции (контейнеры, пакеты, коробки).
ALTER TYPE "IngredientKind" ADD VALUE IF NOT EXISTS 'packaging';

-- «Упаковано»: гость забирает остаток блюда с собой; packaging — выбранные официантом упаковки
-- [{ "ingredientId": "...", "amount": "<в базовых единицах>" }].
ALTER TABLE "order_items" ADD COLUMN "packed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "order_items" ADD COLUMN "packaging" JSONB;
