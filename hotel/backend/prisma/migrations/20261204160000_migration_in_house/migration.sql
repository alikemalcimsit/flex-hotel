-- Modül 69: içerideki konaklamaların aktarımı ve folyoya devir bakiyesi kalemi.
ALTER TYPE "MigrationEntity" ADD VALUE IF NOT EXISTS 'IN_HOUSE';
ALTER TYPE "FolioItemSource" ADD VALUE IF NOT EXISTS 'MIGRATION';
