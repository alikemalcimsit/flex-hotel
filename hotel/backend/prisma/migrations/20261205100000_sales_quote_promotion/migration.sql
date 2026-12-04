-- Modül 36: teklif doğrudan satıştaki otomatik promosyonu kilitler (en avantajlısı); adı ve indirim toplamı saklanır.
ALTER TABLE "Quote" ADD COLUMN "discountTotal" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "Quote" ADD COLUMN "promotionName" TEXT;
