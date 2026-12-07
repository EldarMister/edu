-- Receipts of purchase lines without a tax recorded an empty VAT snapshot when they were posted,
-- so their stock kept showing «Требует сверки». Record them as received without VAT (zero tax).
UPDATE "stock_movements" AS m
SET "input_vat_evidence" = jsonb_build_object(
  'quantity', pi."quantity_base"::text, 'net', pi."total"::text, 'vat', pi."tax_amount"::text, 'documentVat', pi."tax_amount"::text)
FROM "purchase_items" AS pi
WHERE m."type"::text = 'purchase' AND m."source_type"::text = 'purchase'
  AND m."source_id" = pi."purchase_id" AND m."ingredient_id" = pi."ingredient_id" AND m."change" = pi."quantity_base"
  AND pi."tax_id" IS NULL AND pi."input_vat_known" = true
  AND m."input_vat_evidence" ->> 'quantity' = '0'
  AND (SELECT count(*) FROM "purchase_items" AS other
       WHERE other."purchase_id" = pi."purchase_id" AND other."ingredient_id" = pi."ingredient_id") = 1;
