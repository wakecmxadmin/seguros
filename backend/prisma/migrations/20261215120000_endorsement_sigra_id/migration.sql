-- Processo SIGRA vinculado no momento da averbação (definitiva).
ALTER TABLE "endorsements" ADD COLUMN "sigraId" INTEGER;
CREATE INDEX "endorsements_sigraId_idx" ON "endorsements"("sigraId");
