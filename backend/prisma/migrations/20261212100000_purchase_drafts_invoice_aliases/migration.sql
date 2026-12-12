-- Черновик поставки хранит состояние редактора (несопоставленные и неполные строки, данные накладной),
-- а подтверждённые соответствия названий из накладных запоминаются по заведению и поставщику.
-- Только добавления — существующие данные не меняются.

-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "draft_data" JSONB;

-- CreateTable
CREATE TABLE "invoice_product_aliases" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "supplier_key" TEXT NOT NULL DEFAULT '',
    "name_key" TEXT NOT NULL,
    "source_name" TEXT NOT NULL,
    "ingredient_id" TEXT NOT NULL,
    "hits" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoice_product_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invoice_product_aliases_ingredient_id_idx" ON "invoice_product_aliases"("ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_product_aliases_cafe_id_supplier_key_name_key_key" ON "invoice_product_aliases"("cafe_id", "supplier_key", "name_key");

-- AddForeignKey
ALTER TABLE "invoice_product_aliases" ADD CONSTRAINT "invoice_product_aliases_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_product_aliases" ADD CONSTRAINT "invoice_product_aliases_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
