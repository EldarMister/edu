-- Отдельной миграцией: новое значение enum нельзя использовать в той же транзакции, где его добавили.
-- Отмена блюда в закрытом заказе невозможна (после оплаты — только возврат).
UPDATE "order_item_cancellation_requests" AS r SET "status" = 'closed', "decided_at" = now()
FROM "orders" AS o
WHERE r."order_id" = o."id" AND r."status" = 'pending' AND r."kind" = 'cancel' AND o."status" IN ('paid', 'cancelled', 'rejected');

-- Блюдо уже отменено, отклонено кухней или полностью возвращено — заявка по нему не нужна.
UPDATE "order_item_cancellation_requests" AS r SET "status" = 'closed', "decided_at" = now()
FROM "order_items" AS i
WHERE r."item_id" = i."id" AND r."status" = 'pending'
  AND (i."status" IN ('cancelled', 'rejected') OR i."refunded_quantity" >= i."quantity");
