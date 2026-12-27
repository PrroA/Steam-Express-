-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('pending', 'payment_failed', 'paid', 'cancelled', 'refunded');

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "subtotal_cents" INTEGER NOT NULL,
    "shipping_cents" INTEGER NOT NULL,
    "total_cents" INTEGER NOT NULL,
    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "order_id" UUID NOT NULL,
    "game_id" INTEGER NOT NULL,
    "variant_id" TEXT NOT NULL,
    "game_name" TEXT NOT NULL,
    "variant_name" TEXT NOT NULL,
    "unit_price_cents" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    CONSTRAINT "order_items_pkey" PRIMARY KEY ("order_id", "game_id", "variant_id")
);

-- CreateIndex
CREATE INDEX "orders_user_id_created_at_idx" ON "orders"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "order_items_game_id_variant_id_idx" ON "order_items"("game_id", "variant_id");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_game_id_variant_id_fkey" FOREIGN KEY ("game_id", "variant_id") REFERENCES "game_variants"("game_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "orders" ADD CHECK (
  subtotal_cents >= 0 AND shipping_cents >= 0 AND total_cents = subtotal_cents + shipping_cents
);
ALTER TABLE "order_items" ADD CHECK (quantity > 0 AND unit_price_cents >= 0);
