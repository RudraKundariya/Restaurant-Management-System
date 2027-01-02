-- CreateEnum
CREATE TYPE "alert_type" AS ENUM (
  'CALL_WAITER',
  'REQUEST_BILL',
  'ORDER_DELAYED',
  'PAYMENT_FAILED',
  'LONG_WAIT',
  'UNATTENDED',
  'LONG_STAY',
  'HELP',
  'AI_SUGGESTION'
);

-- CreateEnum
CREATE TYPE "alert_status" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateTable
CREATE TABLE "table_alerts" (
  "id" UUID NOT NULL,
  "restaurant_id" UUID NOT NULL,
  "table_id" UUID NOT NULL,
  "session_id" UUID,
  "order_item_id" UUID,
  "type" "alert_type" NOT NULL,
  "severity" SMALLINT NOT NULL DEFAULT 2,
  "message" VARCHAR(300) NOT NULL,
  "raised_by" "actor_type" NOT NULL,
  "status" "alert_status" NOT NULL DEFAULT 'OPEN',
  "assigned_to" UUID,
  "acknowledged_by" UUID,
  "resolved_by" UUID,
  "raised_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "acknowledged_at" TIMESTAMPTZ,
  "resolved_at" TIMESTAMPTZ,
  "escalated" BOOLEAN NOT NULL DEFAULT false,
  "escalated_at" TIMESTAMPTZ,

  CONSTRAINT "table_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "table_alerts_restaurant_id_status_raised_at_idx" ON "table_alerts"("restaurant_id", "status", "raised_at");

-- CreateIndex
CREATE INDEX "table_alerts_restaurant_id_table_id_status_idx" ON "table_alerts"("restaurant_id", "table_id", "status");

-- CreateIndex
CREATE INDEX "table_alerts_restaurant_id_type_order_item_id_idx" ON "table_alerts"("restaurant_id", "type", "order_item_id");

-- AddForeignKey
ALTER TABLE "table_alerts" ADD CONSTRAINT "table_alerts_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_alerts" ADD CONSTRAINT "table_alerts_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_alerts" ADD CONSTRAINT "table_alerts_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "table_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_alerts" ADD CONSTRAINT "table_alerts_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_alerts" ADD CONSTRAINT "table_alerts_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_alerts" ADD CONSTRAINT "table_alerts_acknowledged_by_fkey" FOREIGN KEY ("acknowledged_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_alerts" ADD CONSTRAINT "table_alerts_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

