-- Modül 67: marina (ikinci dikey paket). Bağlama yeri = çekirdeğin odası; sözleşme = rezervasyon; sayaç ve kara hizmeti folyoya.

-- CreateEnum
CREATE TYPE "MarinaBoatType" AS ENUM ('SAILBOAT', 'MOTORBOAT', 'GULET', 'CATAMARAN', 'RIB', 'OTHER');

-- CreateEnum
CREATE TYPE "MarinaContractKind" AS ENUM ('DAILY', 'MONTHLY', 'SEASONAL');

-- CreateEnum
CREATE TYPE "MarinaMeterKind" AS ENUM ('ELECTRICITY', 'WATER');

-- CreateEnum
CREATE TYPE "MarinaServiceUnit" AS ENUM ('FIXED', 'PER_METER');

-- CreateEnum
CREATE TYPE "MarinaOrderStatus" AS ENUM ('PLANNED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MarinaLengthRounding" AS ENUM ('WHOLE_METER', 'HALF_METER');

-- CreateTable
CREATE TABLE "MarinaPier" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MarinaPier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarinaBerth" (
    "roomId" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "pierId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "maxLength" DECIMAL(5,2) NOT NULL,
    "maxBeam" DECIMAL(5,2) NOT NULL,
    "maxDraft" DECIMAL(4,2),
    "powerAmps" INTEGER,
    "hasWater" BOOLEAN NOT NULL DEFAULT true,
    "electricMeterNo" TEXT,
    "waterMeterNo" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MarinaBerth_pkey" PRIMARY KEY ("roomId")
);

-- CreateTable
CREATE TABLE "MarinaBoat" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "ownerGuestId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "MarinaBoatType" NOT NULL,
    "length" DECIMAL(5,2) NOT NULL,
    "beam" DECIMAL(5,2) NOT NULL,
    "draft" DECIMAL(4,2),
    "flag" TEXT NOT NULL,
    "registrationNo" TEXT,
    "homePort" TEXT,
    "captainName" TEXT,
    "captainPhone" TEXT,
    "insuranceCompany" TEXT,
    "insurancePolicyNo" TEXT,
    "insuranceExpiresOn" DATE,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MarinaBoat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarinaTariff" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "MarinaContractKind" NOT NULL,
    "roomTypeId" TEXT,
    "ratePerMeter" DECIMAL(10,2) NOT NULL,
    "minLength" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "seasonStart" DATE,
    "seasonEnd" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarinaTariff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarinaContract" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "boatId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "tariffId" TEXT NOT NULL,
    "kind" "MarinaContractKind" NOT NULL,
    "ratePerMeter" DECIMAL(10,2) NOT NULL,
    "billedLength" DECIMAL(5,2) NOT NULL,
    "units" INTEGER NOT NULL,
    "listTotal" DECIMAL(12,2) NOT NULL,
    "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discountReason" TEXT,
    "requestId" TEXT NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarinaContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarinaMeterReading" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "berthId" TEXT NOT NULL,
    "kind" "MarinaMeterKind" NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "previousValue" DECIMAL(12,2),
    "consumption" DECIMAL(12,2) NOT NULL,
    "unitPrice" DECIMAL(10,4) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "meterReplaced" BOOLEAN NOT NULL DEFAULT false,
    "contractId" TEXT,
    "folioItemId" TEXT,
    "requestId" TEXT NOT NULL,
    "note" TEXT,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedBy" TEXT NOT NULL,

    CONSTRAINT "MarinaMeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarinaService" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" "MarinaServiceUnit" NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarinaService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarinaServiceOrder" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "boatId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "contractId" TEXT,
    "plannedFor" DATE NOT NULL,
    "status" "MarinaOrderStatus" NOT NULL DEFAULT 'PLANNED',
    "quantity" DECIMAL(8,2) NOT NULL,
    "billedLength" DECIMAL(5,2),
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "amount" DECIMAL(12,2),
    "folioItemId" TEXT,
    "requestId" TEXT NOT NULL,
    "note" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneBy" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarinaServiceOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarinaSettings" (
    "hotelId" TEXT NOT NULL,
    "electricityPrice" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "waterPrice" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "lengthRounding" "MarinaLengthRounding" NOT NULL DEFAULT 'WHOLE_METER',
    "expiryAlertDays" INTEGER NOT NULL DEFAULT 7,
    "lastAlertDay" DATE,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarinaSettings_pkey" PRIMARY KEY ("hotelId")
);

