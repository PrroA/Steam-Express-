CREATE TABLE "chat_history" (
  "id" TEXT PRIMARY KEY,
  "user_id" INTEGER NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "title" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  "payload" TEXT NOT NULL
);
CREATE INDEX "chat_history_user_id_updated_at_idx" ON "chat_history"("user_id", "updated_at");
