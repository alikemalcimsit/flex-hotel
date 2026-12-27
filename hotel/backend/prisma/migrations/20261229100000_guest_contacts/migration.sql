-- Misafirin adresleri, ek telefon / e-postaları ve kontak kişi işareti (107, paket C).

CREATE TYPE "GuestAddressKind" AS ENUM ('HOME', 'WORK', 'BILLING', 'OTHER');
CREATE TYPE "GuestContactKind" AS ENUM ('PHONE', 'EMAIL');

ALTER TABLE "Guest"
  ADD COLUMN "isContactPerson" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "company" TEXT,
  ADD COLUMN "jobTitle" TEXT;

CREATE TABLE "GuestAddress" (
  "id" TEXT NOT NULL,
  "hotelId" TEXT NOT NULL,
  "guestId" TEXT NOT NULL,
  "kind" "GuestAddressKind" NOT NULL,
  "position" INTEGER NOT NULL,
  "companyName" TEXT,
  "taxOffice" TEXT,
  "taxNumber" TEXT,
  "street" TEXT NOT NULL,
  "district" TEXT,
  "city" TEXT NOT NULL,
  "postalCode" TEXT,
  "country" TEXT NOT NULL,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GuestAddress_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GuestAddress_position_range" CHECK ("position" >= 0),
  CONSTRAINT "GuestAddress_country_code" CHECK ("country" ~ '^[A-Z]{2}$')
);

CREATE TABLE "GuestContact" (
  "id" TEXT NOT NULL,
  "hotelId" TEXT NOT NULL,
  "guestId" TEXT NOT NULL,
  "kind" "GuestContactKind" NOT NULL,
  "position" INTEGER NOT NULL,
  "value" TEXT NOT NULL,
  "matchKey" TEXT,
  "label" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GuestContact_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GuestContact_position_range" CHECK ("position" >= 0)
);

CREATE INDEX "GuestAddress_hotelId_guestId_position_idx" ON "GuestAddress"("hotelId", "guestId", "position");
CREATE UNIQUE INDEX "GuestContact_guestId_kind_value_key" ON "GuestContact"("guestId", "kind", "value");
CREATE INDEX "GuestContact_hotelId_kind_matchKey_idx" ON "GuestContact"("hotelId", "kind", "matchKey");
CREATE INDEX "Guest_hotelId_contactPerson_idx" ON "Guest"("hotelId", "company") WHERE "isContactPerson" AND "deletedAt" IS NULL;

ALTER TABLE "GuestAddress" ADD CONSTRAINT "GuestAddress_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GuestAddress" ADD CONSTRAINT "GuestAddress_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GuestContact" ADD CONSTRAINT "GuestContact_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GuestContact" ADD CONSTRAINT "GuestContact_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