-- CreateIndex
CREATE INDEX "MarinaPier_hotelId_deletedAt_code_idx" ON "MarinaPier"("hotelId", "deletedAt", "code");

-- CreateIndex
CREATE INDEX "MarinaBerth_pierId_number_idx" ON "MarinaBerth"("pierId", "number");

-- CreateIndex
CREATE INDEX "MarinaBerth_hotelId_deletedAt_maxLength_idx" ON "MarinaBerth"("hotelId", "deletedAt", "maxLength");

-- CreateIndex
CREATE INDEX "MarinaBoat_hotelId_deletedAt_name_idx" ON "MarinaBoat"("hotelId", "deletedAt", "name");

-- CreateIndex
CREATE INDEX "MarinaBoat_ownerGuestId_idx" ON "MarinaBoat"("ownerGuestId");

-- CreateIndex
CREATE INDEX "MarinaBoat_hotelId_insuranceExpiresOn_idx" ON "MarinaBoat"("hotelId", "insuranceExpiresOn");

-- CreateIndex
CREATE INDEX "MarinaTariff_hotelId_kind_active_idx" ON "MarinaTariff"("hotelId", "kind", "active");

-- CreateIndex
CREATE UNIQUE INDEX "MarinaContract_reservationId_key" ON "MarinaContract"("reservationId");

