CREATE TABLE "assistant_memory" (
  "user_id" INTEGER PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "preference" TEXT NOT NULL,
  "budget" INTEGER
);
