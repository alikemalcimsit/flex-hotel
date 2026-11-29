-- Modül 65: öğrenci yurdu (ilk dikey paket). Yatak = çekirdeğin odası; dönemlik kayıt = rezervasyon + taksit planı.

-- CreateEnum
CREATE TYPE "HotelVertical" AS ENUM ('HOTEL', 'DORMITORY');

-- CreateEnum
CREATE TYPE "DormRoomGender" AS ENUM ('FEMALE', 'MALE', 'MIXED');

-- CreateEnum
CREATE TYPE "DormGuardianRelation" AS ENUM ('MOTHER', 'FATHER', 'GUARDIAN', 'SIBLING', 'RELATIVE', 'OTHER');

-- CreateEnum
CREATE TYPE "DormClassYear" AS ENUM ('PREP', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6', 'MASTERS', 'PHD', 'HIGH_SCHOOL', 'OTHER');

-- CreateEnum
CREATE TYPE "DormTermStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "DormPresence" AS ENUM ('IN', 'OUT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "DormAccessDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "DormAccessMethod" AS ENUM ('CARD', 'MANUAL', 'API');

-- CreateEnum
CREATE TYPE "DormAccessResult" AS ENUM ('ALLOWED', 'DENIED');

-- CreateEnum
CREATE TYPE "DormMealType" AS ENUM ('BREAKFAST', 'LUNCH', 'DINNER');

-- AlterTable
ALTER TABLE "Hotel" ADD COLUMN     "vertical" "HotelVertical" NOT NULL DEFAULT 'HOTEL';

-- AlterTable
ALTER TABLE "Room" ADD COLUMN     "bedLabel" TEXT,
ADD COLUMN     "dormRoomId" TEXT;

-- CreateTable
CREATE TABLE "DormRoom" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "floor" INTEGER NOT NULL DEFAULT 1,
    "block" TEXT,
    "gender" "DormRoomGender" NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "DormRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormStudent" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "school" TEXT NOT NULL,
    "department" TEXT,
    "studentNo" TEXT,
    "classYear" "DormClassYear",
    "cardUid" TEXT,
    "dietNote" TEXT,
    "notes" TEXT,
    "presence" "DormPresence" NOT NULL DEFAULT 'UNKNOWN',
    "presenceAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "DormStudent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormGuardian" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "relation" "DormGuardianRelation" NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DormGuardian_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormTerm" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "boardType" "BoardType" NOT NULL DEFAULT 'HB',
    "installmentCount" INTEGER NOT NULL DEFAULT 1,
    "firstDueDate" DATE NOT NULL,
    "intervalMonths" INTEGER NOT NULL DEFAULT 1,
    "status" "DormTermStatus" NOT NULL DEFAULT 'OPEN',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DormTerm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormTermFee" (
    "id" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "roomTypeId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "DormTermFee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormEnrollment" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "feeAmount" DECIMAL(12,2) NOT NULL,
    "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discountReason" TEXT,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DormEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormInstallment" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DormInstallment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormAccessLog" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "studentId" TEXT,
    "direction" "DormAccessDirection",
    "result" "DormAccessResult" NOT NULL,
    "denyReason" TEXT,
    "method" "DormAccessMethod" NOT NULL,
    "cardUid" TEXT,
    "gate" TEXT,
    "note" TEXT,
    "late" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedBy" TEXT NOT NULL,

    CONSTRAINT "DormAccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormLeave" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "destination" TEXT,
    "guardianInformed" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "DormLeave_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormMeal" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "meal" "DormMealType" NOT NULL,
    "items" TEXT[],
    "calories" INTEGER,
    "note" TEXT,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DormMeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DormSettings" (
    "hotelId" TEXT NOT NULL,
    "curfewTime" TEXT NOT NULL DEFAULT '23:00',
    "lateGraceMinutes" INTEGER NOT NULL DEFAULT 0,
    "curfewAlert" BOOLEAN NOT NULL DEFAULT true,
    "overdueAlert" BOOLEAN NOT NULL DEFAULT true,
    "lastCurfewAt" TIMESTAMP(3),
    "lastOverdueDay" DATE,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DormSettings_pkey" PRIMARY KEY ("hotelId")
);

