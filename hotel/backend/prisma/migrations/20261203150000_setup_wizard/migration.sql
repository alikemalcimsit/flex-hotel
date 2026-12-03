-- Modül 105: ilk kurulum sihirbazı oturumu.
-- CreateEnum
CREATE TYPE "SetupStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "SetupSession" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "status" "SetupStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "step" TEXT NOT NULL DEFAULT 'TYPE',
    "draft" JSONB NOT NULL DEFAULT '{}',
    "startedBy" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SetupSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SetupSession_hotelId_status_idx" ON "SetupSession"("hotelId", "status");

-- AddForeignKey
ALTER TABLE "SetupSession" ADD CONSTRAINT "SetupSession_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Otel başına en çok bir açık oturum: iki kişi aynı anda sihirbazı başlatırsa ikincisi çakışma alır.
CREATE UNIQUE INDEX "SetupSession_one_active" ON "SetupSession"("hotelId") WHERE "status" = 'IN_PROGRESS';
