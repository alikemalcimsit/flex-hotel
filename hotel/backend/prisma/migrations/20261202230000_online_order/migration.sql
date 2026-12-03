-- Modül 42'nin public sipariş sayfası (2 Aralık 2026): online sipariş, ayarı ve Sanal POS linkinin siparişe bağlanması.
-- Tablolar Prisma'nın ürettiği; altta veritabanı kuralları (CHECK) elle.

-- CreateEnum
CREATE TYPE "OnlineOrderStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'PENDING_CONFIRMATION', 'RELEASED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OnlineOrderPayment" AS ENUM ('DOOR_CASH', 'DOOR_CARD', 'ONLINE');

-- AlterEnum
ALTER TYPE "PaymentLinkOrigin" ADD VALUE 'ONLINE_ORDER';

-- AlterTable
ALTER TABLE "PaymentLink" ADD COLUMN     "onlineOrderId" TEXT,
ALTER COLUMN "reservationId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "OnlineOrderSettings" (
    "hotelId" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "outletId" TEXT,
    "allowDoorCash" BOOLEAN NOT NULL DEFAULT true,
    "allowDoorCard" BOOLEAN NOT NULL DEFAULT true,
    "allowOnlinePay" BOOLEAN NOT NULL DEFAULT false,
    "hours" JSONB NOT NULL DEFAULT '[]',
    "slotMinutes" INTEGER NOT NULL DEFAULT 30,
    "maxOrdersPerSlot" INTEGER NOT NULL DEFAULT 0,
    "zones" JSONB NOT NULL DEFAULT '[]',
    "paymentMinutes" INTEGER NOT NULL DEFAULT 15,
    "confirmMinutes" INTEGER NOT NULL DEFAULT 20,
    "maxActivePerPhone" INTEGER NOT NULL DEFAULT 2,
    "notice" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "OnlineOrderSettings_pkey" PRIMARY KEY ("hotelId")
);

-- CreateTable
CREATE TABLE "OnlineOrder" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" "OnlineOrderStatus" NOT NULL,
    "payment" "OnlineOrderPayment" NOT NULL,
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "addressNote" TEXT,
    "note" TEXT,
    "zoneCode" TEXT,
    "zoneName" TEXT,
    "items" JSONB NOT NULL,
    "itemsTotal" DECIMAL(12,2) NOT NULL,
    "deliveryFee" DECIMAL(12,2) NOT NULL,
    "grandTotal" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "changeFor" DECIMAL(12,2),
    "targetMinutes" INTEGER NOT NULL,
    "requestId" TEXT NOT NULL,
    "challengeKey" TEXT NOT NULL,
    "trackingNonce" TEXT NOT NULL,
    "slotStart" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "deliveryOrderId" TEXT,
    "releasedAt" TIMESTAMP(3),
    "releasedBy" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_deliveryOrderId_key" ON "OnlineOrder"("deliveryOrderId");

-- CreateIndex
CREATE INDEX "OnlineOrder_hotelId_status_expiresAt_idx" ON "OnlineOrder"("hotelId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "OnlineOrder_status_expiresAt_idx" ON "OnlineOrder"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "OnlineOrder_hotelId_phone_createdAt_idx" ON "OnlineOrder"("hotelId", "phone", "createdAt");

-- CreateIndex
CREATE INDEX "OnlineOrder_hotelId_slotStart_idx" ON "OnlineOrder"("hotelId", "slotStart");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_hotelId_number_key" ON "OnlineOrder"("hotelId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_hotelId_requestId_key" ON "OnlineOrder"("hotelId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_hotelId_challengeKey_key" ON "OnlineOrder"("hotelId", "challengeKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentLink_onlineOrderId_key" ON "PaymentLink"("onlineOrderId");

-- AddForeignKey
ALTER TABLE "OnlineOrderSettings" ADD CONSTRAINT "OnlineOrderSettings_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "PosOutlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_deliveryOrderId_fkey" FOREIGN KEY ("deliveryOrderId") REFERENCES "DeliveryOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLink" ADD CONSTRAINT "PaymentLink_onlineOrderId_fkey" FOREIGN KEY ("onlineOrderId") REFERENCES "OnlineOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Veritabanı kuralları (elle) ──

-- Ödeme linki ya konaklamanındır ya online siparişin (tam biri).
ALTER TABLE "PaymentLink" ADD CONSTRAINT "PaymentLink_owner" CHECK (("reservationId" IS NULL) <> ("onlineOrderId" IS NULL));

-- Restoran ödemesi: online siparişin ön ödemesi Sanal POS'tan gelir (para bankada; vardiya kasasına sayılmaz).
ALTER TABLE "PosPayment" DROP CONSTRAINT "PosPayment_method_valid";
ALTER TABLE "PosPayment" ADD CONSTRAINT "PosPayment_method_valid" CHECK ("method" IN ('CASH', 'CARD', 'VIRTUAL_POS'));

-- Ayar aralıkları.
ALTER TABLE "OnlineOrderSettings" ADD CONSTRAINT "OnlineOrderSettings_ranges" CHECK (
  "slotMinutes" IN (15, 30, 60)
  AND "maxOrdersPerSlot" BETWEEN 0 AND 500
  AND "paymentMinutes" BETWEEN 5 AND 60
  AND "confirmMinutes" BETWEEN 5 AND 120
  AND "maxActivePerPhone" BETWEEN 1 AND 10
  AND ("notice" IS NULL OR length("notice") <= 300)
);

-- Online sipariş: alanlar (paket siparişle aynı sınırlar), tutarlar, ödeme türü ve durum izi.
ALTER TABLE "OnlineOrder"
  ADD CONSTRAINT "OnlineOrder_fields_valid" CHECK (
    length(btrim("customerName")) >= 2 AND length("customerName") <= 120
    AND "phone" ~ '^\+?[0-9]{7,15}$'
    AND length(btrim("address")) >= 5 AND length("address") <= 300
    AND ("addressNote" IS NULL OR length("addressNote") <= 200)
    AND ("note" IS NULL OR length("note") <= 300)
    AND "currency" ~ '^[A-Z]{3}$'
    AND "targetMinutes" BETWEEN 10 AND 240
  ),
  ADD CONSTRAINT "OnlineOrder_amounts" CHECK (
    "itemsTotal" > 0 AND "deliveryFee" >= 0 AND "grandTotal" = "itemsTotal" + "deliveryFee"
    AND ("changeFor" IS NULL OR ("changeFor" > 0 AND "payment" = 'DOOR_CASH'))
  ),
  ADD CONSTRAINT "OnlineOrder_payment_status" CHECK (
    ("status" IN ('PENDING_PAYMENT', 'PAID') AND "payment" = 'ONLINE')
    OR ("status" = 'PENDING_CONFIRMATION' AND "payment" <> 'ONLINE')
    OR "status" IN ('RELEASED', 'CANCELLED')
  ),
  ADD CONSTRAINT "OnlineOrder_status_trail" CHECK (
    "status" IN ('PENDING_PAYMENT', 'PENDING_CONFIRMATION')
    OR ("status" = 'PAID' AND "paidAt" IS NOT NULL)
    OR ("status" = 'RELEASED' AND "releasedAt" IS NOT NULL AND "releasedBy" IS NOT NULL AND "deliveryOrderId" IS NOT NULL AND ("payment" <> 'ONLINE' OR "paidAt" IS NOT NULL))
    OR ("status" = 'CANCELLED' AND "cancelledAt" IS NOT NULL AND "cancelledBy" IS NOT NULL AND "cancelReason" IS NOT NULL)
  );
