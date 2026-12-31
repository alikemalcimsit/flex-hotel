-- Yüz / parmak iziyle giriş ve uygulama kilidi (modül 73, 2. parça).
CREATE TABLE "UserPasskey" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "signCount" BIGINT NOT NULL DEFAULT 0,
    "isSynced" BOOLEAN NOT NULL DEFAULT false,
    "device" TEXT,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPasskey_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserPasskey_credentialId_key" ON "UserPasskey"("credentialId");
CREATE INDEX "UserPasskey_userId_idx" ON "UserPasskey"("userId");
ALTER TABLE "UserPasskey" ADD CONSTRAINT "UserPasskey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PasskeyChallengeUse" (
    "challenge" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PasskeyChallengeUse_pkey" PRIMARY KEY ("challenge")
);
CREATE INDEX "PasskeyChallengeUse_expiresAt_idx" ON "PasskeyChallengeUse"("expiresAt");

ALTER TABLE "UserSession" ADD COLUMN "passkeyId" TEXT, ADD COLUMN "lockMinutes" INTEGER;
CREATE INDEX "UserSession_passkeyId_idx" ON "UserSession"("passkeyId");
ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_passkeyId_fkey" FOREIGN KEY ("passkeyId") REFERENCES "UserPasskey"("id") ON DELETE SET NULL ON UPDATE CASCADE;
