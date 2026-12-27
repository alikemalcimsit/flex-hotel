-- Gelir raporunda pazar bölümü kırılımı (paket A): gün özetine pazar bölümü eklenir.
-- Özet, kaynak veriden (gece, folyo kalemi) hesaplanan bir tablodur: eski satırların bölümü bilinmediği için özet boşaltılır,
-- saatlik iş yeniden hesaplar. O ana kadar rapor bu günleri canlı okur (sonuç aynıdır).
DELETE FROM "RevenueStatDay";
DELETE FROM "RevenueDayStat";

DROP INDEX "RevenueDayStat_hotelId_day_roomTypeId_source_currency_key";
ALTER TABLE "RevenueDayStat" ADD COLUMN "marketSegment" "MarketSegment" NOT NULL;
CREATE UNIQUE INDEX "RevenueDayStat_day_key" ON "RevenueDayStat"("hotelId", "day", "roomTypeId", "source", "marketSegment", "currency");
