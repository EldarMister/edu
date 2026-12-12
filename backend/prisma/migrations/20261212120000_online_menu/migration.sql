-- Приложение «Онлайн-меню»: то же гостевое меню, но по ссылке для соцсетей и только для просмотра.
-- Настройки, слайды и просмотры делятся по каналу (qr | online); у существующих строк канал — qr.
-- У категорий и блюд — своя видимость и свой порядок в онлайн-меню. Данные не меняются и не удаляются.

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "online_sort_order" INTEGER,
ADD COLUMN     "online_visible" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "dishes" ADD COLUMN     "online_sort_order" INTEGER,
ADD COLUMN     "online_visible" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "qr_menu_settings" ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'qr',
ADD COLUMN     "enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "slug" TEXT;

-- AlterTable
ALTER TABLE "qr_menu_slides" ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'qr';

-- AlterTable
ALTER TABLE "qr_menu_visits" ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'qr';

-- Одна строка настроек на кафе и канал (раньше — одна на кафе).
-- DropIndex
DROP INDEX "qr_menu_settings_cafe_id_key";

-- CreateIndex
CREATE UNIQUE INDEX "qr_menu_settings_slug_key" ON "qr_menu_settings"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "qr_menu_settings_cafe_id_channel_key" ON "qr_menu_settings"("cafe_id", "channel");
