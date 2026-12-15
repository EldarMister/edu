-- Poster-style tills: every cafe gets its first till on the default cash account, and all cash shifts so far belong to it.
CREATE TABLE "cash_registers" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "login" TEXT,
    "password" TEXT,
    "cash_account_id" TEXT,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_registers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cash_registers_login_key" ON "cash_registers"("login");
CREATE UNIQUE INDEX "cash_registers_cafe_id_id_key" ON "cash_registers"("cafe_id", "id");
CREATE UNIQUE INDEX "cash_registers_cafe_id_number_key" ON "cash_registers"("cafe_id", "number");
CREATE INDEX "cash_registers_cafe_id_archived_at_idx" ON "cash_registers"("cafe_id", "archived_at");

ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_cafe_id_fkey"
    FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_cash_account_id_fkey"
    FOREIGN KEY ("cash_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cash_shifts" ADD COLUMN "register_id" TEXT;
CREATE INDEX "cash_shifts_register_id_closed_at_idx" ON "cash_shifts"("register_id", "closed_at");
ALTER TABLE "cash_shifts" ADD CONSTRAINT "cash_shifts_register_id_fkey"
    FOREIGN KEY ("register_id") REFERENCES "cash_registers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "cash_registers" ("id", "cafe_id", "number", "name", "updated_at")
SELECT gen_random_uuid()::text, "id", 1, 'Касса 1', CURRENT_TIMESTAMP FROM "cafes";

UPDATE "cash_shifts" AS shift SET "register_id" = register."id"
FROM "cash_registers" AS register
WHERE register."cafe_id" = shift."cafe_id" AND register."number" = 1 AND shift."register_id" IS NULL;

-- One open shift per till (and per drawer) instead of one per cafe.
DROP INDEX IF EXISTS "cash_shifts_one_open_per_cafe";
CREATE UNIQUE INDEX "cash_shifts_one_open_per_register" ON "cash_shifts" ("register_id") WHERE "closed_at" IS NULL;
CREATE UNIQUE INDEX "cash_shifts_one_open_per_account" ON "cash_shifts" ("account_id") WHERE "closed_at" IS NULL;
