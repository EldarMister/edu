-- «Включать в цену»: цена упаковки за штуку; NULL — упаковка не входит в чек.
ALTER TABLE "ingredients" ADD COLUMN "charge_price" DECIMAL(10,2);

-- Платная упаковка в чеке: сумма (входит в final_amount) и строки [{ ingredientId, name, quantity, price, amount }].
ALTER TABLE "orders" ADD COLUMN "packaging_fee" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "packaging_charges" JSONB;
