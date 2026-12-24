-- ordo +: программа лояльности. Гость один на все кафе, клиент и бонусы — у каждого кафе свои.
-- Только новые таблицы и поля: прежние данные не меняются.
-- CreateEnum
CREATE TYPE "LoyaltyProgram" AS ENUM ('bonus', 'discount');

-- CreateEnum
CREATE TYPE "LoyaltyEntryKind" AS ENUM ('welcome', 'earn', 'spend', 'refund_earn', 'refund_spend', 'manual');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "loyalty_client_id" TEXT,
ADD COLUMN     "loyalty_discount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "loyalty_earned" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "loyalty_lines" JSONB,
ADD COLUMN     "loyalty_spent" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "loyalty_guests" (
    "id" TEXT NOT NULL,
    "card_number" TEXT NOT NULL,
    "first_name" TEXT NOT NULL DEFAULT '',
    "last_name" TEXT NOT NULL DEFAULT '',
    "email" TEXT,
    "google_id" TEXT,
    "apple_id" TEXT,
    "apple_refresh_token" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_guests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_devices" (
    "id" TEXT NOT NULL,
    "guest_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'ru',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_settings" (
    "cafe_id" TEXT NOT NULL,
    "connected" BOOLEAN NOT NULL DEFAULT true,
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "max_bonus_percent" INTEGER NOT NULL DEFAULT 50,
    "welcome_bonus" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "bonus_levels" BOOLEAN NOT NULL DEFAULT false,
    "discount_levels" BOOLEAN NOT NULL DEFAULT false,
    "excluded_category_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "excluded_dish_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "display_name" TEXT,
    "address" TEXT,
    "logo_data" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_settings_pkey" PRIMARY KEY ("cafe_id")
);

-- CreateTable
CREATE TABLE "loyalty_groups" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "program" "LoyaltyProgram" NOT NULL,
    "percent" DECIMAL(5,2) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "threshold" DECIMAL(12,2),
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_clients" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "guest_id" TEXT,
    "group_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "card_number" TEXT,
    "phone" TEXT,
    "birthday" TEXT,
    "comment" TEXT,
    "joined" BOOLEAN NOT NULL DEFAULT false,
    "balance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total_paid" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "checks" INTEGER NOT NULL DEFAULT 0,
    "last_visit_at" TIMESTAMP(3),
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_entries" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "order_id" TEXT,
    "kind" "LoyaltyEntryKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "comment" TEXT,
    "actor_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_guests_card_number_key" ON "loyalty_guests"("card_number");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_guests_google_id_key" ON "loyalty_guests"("google_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_guests_apple_id_key" ON "loyalty_guests"("apple_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_devices_token_key" ON "loyalty_devices"("token");

-- CreateIndex
CREATE INDEX "loyalty_devices_guest_id_idx" ON "loyalty_devices"("guest_id");

-- CreateIndex
CREATE INDEX "loyalty_groups_cafe_id_archived_at_idx" ON "loyalty_groups"("cafe_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_groups_cafe_id_id_key" ON "loyalty_groups"("cafe_id", "id");

-- CreateIndex
CREATE INDEX "loyalty_clients_cafe_id_archived_at_name_idx" ON "loyalty_clients"("cafe_id", "archived_at", "name");

-- CreateIndex
CREATE INDEX "loyalty_clients_guest_id_idx" ON "loyalty_clients"("guest_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_clients_cafe_id_guest_id_key" ON "loyalty_clients"("cafe_id", "guest_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_clients_cafe_id_card_number_key" ON "loyalty_clients"("cafe_id", "card_number");

-- CreateIndex
CREATE INDEX "loyalty_entries_client_id_created_at_idx" ON "loyalty_entries"("client_id", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_entries_cafe_id_created_at_idx" ON "loyalty_entries"("cafe_id", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_entries_order_id_idx" ON "loyalty_entries"("order_id");

-- CreateIndex
CREATE INDEX "orders_loyalty_client_id_closed_at_idx" ON "orders"("loyalty_client_id", "closed_at");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_loyalty_client_id_fkey" FOREIGN KEY ("loyalty_client_id") REFERENCES "loyalty_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_devices" ADD CONSTRAINT "loyalty_devices_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "loyalty_guests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_settings" ADD CONSTRAINT "loyalty_settings_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_groups" ADD CONSTRAINT "loyalty_groups_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_clients" ADD CONSTRAINT "loyalty_clients_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_clients" ADD CONSTRAINT "loyalty_clients_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "loyalty_guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_clients" ADD CONSTRAINT "loyalty_clients_cafe_id_group_id_fkey" FOREIGN KEY ("cafe_id", "group_id") REFERENCES "loyalty_groups"("cafe_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "loyalty_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Продукт в каталоге подписки был заготовкой «скоро»: теперь это приложение ordo +, пока бесплатное.
UPDATE "billing_products"
SET "app_key" = 'ordo', "is_available" = true, "name" = 'ordo +',
    "description" = 'Бонусы и скидки постоянным гостям, приложение для гостя', "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'loyalty' AND "app_key" IS NULL;
