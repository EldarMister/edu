BEGIN;

-- Include names used only by an archived ingredient or a legacy import.
INSERT INTO ingredient_categories (cafe_id, name)
SELECT DISTINCT cafe_id, category FROM ingredients
WHERE cafe_id IS NOT NULL AND category IS NOT NULL AND btrim(category) <> ''
  AND NOT is_prepared AND kind IN ('raw', 'consumable')
ON CONFLICT DO NOTHING;

ALTER TABLE cafes ADD COLUMN last_ingredient_category_number integer NOT NULL DEFAULT 0;
ALTER TABLE ingredient_categories ADD COLUMN id text, ADD COLUMN number integer;
WITH ranked AS (
  SELECT cafe_id, name, row_number() OVER (PARTITION BY cafe_id ORDER BY name COLLATE "C") AS number
  FROM ingredient_categories
)
UPDATE ingredient_categories c SET id = gen_random_uuid()::text, number = ranked.number
FROM ranked WHERE c.cafe_id = ranked.cafe_id AND c.name = ranked.name;
UPDATE cafes c SET last_ingredient_category_number = highest.number
FROM (SELECT cafe_id, max(number) AS number FROM ingredient_categories GROUP BY cafe_id) highest
WHERE c.id = highest.cafe_id;
ALTER TABLE ingredient_categories DROP CONSTRAINT ingredient_categories_pkey,
  ALTER COLUMN id SET NOT NULL, ALTER COLUMN number SET NOT NULL, ALTER COLUMN number SET DEFAULT 0,
  ADD PRIMARY KEY (id), ADD CONSTRAINT ingredient_category_positive_number CHECK (number > 0);
CREATE UNIQUE INDEX ingredient_categories_cafe_id_id_key ON ingredient_categories(cafe_id, id);
CREATE UNIQUE INDEX ingredient_categories_cafe_id_number_key ON ingredient_categories(cafe_id, number);
CREATE INDEX ingredient_categories_cafe_id_name_idx ON ingredient_categories(cafe_id, name);

CREATE FUNCTION assign_ingredient_category_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE cafes SET last_ingredient_category_number = last_ingredient_category_number + 1
  WHERE id = NEW.cafe_id RETURNING last_ingredient_category_number INTO NEW.number;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ingredient_category_number_before_insert BEFORE INSERT ON ingredient_categories
FOR EACH ROW EXECUTE FUNCTION assign_ingredient_category_number();

ALTER TABLE ingredients ADD COLUMN category_id text;
UPDATE ingredients i SET category_id = c.id FROM ingredient_categories c
WHERE i.cafe_id = c.cafe_id AND i.category = c.name AND NOT i.is_prepared AND i.kind IN ('raw', 'consumable');
ALTER TABLE ingredients ADD CONSTRAINT ingredients_cafe_id_category_id_fkey FOREIGN KEY (cafe_id, category_id)
  REFERENCES ingredient_categories(cafe_id, id) ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE INDEX ingredients_cafe_id_category_id_idx ON ingredients(cafe_id, category_id);
COMMIT;
