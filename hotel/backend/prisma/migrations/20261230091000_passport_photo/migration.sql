-- KVKK (modül 71): online check-in'de yalnız pasaport fotoğrafı, isteğe bağlı; otel tamamen kapatabilir.
ALTER TABLE "GuestPortalSettings" ADD COLUMN "askPassportPhoto" BOOLEAN NOT NULL DEFAULT true;

-- Kimlik numarası kopyası silinecek formları bulan iş (saatlik) yalnız silinmemişlere bakar.
CREATE INDEX "OnlineCheckin_documentsPurgedAt_arrivalDate_idx" ON "OnlineCheckin"("documentsPurgedAt", "arrivalDate");
