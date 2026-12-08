CREATE TYPE "ModifierSelectionMode" AS ENUM ('single', 'multiple');

ALTER TABLE "menu_modifier_groups"
  ADD COLUMN "selection_mode" "ModifierSelectionMode" NOT NULL DEFAULT 'multiple',
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

UPDATE "menu_modifier_groups"
SET "selection_mode" = 'single'
WHERE "min_selections" = 1 AND "max_selections" = 1;

UPDATE "menu_modifier_groups" AS modifier_group
SET "cafe_id" = dish."cafe_id"
FROM "dishes" AS dish
WHERE modifier_group."dish_id" = dish."id" AND modifier_group."cafe_id" IS NULL;

UPDATE "menu_modifier_options" AS modifier_option
SET "cafe_id" = modifier_group."cafe_id"
FROM "menu_modifier_groups" AS modifier_group
WHERE modifier_option."group_id" = modifier_group."id" AND modifier_option."cafe_id" IS NULL;

CREATE TABLE "menu_modifier_group_dishes" (
    "cafe_id" TEXT,
    "dish_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "menu_modifier_group_dishes_pkey" PRIMARY KEY ("dish_id", "group_id"),
    CONSTRAINT "menu_modifier_group_dishes_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "menu_modifier_group_dishes_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "menu_modifier_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "menu_modifier_group_dishes" ("cafe_id", "dish_id", "group_id", "sort_order")
SELECT "cafe_id", "dish_id", "id", "sort_order" FROM "menu_modifier_groups";

CREATE INDEX "menu_modifier_group_dishes_group_id_idx" ON "menu_modifier_group_dishes"("group_id");
CREATE INDEX "menu_modifier_group_dishes_cafe_id_dish_id_idx" ON "menu_modifier_group_dishes"("cafe_id", "dish_id");
CREATE INDEX "menu_modifier_groups_cafe_id_name_idx" ON "menu_modifier_groups"("cafe_id", "name");

DROP INDEX "menu_modifier_groups_cafe_id_dish_id_idx";
ALTER TABLE "menu_modifier_groups" DROP COLUMN "dish_id", DROP COLUMN "sort_order";

ALTER TABLE "menu_modifier_options"
  ADD COLUMN "target_dish_id" TEXT,
  ADD CONSTRAINT "menu_modifier_options_target_dish_id_fkey"
    FOREIGN KEY ("target_dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "menu_modifier_options_target_dish_id_idx" ON "menu_modifier_options"("target_dish_id");
