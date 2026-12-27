-- Folyo ve çıkış (paket B, otelci geri bildirimi). Yeni enum değerleri ayrı migration'da: PostgreSQL aynı
-- işlemde eklenen değeri kısıtta kullandırmaz.

-- Planlı hizmet günü gelince folyoya işlenir.
ALTER TYPE "FolioItemSource" ADD VALUE 'PLANNED_SERVICE';

-- Misafir adına kasadan ödenen para (paid out): kasadan çıkar, misafirin borcuna yazılır.
ALTER TYPE "PaymentKind" ADD VALUE 'PAID_OUT';
