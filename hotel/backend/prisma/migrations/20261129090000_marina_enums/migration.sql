-- Modül 67: marina — yeni enum değerleri (tablolardan ayrı migration: ADD VALUE aynı işlemde kullanılamaz).
ALTER TYPE "FolioItemSource" ADD VALUE 'MARINA';
ALTER TYPE "HotelVertical" ADD VALUE 'MARINA';
ALTER TYPE "StaffAlertKind" ADD VALUE 'MARINA';
