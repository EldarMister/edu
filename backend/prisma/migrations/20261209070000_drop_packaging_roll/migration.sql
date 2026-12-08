-- Рулоны упаковки отменены: упаковка только штучная (контейнеры, коробки, пакеты).
ALTER TABLE "ingredients" DROP COLUMN IF EXISTS "packaging_roll";
