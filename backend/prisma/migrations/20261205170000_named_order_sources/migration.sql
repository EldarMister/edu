-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "order_source_id" TEXT,
ADD COLUMN     "order_source_name_snapshot" TEXT;

-- CreateTable
CREATE TABLE "order_sources" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "visible_on_pos" BOOLEAN NOT NULL DEFAULT true,
    "archived_at" TIMESTAMP(3),

    CONSTRAINT "order_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dish_source_rules" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "dish_id" TEXT NOT NULL,
    "price" DECIMAL(10,2),
    "visible" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "dish_source_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dish_variant_source_prices" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "variant_id" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "dish_variant_source_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_source_rules" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "visible" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "category_source_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_sources_cafe_id_archived_at_idx" ON "order_sources"("cafe_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "order_sources_cafe_id_id_key" ON "order_sources"("cafe_id", "id");

-- CreateIndex
CREATE INDEX "dish_source_rules_cafe_id_source_id_idx" ON "dish_source_rules"("cafe_id", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "dish_source_rules_dish_id_source_id_key" ON "dish_source_rules"("dish_id", "source_id");

-- CreateIndex
CREATE INDEX "dish_variant_source_prices_cafe_id_source_id_idx" ON "dish_variant_source_prices"("cafe_id", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "dish_variant_source_prices_variant_id_source_id_key" ON "dish_variant_source_prices"("variant_id", "source_id");

-- CreateIndex
CREATE INDEX "category_source_rules_cafe_id_source_id_idx" ON "category_source_rules"("cafe_id", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "category_source_rules_category_id_source_id_key" ON "category_source_rules"("category_id", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "dishes_cafe_id_id_key" ON "dishes"("cafe_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dish_variants_cafe_id_id_key" ON "dish_variants"("cafe_id", "id");

-- AddForeignKey
ALTER TABLE "order_sources" ADD CONSTRAINT "order_sources_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_source_rules" ADD CONSTRAINT "dish_source_rules_cafe_id_dish_id_fkey" FOREIGN KEY ("cafe_id", "dish_id") REFERENCES "dishes"("cafe_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_source_rules" ADD CONSTRAINT "dish_source_rules_cafe_id_source_id_fkey" FOREIGN KEY ("cafe_id", "source_id") REFERENCES "order_sources"("cafe_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_variant_source_prices" ADD CONSTRAINT "dish_variant_source_prices_cafe_id_variant_id_fkey" FOREIGN KEY ("cafe_id", "variant_id") REFERENCES "dish_variants"("cafe_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_variant_source_prices" ADD CONSTRAINT "dish_variant_source_prices_cafe_id_source_id_fkey" FOREIGN KEY ("cafe_id", "source_id") REFERENCES "order_sources"("cafe_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_source_rules" ADD CONSTRAINT "category_source_rules_cafe_id_category_id_fkey" FOREIGN KEY ("cafe_id", "category_id") REFERENCES "categories"("cafe_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_source_rules" ADD CONSTRAINT "category_source_rules_cafe_id_source_id_fkey" FOREIGN KEY ("cafe_id", "source_id") REFERENCES "order_sources"("cafe_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_cafe_id_order_source_id_fkey" FOREIGN KEY ("cafe_id", "order_source_id") REFERENCES "order_sources"("cafe_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
