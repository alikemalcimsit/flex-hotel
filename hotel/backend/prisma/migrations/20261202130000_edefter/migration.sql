-- e-Defter (modül 49'un kalanı): ayar + aylık defter dönemleri.
-- CreateEnum
CREATE TYPE "EDefterPeriodStatus" AS ENUM ('GENERATED', 'SENDING', 'SENT', 'BERAT_RECEIVED', 'FAILED');

-- CreateTable
CREATE TABLE "EDefterSettings" (
    "hotelId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'TEST',
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "username" TEXT,
    "credentialsSealed" TEXT,
    "taxNumber" TEXT,
    "title" TEXT,
    "buildingNumber" TEXT,
    "street" TEXT,
    "street2" TEXT,
    "city" TEXT,
    "postalCode" TEXT,
    "country" TEXT,
    "phone" TEXT,
    "fax" TEXT,
    "email" TEXT,
    "website" TEXT,
    "naceCode" TEXT,
    "creatorName" TEXT,
    "sourceApplication" TEXT,
    "startPeriod" TEXT,
    "carryEntryCounter" INTEGER NOT NULL DEFAULT 0,
    "carryLineCounter" INTEGER NOT NULL DEFAULT 0,
    "carryDocumentSequence" INTEGER NOT NULL DEFAULT 0,
    "accountants" JSONB NOT NULL DEFAULT '[]',
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EDefterSettings_pkey" PRIMARY KEY ("hotelId")
);

-- CreateTable
CREATE TABLE "EDefterPeriod" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "status" "EDefterPeriodStatus" NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "taxNumber" TEXT NOT NULL,
    "entryCount" INTEGER NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "entryCounterFrom" INTEGER NOT NULL,
    "entryCounterTo" INTEGER NOT NULL,
    "lineCounterFrom" INTEGER NOT NULL,
    "lineCounterTo" INTEGER NOT NULL,
    "documentSequenceFrom" INTEGER NOT NULL,
    "documentSequenceTo" INTEGER NOT NULL,
    "reportSequence" INTEGER NOT NULL,
    "totalDebit" DECIMAL(18,2) NOT NULL,
    "totalCredit" DECIMAL(18,2) NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "parts" JSONB NOT NULL,
    "files" JSONB NOT NULL,
    "checks" JSONB NOT NULL DEFAULT '{}',
    "creationDate" DATE NOT NULL,
    "providerRef" TEXT,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "beratReceivedAt" TIMESTAMP(3),
    "generatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EDefterPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EDefterPeriod_hotelId_period_key" ON "EDefterPeriod"("hotelId", "period");

-- AddForeignKey
ALTER TABLE "EDefterSettings" ADD CONSTRAINT "EDefterSettings_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EDefterPeriod" ADD CONSTRAINT "EDefterPeriod_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Kısıtlar
ALTER TABLE "EDefterSettings"
  ADD CONSTRAINT "EDefterSettings_provider_check" CHECK ("provider" IN ('TEST', 'MANUAL', 'TURKCELL', 'UYUMSOFT', 'IZIBIZ', 'LOGO', 'SOVOS', 'EDM')),
  ADD CONSTRAINT "EDefterSettings_environment_check" CHECK ("environment" IN ('TEST', 'LIVE')),
  -- Test sağlayıcısı canlıda olmaz.
  ADD CONSTRAINT "EDefterSettings_test_live_check" CHECK (NOT ("provider" = 'TEST' AND "environment" = 'LIVE')),
  ADD CONSTRAINT "EDefterSettings_tax_number_check" CHECK ("taxNumber" IS NULL OR "taxNumber" ~ '^[0-9]{10,11}$'),
  ADD CONSTRAINT "EDefterSettings_start_period_check" CHECK ("startPeriod" IS NULL OR "startPeriod" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "EDefterSettings_carry_check" CHECK ("carryEntryCounter" >= 0 AND "carryLineCounter" >= "carryEntryCounter" AND "carryDocumentSequence" >= 0),
  ADD CONSTRAINT "EDefterSettings_accountants_check" CHECK (jsonb_typeof("accountants") = 'array');

ALTER TABLE "EDefterPeriod"
  ADD CONSTRAINT "EDefterPeriod_period_check" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "EDefterPeriod_tax_number_check" CHECK ("taxNumber" ~ '^[0-9]{10,11}$'),
  -- Boş ay defteri olmaz; numaralar aralık ve madde başına en az iki satır.
  ADD CONSTRAINT "EDefterPeriod_counts_check" CHECK ("entryCount" > 0 AND "lineCount" >= 2 * "entryCount"),
  ADD CONSTRAINT "EDefterPeriod_counters_check" CHECK (
    "entryCounterFrom" >= 1 AND "entryCounterTo" = "entryCounterFrom" + "entryCount" - 1
    AND "lineCounterFrom" >= 1 AND "lineCounterTo" = "lineCounterFrom" + "lineCount" - 1
    AND "documentSequenceFrom" >= 1 AND "documentSequenceTo" >= "documentSequenceFrom" AND "reportSequence" >= 1
  ),
  ADD CONSTRAINT "EDefterPeriod_balanced_check" CHECK ("totalDebit" = "totalCredit" AND "totalDebit" > 0),
  ADD CONSTRAINT "EDefterPeriod_parts_check" CHECK (jsonb_typeof("parts") = 'array' AND jsonb_array_length("parts") = "documentSequenceTo" - "documentSequenceFrom" + 1),
  -- Gönderim / berat izi.
  ADD CONSTRAINT "EDefterPeriod_sent_check" CHECK ("status" NOT IN ('SENT', 'BERAT_RECEIVED') OR "sentAt" IS NOT NULL),
  ADD CONSTRAINT "EDefterPeriod_berat_check" CHECK (("status" = 'BERAT_RECEIVED') = ("beratReceivedAt" IS NOT NULL));
