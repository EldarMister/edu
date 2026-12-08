-- Упаковка заказа целиком (внешний пакет на доставку): [{ "ingredientId", "amount" (в базовых единицах) }].
-- NULL — по умолчанию: для доставки и самовывоза берутся упаковки «на каждый заказ» из карточек.
ALTER TABLE "orders" ADD COLUMN "packaging" JSONB;

-- Сколько штук этой упаковки добавлять к каждому заказу на доставку/самовывоз (0 — не добавлять).
ALTER TABLE "ingredients" ADD COLUMN "order_packing" INTEGER NOT NULL DEFAULT 0;
