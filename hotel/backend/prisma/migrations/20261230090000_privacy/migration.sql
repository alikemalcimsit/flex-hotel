-- Modül 71 (3. parça): kişisel veriler (KVKK) — saklama süreleri, başvurular, silme tutanakları.

-- CreateEnum
CREATE TYPE "GuestPrivacyState" AS ENUM ('LIMITED', 'ERASED');

-- CreateEnum
CREATE TYPE "PrivacyRequestKind" AS ENUM ('ACCESS', 'ERASE', 'CORRECT', 'OBJECT');

-- CreateEnum
CREATE TYPE "PrivacyRequestChannel" AS ENUM ('PORTAL', 'EMAIL', 'LETTER', 'KEP', 'IN_PERSON');

-- CreateEnum
CREATE TYPE "PrivacyRequestStatus" AS ENUM ('OPEN', 'ANSWERED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "DataErasureTrigger" AS ENUM ('SCHEDULE', 'REQUEST');

-- AlterEnum
ALTER TYPE "StaffAlertKind" ADD VALUE 'PRIVACY';

-- AlterTable
ALTER TABLE "Guest" ADD COLUMN     "privacyAt" TIMESTAMP(3),
ADD COLUMN     "privacyState" "GuestPrivacyState";

-- CreateTable
CREATE TABLE "HotelPrivacyPolicy" (
    "hotelId" TEXT NOT NULL,
    "autoErase" BOOLEAN NOT NULL DEFAULT false,
    "retention" JSONB NOT NULL DEFAULT '{}',
    "lastRunOn" DATE,
    "runLeaseUntil" TIMESTAMP(3),
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelPrivacyPolicy_pkey" PRIMARY KEY ("hotelId")
);

-- CreateTable
CREATE TABLE "PrivacyRequest" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" "PrivacyRequestKind" NOT NULL,
    "channel" "PrivacyRequestChannel" NOT NULL,
    "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'OPEN',
    "name" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'tr',
    "guestId" TEXT,
    "receivedOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "verifiedBy" TEXT,
    "verifyNote" TEXT,
    "eraseLevel" TEXT,
    "erasedAt" TIMESTAMP(3),
    "erasedBy" TEXT,
    "answer" TEXT,
    "answeredAt" TIMESTAMP(3),
    "answeredBy" TEXT,
    "warned" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivacyRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataErasureRecord" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "trigger" "DataErasureTrigger" NOT NULL,
    "requestId" TEXT,
    "category" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "cutoff" DATE,
    "runOn" DATE NOT NULL,
    "records" INTEGER NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "outcome" JSONB,
    "performedBy" TEXT NOT NULL,
    "performedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataErasureRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReservationGuest_hotelId_guestId_idx" ON "ReservationGuest"("hotelId", "guestId");

-- CreateIndex
CREATE INDEX "PrivacyRequest_hotelId_status_dueOn_id_idx" ON "PrivacyRequest"("hotelId", "status", "dueOn", "id");

-- CreateIndex
CREATE INDEX "PrivacyRequest_hotelId_status_answeredAt_id_idx" ON "PrivacyRequest"("hotelId", "status", "answeredAt", "id");

-- CreateIndex
CREATE INDEX "PrivacyRequest_guestId_idx" ON "PrivacyRequest"("guestId");

-- CreateIndex
CREATE UNIQUE INDEX "PrivacyRequest_hotelId_reference_key" ON "PrivacyRequest"("hotelId", "reference");

-- CreateIndex
CREATE INDEX "DataErasureRecord_hotelId_performedAt_id_idx" ON "DataErasureRecord"("hotelId", "performedAt", "id");

-- CreateIndex
CREATE INDEX "DataErasureRecord_requestId_idx" ON "DataErasureRecord"("requestId");

-- AddForeignKey
ALTER TABLE "HotelPrivacyPolicy" ADD CONSTRAINT "HotelPrivacyPolicy_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataErasureRecord" ADD CONSTRAINT "DataErasureRecord_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataErasureRecord" ADD CONSTRAINT "DataErasureRecord_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PrivacyRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Kapanan başvurunun kapanış anı ve yapanı vardır; yanıtlanan ve reddedilenin cevabı da (Tebliğ md. 6: gerekçeli cevap).
ALTER TABLE "PrivacyRequest"
  ADD CONSTRAINT "PrivacyRequest_closed_trail" CHECK (("status" = 'OPEN') = ("answeredAt" IS NULL) AND ("answeredAt" IS NULL) = ("answeredBy" IS NULL)),
  ADD CONSTRAINT "PrivacyRequest_answer_present" CHECK ("status" NOT IN ('ANSWERED', 'REJECTED') OR length(btrim("answer")) > 0),
  ADD CONSTRAINT "PrivacyRequest_verify_trail" CHECK (("verifiedAt" IS NULL) = ("verifiedBy" IS NULL)),
  ADD CONSTRAINT "PrivacyRequest_erase_trail" CHECK (("erasedAt" IS NULL) = ("erasedBy" IS NULL) AND ("erasedAt" IS NULL) = ("eraseLevel" IS NULL) AND ("eraseLevel" IS NULL OR "eraseLevel" IN ('LIMITED', 'FULL'))),
  ADD CONSTRAINT "PrivacyRequest_due_after_received" CHECK ("dueOn" > "receivedOn");
ALTER TABLE "DataErasureRecord" ADD CONSTRAINT "DataErasureRecord_records_positive" CHECK ("records" > 0);
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_privacy_trail" CHECK (("privacyState" IS NULL) = ("privacyAt" IS NULL));
