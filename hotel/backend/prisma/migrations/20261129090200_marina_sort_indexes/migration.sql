-- Modül 67: bağlama yerlerinin doğal sırası (A-2 < A-10). Liste, sayaç turu ve iskele planı bu anahtarla sıralanır
-- ve sayfalanır; iskele kodu değişince servis anahtarı da yeniler.
ALTER TABLE "MarinaBerth" ADD COLUMN "sortKey" TEXT NOT NULL;

CREATE INDEX "MarinaBerth_hotelId_deletedAt_sortKey_idx" ON "MarinaBerth"("hotelId", "deletedAt", "sortKey");

-- Sözleşme listesi (en yeni önce, süzgeçsiz) ve kara hizmeti listesi (plan gününe göre, durum süzgeçsiz).
CREATE INDEX "MarinaContract_hotelId_createdAt_idx" ON "MarinaContract"("hotelId", "createdAt");

CREATE INDEX "MarinaServiceOrder_hotelId_plannedFor_idx" ON "MarinaServiceOrder"("hotelId", "plannedFor");
