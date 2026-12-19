-- «Маркетинг → Скидки и акции»: discounts on the check, chosen at payment, and who may take payment with them.
BEGIN;

CREATE TYPE "DiscountAccess" AS ENUM ('both', 'cashier', 'waiter');

-- Dish discounts from the menu: who may take payment for a check that has one. 'both' keeps today's behaviour.
ALTER TABLE "settings" ADD COLUMN "menu_discount_access" "DiscountAccess" NOT NULL DEFAULT 'both';

-- The promotion is copied onto the paid check, so the receipt survives a change or deletion of the promotion.
ALTER TABLE "orders"
  ADD COLUMN "promotion_id" TEXT,
  ADD COLUMN "promotion_name" TEXT,
  ADD COLUMN "promotion_amount" DECIMAL(10,2) NOT NULL DEFAULT 0;

CREATE TABLE "promotions" (
  "id" TEXT PRIMARY KEY,
  "cafe_id" TEXT NOT NULL REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "type" "DiscountType" NOT NULL,
  "value" DECIMAL(10,2) NOT NULL,
  "access" "DiscountAccess" NOT NULL DEFAULT 'both',
  "birthday" BOOLEAN NOT NULL DEFAULT false,
  "automatic" BOOLEAN NOT NULL DEFAULT false,
  "start_date" TEXT NOT NULL,
  "end_date" TEXT,
  "weekdays" INTEGER[] NOT NULL,
  "start_time" TEXT NOT NULL,
  "end_time" TEXT NOT NULL,
  "min_amount" DECIMAL(10,2) NOT NULL,
  "min_quantity" INTEGER NOT NULL,
  "category_ids" TEXT[] NOT NULL,
  "dish_ids" TEXT[] NOT NULL,
  "excluded_category_ids" TEXT[] NOT NULL,
  "excluded_dish_ids" TEXT[] NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CHECK ("type" <> 'none' AND "value" > 0 AND ("type" <> 'percent' OR "value" <= 100)),
  CHECK (NOT ("birthday" AND "automatic"))
);
CREATE INDEX "promotions_cafe_id_enabled_idx" ON "promotions"("cafe_id", "enabled");

COMMIT;
