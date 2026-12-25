-- EDU AI: что пользователь попросил запомнить. Только новая таблица; существующие данные не меняются.

-- CreateTable
CREATE TABLE "ai_memories" (
    "id" TEXT NOT NULL,
    "cafe_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_memories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_memories_cafe_id_user_id_created_at_idx" ON "ai_memories"("cafe_id", "user_id", "created_at");

-- AddForeignKey
ALTER TABLE "ai_memories" ADD CONSTRAINT "ai_memories_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
