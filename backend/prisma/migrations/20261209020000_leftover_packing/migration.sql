-- Упаковка для остатков: показывается официанту в «Упаковать» у любого блюда.
-- Выключено — упаковка (например, коробка для доставки) списывается только по техкарте.
ALTER TABLE "ingredients" ADD COLUMN "leftover_packing" BOOLEAN NOT NULL DEFAULT true;
