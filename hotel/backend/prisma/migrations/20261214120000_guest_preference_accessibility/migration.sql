-- Modül 70: tahliye listesinde gösterilen özel ihtiyaç (tekerlekli sandalye, görme / işitme, yardımla yürüme...).
ALTER TYPE "GuestPreferenceCategory" ADD VALUE IF NOT EXISTS 'ACCESSIBILITY' BEFORE 'OTHER';
