ALTER TABLE "orders" ADD COLUMN "checkout_key" VARCHAR(128);
CREATE UNIQUE INDEX "orders_user_id_checkout_key_key" ON "orders" ("user_id", "checkout_key");
