CREATE TABLE "database_backup_state" (
    "id" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "failed_at" TIMESTAMP(3),

    CONSTRAINT "database_backup_state_pkey" PRIMARY KEY ("id")
);

INSERT INTO "database_backup_state" ("id") VALUES (1);
