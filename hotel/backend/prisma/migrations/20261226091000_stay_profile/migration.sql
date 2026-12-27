-- Paket A (otelci geri bildirimi): VIP seviyesi, sorunlu işareti, geldiği ülke, dil, üyelikler; rezervasyonda pazar
-- bölümü, ödeme şekli, voucher, tahmini saatler ve aşamalı uyarılar; oda ücretini ödeyen acentenin folyosu.

-- CreateEnum
CREATE TYPE "MarketSegment" AS ENUM ('INDIVIDUAL', 'WALK_IN', 'CORPORATE', 'TOUR', 'GROUP', 'CONGRESS', 'ONLINE', 'GOVERNMENT', 'LONG_STAY', 'COMPLIMENTARY', 'HOUSE_USE', 'OTHER');

-- CreateEnum
CREATE TYPE "ReservationAlertStage" AS ENUM ('RESERVATION', 'CHECK_IN', 'IN_HOUSE', 'CHECK_OUT');

-- AlterTable
ALTER TABLE "Agency" ADD COLUMN     "paysRoomOnAccount" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Folio" ADD COLUMN     "payerAgencyId" TEXT;

-- AlterTable
ALTER TABLE "Guest" ADD COLUMN     "language" TEXT,
ADD COLUMN     "memberships" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "problemAt" TIMESTAMP(3),
ADD COLUMN     "problemBy" TEXT,
ADD COLUMN     "problemReason" TEXT,
ADD COLUMN     "residenceCountry" TEXT,
ADD COLUMN     "vipLevel" INTEGER;

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "agencyReservationNo" TEXT,
ADD COLUMN     "expectedArrivalTime" TEXT,
ADD COLUMN     "expectedDepartureTime" TEXT,
ADD COLUMN     "marketSegment" "MarketSegment" NOT NULL DEFAULT 'INDIVIDUAL',
ADD COLUMN     "plannedPayment" "PaymentMethod",
ADD COLUMN     "vipLevel" INTEGER,
ADD COLUMN     "voucherKey" TEXT,
ADD COLUMN     "voucherNo" TEXT;

-- CreateTable
CREATE TABLE "ReservationAlert" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "stages" "ReservationAlertStage"[],
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,

    CONSTRAINT "ReservationAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReservationAlert_hotelId_reservationId_closedAt_createdAt_idx" ON "ReservationAlert"("hotelId", "reservationId", "closedAt", "createdAt");

-- CreateIndex
CREATE INDEX "Folio_payerAgencyId_idx" ON "Folio"("payerAgencyId");

-- CreateIndex
CREATE INDEX "Reservation_hotelId_marketSegment_checkIn_id_idx" ON "Reservation"("hotelId", "marketSegment", "checkIn", "id");

-- CreateIndex
CREATE INDEX "Reservation_agencyId_voucherKey_idx" ON "Reservation"("agencyId", "voucherKey");

