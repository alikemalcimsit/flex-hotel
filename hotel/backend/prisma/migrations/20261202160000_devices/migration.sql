-- CreateEnum
CREATE TYPE "DeviceCategory" AS ENUM ('LOCK', 'PBX', 'PAYMENT_TERMINAL');

-- CreateEnum
CREATE TYPE "DeviceStatus" AS ENUM ('UNKNOWN', 'ONLINE', 'OFFLINE', 'ERROR');

-- CreateEnum
CREATE TYPE "DeviceBridgeStatus" AS ENUM ('NEW', 'ONLINE', 'OFFLINE', 'REVOKED');

-- CreateEnum
CREATE TYPE "DeviceCommandStatus" AS ENUM ('PENDING', 'SENT', 'DONE', 'FAILED', 'CANCELLED', 'MANUAL');

-- AlterEnum
ALTER TYPE "StaffAlertKind" ADD VALUE 'DEVICE';

-- CreateTable
CREATE TABLE "DeviceBridge" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenPrefix" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" "DeviceBridgeStatus" NOT NULL DEFAULT 'NEW',
    "lastSeenAt" TIMESTAMP(3),
    "lastIp" TEXT,
    "version" TEXT,
    "hostname" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceBridge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "category" "DeviceCategory" NOT NULL,
    "provider" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bridgeId" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB NOT NULL DEFAULT '{}',
    "secretsSealed" TEXT,
    "options" JSONB NOT NULL DEFAULT '{}',
    "status" "DeviceStatus" NOT NULL DEFAULT 'UNKNOWN',
    "statusMessage" TEXT,
    "statusAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceCommand" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "reservationId" TEXT,
    "action" TEXT NOT NULL,
    "status" "DeviceCommandStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "roomNumber" TEXT,
    "previousRoomNumber" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "sentToBridgeId" TEXT,
    "completedAt" TIMESTAMP(3),
    "result" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "manualTaskId" TEXT,
    "resolvedBy" TEXT,
    "resolvedNote" TEXT,
    "requestedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceCommand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceLog" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "deviceId" TEXT,
    "bridgeId" TEXT,
    "commandId" TEXT,
    "kind" TEXT NOT NULL,
    "fromState" TEXT,
    "toState" TEXT,
    "message" TEXT,
    "data" JSONB,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeviceBridge_tokenPrefix_key" ON "DeviceBridge"("tokenPrefix");

-- CreateIndex
CREATE INDEX "DeviceBridge_hotelId_createdAt_idx" ON "DeviceBridge"("hotelId", "createdAt");

-- CreateIndex
CREATE INDEX "Device_hotelId_category_idx" ON "Device"("hotelId", "category");

-- CreateIndex
CREATE INDEX "Device_bridgeId_idx" ON "Device"("bridgeId");

-- CreateIndex
CREATE INDEX "DeviceCommand_deviceId_reservationId_createdAt_idx" ON "DeviceCommand"("deviceId", "reservationId", "createdAt");

-- CreateIndex
CREATE INDEX "DeviceCommand_hotelId_createdAt_idx" ON "DeviceCommand"("hotelId", "createdAt");

-- CreateIndex
CREATE INDEX "DeviceCommand_reservationId_createdAt_idx" ON "DeviceCommand"("reservationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceCommand_hotelId_idempotencyKey_key" ON "DeviceCommand"("hotelId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "DeviceLog_hotelId_createdAt_idx" ON "DeviceLog"("hotelId", "createdAt");

-- CreateIndex
CREATE INDEX "DeviceLog_commandId_createdAt_idx" ON "DeviceLog"("commandId", "createdAt");

-- CreateIndex
CREATE INDEX "DeviceLog_deviceId_createdAt_idx" ON "DeviceLog"("deviceId", "createdAt");

-- AddForeignKey
ALTER TABLE "DeviceBridge" ADD CONSTRAINT "DeviceBridge_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_bridgeId_fkey" FOREIGN KEY ("bridgeId") REFERENCES "DeviceBridge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceLog" ADD CONSTRAINT "DeviceLog_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceLog" ADD CONSTRAINT "DeviceLog_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceLog" ADD CONSTRAINT "DeviceLog_bridgeId_fkey" FOREIGN KEY ("bridgeId") REFERENCES "DeviceBridge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceLog" ADD CONSTRAINT "DeviceLog_commandId_fkey" FOREIGN KEY ("commandId") REFERENCES "DeviceCommand"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Kurallar
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_attempts" CHECK ("attempts" >= 0);
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_manual_note" CHECK ("status" <> 'MANUAL' OR "resolvedNote" IS NOT NULL);
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_closed_at" CHECK ("status" IN ('PENDING', 'SENT') OR "completedAt" IS NOT NULL);
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_sent_at" CHECK ("status" <> 'SENT' OR "sentAt" IS NOT NULL);
ALTER TABLE "Device" ADD CONSTRAINT "Device_name_length" CHECK (char_length("name") BETWEEN 2 AND 80);
ALTER TABLE "DeviceBridge" ADD CONSTRAINT "DeviceBridge_name_length" CHECK (char_length("name") BETWEEN 2 AND 80);
-- Kategori başına tek açık cihaz (girişte hangi kilide / santrale gidileceği belirsiz kalmasın).
CREATE UNIQUE INDEX "Device_enabled_category_key" ON "Device" ("hotelId", "category") WHERE "isEnabled" AND "deletedAt" IS NULL;
-- Kuyruk: sırası gelen bekleyenler.
CREATE INDEX "DeviceCommand_queue_idx" ON "DeviceCommand" ("nextAttemptAt") WHERE "status" = 'PENDING';
-- Takılı kalan (köprüye gidip sonucu gelmeyen) komutlar.
CREATE INDEX "DeviceCommand_sent_idx" ON "DeviceCommand" ("sentAt") WHERE "status" = 'SENT';
