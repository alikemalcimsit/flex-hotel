-- Modül 69: acente kontratlarının aktarımı ve kesme günü (kanal yöneticisi duraklatma).
ALTER TYPE "MigrationEntity" ADD VALUE IF NOT EXISTS 'CONTRACTS';

-- Kesme: projenin durdurduğu kanal bağlantıları (canlıya alınca / proje kapanınca yeniden açılır, tam senkron).
ALTER TABLE "MigrationProject" ADD COLUMN "pausedChannelIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "MigrationProject" ADD COLUMN "cutoverStartedAt" TIMESTAMP(3);
ALTER TABLE "MigrationProject" ADD COLUMN "cutoverStartedBy" TEXT;
