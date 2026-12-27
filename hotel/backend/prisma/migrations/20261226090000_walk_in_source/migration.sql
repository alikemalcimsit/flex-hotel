-- Walk-in: rezervasyonsuz, habersiz gelen misafir (paket A). Yeni enum değeri aynı transaction'da
-- kullanılamaz; kullanan adımlar bir sonraki migration'da.
ALTER TYPE "ReservationSource" ADD VALUE 'WALK_IN' BEFORE 'UI';
