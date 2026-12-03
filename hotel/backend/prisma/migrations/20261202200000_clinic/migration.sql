-- Klinik (modül 68, dördüncü dikey paket). Tablolar Prisma'nın ürettiği; altta veritabanı kuralları (CHECK, EXCLUDE) elle.

-- CreateEnum
CREATE TYPE "ClinicAppointmentStatus" AS ENUM ('PLANNED', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS', 'DONE', 'NO_SHOW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClinicPlanStatus" AS ENUM ('DRAFT', 'QUOTED', 'ACCEPTED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClinicSessionStatus" AS ENUM ('PLANNED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClinicConsentKind" AS ENUM ('KVKK_NOTICE', 'KVKK_EXPLICIT');

-- CreateEnum
CREATE TYPE "ClinicConsentMethod" AS ENUM ('WET_SIGNATURE', 'DIGITAL');

-- CreateEnum
CREATE TYPE "ClinicExceptionKind" AS ENUM ('OFF', 'EXTRA');

-- CreateEnum
CREATE TYPE "ClinicTransferDirection" AS ENUM ('ARRIVAL', 'DEPARTURE', 'OTHER');

-- CreateEnum
CREATE TYPE "ClinicTransferStatus" AS ENUM ('PLANNED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClinicAccessAction" AS ENUM ('VIEW_CLINICAL', 'UPDATE_CLINICAL', 'ADD_NOTE', 'PURGE');

-- AlterEnum
ALTER TYPE "FolioItemSource" ADD VALUE 'CLINIC';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationSource" ADD VALUE 'CLINIC_BOOKED';
ALTER TYPE "NotificationSource" ADD VALUE 'CLINIC_REMINDER';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationTrigger" ADD VALUE 'CLINIC_BOOKED';
ALTER TYPE "NotificationTrigger" ADD VALUE 'CLINIC_REMINDER';

-- AlterEnum
ALTER TYPE "StaffAlertKind" ADD VALUE 'CLINIC';

-- AlterEnum
ALTER TYPE "HotelVertical" ADD VALUE 'CLINIC';

-- CreateTable
CREATE TABLE "ClinicSettings" (
    "hotelId" TEXT NOT NULL,
    "slotMinutes" INTEGER NOT NULL DEFAULT 15,
    "dayStartMinute" INTEGER NOT NULL DEFAULT 480,
    "dayEndMinute" INTEGER NOT NULL DEFAULT 1200,
    "reminderHours" INTEGER NOT NULL DEFAULT 24,
    "noShowGraceMinutes" INTEGER NOT NULL DEFAULT 30,
    "noShowFee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "depositPct" DECIMAL(5,2) NOT NULL DEFAULT 30,
    "quoteValidDays" INTEGER NOT NULL DEFAULT 30,
    "retentionYears" INTEGER NOT NULL DEFAULT 15,
    "consentVersion" INTEGER NOT NULL DEFAULT 1,
    "consentNoticeText" TEXT,
    "consentExplicitText" TEXT,
    "accountRoomTypeId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "ClinicSettings_pkey" PRIMARY KEY ("hotelId")
);

-- CreateTable
CREATE TABLE "ClinicSequence" (
    "hotelId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ClinicSequence_pkey" PRIMARY KEY ("hotelId","kind","year")
);

-- CreateTable
CREATE TABLE "ClinicSpecialty" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicSpecialty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicDevice" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicDoctor" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "specialtyId" TEXT,
    "userId" TEXT,
    "defaultRoomId" TEXT,
    "color" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicDoctor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicService" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "specialtyId" TEXT,
    "durationMinutes" INTEGER NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "taxCategory" TEXT NOT NULL DEFAULT 'OTHER',
    "deviceId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicWorkingHour" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "ClinicWorkingHour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicScheduleException" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "kind" "ClinicExceptionKind" NOT NULL,
    "startMinute" INTEGER,
    "endMinute" INTEGER,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicScheduleException_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicPatient" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "fileNo" TEXT NOT NULL,
    "birthDate" DATE,
    "gender" TEXT,
    "isTourist" BOOLEAN NOT NULL DEFAULT false,
    "interpreterLanguage" TEXT,
    "adminNote" TEXT,
    "clinicalSealed" TEXT,
    "clinicalUpdatedAt" TIMESTAMP(3),
    "clinicalUpdatedBy" TEXT,
    "lastVisitAt" TIMESTAMP(3),
    "purgedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicPatient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicConsent" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "kind" "ClinicConsentKind" NOT NULL,
    "version" INTEGER NOT NULL,
    "method" "ClinicConsentMethod" NOT NULL,
    "givenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedBy" TEXT NOT NULL,
    "note" TEXT,
    "withdrawnAt" TIMESTAMP(3),
    "withdrawnBy" TEXT,
    "withdrawReason" TEXT,

    CONSTRAINT "ClinicConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicNote" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "doctorId" TEXT,
    "sealed" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purgedAt" TIMESTAMP(3),

    CONSTRAINT "ClinicNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicAccessLog" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "action" "ClinicAccessAction" NOT NULL,
    "actor" TEXT NOT NULL,
    "userId" TEXT,
    "detail" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicAccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicAccount" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "planId" TEXT,
    "reservationId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicAppointment" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "roomId" TEXT,
    "deviceId" TEXT,
    "serviceId" TEXT,
    "sessionId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "ClinicAppointmentStatus" NOT NULL DEFAULT 'PLANNED',
    "price" DECIMAL(12,2),
    "note" TEXT,
    "cancelReason" TEXT,
    "requestId" TEXT,
    "folioItemId" TEXT,
    "arrivedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "noShowAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "statusBy" TEXT,
    "bookedSentAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicAppointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicPlan" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorId" TEXT,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "ClinicPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "discountPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "depositPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "depositAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "validUntil" DATE,
    "quotedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "acceptedBy" TEXT,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "stayReservationId" TEXT,
    "interpreterLanguage" TEXT,
    "interpreterNote" TEXT,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicPlanItem" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "serviceId" TEXT,
    "description" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "taxCategory" TEXT NOT NULL DEFAULT 'OTHER',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ClinicPlanItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicSession" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "ClinicSessionStatus" NOT NULL DEFAULT 'PLANNED',
    "amount" DECIMAL(12,2) NOT NULL,
    "doneAt" TIMESTAMP(3),
    "doneBy" TEXT,
    "folioItemId" TEXT,

    CONSTRAINT "ClinicSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicTransfer" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "direction" "ClinicTransferDirection" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "fromPlace" TEXT NOT NULL,
    "toPlace" TEXT NOT NULL,
    "flightNo" TEXT,
    "price" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "ClinicTransferStatus" NOT NULL DEFAULT 'PLANNED',
    "note" TEXT,
    "folioItemId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClinicSpecialty_hotelId_name_key" ON "ClinicSpecialty"("hotelId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicDevice_hotelId_name_key" ON "ClinicDevice"("hotelId", "name");

-- CreateIndex
CREATE INDEX "ClinicDoctor_hotelId_active_sortOrder_idx" ON "ClinicDoctor"("hotelId", "active", "sortOrder");

-- CreateIndex
CREATE INDEX "ClinicService_hotelId_active_name_idx" ON "ClinicService"("hotelId", "active", "name");

-- CreateIndex
CREATE INDEX "ClinicWorkingHour_doctorId_weekday_idx" ON "ClinicWorkingHour"("doctorId", "weekday");

-- CreateIndex
CREATE INDEX "ClinicScheduleException_doctorId_day_idx" ON "ClinicScheduleException"("doctorId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicPatient_guestId_key" ON "ClinicPatient"("guestId");

-- CreateIndex
CREATE INDEX "ClinicPatient_hotelId_createdAt_idx" ON "ClinicPatient"("hotelId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicPatient_hotelId_fileNo_key" ON "ClinicPatient"("hotelId", "fileNo");

-- CreateIndex
CREATE INDEX "ClinicConsent_patientId_kind_version_idx" ON "ClinicConsent"("patientId", "kind", "version");

-- CreateIndex
CREATE INDEX "ClinicNote_patientId_createdAt_idx" ON "ClinicNote"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "ClinicNote_appointmentId_idx" ON "ClinicNote"("appointmentId");

-- CreateIndex
CREATE INDEX "ClinicAccessLog_hotelId_patientId_at_idx" ON "ClinicAccessLog"("hotelId", "patientId", "at");

-- CreateIndex
CREATE INDEX "ClinicAccessLog_hotelId_at_idx" ON "ClinicAccessLog"("hotelId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicAccount_planId_key" ON "ClinicAccount"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicAccount_reservationId_key" ON "ClinicAccount"("reservationId");

-- CreateIndex
CREATE INDEX "ClinicAccount_hotelId_patientId_idx" ON "ClinicAccount"("hotelId", "patientId");

-- CreateIndex
CREATE INDEX "ClinicAppointment_hotelId_startsAt_idx" ON "ClinicAppointment"("hotelId", "startsAt");

-- CreateIndex
CREATE INDEX "ClinicAppointment_doctorId_startsAt_idx" ON "ClinicAppointment"("doctorId", "startsAt");

-- CreateIndex
CREATE INDEX "ClinicAppointment_patientId_startsAt_idx" ON "ClinicAppointment"("patientId", "startsAt");

-- CreateIndex
CREATE INDEX "ClinicAppointment_hotelId_status_endsAt_idx" ON "ClinicAppointment"("hotelId", "status", "endsAt");

-- CreateIndex
CREATE INDEX "ClinicAppointment_sessionId_idx" ON "ClinicAppointment"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicAppointment_hotelId_requestId_key" ON "ClinicAppointment"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "ClinicPlan_hotelId_status_createdAt_idx" ON "ClinicPlan"("hotelId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ClinicPlan_patientId_createdAt_idx" ON "ClinicPlan"("patientId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicPlan_hotelId_code_key" ON "ClinicPlan"("hotelId", "code");

-- CreateIndex
CREATE INDEX "ClinicPlanItem_planId_sortOrder_idx" ON "ClinicPlanItem"("planId", "sortOrder");

-- CreateIndex
CREATE INDEX "ClinicSession_planId_status_idx" ON "ClinicSession"("planId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicSession_itemId_number_key" ON "ClinicSession"("itemId", "number");

-- CreateIndex
CREATE INDEX "ClinicTransfer_planId_at_idx" ON "ClinicTransfer"("planId", "at");

-- CreateIndex
CREATE INDEX "ClinicTransfer_hotelId_at_idx" ON "ClinicTransfer"("hotelId", "at");

-- AddForeignKey
ALTER TABLE "ClinicSettings" ADD CONSTRAINT "ClinicSettings_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicSpecialty" ADD CONSTRAINT "ClinicSpecialty_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicDevice" ADD CONSTRAINT "ClinicDevice_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicDoctor" ADD CONSTRAINT "ClinicDoctor_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicDoctor" ADD CONSTRAINT "ClinicDoctor_specialtyId_fkey" FOREIGN KEY ("specialtyId") REFERENCES "ClinicSpecialty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicService" ADD CONSTRAINT "ClinicService_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicService" ADD CONSTRAINT "ClinicService_specialtyId_fkey" FOREIGN KEY ("specialtyId") REFERENCES "ClinicSpecialty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicService" ADD CONSTRAINT "ClinicService_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "ClinicDevice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicWorkingHour" ADD CONSTRAINT "ClinicWorkingHour_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "ClinicDoctor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicScheduleException" ADD CONSTRAINT "ClinicScheduleException_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "ClinicDoctor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPatient" ADD CONSTRAINT "ClinicPatient_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPatient" ADD CONSTRAINT "ClinicPatient_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicConsent" ADD CONSTRAINT "ClinicConsent_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "ClinicPatient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicNote" ADD CONSTRAINT "ClinicNote_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "ClinicPatient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicNote" ADD CONSTRAINT "ClinicNote_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "ClinicAppointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicNote" ADD CONSTRAINT "ClinicNote_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "ClinicDoctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAccessLog" ADD CONSTRAINT "ClinicAccessLog_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAccessLog" ADD CONSTRAINT "ClinicAccessLog_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "ClinicPatient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAccount" ADD CONSTRAINT "ClinicAccount_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAccount" ADD CONSTRAINT "ClinicAccount_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "ClinicPatient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAccount" ADD CONSTRAINT "ClinicAccount_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ClinicPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAccount" ADD CONSTRAINT "ClinicAccount_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "ClinicPatient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "ClinicDoctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "ClinicDevice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "ClinicService"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ClinicSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPlan" ADD CONSTRAINT "ClinicPlan_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPlan" ADD CONSTRAINT "ClinicPlan_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "ClinicPatient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPlan" ADD CONSTRAINT "ClinicPlan_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "ClinicDoctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPlan" ADD CONSTRAINT "ClinicPlan_stayReservationId_fkey" FOREIGN KEY ("stayReservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPlanItem" ADD CONSTRAINT "ClinicPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ClinicPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPlanItem" ADD CONSTRAINT "ClinicPlanItem_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "ClinicService"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicSession" ADD CONSTRAINT "ClinicSession_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ClinicPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicSession" ADD CONSTRAINT "ClinicSession_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ClinicPlanItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicTransfer" ADD CONSTRAINT "ClinicTransfer_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ClinicPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ══════════════════ Veritabanı kuralları (Prisma ifade edemez) ══════════════════

-- Ayar aralıkları.
ALTER TABLE "ClinicSettings" ADD CONSTRAINT "ClinicSettings_valid" CHECK (
  "slotMinutes" IN (5, 10, 15, 20, 30, 60)
  AND "dayStartMinute" BETWEEN 0 AND 1380 AND "dayEndMinute" BETWEEN 60 AND 1440 AND "dayEndMinute" > "dayStartMinute"
  AND "reminderHours" BETWEEN 0 AND 168 AND "noShowGraceMinutes" BETWEEN 0 AND 1440 AND "noShowFee" >= 0
  AND "depositPct" BETWEEN 0 AND 100 AND "quoteValidDays" BETWEEN 1 AND 365
  AND "retentionYears" BETWEEN 1 AND 100 AND "consentVersion" >= 1);

-- Çalışma saati: hafta günü 1–7, dilim gün içinde.
ALTER TABLE "ClinicWorkingHour" ADD CONSTRAINT "ClinicWorkingHour_valid" CHECK (
  "weekday" BETWEEN 1 AND 7 AND "startMinute" >= 0 AND "endMinute" <= 1440 AND "endMinute" > "startMinute");

-- İstisna: izin saatsiz (bütün gün) ya da aralıklı; ek çalışma her zaman aralıklı.
ALTER TABLE "ClinicScheduleException" ADD CONSTRAINT "ClinicScheduleException_valid" CHECK (
  ("startMinute" IS NULL AND "endMinute" IS NULL AND "kind" = 'OFF')
  OR ("startMinute" IS NOT NULL AND "endMinute" IS NOT NULL AND "startMinute" >= 0 AND "endMinute" <= 1440 AND "endMinute" > "startMinute"));

-- Hizmet: süre, fiyat, vergi kategorisi.
ALTER TABLE "ClinicService" ADD CONSTRAINT "ClinicService_valid" CHECK (
  "durationMinutes" BETWEEN 5 AND 600 AND "price" >= 0
  AND "taxCategory" IN ('ROOM', 'FNB', 'MINIBAR', 'LAUNDRY', 'SPA', 'OTHER'));

-- Randevu: aralık ve fiyat.
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_valid" CHECK (
  "endsAt" > "startsAt" AND ("price" IS NULL OR "price" >= 0));

-- Aynı hekim / muayene odası / cihaz aynı ana iki açık randevuya verilemez (iptal ve gelmedi yer tutmaz).
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_no_doctor_overlap"
  EXCLUDE USING gist ("doctorId" WITH =, tsrange("startsAt", "endsAt", '[)') WITH &&)
  WHERE ("status" NOT IN ('CANCELLED', 'NO_SHOW'));
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_no_room_overlap"
  EXCLUDE USING gist ("roomId" WITH =, tsrange("startsAt", "endsAt", '[)') WITH &&)
  WHERE ("roomId" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW'));
ALTER TABLE "ClinicAppointment" ADD CONSTRAINT "ClinicAppointment_no_device_overlap"
  EXCLUDE USING gist ("deviceId" WITH =, tsrange("startsAt", "endsAt", '[)') WITH &&)
  WHERE ("deviceId" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW'));

-- Plan: yüzdeler, tutarlar; depozito toplamı aşamaz.
ALTER TABLE "ClinicPlan" ADD CONSTRAINT "ClinicPlan_valid" CHECK (
  "discountPct" BETWEEN 0 AND 100 AND "depositPct" BETWEEN 0 AND 100
  AND "subtotal" >= 0 AND "total" >= 0 AND "depositAmount" >= 0 AND "depositAmount" <= "total");

ALTER TABLE "ClinicPlanItem" ADD CONSTRAINT "ClinicPlanItem_valid" CHECK (
  "sessions" BETWEEN 1 AND 100 AND "unitPrice" >= 0
  AND "taxCategory" IN ('ROOM', 'FNB', 'MINIBAR', 'LAUNDRY', 'SPA', 'OTHER'));

ALTER TABLE "ClinicSession" ADD CONSTRAINT "ClinicSession_valid" CHECK ("number" >= 1 AND "amount" >= 0);

ALTER TABLE "ClinicTransfer" ADD CONSTRAINT "ClinicTransfer_valid" CHECK ("price" >= 0);

ALTER TABLE "ClinicConsent" ADD CONSTRAINT "ClinicConsent_valid" CHECK ("version" >= 1);
