ALTER TABLE "settings" ADD COLUMN "logo_data" TEXT, ADD COLUMN "receipt_print_logo" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "promotions" ADD COLUMN "guest_visible" BOOLEAN;
ALTER TABLE "atlas_links" ADD COLUMN "profile" JSONB;

-- The logo a cafe has already uploaded somewhere becomes its general one.
UPDATE "settings" s SET "logo_data" = COALESCE(
  (SELECT l."logo_data" FROM "loyalty_settings" l WHERE l."cafe_id" = s."cafe_id"),
  (SELECT q."logo_data" FROM "qr_menu_settings" q WHERE q."cafe_id" = s."cafe_id" AND q."channel" = 'qr'),
  (SELECT q."logo_data" FROM "qr_menu_settings" q WHERE q."cafe_id" = s."cafe_id" AND q."channel" = 'online'),
  s."receipt_logo_data");

-- What an app only repeats after the general settings is dropped there: from now on it follows them.
UPDATE "qr_menu_settings" q SET
  "logo_data" = NULLIF(q."logo_data", s."logo_data"), "display_name" = NULLIF(q."display_name", s."cafe_name"),
  "phone" = NULLIF(q."phone", s."phone"), "address" = NULLIF(q."address", s."address"), "instagram" = NULLIF(q."instagram", s."instagram")
FROM "settings" s WHERE s."cafe_id" = q."cafe_id";
UPDATE "loyalty_settings" l SET
  "logo_data" = NULLIF(l."logo_data", s."logo_data"), "display_name" = NULLIF(l."display_name", s."cafe_name"),
  "address" = NULLIF(l."address", s."address")
FROM "settings" s WHERE s."cafe_id" = l."cafe_id";
UPDATE "settings" SET "receipt_logo_data" = NULL WHERE "receipt_logo_data" = "logo_data";
