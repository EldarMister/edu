-- Модификатор, который уже отмечен, когда официант открывает блюдо. Только новая колонка; существующие наборы не меняются.
ALTER TABLE "menu_modifier_options" ADD COLUMN "is_default" BOOLEAN NOT NULL DEFAULT false;
