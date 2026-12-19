-- A device picks its till in «Функции»: tills have no login and password of their own.
DROP INDEX IF EXISTS "cash_registers_login_key";
ALTER TABLE "cash_registers" DROP COLUMN IF EXISTS "login";
ALTER TABLE "cash_registers" DROP COLUMN IF EXISTS "password";
