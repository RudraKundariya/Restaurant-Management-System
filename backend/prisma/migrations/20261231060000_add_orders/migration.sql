-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('PLACED', 'CONFIRMED', 'IN_PROGRESS', 'READY', 'SERVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "item_status" AS ENUM ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED');

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "table_id" UUID NOT NULL,
    "order_no" INTEGER NOT NULL,
    "idempotency_key" VARCHAR(80) NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'PLACED',
    "subtotal" DECIMAL(12,2) NOT NULL,
    "tax_total" DECIMAL(12,2) NOT NULL,
    "discount_total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL,
    "notes" VARCHAR(500),
    "placed_by_type" "actor_type" NOT NULL DEFAULT 'CUSTOMER',
    "placed_by_user_id" UUID,
    "placed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "menu_item_id" UUID NOT NULL,
    "variant_id" UUID,
    "name_snapshot" VARCHAR(150) NOT NULL,
    "variant_name_snapshot" VARCHAR(60),
    "unit_price" DECIMAL(12,2) NOT NULL,
    "tax_rate_snapshot" DECIMAL(5,2) NOT NULL DEFAULT 5,
    "quantity" SMALLINT NOT NULL,
    "modifiers_snapshot" JSONB NOT NULL DEFAULT '[]',
    "line_total" DECIMAL(12,2) NOT NULL,
    "status" "item_status" NOT NULL DEFAULT 'PENDING',
    "instructions" VARCHAR(250),
    "accepted_at" TIMESTAMPTZ,
    "preparing_at" TIMESTAMPTZ,
    "ready_at" TIMESTAMPTZ,
    "served_at" TIMESTAMPTZ,
    "cancel_reason" VARCHAR(250),
    "cogs_snapshot" DECIMAL(12,4),

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "orders_restaurant_id_idempotency_key_key" ON "orders"("restaurant_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "orders_restaurant_id_session_id_placed_at_idx" ON "orders"("restaurant_id", "session_id", "placed_at");

-- CreateIndex
CREATE INDEX "orders_restaurant_id_status_placed_at_idx" ON "orders"("restaurant_id", "status", "placed_at");

-- CreateIndex
CREATE INDEX "order_items_restaurant_id_order_id_idx" ON "order_items"("restaurant_id", "order_id");

-- CreateIndex
CREATE INDEX "order_items_restaurant_id_status_idx" ON "order_items"("restaurant_id", "status");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "table_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "tables"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

