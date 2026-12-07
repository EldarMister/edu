-- A purchase line without a tax was bought without VAT: its input VAT is known (zero).
-- Lines saved before were marked unknown when the tax was simply not given (opening stock, API),
-- which showed «Требует сверки» for costs with/without VAT.
UPDATE "purchase_items" SET "input_vat_known" = true WHERE "tax_id" IS NULL AND "input_vat_known" = false;
