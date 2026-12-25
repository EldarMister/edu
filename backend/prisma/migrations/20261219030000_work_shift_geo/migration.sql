-- Проверка местоположения при начале рабочей смены: выключена, пока владелец её не включит.
-- Координаты заведения общие с гео-проверкой QR-меню (qr_geo_lat / qr_geo_lng).
ALTER TABLE "settings" ADD COLUMN "work_shift_geo_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "settings" ADD COLUMN "work_shift_geo_radius" INTEGER NOT NULL DEFAULT 150;
