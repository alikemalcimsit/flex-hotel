-- Fiyatlandırma bu sürümde kapsam dışı: paketten fiyat kuralı ve para birimi kalkar (paket yalnız modül kümesidir).
ALTER TABLE "LicensePackage" DROP CONSTRAINT "LicensePackage_pricing";
ALTER TABLE "LicensePackage" DROP COLUMN "pricing", DROP COLUMN "currency";
