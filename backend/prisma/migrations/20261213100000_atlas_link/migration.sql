-- Приложение «Atlas» (доставка еды): связь заведения с кафе Atlas и заказы из Atlas.
-- Только новые таблицы, существующие данные не меняются.
CREATE TABLE "atlas_links" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "api_url" TEXT NOT NULL,
    "key_cipher" TEXT NOT NULL,
    "key_prefix" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "restaurant_name" TEXT NOT NULL,
    "order_source_id" TEXT,
    "auto_accept" BOOLEAN NOT NULL DEFAULT false,
    "default_prep_minutes" INTEGER NOT NULL DEFAULT 20,
    "menu_hash" TEXT,
    "menu_synced_at" TIMESTAMP(3),
    "menu_error" TEXT,
    "menu_stats" JSONB,
    "orders_synced_at" TIMESTAMP(3),
    "orders_error" TEXT,
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "atlas_links_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "atlas_orders" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "atlas_order_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "fulfillment" TEXT NOT NULL,
    "payment_method" TEXT NOT NULL,
    "subtotal" INTEGER NOT NULL,
    "delivery_fee" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "customer_name" TEXT,
    "customer_phone" TEXT,
    "address" TEXT,
    "comment" TEXT,
    "payload" JSONB NOT NULL,
    "order_id" TEXT,
    "kitchen_error" TEXT,
    "payment_claimed" BOOLEAN NOT NULL DEFAULT false,
    "placed_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "accepted_by_id" TEXT,
    "accepted_by_name" TEXT,
    "ready_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "atlas_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "atlas_links_cafe_id_key" ON "atlas_links"("cafe_id");
CREATE UNIQUE INDEX "atlas_orders_order_id_key" ON "atlas_orders"("order_id");
CREATE UNIQUE INDEX "atlas_orders_cafe_id_atlas_order_id_key" ON "atlas_orders"("cafe_id", "atlas_order_id");
CREATE INDEX "atlas_orders_cafe_id_status_idx" ON "atlas_orders"("cafe_id", "status");
CREATE INDEX "atlas_orders_cafe_id_placed_at_idx" ON "atlas_orders"("cafe_id", "placed_at");

ALTER TABLE "atlas_links" ADD CONSTRAINT "atlas_links_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "atlas_orders" ADD CONSTRAINT "atlas_orders_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
