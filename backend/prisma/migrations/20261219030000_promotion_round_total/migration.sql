-- «Округлять до целых сом»: the check with the promotion is paid in whole soms.
ALTER TABLE "promotions" ADD COLUMN "round_total" BOOLEAN NOT NULL DEFAULT false;
