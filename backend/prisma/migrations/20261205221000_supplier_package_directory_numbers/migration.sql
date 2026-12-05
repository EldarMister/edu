BEGIN;

ALTER TABLE cafes
  ADD COLUMN last_supplier_number INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN last_package_number INTEGER NOT NULL DEFAULT 0;
ALTER TABLE warehouse_suppliers ADD COLUMN number INTEGER, ADD COLUMN registration_code TEXT;
ALTER TABLE warehouse_packages ADD COLUMN number INTEGER;

-- Older rows receive stable numbers per cafe in creation order, including archived entries.
WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY cafe_id ORDER BY created_at, id)::integer AS number
  FROM warehouse_suppliers
)
UPDATE warehouse_suppliers s SET number = n.number FROM numbered n WHERE s.id = n.id;
WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY cafe_id ORDER BY created_at, id)::integer AS number
  FROM warehouse_packages
)
UPDATE warehouse_packages p SET number = n.number FROM numbered n WHERE p.id = n.id;

UPDATE cafes c SET last_supplier_number = n.highest
FROM (SELECT cafe_id, max(number) AS highest FROM warehouse_suppliers GROUP BY cafe_id) n
WHERE c.id = n.cafe_id;
UPDATE cafes c SET last_package_number = n.highest
FROM (SELECT cafe_id, max(number) AS highest FROM warehouse_packages GROUP BY cafe_id) n
WHERE c.id = n.cafe_id;

CREATE FUNCTION assign_supplier_package_directory_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'warehouse_suppliers' THEN
    UPDATE cafes SET last_supplier_number = last_supplier_number + 1
    WHERE id = NEW.cafe_id RETURNING last_supplier_number INTO NEW.number;
  ELSE
    UPDATE cafes SET last_package_number = last_package_number + 1
    WHERE id = NEW.cafe_id RETURNING last_package_number INTO NEW.number;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER supplier_directory_number_before_insert BEFORE INSERT ON warehouse_suppliers
FOR EACH ROW EXECUTE FUNCTION assign_supplier_package_directory_number();
CREATE TRIGGER package_directory_number_before_insert BEFORE INSERT ON warehouse_packages
FOR EACH ROW EXECUTE FUNCTION assign_supplier_package_directory_number();

ALTER TABLE warehouse_suppliers ALTER COLUMN number SET DEFAULT 0, ALTER COLUMN number SET NOT NULL,
  ADD CONSTRAINT warehouse_supplier_number_positive CHECK (number > 0);
ALTER TABLE warehouse_packages ALTER COLUMN number SET DEFAULT 0, ALTER COLUMN number SET NOT NULL,
  ADD CONSTRAINT warehouse_package_number_positive CHECK (number > 0);
CREATE UNIQUE INDEX warehouse_suppliers_cafe_id_number_key ON warehouse_suppliers(cafe_id, number);
CREATE UNIQUE INDEX warehouse_packages_cafe_id_number_key ON warehouse_packages(cafe_id, number);
COMMIT;
