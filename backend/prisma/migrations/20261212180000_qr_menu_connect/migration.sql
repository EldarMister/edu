-- QR-меню становится подключаемым приложением, как онлайн-меню: подключено, если у кафе есть
-- строка настроек канала qr с enabled = true. Схема не меняется, данные не удаляются.
-- Чтобы меню не пропало у заведений, которые им уже пользуются, им добавляется строка настроек:
-- признак использования — открытия меню гостями, QR-заказы или отзывы. Кафе, у которых строка
-- уже есть (настраивали оформление), остаются подключёнными без изменений.
INSERT INTO "qr_menu_settings" ("id", "cafe_id", "channel", "enabled", "updated_at")
SELECT gen_random_uuid(), c."id", 'qr', true, CURRENT_TIMESTAMP
FROM "cafes" c
WHERE NOT EXISTS (SELECT 1 FROM "qr_menu_settings" s WHERE s."cafe_id" = c."id" AND s."channel" = 'qr')
  AND (
    EXISTS (SELECT 1 FROM "qr_menu_visits" v WHERE v."cafe_id" = c."id" AND v."channel" = 'qr')
    OR EXISTS (SELECT 1 FROM "orders" o WHERE o."cafe_id" = c."id" AND o."source" = 'qr')
    OR EXISTS (SELECT 1 FROM "qr_reviews" r WHERE r."cafe_id" = c."id")
  );
