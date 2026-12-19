-- The external delivery API (/integration/v1) is removed: its switch and key go too.
-- Connected delivery apps (Atlas) never used them.
DROP INDEX IF EXISTS "settings_delivery_api_key_hash_key";
ALTER TABLE "settings" DROP COLUMN IF EXISTS "delivery_enabled",
  DROP COLUMN IF EXISTS "delivery_api_key_hash",
  DROP COLUMN IF EXISTS "delivery_api_key_prefix";
