-- EDU AI: лимит кафе — это сумма расходов на модели за месяц, а не число ответов; кафе видит его в процентах.
-- Только новые колонки. Прежние (actions_per_month, trial_actions, action_cost_usd, pro_actions_per_month) остаются для отката.
ALTER TABLE "platform_ai_settings" ADD COLUMN "budget_usd" DECIMAL(12,4) NOT NULL DEFAULT 3;
ALTER TABLE "platform_ai_settings" ADD COLUMN "pro_budget_usd" DECIMAL(12,4) NOT NULL DEFAULT 9;
ALTER TABLE "platform_ai_settings" ADD COLUMN "trial_budget_usd" DECIMAL(12,4) NOT NULL DEFAULT 0.6;
-- Сколько доллар для OpenAI стоит сверх официального курса: конвертация банка, комиссия, налог.
ALTER TABLE "platform_ai_settings" ADD COLUMN "fee_percent" DECIMAL(5,2) NOT NULL DEFAULT 0;
-- Сохранённый тариф переносится без изменений: лимит = число действий × расчётный расход на действие.
UPDATE "platform_ai_settings" SET
  "budget_usd" = GREATEST("actions_per_month" * "action_cost_usd", 0.01),
  "pro_budget_usd" = GREATEST("pro_actions_per_month" * "action_cost_usd", 0.01),
  "trial_budget_usd" = "trial_actions" * "action_cost_usd";
-- Токены, записанные в кеш, стоят дороже обычных: без них стоимость вызова нельзя проверить по таблице расходов.
ALTER TABLE "ai_usage" ADD COLUMN "cache_write_tokens" INTEGER NOT NULL DEFAULT 0;
