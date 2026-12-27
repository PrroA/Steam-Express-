BEGIN;
ALTER TABLE "users"
  ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reset_digest" TEXT,
  ADD COLUMN "reset_expires" TIMESTAMPTZ(3),
  ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "wishlist" INTEGER[] NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX "users_reset_digest_key" ON "users" ("reset_digest");
CREATE UNIQUE INDEX "users_username_lower" ON "users" (lower(btrim("username")));
CREATE UNIQUE INDEX "users_email_lower" ON "users" (lower(btrim("email"))) WHERE btrim("email") <> '';
COMMIT;
