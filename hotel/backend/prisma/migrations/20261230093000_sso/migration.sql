-- Kurumsal hesapla giriş (modül 71, 3. parça): Google Workspace ve Microsoft Entra.
CREATE TYPE "SsoProvider" AS ENUM ('GOOGLE', 'MICROSOFT');

-- Oturumun hangi hesapla açıldığı; şifreyle açıldıysa boş.
ALTER TABLE "UserSession" ADD COLUMN "ssoProvider" "SsoProvider";

CREATE TABLE "HotelSso" (
    "hotelId" TEXT NOT NULL,
    "googleEnabled" BOOLEAN NOT NULL DEFAULT false,
    "microsoftDomain" TEXT,
    "microsoftTenantId" TEXT,
    "trusted" BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelSso_pkey" PRIMARY KEY ("hotelId")
);
ALTER TABLE "HotelSso" ADD CONSTRAINT "HotelSso_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Alan adı, bulunan kurum kimliği olmadan bir işe yaramaz.
ALTER TABLE "HotelSso" ADD CONSTRAINT "HotelSso_microsoft_pair" CHECK (("microsoftDomain" IS NULL) = ("microsoftTenantId" IS NULL));
-- Açık sağlayıcı yokken "ikinci adımı sorma" kuralı da olmaz.
ALTER TABLE "HotelSso" ADD CONSTRAINT "HotelSso_trusted_needs_provider" CHECK (NOT "trusted" OR "googleEnabled" OR "microsoftDomain" IS NOT NULL);

CREATE TABLE "UserSsoIdentity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "SsoProvider" NOT NULL,
    "subject" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "lastLoginAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserSsoIdentity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserSsoIdentity_userId_provider_key" ON "UserSsoIdentity"("userId", "provider");
CREATE UNIQUE INDEX "UserSsoIdentity_provider_subject_key" ON "UserSsoIdentity"("provider", "subject");
ALTER TABLE "UserSsoIdentity" ADD CONSTRAINT "UserSsoIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
