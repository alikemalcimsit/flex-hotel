-- Telefonda internetsiz yapılıp sonra gelen işin numarası (modül 73, 3. parça).
CREATE TABLE "OfflineRequest" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityId" TEXT,
    "entityVersion" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfflineRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OfflineRequest_hotelId_requestId_key" ON "OfflineRequest"("hotelId", "requestId");
CREATE INDEX "OfflineRequest_createdAt_idx" ON "OfflineRequest"("createdAt");
CREATE INDEX "OfflineRequest_userId_idx" ON "OfflineRequest"("userId");
ALTER TABLE "OfflineRequest" ADD CONSTRAINT "OfflineRequest_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OfflineRequest" ADD CONSTRAINT "OfflineRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
