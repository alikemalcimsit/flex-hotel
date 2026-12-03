-- Modül 69: göç sihirbazı (proje, yüklenen satırlar, kod eşlemeleri, aktarılan kayıtlar) + rezervasyon kaynağı "Göç".
-- CreateEnum
CREATE TYPE "MigrationStatus" AS ENUM ('DRAFT', 'VALIDATING', 'VALIDATED', 'IMPORTING', 'IMPORTED', 'COMMITTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MigrationEntity" AS ENUM ('GUESTS', 'RESERVATIONS');

-- AlterEnum
ALTER TYPE "ReservationSource" ADD VALUE 'MIGRATION';

-- CreateTable
CREATE TABLE "MigrationProject" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'GENERIC',
    "status" "MigrationStatus" NOT NULL DEFAULT 'DRAFT',
    "report" JSONB,
    "reconciliation" JSONB,
    "jobId" TEXT,
    "createdBy" TEXT NOT NULL,
    "committedBy" TEXT,
    "committedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MigrationProject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MigrationRow" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entity" "MigrationEntity" NOT NULL,
    "rowIndex" INTEGER NOT NULL,
    "sourceRef" TEXT,
    "data" JSONB NOT NULL,
    "status" TEXT,
    "errors" JSONB,
    "note" TEXT,
    "targetId" TEXT,
    "fileName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MigrationRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MigrationMapping" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "sourceCode" TEXT NOT NULL,
    "target" TEXT,

    CONSTRAINT "MigrationMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MigrationRecord" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entity" "MigrationEntity" NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MigrationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MigrationProject_hotelId_createdAt_idx" ON "MigrationProject"("hotelId", "createdAt");

-- CreateIndex
CREATE INDEX "MigrationRow_projectId_entity_status_idx" ON "MigrationRow"("projectId", "entity", "status");

-- CreateIndex
CREATE INDEX "MigrationRow_projectId_entity_sourceRef_idx" ON "MigrationRow"("projectId", "entity", "sourceRef");

-- CreateIndex
CREATE UNIQUE INDEX "MigrationRow_projectId_entity_rowIndex_key" ON "MigrationRow"("projectId", "entity", "rowIndex");

-- CreateIndex
CREATE UNIQUE INDEX "MigrationMapping_projectId_domain_sourceCode_key" ON "MigrationMapping"("projectId", "domain", "sourceCode");

-- CreateIndex
CREATE UNIQUE INDEX "MigrationRecord_projectId_entity_sourceRef_key" ON "MigrationRecord"("projectId", "entity", "sourceRef");

-- AddForeignKey
ALTER TABLE "MigrationProject" ADD CONSTRAINT "MigrationProject_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MigrationRow" ADD CONSTRAINT "MigrationRow_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "MigrationProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MigrationMapping" ADD CONSTRAINT "MigrationMapping_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "MigrationProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MigrationRecord" ADD CONSTRAINT "MigrationRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "MigrationProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
