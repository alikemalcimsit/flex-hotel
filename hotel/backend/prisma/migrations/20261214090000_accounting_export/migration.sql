-- CreateEnum
CREATE TYPE "AccountingExportTarget" AS ENUM ('LOGO', 'MIKRO', 'NETSIS', 'LUCA', 'GENERIC_CSV');

-- CreateEnum
CREATE TYPE "AccountingExportMappingKind" AS ENUM ('ACCOUNT', 'LEDGER');

-- CreateEnum
CREATE TYPE "AccountingExportStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AccountingExportTrigger" AS ENUM ('MANUAL', 'AUTO');

-- CreateTable
CREATE TABLE "AccountingExportSettings" (
    "hotelId" TEXT NOT NULL,
    "target" "AccountingExportTarget" NOT NULL DEFAULT 'GENERIC_CSV',
    "autoAfterNightAudit" BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingExportSettings_pkey" PRIMARY KEY ("hotelId")
);

-- CreateTable
CREATE TABLE "AccountingExportMapping" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "kind" "AccountingExportMappingKind" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "targetCode" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingExportMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingExportBatch" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "target" "AccountingExportTarget" NOT NULL,
    "status" "AccountingExportStatus" NOT NULL DEFAULT 'QUEUED',
    "trigger" "AccountingExportTrigger" NOT NULL DEFAULT 'MANUAL',
    "cutoff" DATE NOT NULL,
    "firstDate" DATE,
    "lastDate" DATE,
    "entryCount" INTEGER NOT NULL DEFAULT 0,
    "lineCount" INTEGER NOT NULL DEFAULT 0,
    "debitTotal" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "creditTotal" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "sourceTotal" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "fileKey" TEXT,
    "fileName" TEXT,
    "contentType" TEXT,
    "jobId" TEXT,
    "requestId" TEXT,
    "error" TEXT,
    "leftOver" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingExportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingExportItem" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "journalEntryId" TEXT NOT NULL,
    "skipped" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "AccountingExportItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountingExportMapping_hotelId_kind_sourceId_key" ON "AccountingExportMapping"("hotelId", "kind", "sourceId");

-- CreateIndex
CREATE INDEX "AccountingExportBatch_hotelId_createdAt_idx" ON "AccountingExportBatch"("hotelId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingExportBatch_hotelId_number_key" ON "AccountingExportBatch"("hotelId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingExportBatch_hotelId_requestId_key" ON "AccountingExportBatch"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "AccountingExportItem_batchId_idx" ON "AccountingExportItem"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingExportItem_hotelId_journalEntryId_key" ON "AccountingExportItem"("hotelId", "journalEntryId");

-- AddForeignKey
ALTER TABLE "AccountingExportSettings" ADD CONSTRAINT "AccountingExportSettings_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExportMapping" ADD CONSTRAINT "AccountingExportMapping_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExportBatch" ADD CONSTRAINT "AccountingExportBatch_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExportItem" ADD CONSTRAINT "AccountingExportItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "AccountingExportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExportItem" ADD CONSTRAINT "AccountingExportItem_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Veri adımı: TAM PAKET'in saklanan modül listesine yeni modül (kod tarafında FULL zaten bütün modülleri kapsar; liste
-- ekranda ve dışa aktarımda tutarlı kalsın).
UPDATE "LicensePackage" SET "modules" = array_append("modules", 'accounting-export')
WHERE "key" = 'FULL' AND NOT ('accounting-export' = ANY("modules"));
