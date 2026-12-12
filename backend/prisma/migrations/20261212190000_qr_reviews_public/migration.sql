-- Отзывы гостей показываются в гостевом меню (QR и онлайн). Отзывы, оставленные раньше, писались
-- с обещанием «увидит только заведение» — они остаются скрытыми от гостей (is_public = false),
-- новые публикуются. В оценку заведения идут все. Данные не удаляются.
ALTER TABLE "qr_reviews" ADD COLUMN "is_public" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "qr_reviews" ALTER COLUMN "is_public" SET DEFAULT true;
