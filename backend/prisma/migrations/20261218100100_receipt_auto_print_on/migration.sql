-- «Напечатать товарный чек» is ticked on the payment screen by default.
ALTER TABLE "settings" ALTER COLUMN "receipt_auto_print" SET DEFAULT true;

-- Cafes that never chose otherwise get it too; an owner who switched it off in the settings keeps that choice.
UPDATE "settings" AS s
SET "receipt_auto_print" = true
WHERE s."receipt_auto_print" = false
  AND NOT EXISTS (
    SELECT 1 FROM "audit_logs" AS log
    WHERE log."entity_type" = 'SETTINGS'
      AND log."entity_id" = s."id"
      AND log."new_value" ? 'receiptAutoPrint'
  );
