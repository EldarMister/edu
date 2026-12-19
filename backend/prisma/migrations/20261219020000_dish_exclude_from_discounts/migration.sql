-- «Не участвует в скидках»: акции при оплате не снижают цену блюда.
ALTER TABLE "dishes" ADD COLUMN "exclude_from_discounts" BOOLEAN NOT NULL DEFAULT false;
