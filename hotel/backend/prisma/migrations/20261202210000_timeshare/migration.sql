-- AlterEnum
ALTER TYPE "StaffAlertKind" ADD VALUE 'TIMESHARE';

-- AlterEnum
ALTER TYPE "LedgerSource" ADD VALUE 'TIMESHARE';

-- AlterEnum
ALTER TYPE "JournalSource" ADD VALUE 'TIMESHARE';

-- AlterEnum
ALTER TYPE "HotelVertical" ADD VALUE 'TIMESHARE';

-- CreateTable
CREATE TABLE "TimeshareSettings" (
    "hotelId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'FIXED',
    "weekStartDay" INTEGER NOT NULL DEFAULT 6,
    "weekSeasons" JSONB NOT NULL DEFAULT '[]',
    "pointsChart" JSONB NOT NULL DEFAULT '{}',
    "pointsValidityYears" INTEGER NOT NULL DEFAULT 2,
    "pointsRefundMinDays" INTEGER NOT NULL DEFAULT 14,
    "rentalSharePercent" DECIMAL(5,2) NOT NULL DEFAULT 50,
    "duesRates" JSONB NOT NULL DEFAULT '{}',
    "duesFrequency" TEXT NOT NULL DEFAULT 'YEARLY',
    "duesBlocksUsage" BOOLEAN NOT NULL DEFAULT true,
    "autoAllocate" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "TimeshareSettings_pkey" PRIMARY KEY ("hotelId")
);

-- CreateTable
CREATE TABLE "TimeshareOwner" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "ledgerAccountId" TEXT NOT NULL,
    "ownerNo" TEXT NOT NULL,
    "annualPoints" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "requestId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "TimeshareOwner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeshareShare" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "weekNumber" INTEGER NOT NULL,
    "season" TEXT NOT NULL,
    "deedNumber" TEXT,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER,
    "annualDues" DECIMAL(12,2),
    "notes" TEXT,
    "requestId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "TimeshareShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeshareUsage" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "shareId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "weekNumber" INTEGER NOT NULL,
    "checkIn" DATE,
    "checkOut" DATE,
    "reservationId" TEXT,
    "message" TEXT,
    "swapId" TEXT,
    "rentalRevenue" DECIMAL(12,2),
    "ownerShare" DECIMAL(12,2),
    "settledAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeshareUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeshareSwap" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "usageId" TEXT NOT NULL,
    "counterpartUsageId" TEXT,
    "targetRoomId" TEXT,
    "targetWeek" INTEGER,
    "note" TEXT,
    "requestId" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "ownerDecidedAt" TIMESTAMP(3),
    "ownerDecidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedBy" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeshareSwap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimesharePointsEntry" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "pointYear" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "bookingId" TEXT,
    "note" TEXT,
    "sourceKey" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimesharePointsEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimesharePointsBooking" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "refundedPoints" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "requestId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,

    CONSTRAINT "TimesharePointsBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeshareDues" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "shareId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "dueDate" DATE NOT NULL,
    "alertedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeshareDues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TimeshareOwner_guestId_key" ON "TimeshareOwner"("guestId");

-- CreateIndex
CREATE UNIQUE INDEX "TimeshareOwner_hotelId_ownerNo_key" ON "TimeshareOwner"("hotelId", "ownerNo");

-- CreateIndex
CREATE UNIQUE INDEX "TimeshareOwner_hotelId_requestId_key" ON "TimeshareOwner"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "TimeshareShare_hotelId_ownerId_idx" ON "TimeshareShare"("hotelId", "ownerId");

-- CreateIndex
CREATE INDEX "TimeshareShare_roomId_weekNumber_idx" ON "TimeshareShare"("roomId", "weekNumber");

