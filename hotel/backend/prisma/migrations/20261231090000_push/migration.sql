-- Modül 73 (1. parça): telefona anlık bildirim — cihaz kaydı, gönderim kuyruğu, kişinin tercihleri, sunucunun imza anahtarı.
CREATE TYPE "PushLevel" AS ENUM ('ALL', 'IMPORTANT', 'URGENT');
CREATE TYPE "PushDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED');

ALTER TABLE "StaffAlertState"
  ADD COLUMN "pushLevel" "PushLevel" NOT NULL DEFAULT 'IMPORTANT',
  ADD COLUMN "pushQuietFrom" TEXT,
  ADD COLUMN "pushQuietTo" TEXT,
  ADD COLUMN "pushUrgentInQuiet" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "pushHideDetails" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StaffAlertState" ADD CONSTRAINT "StaffAlertState_push_quiet_pair" CHECK (("pushQuietFrom" IS NULL) = ("pushQuietTo" IS NULL));

CREATE TABLE "ServerKey" (
    "name" TEXT NOT NULL,
    "publicKey" TEXT NOT NULL,
    "sealedPrivateKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServerKey_pkey" PRIMARY KEY ("name")
);

CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PushSubscription_sessionId_key" ON "PushSubscription"("sessionId");
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "UserSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PushDelivery" (
    "id" TEXT NOT NULL,
    "alertId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "occurrence" INTEGER NOT NULL,
    "status" "PushDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushDelivery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PushDelivery_subscriptionId_alertId_occurrence_key" ON "PushDelivery"("subscriptionId", "alertId", "occurrence");
CREATE INDEX "PushDelivery_alertId_idx" ON "PushDelivery"("alertId");
CREATE INDEX "PushDelivery_createdAt_idx" ON "PushDelivery"("createdAt");
-- Gönderici yalnız bekleyenlere bakar; tablo büyüse de küçük kalır.
CREATE INDEX "PushDelivery_due_idx" ON "PushDelivery"("nextAttemptAt") WHERE "status" IN ('PENDING', 'SENDING');
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "StaffAlert"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "PushSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
