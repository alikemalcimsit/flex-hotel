-- Toplu kişisel veri dosyası indirmek için ikinci bir yetkilinin onayı (modül 71); otel açarsa işler.
ALTER TABLE "HotelSecurityPolicy" ADD COLUMN "exportApproval" BOOLEAN NOT NULL DEFAULT false;
