-- Oda paylaşımı (107, paket C): "bu oda bu cihazda açık mı" sorgusu oda numarasıyla arar.
CREATE INDEX "DeviceCommand_deviceId_roomNumber_createdAt_idx" ON "DeviceCommand"("deviceId", "roomNumber", "createdAt");
