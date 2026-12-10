-- Кабинет «QR-меню»: оформление гостевой страницы, слайдер, статистика открытий, отзывы,
-- видимость и порядок категорий и блюд для гостя. Только добавления — существующие данные не меняются.

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "qr_sort_order" INTEGER,
ADD COLUMN     "qr_visible" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "dishes" ADD COLUMN     "qr_sort_order" INTEGER,
ADD COLUMN     "qr_visible" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "qr_menu_settings" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "display_name" TEXT,
    "logo_data" TEXT,
    "accent_color" TEXT NOT NULL DEFAULT '#2664d8',
    "language" TEXT NOT NULL DEFAULT 'ru',
    "reviews_enabled" BOOLEAN NOT NULL DEFAULT true,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "city" TEXT,
    "postal_code" TEXT,
    "country" TEXT,
    "wifi_name" TEXT,
    "wifi_password" TEXT,
    "instagram" TEXT,
    "facebook" TEXT,
    "tiktok" TEXT,
    "telegram" TEXT,
    "twitter" TEXT,
    "youtube" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qr_menu_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_menu_slides" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "image_data" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_menu_slides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_menu_visits" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "table_id" TEXT,
    "visitor_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_menu_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_reviews" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "table_id" TEXT,
    "table_number" INTEGER,
    "guest_key" TEXT NOT NULL,
    "author_name" TEXT,
    "rating" SMALLINT NOT NULL,
    "text" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "qr_menu_settings_cafe_id_key" ON "qr_menu_settings"("cafe_id");

-- CreateIndex
CREATE INDEX "qr_menu_slides_cafe_id_sort_order_idx" ON "qr_menu_slides"("cafe_id", "sort_order");

-- CreateIndex
CREATE INDEX "qr_menu_visits_cafe_id_created_at_idx" ON "qr_menu_visits"("cafe_id", "created_at");

-- CreateIndex
CREATE INDEX "qr_reviews_cafe_id_created_at_idx" ON "qr_reviews"("cafe_id", "created_at");

-- AddForeignKey
ALTER TABLE "qr_menu_settings" ADD CONSTRAINT "qr_menu_settings_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_menu_slides" ADD CONSTRAINT "qr_menu_slides_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_menu_visits" ADD CONSTRAINT "qr_menu_visits_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_reviews" ADD CONSTRAINT "qr_reviews_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
