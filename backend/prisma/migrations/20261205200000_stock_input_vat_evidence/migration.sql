ALTER TABLE purchase_items ADD COLUMN input_vat_known boolean NOT NULL DEFAULT false;
ALTER TABLE stock_movements ADD COLUMN input_vat_evidence jsonb;
CREATE TABLE stock_input_vat_confirmations (
  id text PRIMARY KEY,
  cafe_id text NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  ingredient_id text NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  warehouse_key text NOT NULL,
  source_key text NOT NULL,
  quantity decimal(14,3) NOT NULL CHECK (quantity > 0),
  book_amount decimal(20,8) NOT NULL CHECK (book_amount >= 0),
  net_amount decimal(20,8) NOT NULL CHECK (net_amount >= 0),
  vat_amount decimal(20,8) NOT NULL CHECK (vat_amount >= 0),
  document_ref text NOT NULL CHECK (length(trim(document_ref)) > 0),
  actor_id text NOT NULL,
  actor_name text NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (cafe_id, ingredient_id, warehouse_key, source_key)
);
CREATE INDEX stock_input_vat_cafe_movement_idx ON stock_movements(cafe_id, ingredient_id, created_at);
