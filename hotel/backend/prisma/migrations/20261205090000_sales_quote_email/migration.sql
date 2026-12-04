-- Modül 36: teklif e-postayla gönderilir (PDF ekli). Ek gönderim anında üretilir; satırda yalnız başvurusu tutulur.
ALTER TYPE "NotificationSource" ADD VALUE IF NOT EXISTS 'SALES_QUOTE';
ALTER TABLE "Notification" ADD COLUMN "attachment" JSONB;
