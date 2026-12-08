-- Версии мобильного приложения в сторах (уведомление об обновлении).
CREATE TYPE "AppPlatform" AS ENUM ('ios', 'android');

CREATE TABLE "app_releases" (
    "platform" "AppPlatform" NOT NULL,
    "latest_version" TEXT,
    "min_version" TEXT,
    "store_url" TEXT,
    "notes" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_releases_pkey" PRIMARY KEY ("platform")
);
