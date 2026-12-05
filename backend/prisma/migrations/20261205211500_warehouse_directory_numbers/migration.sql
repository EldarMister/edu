BEGIN;

ALTER TABLE "cafes" ADD COLUMN "last_warehouse_number" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "warehouses" ADD COLUMN "number" INTEGER;

-- Preserve the numbers the previous directory displayed before migrating.
WITH numbered AS (
  SELECT id, row_number() OVER (
    PARTITION BY cafe_id ORDER BY is_default DESC, name ASC, id ASC
  )::integer AS number FROM warehouses
)
UPDATE warehouses w SET number = n.number FROM numbered n WHERE n.id = w.id;

UPDATE cafes c SET last_warehouse_number = n.highest
FROM (SELECT cafe_id, max(number) AS highest FROM warehouses GROUP BY cafe_id) n
WHERE c.id = n.cafe_id;

-- The trigger also covers implicit creation of a cafe's default warehouse.
CREATE FUNCTION assign_warehouse_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE cafes SET last_warehouse_number = last_warehouse_number + 1
    WHERE id = NEW.cafe_id RETURNING last_warehouse_number INTO NEW.number;
  RETURN NEW;
END;
$$;

CREATE TRIGGER warehouse_number_before_insert
BEFORE INSERT ON warehouses FOR EACH ROW EXECUTE FUNCTION assign_warehouse_number();

ALTER TABLE warehouses ALTER COLUMN number SET DEFAULT 0, ALTER COLUMN number SET NOT NULL;
ALTER TABLE warehouses ADD CONSTRAINT warehouse_number_positive CHECK (number > 0);
CREATE UNIQUE INDEX "warehouses_cafe_id_number_key" ON warehouses(cafe_id, number);

COMMIT;
