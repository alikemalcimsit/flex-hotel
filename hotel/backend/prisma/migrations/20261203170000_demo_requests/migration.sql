-- Modül 105: self-servis demo (talep kaydı + otel işaretleri).
-- CreateEnum
CREATE TYPE "DemoStatus" AS ENUM ('PENDING_VERIFICATION', 'PROVISIONED', 'EXPIRED', 'CONVERTED', 'CLOSED', 'PURGED');

-- AlterTable
ALTER TABLE "Hotel" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "demoExpiresAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "DemoRequest" (
    "id" TEXT NOT NULL,
    "status" "DemoStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "hotelName" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "roomsBand" TEXT NOT NULL,
    "source" TEXT,
    "ip" TEXT,
    "kvkkAcceptedAt" TIMESTAMP(3) NOT NULL,
    "verifyTokenHash" TEXT,
    "verifyExpiresAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "hotelId" TEXT,
    "provisionedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "lastNoticeDays" INTEGER,
    "extendedDays" INTEGER NOT NULL DEFAULT 0,
    "mailStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "convertedHotelId" TEXT,
    "leadId" TEXT,
    "purgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DemoRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DemoRequest_verifyTokenHash_key" ON "DemoRequest"("verifyTokenHash");
CREATE UNIQUE INDEX "DemoRequest_hotelId_key" ON "DemoRequest"("hotelId");
CREATE INDEX "DemoRequest_status_expiresAt_idx" ON "DemoRequest"("status", "expiresAt");
CREATE INDEX "DemoRequest_email_idx" ON "DemoRequest"("email");
CREATE INDEX "DemoRequest_ip_createdAt_idx" ON "DemoRequest"("ip", "createdAt");
