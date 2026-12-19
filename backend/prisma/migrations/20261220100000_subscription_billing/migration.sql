-- Оплата подписки: вид владения и тариф кафе, каталог доп. продуктов, продукты кафе, счета и реквизиты.
-- Только новые таблицы и колонки с умолчаниями: существующие кафе становятся «подпиской» с ценой 0.

-- CreateEnum
CREATE TYPE "CafeOwnership" AS ENUM ('subscription', 'lifetime');

-- CreateEnum
CREATE TYPE "CafeProductStatus" AS ENUM ('trial', 'active', 'disabled');

-- CreateEnum
CREATE TYPE "BillingInvoiceStatus" AS ENUM ('pending', 'paid', 'cancelled');

-- AlterTable
ALTER TABLE "cafes" ADD COLUMN     "billing_email" TEXT,
ADD COLUMN     "billing_payer_address" TEXT,
ADD COLUMN     "billing_payer_inn" TEXT,
ADD COLUMN     "billing_payer_name" TEXT,
ADD COLUMN     "billing_phone" TEXT,
ADD COLUMN     "ownership" "CafeOwnership" NOT NULL DEFAULT 'subscription',
ADD COLUMN     "plan_name" TEXT NOT NULL DEFAULT 'Стандарт',
ADD COLUMN     "plan_price" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "trial_ends_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "billing_products" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "app_key" TEXT,
    "price_monthly" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "trial_days" INTEGER NOT NULL DEFAULT 0,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cafe_billing_products" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "status" "CafeProductStatus" NOT NULL DEFAULT 'active',
    "price_monthly" DECIMAL(12,2),
    "trial_ends_at" TIMESTAMP(3),
    "paid_until" TIMESTAMP(3),
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disabled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cafe_billing_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_invoices" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "status" "BillingInvoiceStatus" NOT NULL DEFAULT 'pending',
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_date" TIMESTAMP(3) NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "comment" TEXT,
    "paid_at" TIMESTAMP(3),
    "payment_note" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_invoice_lines" (
    "id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "product_id" TEXT,
    "title" TEXT NOT NULL,
    "months" INTEGER NOT NULL DEFAULT 1,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "billing_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_billing_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "recipient_name" TEXT,
    "recipient_inn" TEXT,
    "bank_name" TEXT,
    "bank_bik" TEXT,
    "bank_account" TEXT,
    "qr_image" TEXT,
    "manager_name" TEXT,
    "manager_phone" TEXT,
    "payment_note" TEXT,
    "due_days" INTEGER NOT NULL DEFAULT 5,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_billing_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_products_code_key" ON "billing_products"("code");

-- CreateIndex
CREATE UNIQUE INDEX "cafe_billing_products_cafe_id_product_id_key" ON "cafe_billing_products"("cafe_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoices_number_key" ON "billing_invoices"("number");

-- CreateIndex
CREATE INDEX "billing_invoices_cafe_id_issued_at_idx" ON "billing_invoices"("cafe_id", "issued_at");

-- CreateIndex
CREATE INDEX "billing_invoice_lines_invoice_id_idx" ON "billing_invoice_lines"("invoice_id");

-- AddForeignKey
ALTER TABLE "cafe_billing_products" ADD CONSTRAINT "cafe_billing_products_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cafe_billing_products" ADD CONSTRAINT "cafe_billing_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "billing_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoice_lines" ADD CONSTRAINT "billing_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoice_lines" ADD CONSTRAINT "billing_invoice_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "billing_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Номера счетов шестизначные, как у Poster.
ALTER SEQUENCE "billing_invoices_number_seq" RESTART WITH 100001;

-- Каталог доп. продуктов. Сейчас все бесплатные; EDU AI и программа лояльности — «скоро» (is_available = false),
-- цену и пробный период им задаёт супер-админ в /platform, когда они появятся.
INSERT INTO "billing_products" ("id", "code", "name", "description", "app_key", "price_monthly", "trial_days", "is_available", "sort_order", "updated_at") VALUES
  ('billing-product-qr-menu', 'qr_menu', 'QR-меню', 'Меню и заказ гостя по QR-коду на столе', 'qr', 0, 0, true, 10, CURRENT_TIMESTAMP),
  ('billing-product-online-menu', 'online_menu', 'Онлайн-меню', 'Меню по ссылке для соцсетей и сайта', 'online', 0, 0, true, 20, CURRENT_TIMESTAMP),
  ('billing-product-atlas', 'atlas', 'Интеграция с Atlas', 'Заказы доставки Atlas на кухню, меню и остатки из EDU POS', 'atlas', 0, 0, true, 30, CURRENT_TIMESTAMP),
  ('billing-product-queue-display', 'queue_display', 'Табло заказов', 'Экран «Готовятся / Готовы» для гостей', 'queue', 0, 0, true, 40, CURRENT_TIMESTAMP),
  ('billing-product-edu-ai', 'edu_ai', 'EDU AI', 'Помощник по продажам, меню и складу', NULL, 0, 0, false, 50, CURRENT_TIMESTAMP),
  ('billing-product-loyalty', 'loyalty', 'Программа лояльности', 'Бонусы и скидки постоянным гостям', NULL, 0, 0, false, 60, CURRENT_TIMESTAMP);
