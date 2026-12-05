ALTER TABLE "dishes"
  ADD COLUMN "cooking_time_seconds" SMALLINT NOT NULL DEFAULT 0
  CHECK ("cooking_time_seconds" BETWEEN 0 AND 59);