-- CreateIndex
CREATE INDEX "Reservation_voucherKey_trgm_idx" ON "Reservation" USING GIN ("voucherKey" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Reservation_agencyReservationNo_trgm_idx" ON "Reservation" USING GIN ("agencyReservationNo" gin_trgm_ops);

-- AddForeignKey
ALTER TABLE "ReservationAlert" ADD CONSTRAINT "ReservationAlert_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationAlert" ADD CONSTRAINT "ReservationAlert_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_payerAgencyId_fkey" FOREIGN KEY ("payerAgencyId") REFERENCES "Agency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Kurallar (uygulama da denetler).
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_vipLevel_check" CHECK ("vipLevel" BETWEEN 1 AND 3);
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_vipLevel_check" CHECK ("vipLevel" BETWEEN 1 AND 3);
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_expected_times_check" CHECK (
  ("expectedArrivalTime" IS NULL OR "expectedArrivalTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("expectedDepartureTime" IS NULL OR "expectedDepartureTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);

-- Konaklamada en fazla bir açık acente folyosu (iki ekrandan aynı anda giriş yapılsa da).
CREATE UNIQUE INDEX "Folio_open_agency_key" ON "Folio"("reservationId") WHERE "payerAgencyId" IS NOT NULL AND "status" = 'OPEN' AND "deletedAt" IS NULL;

-- Misafir türü süzgeci: VIP ve sorunlu kartlar bütün kartların küçük bir bölümü.
CREATE INDEX "Guest_hotelId_vip_idx" ON "Guest"("hotelId", "updatedAt" DESC) WHERE "vipLevel" IS NOT NULL AND "deletedAt" IS NULL;
CREATE INDEX "Guest_hotelId_problem_idx" ON "Guest"("hotelId", "updatedAt" DESC) WHERE "problemAt" IS NOT NULL AND "deletedAt" IS NULL;

-- Eski "VIP" ve "Sorunlu" etiketleri kendi alanlarına taşınır (contracts `splitStandingTags` ile aynı karşılaştırma).
-- Eski etikette seviye yoktu: en alt seviye (3). Sebep de yoktu: boş kalır, otel kartta yazar.
UPDATE "Guest" g
   SET "vipLevel" = CASE WHEN k."vip" THEN 3 ELSE g."vipLevel" END,
       "problemAt" = CASE WHEN k."problem" THEN CURRENT_TIMESTAMP ELSE g."problemAt" END,
       "tags" = k."rest"
  FROM (
    SELECT x."id",
           bool_or(lower(translate(btrim(t."tag"), 'Iİı', 'iii')) = 'vip') AS "vip",
           bool_or(lower(translate(btrim(t."tag"), 'Iİı', 'iii')) = 'sorunlu') AS "problem",
           COALESCE(array_agg(t."tag" ORDER BY t."ord") FILTER (WHERE lower(translate(btrim(t."tag"), 'Iİı', 'iii')) NOT IN ('vip', 'sorunlu')), '{}') AS "rest"
      FROM "Guest" x, unnest(x."tags") WITH ORDINALITY AS t("tag", "ord")
     GROUP BY x."id"
  ) k
 WHERE k."id" = g."id" AND (k."vip" OR k."problem");

-- Pazar bölümü geçmişe de yazılır (contracts `defaultMarketSegment` ile aynı sıra). Modüllerin açtığı konaklamalar
-- (kira, yurt, bağlama = uzun konaklama; devremülk ve klinik = diğer) sıfır fiyatlı da olsa "ücretsiz oda" sayılmaz.
UPDATE "Reservation" r
   SET "marketSegment" = (CASE
     WHEN EXISTS (SELECT 1 FROM "Lease" x WHERE x."reservationId" = r."id")
       OR EXISTS (SELECT 1 FROM "DormEnrollment" x WHERE x."reservationId" = r."id")
       OR EXISTS (SELECT 1 FROM "MarinaContract" x WHERE x."reservationId" = r."id") THEN 'LONG_STAY'
     WHEN EXISTS (SELECT 1 FROM "TimeshareUsage" x WHERE x."reservationId" = r."id")
       OR EXISTS (SELECT 1 FROM "TimesharePointsBooking" x WHERE x."reservationId" = r."id")
       OR EXISTS (SELECT 1 FROM "ClinicAccount" x WHERE x."reservationId" = r."id")
       OR EXISTS (SELECT 1 FROM "ClinicPlan" x WHERE x."stayReservationId" = r."id") THEN 'OTHER'
     WHEN r."priceMode" = 'MANUAL' AND r."totalPrice" = 0 AND r."source" <> 'MIGRATION' THEN 'COMPLIMENTARY'
     WHEN r."agencyId" IS NOT NULL OR r."source" = 'AGENCY' THEN 'TOUR'
     WHEN r."groupId" IS NOT NULL THEN 'GROUP'
     WHEN r."source" IN ('OTA', 'WIDGET') THEN 'ONLINE'
     ELSE 'INDIVIDUAL'
   END)::"MarketSegment";

-- Online check-in'de yazılan geliş saati rezervasyona taşınır: kat hizmetleri tek yere bakar.
UPDATE "Reservation" r
   SET "expectedArrivalTime" = c."arrivalTime"
  FROM (
    SELECT DISTINCT ON (o."reservationId") o."reservationId", o."arrivalTime"
      FROM "OnlineCheckin" o
     WHERE o."arrivalTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     ORDER BY o."reservationId", o."submittedAt" DESC
  ) c
 WHERE c."reservationId" = r."id";

-- Resepsiyonda geçerli promosyon walk-in'de de geçerlidir (walk-in bugüne dek "Resepsiyon" diye açılıyordu).
UPDATE "Promotion" SET "sources" = "sources" || ARRAY['WALK_IN']::"ReservationSource"[]
 WHERE 'UI' = ANY("sources") AND NOT 'WALK_IN' = ANY("sources");