-- CreateIndex
CREATE UNIQUE INDEX "TimeshareShare_hotelId_requestId_key" ON "TimeshareShare"("hotelId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "TimeshareUsage_reservationId_key" ON "TimeshareUsage"("reservationId");

-- CreateIndex
CREATE INDEX "TimeshareUsage_hotelId_year_roomId_idx" ON "TimeshareUsage"("hotelId", "year", "roomId");

-- CreateIndex
CREATE INDEX "TimeshareUsage_hotelId_status_idx" ON "TimeshareUsage"("hotelId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TimeshareUsage_shareId_year_key" ON "TimeshareUsage"("shareId", "year");

-- CreateIndex
CREATE INDEX "TimeshareSwap_hotelId_status_idx" ON "TimeshareSwap"("hotelId", "status");

-- CreateIndex
CREATE INDEX "TimeshareSwap_usageId_idx" ON "TimeshareSwap"("usageId");

-- CreateIndex
CREATE INDEX "TimeshareSwap_counterpartUsageId_idx" ON "TimeshareSwap"("counterpartUsageId");

-- CreateIndex
CREATE UNIQUE INDEX "TimeshareSwap_hotelId_requestId_key" ON "TimeshareSwap"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "TimesharePointsEntry_ownerId_pointYear_idx" ON "TimesharePointsEntry"("ownerId", "pointYear");

-- CreateIndex
CREATE INDEX "TimesharePointsEntry_bookingId_idx" ON "TimesharePointsEntry"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "TimesharePointsEntry_hotelId_sourceKey_key" ON "TimesharePointsEntry"("hotelId", "sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "TimesharePointsBooking_reservationId_key" ON "TimesharePointsBooking"("reservationId");

-- CreateIndex
CREATE INDEX "TimesharePointsBooking_ownerId_idx" ON "TimesharePointsBooking"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "TimesharePointsBooking_hotelId_requestId_key" ON "TimesharePointsBooking"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "TimeshareDues_hotelId_period_idx" ON "TimeshareDues"("hotelId", "period");

-- CreateIndex
CREATE INDEX "TimeshareDues_hotelId_dueDate_idx" ON "TimeshareDues"("hotelId", "dueDate");

-- CreateIndex
CREATE INDEX "TimeshareDues_ownerId_dueDate_idx" ON "TimeshareDues"("ownerId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "TimeshareDues_shareId_period_key" ON "TimeshareDues"("shareId", "period");

-- AddForeignKey
ALTER TABLE "TimeshareSettings" ADD CONSTRAINT "TimeshareSettings_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareOwner" ADD CONSTRAINT "TimeshareOwner_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareOwner" ADD CONSTRAINT "TimeshareOwner_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareOwner" ADD CONSTRAINT "TimeshareOwner_ledgerAccountId_fkey" FOREIGN KEY ("ledgerAccountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareShare" ADD CONSTRAINT "TimeshareShare_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareShare" ADD CONSTRAINT "TimeshareShare_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "TimeshareOwner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareShare" ADD CONSTRAINT "TimeshareShare_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareUsage" ADD CONSTRAINT "TimeshareUsage_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareUsage" ADD CONSTRAINT "TimeshareUsage_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "TimeshareShare"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareUsage" ADD CONSTRAINT "TimeshareUsage_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareUsage" ADD CONSTRAINT "TimeshareUsage_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareSwap" ADD CONSTRAINT "TimeshareSwap_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesharePointsEntry" ADD CONSTRAINT "TimesharePointsEntry_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesharePointsEntry" ADD CONSTRAINT "TimesharePointsEntry_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "TimeshareOwner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesharePointsEntry" ADD CONSTRAINT "TimesharePointsEntry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "TimesharePointsBooking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesharePointsBooking" ADD CONSTRAINT "TimesharePointsBooking_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesharePointsBooking" ADD CONSTRAINT "TimesharePointsBooking_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "TimeshareOwner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesharePointsBooking" ADD CONSTRAINT "TimesharePointsBooking_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareDues" ADD CONSTRAINT "TimeshareDues_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareDues" ADD CONSTRAINT "TimeshareDues_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "TimeshareShare"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeshareDues" ADD CONSTRAINT "TimeshareDues_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "TimeshareOwner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Kurallar
ALTER TABLE "TimeshareSettings" ADD CONSTRAINT "TimeshareSettings_values" CHECK ("mode" IN ('FIXED', 'FIXED_POINTS', 'POINTS') AND "weekStartDay" BETWEEN 0 AND 6 AND "pointsValidityYears" BETWEEN 1 AND 5 AND "pointsRefundMinDays" BETWEEN 0 AND 365 AND "rentalSharePercent" BETWEEN 0 AND 100 AND "duesFrequency" IN ('YEARLY', 'HALF_YEARLY', 'QUARTERLY'));
ALTER TABLE "TimeshareOwner" ADD CONSTRAINT "TimeshareOwner_points" CHECK ("annualPoints" >= 0);
ALTER TABLE "TimeshareShare" ADD CONSTRAINT "TimeshareShare_values" CHECK ("weekNumber" BETWEEN 1 AND 53 AND "season" IN ('RED', 'WHITE', 'BLUE') AND "startYear" BETWEEN 2000 AND 2100 AND ("endYear" IS NULL OR "endYear" >= "startYear") AND ("annualDues" IS NULL OR "annualDues" >= 0));
ALTER TABLE "TimeshareUsage" ADD CONSTRAINT "TimeshareUsage_values" CHECK ("status" IN ('RESERVED', 'RENTAL', 'BLOCKED', 'CONFLICT', 'SKIPPED') AND "weekNumber" BETWEEN 1 AND 53 AND ("status" <> 'RESERVED' OR "reservationId" IS NOT NULL) AND ("ownerShare" IS NULL OR "ownerShare" >= 0) AND ("rentalRevenue" IS NULL OR "rentalRevenue" >= 0));
ALTER TABLE "TimeshareSwap" ADD CONSTRAINT "TimeshareSwap_values" CHECK ("kind" IN ('OWNER', 'HOTEL') AND "status" IN ('PENDING_OWNER', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'DECLINED', 'CANCELLED') AND ("kind" <> 'OWNER' OR "counterpartUsageId" IS NOT NULL) AND ("kind" <> 'HOTEL' OR ("targetRoomId" IS NOT NULL AND "targetWeek" BETWEEN 1 AND 53)));
ALTER TABLE "TimesharePointsEntry" ADD CONSTRAINT "TimesharePointsEntry_values" CHECK ("kind" IN ('ALLOCATION', 'SPEND', 'REFUND', 'ADJUST') AND "points" <> 0 AND ("kind" <> 'SPEND' OR "points" < 0) AND ("kind" NOT IN ('ALLOCATION', 'REFUND') OR "points" > 0));
ALTER TABLE "TimesharePointsBooking" ADD CONSTRAINT "TimesharePointsBooking_values" CHECK ("points" > 0 AND "refundedPoints" BETWEEN 0 AND "points" AND "status" IN ('ACTIVE', 'CANCELLED'));
ALTER TABLE "TimeshareDues" ADD CONSTRAINT "TimeshareDues_values" CHECK ("amount" > 0 AND "period" ~ '^\d{4}(-(H[12]|Q[1-4]))?$');
-- Aynı daire + haftada açık uçlu iki hisse olmaz (yılları çakışan kapalı hisseleri servis kilitle denetler).
CREATE UNIQUE INDEX "TimeshareShare_open_week_key" ON "TimeshareShare"("roomId", "weekNumber") WHERE "endYear" IS NULL;
-- Bir takas tarafı (hisse yılı) için aynı anda tek açık talep.
CREATE UNIQUE INDEX "TimeshareSwap_open_usage_key" ON "TimeshareSwap"("usageId") WHERE "status" IN ('PENDING_OWNER', 'PENDING_APPROVAL');
