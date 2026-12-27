-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('OWNER', 'MANAGER', 'WAITER', 'KITCHEN', 'CLEANER');

-- CreateEnum
CREATE TYPE "table_status" AS ENUM ('AVAILABLE', 'RESERVED', 'OCCUPIED', 'PAYMENT_PENDING', 'NEEDS_CLEANING', 'CLEANING_IN_PROGRESS', 'OUT_OF_SERVICE');

-- CreateEnum
CREATE TYPE "actor_type" AS ENUM ('CUSTOMER', 'STAFF', 'SYSTEM', 'AI');

-- CreateTable
CREATE TABLE "restaurants" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "address" TEXT,
    "phone" VARCHAR(20),
    "gstin" VARCHAR(15),
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "timezone" VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "google_review_url" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(160),
    "phone" VARCHAR(20),
    "password_hash" TEXT,
    "pin_hash" TEXT,
    "role" "user_role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_shifts" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "floor_id" UUID,
    "assigned_table_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "staff_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "floors" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "floors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tables" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "floor_id" UUID NOT NULL,
    "label" VARCHAR(20) NOT NULL,
    "capacity" SMALLINT NOT NULL,
    "shape" VARCHAR(12) NOT NULL DEFAULT 'square',
    "pos_x" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "pos_y" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "width" DECIMAL(8,2) NOT NULL DEFAULT 100,
    "height" DECIMAL(8,2) NOT NULL DEFAULT 100,
    "status" "table_status" NOT NULL DEFAULT 'AVAILABLE',
    "status_changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "current_session_id" UUID,
    "qr_token" VARCHAR(64) NOT NULL,
    "assigned_waiter_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "table_status_log" (
    "id" BIGSERIAL NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "table_id" UUID NOT NULL,
    "from_status" "table_status" NOT NULL,
    "to_status" "table_status" NOT NULL,
    "reason" VARCHAR(80) NOT NULL,
    "actor_type" "actor_type" NOT NULL,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "table_status_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "restaurants_slug_key" ON "restaurants"("slug");

-- CreateIndex
CREATE INDEX "users_restaurant_id_role_is_active_idx" ON "users"("restaurant_id", "role", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "users_restaurant_id_email_key" ON "users"("restaurant_id", "email");

-- CreateIndex
CREATE INDEX "staff_shifts_restaurant_id_user_id_starts_at_idx" ON "staff_shifts"("restaurant_id", "user_id", "starts_at");

-- CreateIndex
CREATE INDEX "floors_restaurant_id_sort_order_idx" ON "floors"("restaurant_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "floors_restaurant_id_name_key" ON "floors"("restaurant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "tables_qr_token_key" ON "tables"("qr_token");

-- CreateIndex
CREATE INDEX "tables_restaurant_id_floor_id_status_idx" ON "tables"("restaurant_id", "floor_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "tables_restaurant_id_label_key" ON "tables"("restaurant_id", "label");

-- CreateIndex
CREATE INDEX "table_status_log_restaurant_id_table_id_created_at_idx" ON "table_status_log"("restaurant_id", "table_id", "created_at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_floor_id_fkey" FOREIGN KEY ("floor_id") REFERENCES "floors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "floors" ADD CONSTRAINT "floors_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tables" ADD CONSTRAINT "tables_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tables" ADD CONSTRAINT "tables_floor_id_fkey" FOREIGN KEY ("floor_id") REFERENCES "floors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tables" ADD CONSTRAINT "tables_assigned_waiter_id_fkey" FOREIGN KEY ("assigned_waiter_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_status_log" ADD CONSTRAINT "table_status_log_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_status_log" ADD CONSTRAINT "table_status_log_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;
