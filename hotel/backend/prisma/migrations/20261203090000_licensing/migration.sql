-- Modül 72: paket, lisans ve kullanım ölçümü. Canlıdaki hiçbir otelin erişimi azalmaz: aşağıdaki veri adımı her mevcut oteli
-- süresiz, etkin bir TAM PAKET aboneliğine bağlar.
-- CreateEnum
CREATE TYPE "LicenseStatus" AS ENUM ('TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED');
-- AlterEnum
ALTER TYPE "StaffAlertKind" ADD VALUE 'LICENSE';
-- CreateTable
CREATE TABLE "LicensePackage" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "modules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pricing" JSONB NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'TRY',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LicensePackage_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "HotelSubscription" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "packageId" TEXT,
    "extraModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "removedModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "LicenseStatus" NOT NULL DEFAULT 'ACTIVE',
    "trialEndsAt" TIMESTAMP(3),
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validTo" TIMESTAMP(3),
    "notes" TEXT,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HotelSubscription_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "HotelUsage" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "rooms" INTEGER NOT NULL DEFAULT 0,
    "activeUsers" INTEGER NOT NULL DEFAULT 0,
    "llmCostUsd" DECIMAL(14,6) NOT NULL DEFAULT 0,
    "smsCount" INTEGER NOT NULL DEFAULT 0,
    "whatsappCount" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HotelUsage_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "PlatformUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformUser_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "PlatformAudit" (
    "id" TEXT NOT NULL,
    "who" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "hotelId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformAudit_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "LicensePackage_key_key" ON "LicensePackage"("key");
-- CreateIndex
CREATE UNIQUE INDEX "HotelSubscription_hotelId_key" ON "HotelSubscription"("hotelId");
-- CreateIndex
CREATE INDEX "HotelSubscription_packageId_idx" ON "HotelSubscription"("packageId");
-- CreateIndex
CREATE INDEX "HotelSubscription_status_idx" ON "HotelSubscription"("status");
-- CreateIndex
CREATE UNIQUE INDEX "HotelUsage_hotelId_month_key" ON "HotelUsage"("hotelId", "month");
-- CreateIndex
CREATE UNIQUE INDEX "PlatformUser_email_key" ON "PlatformUser"("email");
-- CreateIndex
CREATE INDEX "PlatformAudit_hotelId_at_idx" ON "PlatformAudit"("hotelId", "at");
-- CreateIndex
CREATE INDEX "PlatformAudit_at_idx" ON "PlatformAudit"("at");
-- AddForeignKey
ALTER TABLE "HotelSubscription" ADD CONSTRAINT "HotelSubscription_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "HotelSubscription" ADD CONSTRAINT "HotelSubscription_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "LicensePackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "HotelUsage" ADD CONSTRAINT "HotelUsage_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tutarlılık kuralları
ALTER TABLE "HotelUsage" ADD CONSTRAINT "HotelUsage_values" CHECK (
  "month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND "rooms" >= 0 AND "activeUsers" >= 0 AND "llmCostUsd" >= 0
  AND "smsCount" >= 0 AND "whatsappCount" >= 0
);
ALTER TABLE "HotelSubscription" ADD CONSTRAINT "HotelSubscription_trial" CHECK ("status" <> 'TRIAL' OR "trialEndsAt" IS NOT NULL);
ALTER TABLE "HotelSubscription" ADD CONSTRAINT "HotelSubscription_dates" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "LicensePackage" ADD CONSTRAINT "LicensePackage_pricing" CHECK (jsonb_typeof("pricing") = 'object');

-- Veri adımı: TAM PAKET (katalogdaki bütün modüller; kod tarafında anahtarı FULL olan paket ileride eklenen modülleri de içerir)
-- ve her mevcut otel için süresiz etkin abonelik.
INSERT INTO "LicensePackage" ("id", "key", "name", "description", "modules", "pricing", "currency", "isActive", "isPublic", "updatedAt")
VALUES (
  gen_random_uuid()::text, 'FULL', 'Tam paket', 'Katalogdaki bütün modüller (mevcut oteller bu pakete bağlandı).',
  ARRAY['messaging', 'conversational-booking', 'housekeeping', 'invoicing', 'extras', 'maintenance', 'lost-items', 'reports', 'budget', 'agencies', 'promotions', 'booking-engine', 'channel-manager', 'dynamic-pricing', 'agency-bonus', 'sales-crm', 'banquet', 'recipes', 'pos', 'stock', 'purchasing', 'assets', 'accounting', 'ledger', 'payment-gateway', 'personnel', 'hr', 'guest-portal', 'surveys', 'reviews', 'loyalty', 'spa', 'kbs', 'integrations', 'devices', 'chain', 'apartment', 'dormitory', 'timeshare', 'marina', 'clinic']::TEXT[],
  '{"model":"FIXED_MONTH","unitPrice":0,"minimumMonthly":0,"setupFee":0}'::jsonb, 'TRY', true, false, CURRENT_TIMESTAMP
);

INSERT INTO "HotelSubscription" ("id", "hotelId", "packageId", "status", "validFrom", "updatedBy", "updatedAt")
SELECT gen_random_uuid()::text, h."id", (SELECT "id" FROM "LicensePackage" WHERE "key" = 'FULL'), 'ACTIVE', CURRENT_TIMESTAMP, 'migration', CURRENT_TIMESTAMP
FROM "Hotel" h;
