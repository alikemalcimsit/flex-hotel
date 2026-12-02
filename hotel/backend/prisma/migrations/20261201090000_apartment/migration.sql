-- AlterEnum
ALTER TYPE "FolioItemSource" ADD VALUE 'APARTMENT';

-- AlterEnum
ALTER TYPE "StaffAlertKind" ADD VALUE 'APARTMENT';

-- AlterEnum
ALTER TYPE "HotelVertical" ADD VALUE 'APARTMENT';

-- CreateTable
CREATE TABLE "ApartmentSettings" (
    "hotelId" TEXT NOT NULL,
    "autoBilling" BOOLEAN NOT NULL DEFAULT true,
    "meterPrices" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "ApartmentSettings_pkey" PRIMARY KEY ("hotelId")
);

-- CreateTable
CREATE TABLE "ApartmentUnit" (
    "roomId" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "block" TEXT,
    "floor" INTEGER,
    "layout" TEXT,
    "grossM2" DECIMAL(8,2),
    "netM2" DECIMAL(8,2),
    "furnished" BOOLEAN NOT NULL DEFAULT false,
    "meterNumbers" JSONB NOT NULL DEFAULT '{}',
    "defaultRent" DECIMAL(12,2),
    "defaultDues" DECIMAL(12,2),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "ApartmentUnit_pkey" PRIMARY KEY ("roomId")
);

-- CreateTable
CREATE TABLE "Lease" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "ledgerAccountId" TEXT NOT NULL,
    "monthlyRent" DECIMAL(12,2) NOT NULL,
    "monthlyDues" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "depositAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "requestId" TEXT NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaseBillingPeriod" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "folioId" TEXT,
    "duesAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "transferred" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "message" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaseBillingPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApartmentMeterReading" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "previousValue" DECIMAL(14,2),
    "consumption" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "unitPrice" DECIMAL(12,4) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "meterReplaced" BOOLEAN NOT NULL DEFAULT false,
    "readOn" DATE NOT NULL,
    "reservationId" TEXT,
    "folioItemId" TEXT,
    "requestId" TEXT NOT NULL,
    "undoneAt" TIMESTAMP(3),
    "undoneBy" TEXT,
    "undoReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApartmentMeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApartmentUnit_hotelId_idx" ON "ApartmentUnit"("hotelId");

-- CreateIndex
CREATE UNIQUE INDEX "Lease_reservationId_key" ON "Lease"("reservationId");

-- CreateIndex
CREATE INDEX "Lease_hotelId_guestId_idx" ON "Lease"("hotelId", "guestId");

-- CreateIndex
CREATE UNIQUE INDEX "Lease_hotelId_requestId_key" ON "Lease"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "LeaseBillingPeriod_hotelId_status_idx" ON "LeaseBillingPeriod"("hotelId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LeaseBillingPeriod_leaseId_period_key" ON "LeaseBillingPeriod"("leaseId", "period");

-- CreateIndex
CREATE INDEX "ApartmentMeterReading_roomId_kind_readOn_idx" ON "ApartmentMeterReading"("roomId", "kind", "readOn");

-- CreateIndex
CREATE UNIQUE INDEX "ApartmentMeterReading_hotelId_requestId_key" ON "ApartmentMeterReading"("hotelId", "requestId");

-- AddForeignKey
ALTER TABLE "ApartmentSettings" ADD CONSTRAINT "ApartmentSettings_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApartmentUnit" ADD CONSTRAINT "ApartmentUnit_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApartmentUnit" ADD CONSTRAINT "ApartmentUnit_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_ledgerAccountId_fkey" FOREIGN KEY ("ledgerAccountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseBillingPeriod" ADD CONSTRAINT "LeaseBillingPeriod_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseBillingPeriod" ADD CONSTRAINT "LeaseBillingPeriod_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApartmentMeterReading" ADD CONSTRAINT "ApartmentMeterReading_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApartmentMeterReading" ADD CONSTRAINT "ApartmentMeterReading_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Kurallar
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_amounts" CHECK ("monthlyRent" > 0 AND "monthlyDues" >= 0 AND "depositAmount" >= 0);
ALTER TABLE "LeaseBillingPeriod" ADD CONSTRAINT "LeaseBillingPeriod_status" CHECK ("status" IN ('DONE', 'FAILED') AND "period" ~ '^\d{4}-\d{2}$');
ALTER TABLE "ApartmentMeterReading" ADD CONSTRAINT "ApartmentMeterReading_values" CHECK ("value" >= 0 AND "consumption" >= 0 AND "unitPrice" >= 0 AND "amount" >= 0 AND "kind" IN ('ELECTRICITY', 'WATER', 'GAS', 'HEATING'));
ALTER TABLE "ApartmentUnit" ADD CONSTRAINT "ApartmentUnit_values" CHECK (("grossM2" IS NULL OR "grossM2" >= 0) AND ("netM2" IS NULL OR "netM2" >= 0) AND ("defaultRent" IS NULL OR "defaultRent" >= 0) AND ("defaultDues" IS NULL OR "defaultDues" >= 0));
