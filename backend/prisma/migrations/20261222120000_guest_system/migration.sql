-- «Гостевая система» на кассе: настройка кафе и номер гостя у позиции заказа.
ALTER TABLE "settings" ADD COLUMN "guest_system" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "order_items" ADD COLUMN "guest_number" INTEGER;
