-- Бегунки: как станция получает заказы (планшет, планшет и бегунки, только бегунки) и что уже напечатано повару.
-- Только новые колонки и таблицы: у всех станций остаётся планшет, существующие заказы не меняются.
ALTER TABLE "preparation_stations" ADD COLUMN "order_mode" TEXT NOT NULL DEFAULT 'screen',
ADD COLUMN "tickets_since" TIMESTAMP(3),
ADD COLUMN "tickets_asked_at" TIMESTAMP(3);

CREATE TABLE "kitchen_tickets" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT,
    "order_id" TEXT NOT NULL,
    "station" TEXT NOT NULL,
    "order_number" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "taken_at" TIMESTAMP(3),
    "printed_at" TIMESTAMP(3),

    CONSTRAINT "kitchen_tickets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "kitchen_ticket_lines" (
    "order_item_id" TEXT NOT NULL,
    "cafe_id" TEXT,
    "quantity" INTEGER NOT NULL,
    "details" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "order_comment" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kitchen_ticket_lines_pkey" PRIMARY KEY ("order_item_id")
);

CREATE INDEX "kitchen_tickets_cafe_id_printed_at_created_at_idx" ON "kitchen_tickets"("cafe_id", "printed_at", "created_at");
CREATE INDEX "kitchen_tickets_order_id_idx" ON "kitchen_tickets"("order_id");

ALTER TABLE "kitchen_tickets" ADD CONSTRAINT "kitchen_tickets_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kitchen_ticket_lines" ADD CONSTRAINT "kitchen_ticket_lines_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
