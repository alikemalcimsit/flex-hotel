-- Modül 38 kalanı: ürün görseli (ürün başına tek) ve herkese açık QR menü anahtarı.

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "imageBytes" INTEGER,
ADD COLUMN     "imageContentType" TEXT,
ADD COLUMN     "imageId" TEXT,
ADD COLUMN     "imageThumbBytes" INTEGER,
ADD COLUMN     "imageUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "imageUpdatedBy" TEXT;

-- AlterTable
ALTER TABLE "PosSettings" ADD COLUMN     "publicMenuEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "MenuItem_imageId_key" ON "MenuItem"("imageId");

-- Görsel alanları birlikte dolu ya da birlikte boş; tür yalnızca JPEG / WebP, boyutlar pozitif.
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_image" CHECK (
  ("imageId" IS NULL AND "imageContentType" IS NULL AND "imageBytes" IS NULL AND "imageThumbBytes" IS NULL AND "imageUpdatedAt" IS NULL AND "imageUpdatedBy" IS NULL)
  OR ("imageId" IS NOT NULL AND "imageContentType" IN ('image/jpeg', 'image/webp') AND "imageBytes" > 0 AND "imageThumbBytes" > 0 AND "imageUpdatedAt" IS NOT NULL AND "imageUpdatedBy" IS NOT NULL)
);
