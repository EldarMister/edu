ALTER TABLE "settings"
  ADD COLUMN "receipt_auto_print" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "receipt_print_comment" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "receipt_print_tax_totals" BOOLEAN NOT NULL DEFAULT false;
