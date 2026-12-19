-- «Кто принимает оплату»: the waiters themselves (default, as before) or only the till.
ALTER TABLE "settings" ADD COLUMN "payment_taker" TEXT NOT NULL DEFAULT 'waiter';