-- CreateIndex
CREATE INDEX "DormRoom_hotelId_deletedAt_number_idx" ON "DormRoom"("hotelId", "deletedAt", "number");

-- CreateIndex
CREATE INDEX "DormRoom_hotelId_gender_idx" ON "DormRoom"("hotelId", "gender");

-- CreateIndex
CREATE UNIQUE INDEX "DormStudent_guestId_key" ON "DormStudent"("guestId");

-- CreateIndex
CREATE INDEX "DormStudent_hotelId_deletedAt_createdAt_idx" ON "DormStudent"("hotelId", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "DormStudent_hotelId_presence_idx" ON "DormStudent"("hotelId", "presence");

-- CreateIndex
CREATE INDEX "DormGuardian_studentId_idx" ON "DormGuardian"("studentId");

-- CreateIndex
CREATE INDEX "DormGuardian_hotelId_phone_idx" ON "DormGuardian"("hotelId", "phone");

-- CreateIndex
CREATE INDEX "DormTerm_hotelId_startDate_idx" ON "DormTerm"("hotelId", "startDate");

-- CreateIndex
CREATE INDEX "DormTerm_hotelId_status_startDate_idx" ON "DormTerm"("hotelId", "status", "startDate");

-- CreateIndex
CREATE INDEX "DormTermFee_roomTypeId_idx" ON "DormTermFee"("roomTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "DormTermFee_termId_roomTypeId_key" ON "DormTermFee"("termId", "roomTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "DormEnrollment_reservationId_key" ON "DormEnrollment"("reservationId");

-- CreateIndex
CREATE INDEX "DormEnrollment_hotelId_termId_createdAt_idx" ON "DormEnrollment"("hotelId", "termId", "createdAt");

-- CreateIndex
CREATE INDEX "DormEnrollment_studentId_createdAt_idx" ON "DormEnrollment"("studentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DormEnrollment_hotelId_requestId_key" ON "DormEnrollment"("hotelId", "requestId");

-- CreateIndex
CREATE INDEX "DormInstallment_hotelId_dueDate_idx" ON "DormInstallment"("hotelId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "DormInstallment_enrollmentId_seq_key" ON "DormInstallment"("enrollmentId", "seq");

-- CreateIndex
CREATE INDEX "DormAccessLog_hotelId_at_idx" ON "DormAccessLog"("hotelId", "at");

-- CreateIndex
CREATE INDEX "DormAccessLog_studentId_at_idx" ON "DormAccessLog"("studentId", "at");

-- CreateIndex
CREATE INDEX "DormAccessLog_hotelId_result_at_idx" ON "DormAccessLog"("hotelId", "result", "at");

-- CreateIndex
CREATE INDEX "DormLeave_hotelId_startsAt_endsAt_idx" ON "DormLeave"("hotelId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "DormLeave_studentId_startsAt_idx" ON "DormLeave"("studentId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "DormMeal_hotelId_date_meal_key" ON "DormMeal"("hotelId", "date", "meal");

-- CreateIndex
CREATE INDEX "Room_dormRoomId_idx" ON "Room"("dormRoomId");

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_dormRoomId_fkey" FOREIGN KEY ("dormRoomId") REFERENCES "DormRoom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormRoom" ADD CONSTRAINT "DormRoom_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormStudent" ADD CONSTRAINT "DormStudent_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormStudent" ADD CONSTRAINT "DormStudent_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormGuardian" ADD CONSTRAINT "DormGuardian_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormGuardian" ADD CONSTRAINT "DormGuardian_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "DormStudent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormTerm" ADD CONSTRAINT "DormTerm_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormTermFee" ADD CONSTRAINT "DormTermFee_termId_fkey" FOREIGN KEY ("termId") REFERENCES "DormTerm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormTermFee" ADD CONSTRAINT "DormTermFee_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormEnrollment" ADD CONSTRAINT "DormEnrollment_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormEnrollment" ADD CONSTRAINT "DormEnrollment_termId_fkey" FOREIGN KEY ("termId") REFERENCES "DormTerm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormEnrollment" ADD CONSTRAINT "DormEnrollment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "DormStudent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormEnrollment" ADD CONSTRAINT "DormEnrollment_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormInstallment" ADD CONSTRAINT "DormInstallment_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormInstallment" ADD CONSTRAINT "DormInstallment_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "DormEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormAccessLog" ADD CONSTRAINT "DormAccessLog_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormAccessLog" ADD CONSTRAINT "DormAccessLog_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "DormStudent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormLeave" ADD CONSTRAINT "DormLeave_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormLeave" ADD CONSTRAINT "DormLeave_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "DormStudent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormMeal" ADD CONSTRAINT "DormMeal_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DormSettings" ADD CONSTRAINT "DormSettings_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────── Prisma'nın ifade edemediği kurallar ───────────────

-- Yurt odası numarası tesiste tekil (silinen oda numarası yeniden kullanılabilir).
CREATE UNIQUE INDEX "DormRoom_hotelId_number_active_key" ON "DormRoom" ("hotelId", "number") WHERE "deletedAt" IS NULL;
-- Bir odada aynı harfte iki yatak olmaz.
CREATE UNIQUE INDEX "Room_dormRoomId_bedLabel_active_key" ON "Room" ("dormRoomId", "bedLabel") WHERE "deletedAt" IS NULL AND "dormRoomId" IS NOT NULL;
ALTER TABLE "Room" ADD CONSTRAINT "Room_bedLabel" CHECK (("dormRoomId" IS NULL AND "bedLabel" IS NULL) OR ("dormRoomId" IS NOT NULL AND "bedLabel" ~ '^[A-L]$'));
-- Giriş kartı tesiste tek öğrencinin.
CREATE UNIQUE INDEX "DormStudent_hotelId_cardUid_active_key" ON "DormStudent" ("hotelId", "cardUid") WHERE "cardUid" IS NOT NULL AND "deletedAt" IS NULL;
-- Öğrencinin tek "ilk aranacak" velisi.
CREATE UNIQUE INDEX "DormGuardian_studentId_primary_key" ON "DormGuardian" ("studentId") WHERE "isPrimary";

ALTER TABLE "DormTerm" ADD CONSTRAINT "DormTerm_dates" CHECK ("endDate" > "startDate" AND "firstDueDate" < "endDate");
ALTER TABLE "DormTerm" ADD CONSTRAINT "DormTerm_plan" CHECK ("installmentCount" BETWEEN 1 AND 12 AND "intervalMonths" BETWEEN 1 AND 6);
ALTER TABLE "DormTermFee" ADD CONSTRAINT "DormTermFee_amount" CHECK ("amount" >= 0);
ALTER TABLE "DormEnrollment" ADD CONSTRAINT "DormEnrollment_amounts" CHECK ("feeAmount" >= 0 AND "discountAmount" >= 0 AND "discountAmount" <= "feeAmount");
ALTER TABLE "DormInstallment" ADD CONSTRAINT "DormInstallment_amount" CHECK ("amount" >= 0 AND "seq" >= 1);
-- Geçen kayıt öğrenciyi ve yönü taşır; reddedilen sebebini.
ALTER TABLE "DormAccessLog" ADD CONSTRAINT "DormAccessLog_result" CHECK (
  ("result" = 'ALLOWED' AND "studentId" IS NOT NULL AND "direction" IS NOT NULL AND "denyReason" IS NULL)
  OR ("result" = 'DENIED' AND "denyReason" IS NOT NULL)
);
ALTER TABLE "DormLeave" ADD CONSTRAINT "DormLeave_range" CHECK ("endsAt" > "startsAt");
ALTER TABLE "DormMeal" ADD CONSTRAINT "DormMeal_items" CHECK (cardinality("items") BETWEEN 1 AND 12);
ALTER TABLE "DormSettings" ADD CONSTRAINT "DormSettings_values" CHECK ("curfewTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "lateGraceMinutes" BETWEEN 0 AND 120);
