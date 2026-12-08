CREATE TABLE "order_untaxed_sales" (
    "order_id" TEXT PRIMARY KEY REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "sales_amount" DECIMAL(12,2) NOT NULL,
    "item_amounts" JSONB NOT NULL
);

ALTER TABLE "order_refunds" ADD COLUMN "untaxed_sales_amount" DECIMAL(12,2);

-- Recover the unassigned part of older, unrounded receipts only when their
-- tax snapshots can all be reconciled with the original paid lines.
WITH candidates AS (
    SELECT o.id, o.cafe_id, o.closed_at
    FROM orders o
    WHERE o.status = 'paid' AND o.closed_at IS NOT NULL
      AND o.rounding_amount = 0 AND o.refunded_amount = 0
      AND EXISTS (SELECT 1 FROM order_taxes t WHERE t.order_id = o.id AND t.reversed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM order_refunds r WHERE r.order_id = o.id AND r.status = 'approved')
), known_bases AS (
    SELECT t.order_id, t.id AS tax_snapshot, a.key AS item_id,
           CASE WHEN a.value ~ '^[0-9]{1,10}([.][0-9]{1,2})?$' THEN a.value::numeric END AS amount
    FROM candidates o
    JOIN order_taxes t ON t.order_id = o.id AND t.reversed_at IS NULL
    CROSS JOIN LATERAL jsonb_each_text(
        CASE WHEN jsonb_typeof(t.item_amounts) = 'object' THEN t.item_amounts ELSE '{}'::jsonb END
    ) a
), verified AS (
    SELECT o.id
    FROM candidates o
    WHERE NOT EXISTS (
        SELECT 1
        FROM order_taxes t
        LEFT JOIN known_bases b ON b.tax_snapshot = t.id
        LEFT JOIN order_items i ON i.id = b.item_id AND i.order_id = o.id
        WHERE t.order_id = o.id AND t.reversed_at IS NULL
        GROUP BY t.id
        HAVING t.sold_at <> o.closed_at OR t.cafe_id IS DISTINCT FROM o.cafe_id
            OR count(b.item_id) = 0 OR sum(b.amount) IS DISTINCT FROM t.sales_amount
            OR bool_or(i.id IS NULL OR i.status IN ('cancelled', 'rejected')
                OR b.amount IS DISTINCT FROM i.final_price)
    )
      AND NOT EXISTS (
          SELECT 1 FROM known_bases b WHERE b.order_id = o.id
          GROUP BY b.item_id HAVING count(*) > 1
      )
)
INSERT INTO order_untaxed_sales (order_id, sales_amount, item_amounts)
SELECT o.id, sum(i.final_price), jsonb_object_agg(i.id, i.final_price::text)
FROM verified o
JOIN order_items i ON i.order_id = o.id
WHERE i.status NOT IN ('cancelled', 'rejected') AND i.final_price > 0
  AND NOT EXISTS (SELECT 1 FROM known_bases b WHERE b.order_id = o.id AND b.item_id = i.id)
GROUP BY o.id;
