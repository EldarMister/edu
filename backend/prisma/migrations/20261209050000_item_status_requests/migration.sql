-- Заявки официанта по блюду: cancel — отмена (как было), status — смена «с собой / в заведении» после оплаты.
ALTER TABLE "order_item_cancellation_requests" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'cancel';
ALTER TABLE "order_item_cancellation_requests" ADD COLUMN "takeaway" BOOLEAN;
