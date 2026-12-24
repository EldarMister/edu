-- ordo + gets a cabinet of its own, as the online menu has: what of the menu it shows and in what order, and the contacts.
ALTER TABLE "categories" ADD COLUMN "ordo_visible" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "ordo_sort_order" INTEGER;
ALTER TABLE "dishes" ADD COLUMN "ordo_visible" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "ordo_sort_order" INTEGER;
ALTER TABLE "loyalty_settings"
  ADD COLUMN "phone" TEXT, ADD COLUMN "email" TEXT, ADD COLUMN "instagram" TEXT, ADD COLUMN "facebook" TEXT,
  ADD COLUMN "tiktok" TEXT, ADD COLUMN "telegram" TEXT, ADD COLUMN "twitter" TEXT, ADD COLUMN "youtube" TEXT;

-- Until now the app showed the online menu, or without it the one of the tables. It starts from there, so guests see no change.
UPDATE "categories" c SET
  "ordo_visible" = CASE WHEN q."cafe_id" IS NULL THEN c."qr_visible" ELSE c."online_visible" END,
  "ordo_sort_order" = CASE WHEN q."cafe_id" IS NULL THEN c."qr_sort_order" ELSE c."online_sort_order" END
FROM "loyalty_settings" l
LEFT JOIN "qr_menu_settings" q ON q."cafe_id" = l."cafe_id" AND q."channel" = 'online' AND q."enabled"
WHERE c."cafe_id" = l."cafe_id";
UPDATE "dishes" d SET
  "ordo_visible" = CASE WHEN q."cafe_id" IS NULL THEN d."qr_visible" ELSE d."online_visible" END,
  "ordo_sort_order" = CASE WHEN q."cafe_id" IS NULL THEN d."qr_sort_order" ELSE d."online_sort_order" END
FROM "loyalty_settings" l
LEFT JOIN "qr_menu_settings" q ON q."cafe_id" = l."cafe_id" AND q."channel" = 'online' AND q."enabled"
WHERE d."cafe_id" = l."cafe_id";
UPDATE "loyalty_settings" l SET
  "phone" = q."phone", "email" = q."email", "instagram" = q."instagram", "facebook" = q."facebook",
  "tiktok" = q."tiktok", "telegram" = q."telegram", "twitter" = q."twitter", "youtube" = q."youtube"
FROM "qr_menu_settings" q
WHERE q."cafe_id" = l."cafe_id" AND q."channel" = CASE WHEN EXISTS (
  SELECT 1 FROM "qr_menu_settings" o WHERE o."cafe_id" = l."cafe_id" AND o."channel" = 'online' AND o."enabled") THEN 'online' ELSE 'qr' END;