-- CreateIndex
CREATE INDEX "MarinaContract_hotelId_kind_createdAt_idx" ON "MarinaContract"("hotelId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "MarinaContract_boatId_createdAt_idx" ON "MarinaContract"("boatId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MarinaContract_hotelId_requestId_key" ON "MarinaContract"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "MarinaMeterReading_berthId_kind_readAt_idx" ON "MarinaMeterReading"("berthId", "kind", "readAt");

-- CreateIndex
CREATE INDEX "MarinaMeterReading_hotelId_readAt_idx" ON "MarinaMeterReading"("hotelId", "readAt");

-- CreateIndex
CREATE INDEX "MarinaMeterReading_contractId_idx" ON "MarinaMeterReading"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "MarinaMeterReading_hotelId_requestId_key" ON "MarinaMeterReading"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "MarinaService_hotelId_active_name_idx" ON "MarinaService"("hotelId", "active", "name");

-- CreateIndex
CREATE INDEX "MarinaServiceOrder_hotelId_status_plannedFor_idx" ON "MarinaServiceOrder"("hotelId", "status", "plannedFor");

-- CreateIndex
CREATE INDEX "MarinaServiceOrder_boatId_plannedFor_idx" ON "MarinaServiceOrder"("boatId", "plannedFor");

-- CreateIndex
CREATE UNIQUE INDEX "MarinaServiceOrder_hotelId_requestId_key" ON "MarinaServiceOrder"("hotelId", "requestId");

-- AddForeignKey
ALTER TABLE "MarinaPier" ADD CONSTRAINT "MarinaPier_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaBerth" ADD CONSTRAINT "MarinaBerth_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaBerth" ADD CONSTRAINT "MarinaBerth_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaBerth" ADD CONSTRAINT "MarinaBerth_pierId_fkey" FOREIGN KEY ("pierId") REFERENCES "MarinaPier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaBoat" ADD CONSTRAINT "MarinaBoat_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaBoat" ADD CONSTRAINT "MarinaBoat_ownerGuestId_fkey" FOREIGN KEY ("ownerGuestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaTariff" ADD CONSTRAINT "MarinaTariff_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaTariff" ADD CONSTRAINT "MarinaTariff_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaContract" ADD CONSTRAINT "MarinaContract_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaContract" ADD CONSTRAINT "MarinaContract_boatId_fkey" FOREIGN KEY ("boatId") REFERENCES "MarinaBoat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaContract" ADD CONSTRAINT "MarinaContract_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaContract" ADD CONSTRAINT "MarinaContract_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "MarinaTariff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaMeterReading" ADD CONSTRAINT "MarinaMeterReading_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaMeterReading" ADD CONSTRAINT "MarinaMeterReading_berthId_fkey" FOREIGN KEY ("berthId") REFERENCES "MarinaBerth"("roomId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaMeterReading" ADD CONSTRAINT "MarinaMeterReading_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "MarinaContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaService" ADD CONSTRAINT "MarinaService_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaServiceOrder" ADD CONSTRAINT "MarinaServiceOrder_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaServiceOrder" ADD CONSTRAINT "MarinaServiceOrder_boatId_fkey" FOREIGN KEY ("boatId") REFERENCES "MarinaBoat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaServiceOrder" ADD CONSTRAINT "MarinaServiceOrder_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "MarinaService"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaServiceOrder" ADD CONSTRAINT "MarinaServiceOrder_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "MarinaContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarinaSettings" ADD CONSTRAINT "MarinaSettings_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────── Prisma'nın ifade edemediği kurallar ───────────────

-- İskele kodu tesiste, bağlama yeri numarası iskelede tekil (silinenler yeniden kullanılabilir).
CREATE UNIQUE INDEX "MarinaPier_hotelId_code_active_key" ON "MarinaPier" ("hotelId", "code") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "MarinaBerth_pierId_number_active_key" ON "MarinaBerth" ("pierId", "number") WHERE "deletedAt" IS NULL;
ALTER TABLE "MarinaPier" ADD CONSTRAINT "MarinaPier_code" CHECK ("code" ~ '^[A-Z0-9]{1,4}$');
ALTER TABLE "MarinaBerth" ADD CONSTRAINT "MarinaBerth_size" CHECK (
  "maxLength" > 0 AND "maxBeam" > 0 AND ("maxDraft" IS NULL OR "maxDraft" > 0) AND ("powerAmps" IS NULL OR "powerAmps" >= 0)
);
ALTER TABLE "MarinaBoat" ADD CONSTRAINT "MarinaBoat_size" CHECK ("length" > 0 AND "beam" > 0 AND ("draft" IS NULL OR "draft" > 0));
ALTER TABLE "MarinaBoat" ADD CONSTRAINT "MarinaBoat_flag" CHECK ("flag" ~ '^[A-Z]{2}$');
-- Sezonluk tarife sezonun tarihlerini taşır; diğerleri taşımaz.
ALTER TABLE "MarinaTariff" ADD CONSTRAINT "MarinaTariff_values" CHECK ("ratePerMeter" >= 0 AND "minLength" >= 0);
ALTER TABLE "MarinaTariff" ADD CONSTRAINT "MarinaTariff_season" CHECK (
  ("kind" = 'SEASONAL' AND "seasonStart" IS NOT NULL AND "seasonEnd" IS NOT NULL AND "seasonEnd" > "seasonStart")
  OR ("kind" <> 'SEASONAL' AND "seasonStart" IS NULL AND "seasonEnd" IS NULL)
);
ALTER TABLE "MarinaContract" ADD CONSTRAINT "MarinaContract_amounts" CHECK (
  "units" >= 1 AND "billedLength" > 0 AND "ratePerMeter" >= 0 AND "listTotal" >= 0 AND "discountAmount" >= 0 AND "discountAmount" <= "listTotal"
);
ALTER TABLE "MarinaMeterReading" ADD CONSTRAINT "MarinaMeterReading_values" CHECK (
  "value" >= 0 AND "consumption" >= 0 AND "unitPrice" >= 0 AND "amount" >= 0 AND ("previousValue" IS NULL OR "previousValue" >= 0)
);
ALTER TABLE "MarinaService" ADD CONSTRAINT "MarinaService_price" CHECK ("price" >= 0);
ALTER TABLE "MarinaServiceOrder" ADD CONSTRAINT "MarinaServiceOrder_values" CHECK (
  "quantity" > 0 AND "unitPrice" >= 0 AND ("amount" IS NULL OR "amount" >= 0)
);
-- Yapılan siparişin tutarı ve zamanı, iptalin zamanı vardır.
ALTER TABLE "MarinaServiceOrder" ADD CONSTRAINT "MarinaServiceOrder_status" CHECK (
  ("status" = 'PLANNED' AND "doneAt" IS NULL AND "cancelledAt" IS NULL)
  OR ("status" = 'DONE' AND "doneAt" IS NOT NULL AND "amount" IS NOT NULL)
  OR ("status" = 'CANCELLED' AND "cancelledAt" IS NOT NULL)
);
ALTER TABLE "MarinaSettings" ADD CONSTRAINT "MarinaSettings_values" CHECK (
  "electricityPrice" >= 0 AND "waterPrice" >= 0 AND "expiryAlertDays" BETWEEN 0 AND 60
);
