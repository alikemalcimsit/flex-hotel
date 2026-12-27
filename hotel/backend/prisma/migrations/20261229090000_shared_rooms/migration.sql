-- Paylaşımlı oda (107, paket C): iki ayrı rezervasyon aynı odada kalabilir (kongre).
--
-- `shareId` aynı olan rezervasyonlar oda arkadaşıdır. Çifte rezervasyon kısıtı kalkmaz: yalnız aynı paylaşımdakiler
-- birbirini engellemez, odaya dışarıdan kimse giremez.
ALTER TABLE "Reservation" ADD COLUMN "shareId" TEXT;
ALTER TABLE "RoomStaySegment" ADD COLUMN "shareId" TEXT;
-- Odayı o gece paylaşımdaki başka rezervasyon sayıyor: satılan oda bir kez sayılsın.
ALTER TABLE "ReservationNight" ADD COLUMN "shared" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Reservation_shareId_idx" ON "Reservation" ("shareId") WHERE "shareId" IS NOT NULL;

ALTER TABLE "Reservation" DROP CONSTRAINT "Reservation_no_double_booking";
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_no_double_booking" EXCLUDE USING gist (
  "roomId" WITH =,
  (COALESCE("shareId", "id")) WITH <>,
  tsrange(date_trunc('day', COALESCE("roomSince", "checkIn")), date_trunc('day', "checkOut"), '[)') WITH &&
) WHERE ("roomId" IS NOT NULL AND "deletedAt" IS NULL AND "status" IN ('PENDING', 'CONFIRMED', 'CHECKED_IN'));

ALTER TABLE "RoomStaySegment" DROP CONSTRAINT "RoomStaySegment_no_overlap";
ALTER TABLE "RoomStaySegment" ADD CONSTRAINT "RoomStaySegment_no_overlap" EXCLUDE USING gist (
  "roomId" WITH =,
  (COALESCE("shareId", "id")) WITH <>,
  tsrange("startDate", "endDate", '[)') WITH &&
) WHERE ("deletedAt" IS NULL);
