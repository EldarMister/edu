-- EDU AI: диалоги, вложения, предложения изменений, метрики вызовов моделей и тариф приложения.
-- Только новые таблицы и одна колонка с умолчанием; существующие данные не меняются.

-- AlterTable
ALTER TABLE "billing_invoices" ADD COLUMN     "scope" TEXT NOT NULL DEFAULT 'regular';

-- CreateTable
CREATE TABLE "ai_cafe_settings" (
    "cafe_id" TEXT NOT NULL,
    "connected" BOOLEAN NOT NULL DEFAULT false,
    "connected_at" TIMESTAMP(3),
    "disconnected_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_cafe_settings_pkey" PRIMARY KEY ("cafe_id")
);

-- CreateTable
CREATE TABLE "ai_conversations" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Новый диалог',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_messages" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'done',
    "status_text" TEXT,
    "blocks" JSONB,
    "error" TEXT,
    "client_key" TEXT,
    "billable" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_attachments" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "conversation_id" TEXT,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_proposals" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "message_id" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "title" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "preview" JSONB,
    "basis" JSONB,
    "result" JSONB,
    "error" TEXT,
    "applied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "user_id" TEXT,
    "conversation_id" TEXT,
    "message_id" TEXT,
    "purpose" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "reason" TEXT,
    "pages" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "cached_input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_ai_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "model_prices" JSONB NOT NULL,
    "usd_rate" DECIMAL(10,4) NOT NULL DEFAULT 87.5,
    "margin_percent" INTEGER NOT NULL DEFAULT 60,
    "actions_per_month" INTEGER NOT NULL DEFAULT 100,
    "trial_actions" INTEGER NOT NULL DEFAULT 20,
    "action_cost_usd" DECIMAL(10,6) NOT NULL DEFAULT 0.03,
    "auto_price" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_ai_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_conversations_cafe_id_user_id_updated_at_idx" ON "ai_conversations"("cafe_id", "user_id", "updated_at");

-- CreateIndex
CREATE INDEX "ai_messages_conversation_id_created_at_idx" ON "ai_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_messages_cafe_id_billable_created_at_idx" ON "ai_messages"("cafe_id", "billable", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_messages_conversation_id_client_key_key" ON "ai_messages"("conversation_id", "client_key");

-- CreateIndex
CREATE INDEX "ai_attachments_cafe_id_user_id_created_at_idx" ON "ai_attachments"("cafe_id", "user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_attachments_cafe_id_sha256_idx" ON "ai_attachments"("cafe_id", "sha256");

-- CreateIndex
CREATE INDEX "ai_proposals_cafe_id_user_id_created_at_idx" ON "ai_proposals"("cafe_id", "user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_proposals_conversation_id_created_at_idx" ON "ai_proposals"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_cafe_id_created_at_idx" ON "ai_usage"("cafe_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_message_id_idx" ON "ai_usage"("message_id");

-- AddForeignKey
ALTER TABLE "ai_cafe_settings" ADD CONSTRAINT "ai_cafe_settings_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_attachments" ADD CONSTRAINT "ai_attachments_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_attachments" ADD CONSTRAINT "ai_attachments_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Тариф EDU AI. Цены моделей — $ за 1 млн токенов (стандартный тариф OpenAI на декабрь 2026),
-- их, курс и нашу долю меняет супер-админ в /platform → «EDU AI».
INSERT INTO "platform_ai_settings" ("id", "model_prices", "usd_rate", "margin_percent", "actions_per_month", "trial_actions", "action_cost_usd", "auto_price", "updated_at") VALUES
  ('default', '{"gpt-6-luna":{"input":0.1,"cachedInput":0.01,"output":0.5},"gpt-6.1-terra":{"input":1,"cachedInput":0.05,"output":5}}', 87.5, 60, 100, 20, 0.03, true, CURRENT_TIMESTAMP);

-- EDU AI становится подключаемым платным приложением раздела «Приложения».
-- Цена = действия × расчётный расход на действие × курс ÷ (1 − наша доля), вверх до 10 сом:
-- 100 × 0.03 $ × 87.5 ÷ 0.4 = 656.25 → 660 сом в месяц.
UPDATE "billing_products"
SET "app_key" = 'ai', "is_available" = true, "price_monthly" = 660, "trial_days" = 14,
    "description" = 'Помощник: блюда и техкарты, накладные с фото и PDF, отчёты по запросу', "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'edu_ai';
