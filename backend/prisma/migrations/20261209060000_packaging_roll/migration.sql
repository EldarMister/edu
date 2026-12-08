-- Упаковка приходит рулоном: { quantity, unit: 'pcs' | 'm', cutCm? }. Метры учитываются отрезами (1 шт = отрез cutCm см).
ALTER TABLE "ingredients" ADD COLUMN "packaging_roll" JSONB;
