-- EDU AI: два платных плана, «Базовый» и «Про». Только новые колонки, существующие данные не меняются.
-- План, за который выставлена позиция счёта (у продуктов с планами; у остальных пусто).
ALTER TABLE "billing_invoice_lines" ADD COLUMN "variant" TEXT;
-- Лимит действий плана «Про» и его цена, когда цена ставится вручную (при автоцене считается из тарифа).
ALTER TABLE "platform_ai_settings" ADD COLUMN "pro_actions_per_month" INTEGER NOT NULL DEFAULT 300;
ALTER TABLE "platform_ai_settings" ADD COLUMN "pro_price_monthly" DECIMAL(12,2);
