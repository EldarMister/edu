-- Заказ Atlas оплачивается в Atlas (онлайн или курьеру): касса его не оплачивает, он закрывается по статусу из Atlas.
ALTER TABLE "orders" ADD COLUMN "external_payment" TEXT;

-- Заказы Atlas, которые уже на кассе: онлайн-оплата и доставка с оплатой курьеру. Самовывоз наличными
-- клиент оплачивает в кафе — он остаётся обычным заказом для оплаты на кассе.
UPDATE "orders" AS o
SET "external_payment" = CASE WHEN a."payment_method" = 'ONLINE' THEN 'online' ELSE 'courier' END
FROM "atlas_orders" AS a
WHERE a."order_id" = o."id" AND o."external_order_id" LIKE 'atlas:%'
  AND (a."payment_method" = 'ONLINE' OR a."fulfillment" = 'DELIVERY');
