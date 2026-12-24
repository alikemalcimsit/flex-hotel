-- Modül 71 (2. parça): süreli destek erişimi, platform hesabında iki adımlı giriş, güvenlik olayları.
-- `*_trgm_idx` arama dizinleri Prisma şemasında tanımlı değildir; üretilen farktaki DROP satırları bilerek alınmadı.

-- CreateEnum
CREATE TYPE "SupportAccessStatus" AS ENUM ('REQUESTED', 'APPROVED', 'DENIED', 'CANCELLED', 'ENDED');

-- AlterEnum
ALTER TYPE "StaffAlertKind" ADD VALUE 'SECURITY';

-- CreateTable
CREATE TABLE "PlatformTwoFactor" (
    "platformUserId" TEXT NOT NULL,
    "secret" TEXT,
    "enabledAt" TIMESTAMP(3),
    "lastUsedStep" INTEGER,
    "pendingSecret" TEXT,
    "pendingAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformTwoFactor_pkey" PRIMARY KEY ("platformUserId")
);

-- CreateTable
CREATE TABLE "PlatformRecoveryCode" (
    "id" TEXT NOT NULL,
    "platformUserId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformRecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportAccess" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "platformUserId" TEXT NOT NULL,
    "supportName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "SupportAccessStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestExpiresAt" TIMESTAMP(3) NOT NULL,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "endedBy" TEXT,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "SupportAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportAccessLog" (
    "id" TEXT NOT NULL,
    "accessId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "module" TEXT,
    "blocked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SupportAccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformRecoveryCode_platformUserId_codeHash_key" ON "PlatformRecoveryCode"("platformUserId", "codeHash");

-- CreateIndex
CREATE INDEX "SupportAccess_hotelId_requestedAt_id_idx" ON "SupportAccess"("hotelId", "requestedAt", "id");

-- CreateIndex
CREATE INDEX "SupportAccessLog_accessId_at_id_idx" ON "SupportAccessLog"("accessId", "at", "id");

-- AddForeignKey
ALTER TABLE "PlatformTwoFactor" ADD CONSTRAINT "PlatformTwoFactor_platformUserId_fkey" FOREIGN KEY ("platformUserId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformRecoveryCode" ADD CONSTRAINT "PlatformRecoveryCode_platformUserId_fkey" FOREIGN KEY ("platformUserId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAccess" ADD CONSTRAINT "SupportAccess_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAccess" ADD CONSTRAINT "SupportAccess_platformUserId_fkey" FOREIGN KEY ("platformUserId") REFERENCES "PlatformUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAccessLog" ADD CONSTRAINT "SupportAccessLog_accessId_fkey" FOREIGN KEY ("accessId") REFERENCES "SupportAccess"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Aynı destek kişisinin aynı otelde tek açık kaydı olur (iki sekmeden aynı anda istek açılsa da).
CREATE UNIQUE INDEX "SupportAccess_open_key" ON "SupportAccess"("hotelId", "platformUserId") WHERE "closedAt" IS NULL;

-- Güvenlik olayları ekranı: olay günlüğünün yalnız `security.*` satırları (günlüğün binde birkaçı).
CREATE INDEX "EventLog_security_idx" ON "EventLog"("hotelId", "occurredAt" DESC, "id" DESC) WHERE "name" LIKE 'security.%';
