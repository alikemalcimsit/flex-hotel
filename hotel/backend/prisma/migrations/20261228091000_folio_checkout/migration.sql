-- Folyo ve çıkış (paket B, otelci geri bildirimi): müşteri hesabı ve grup ana hesabı, kalem bölme, planlı hizmet,
-- harcamaya kapatma, misafir adına ödeme.

-- CreateEnum
CREATE TYPE "HouseAccountKind" AS ENUM ('PERSON', 'COMPANY', 'GROUP');

-- ─────────────── Müşteri hesabı ───────────────

-- CreateTable
CREATE TABLE "HouseAccount" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" "HouseAccountKind" NOT NULL DEFAULT 'PERSON',
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "note" TEXT,
    "guestId" TEXT,
    "ledgerAccountId" TEXT,
    "groupId" TEXT,
    "routeTypes" "FolioItemType"[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "HouseAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HouseAccount_groupId_key" ON "HouseAccount"("groupId");

-- CreateIndex
CREATE INDEX "HouseAccount_hotelId_isActive_name_idx" ON "HouseAccount"("hotelId", "isActive", "name");

-- CreateIndex
CREATE INDEX "HouseAccount_guestId_idx" ON "HouseAccount"("guestId");

-- CreateIndex
CREATE INDEX "HouseAccount_ledgerAccountId_idx" ON "HouseAccount"("ledgerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "HouseAccount_hotelId_code_key" ON "HouseAccount"("hotelId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "HouseAccount_hotelId_number_key" ON "HouseAccount"("hotelId", "number");

-- AddForeignKey
ALTER TABLE "HouseAccount" ADD CONSTRAINT "HouseAccount_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseAccount" ADD CONSTRAINT "HouseAccount_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseAccount" ADD CONSTRAINT "HouseAccount_ledgerAccountId_fkey" FOREIGN KEY ("ledgerAccountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseAccount" ADD CONSTRAINT "HouseAccount_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ReservationGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Grup hesabı bir gruba bağlıdır; diğerleri bağlı değildir. Hesap numarası 1'den başlar.
ALTER TABLE "HouseAccount" ADD CONSTRAINT "HouseAccount_group_link" CHECK (("kind" = 'GROUP') = ("groupId" IS NOT NULL));
ALTER TABLE "HouseAccount" ADD CONSTRAINT "HouseAccount_number_positive" CHECK ("number" >= 1);

-- ─────────────── Folyonun sahibi: konaklama ya da müşteri hesabı ───────────────

-- AlterTable
ALTER TABLE "Folio" ADD COLUMN     "houseAccountId" TEXT,
ALTER COLUMN "reservationId" DROP NOT NULL,
ALTER COLUMN "guestId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "FolioItem" ADD COLUMN     "splitFromId" TEXT,
ALTER COLUMN "reservationId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Payment" ALTER COLUMN "reservationId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Folio_houseAccountId_window_key" ON "Folio"("houseAccountId", "window");

-- CreateIndex
CREATE INDEX "FolioItem_splitFromId_idx" ON "FolioItem"("splitFromId");

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_houseAccountId_fkey" FOREIGN KEY ("houseAccountId") REFERENCES "HouseAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioItem" ADD CONSTRAINT "FolioItem_splitFromId_fkey" FOREIGN KEY ("splitFromId") REFERENCES "FolioItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Folyonun tam bir sahibi var; konaklamanın folyosunda ödeyen misafir de var (önceki kural sürer).
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_owner" CHECK (
  ("reservationId" IS NOT NULL) <> ("houseAccountId" IS NOT NULL)
  AND ("reservationId" IS NULL OR "guestId" IS NOT NULL)
);
ALTER TABLE "FolioItem" ADD CONSTRAINT "FolioItem_split_not_self" CHECK ("splitFromId" IS NULL OR "splitFromId" <> "id");

-- ─────────────── Restoran: hesaba yaz ───────────────

-- AlterTable
ALTER TABLE "PosRoomCharge" ADD COLUMN     "houseAccountId" TEXT,
ALTER COLUMN "reservationId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "PosRoomCharge_houseAccountId_idx" ON "PosRoomCharge"("houseAccountId");

-- AddForeignKey
ALTER TABLE "PosRoomCharge" ADD CONSTRAINT "PosRoomCharge_houseAccountId_fkey" FOREIGN KEY ("houseAccountId") REFERENCES "HouseAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PosRoomCharge" ADD CONSTRAINT "PosRoomCharge_owner" CHECK (("reservationId" IS NOT NULL) <> ("houseAccountId" IS NOT NULL));

-- ─────────────── Misafir adına ödeme (paid out) ───────────────

-- Kasadan çıkan para iade gibi eksidir; yalnız nakit ödenir.
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_amount_sign";
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_sign"
  CHECK (("kind" = 'PAYMENT' AND "amount" > 0) OR ("kind" IN ('REFUND', 'PAID_OUT') AND "amount" < 0) OR ("kind" = 'REVERSAL' AND "amount" <> 0));
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_paid_out_cash" CHECK ("kind" <> 'PAID_OUT' OR "method" = 'CASH');

-- ─────────────── Harcamaya kapatma ───────────────

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "chargesBlockedAt" TIMESTAMP(3),
ADD COLUMN     "chargesBlockedBy" TEXT,
ADD COLUMN     "chargesBlockedReason" TEXT;

ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_charges_block_trail" CHECK (
  ("chargesBlockedAt" IS NULL) = ("chargesBlockedBy" IS NULL) AND ("chargesBlockedAt" IS NULL) = ("chargesBlockedReason" IS NULL)
);

-- ─────────────── Planlı hizmet ───────────────

-- CreateTable
CREATE TABLE "StayService" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "type" "FolioItemType" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "weekdays" INTEGER[],
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,

    CONSTRAINT "StayService_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StayService_reservationId_cancelledAt_idx" ON "StayService"("reservationId", "cancelledAt");

-- AddForeignKey
ALTER TABLE "StayService" ADD CONSTRAINT "StayService_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayService" ADD CONSTRAINT "StayService_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StayService" ADD CONSTRAINT "StayService_valid" CHECK (
  "amount" > 0 AND "quantity" BETWEEN 1 AND 999 AND "toDate" >= "fromDate"
  AND "weekdays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]
  AND "type" IN ('FNB', 'MINIBAR', 'LAUNDRY', 'SPA', 'OTHER')
);
ALTER TABLE "StayService" ADD CONSTRAINT "StayService_cancel_trail" CHECK (("cancelledAt" IS NULL) = ("cancelledBy" IS NULL));
