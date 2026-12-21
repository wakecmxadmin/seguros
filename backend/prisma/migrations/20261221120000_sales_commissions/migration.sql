-- CreateEnum
CREATE TYPE "SalesCommissionTier" AS ENUM ('FINDER', 'CONSULTANT', 'MANAGER', 'DIRECTOR');

-- CreateEnum
CREATE TYPE "SalesCommissionStatus" AS ENUM ('CALCULATED', 'APPROVED', 'PAID');

-- CreateEnum
CREATE TYPE "SalesImportStatus" AS ENUM ('PROCESSING', 'PENDING_LINK', 'COMPLETED', 'ERROR');

-- CreateTable
CREATE TABLE "sales_agents" (
    "id" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "firstName" TEXT,
    "tier" "SalesCommissionTier" NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "cpf" TEXT,
    "invoiceLegalName" TEXT,
    "invoiceCnpj" TEXT,
    "bank" TEXT,
    "agency" TEXT,
    "account" TEXT,
    "accountType" TEXT,
    "pixKey" TEXT,
    "pixType" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "registeredAt" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "legacyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_policies" (
    "id" TEXT NOT NULL,
    "insurer" TEXT NOT NULL,
    "policyNumber" TEXT,
    "purchaseRate" DECIMAL(20,6),
    "loadingPercent" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "validFrom" DATE,
    "validTo" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "legacyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_clients" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cnpj" TEXT,
    "reportName" TEXT,
    "policyId" TEXT,
    "soldRate" DECIMAL(20,6),
    "finderId" TEXT,
    "consultantId" TEXT,
    "managerId" TEXT,
    "directorId" TEXT,
    "capExempt" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "registeredAt" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "legacyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_rules" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "validFrom" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pctFinder" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "pctConsultant" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "pctManager" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "pctDirector" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "freePctFinder" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "freePctConsultant" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "freePctManager" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "freePctDirector" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "freeFixedValue" DECIMAL(20,6),
    "referenceRate" DECIMAL(20,6),
    "legacyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_commission_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "sales_company_profile" (
    "id" TEXT NOT NULL,
    "legalName" TEXT,
    "tradeName" TEXT,
    "cnpj" TEXT,
    "stateRegistration" TEXT,
    "address" TEXT,
    "zipCode" TEXT,
    "city" TEXT,
    "state" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "contactPerson" TEXT,
    "logoUrl" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_company_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_imports" (
    "id" TEXT NOT NULL,
    "competence" DATE NOT NULL,
    "fileName" TEXT,
    "taxApplied" DECIMAL(20,6),
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "linkedRows" INTEGER NOT NULL DEFAULT 0,
    "pendingRows" INTEGER NOT NULL DEFAULT 0,
    "status" "SalesImportStatus" NOT NULL DEFAULT 'PROCESSING',
    "importedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_commission_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_movements" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "competence" DATE NOT NULL,
    "process" TEXT,
    "partner" TEXT,
    "definitive" TEXT,
    "reference" TEXT,
    "clientNameInFile" TEXT,
    "clientId" TEXT,
    "negotiatedRate" DECIMAL(20,6),
    "insurerFxRate" DECIMAL(20,6),
    "receiptFxRate" DECIMAL(20,6),
    "clientPremiumUsd" DECIMAL(20,6),
    "clientPremiumBrl" DECIMAL(20,6),
    "insurerPayableUsd" DECIMAL(20,6),
    "insurerPayableUsdLoaded" DECIMAL(20,6),
    "payableBrl" DECIMAL(20,6),
    "diffUsd" DECIMAL(20,6),
    "businessIntermediation" DECIMAL(20,6),
    "profitBrl" DECIMAL(20,6),
    "insuredValue" DECIMAL(20,6),
    "profitabilityPct" DECIMAL(20,6),
    "cargoValueUsd" DECIMAL(20,6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_commission_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_entries" (
    "id" TEXT NOT NULL,
    "movementId" TEXT NOT NULL,
    "competence" DATE NOT NULL,
    "clientId" TEXT,
    "agentId" TEXT,
    "tier" "SalesCommissionTier",
    "grossBase" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "taxPercent" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "netBase" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "appliedPercent" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "percentValue" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "excessBase" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "freeValue" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "total" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "status" "SalesCommissionStatus" NOT NULL DEFAULT 'CALCULATED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_closings" (
    "id" TEXT NOT NULL,
    "competence" DATE NOT NULL,
    "status" "SalesCommissionStatus" NOT NULL DEFAULT 'CALCULATED',
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "paidById" TEXT,
    "paidByName" TEXT,
    "paidAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_commission_closings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_commission_dispatches" (
    "id" TEXT NOT NULL,
    "competence" DATE NOT NULL,
    "agentId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "sentById" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_commission_dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_agents_userId_key" ON "sales_agents"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_agents_legacyId_key" ON "sales_agents"("legacyId");

-- CreateIndex
CREATE INDEX "sales_agents_tier_active_idx" ON "sales_agents"("tier", "active");

-- CreateIndex
CREATE UNIQUE INDEX "sales_policies_legacyId_key" ON "sales_policies"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_clients_legacyId_key" ON "sales_clients"("legacyId");

-- CreateIndex
CREATE INDEX "sales_clients_cnpj_idx" ON "sales_clients"("cnpj");

-- CreateIndex
CREATE INDEX "sales_clients_active_idx" ON "sales_clients"("active");

-- CreateIndex
CREATE UNIQUE INDEX "sales_commission_rules_legacyId_key" ON "sales_commission_rules"("legacyId");

-- CreateIndex
CREATE INDEX "sales_commission_rules_clientId_validFrom_idx" ON "sales_commission_rules"("clientId", "validFrom");

-- CreateIndex
CREATE INDEX "sales_commission_imports_competence_idx" ON "sales_commission_imports"("competence");

-- CreateIndex
CREATE INDEX "sales_commission_movements_importId_idx" ON "sales_commission_movements"("importId");

-- CreateIndex
CREATE INDEX "sales_commission_movements_competence_idx" ON "sales_commission_movements"("competence");

-- CreateIndex
CREATE INDEX "sales_commission_movements_clientId_idx" ON "sales_commission_movements"("clientId");

-- CreateIndex
CREATE INDEX "sales_commission_movements_clientId_competence_idx" ON "sales_commission_movements"("clientId", "competence");

-- CreateIndex
CREATE INDEX "sales_commission_entries_competence_idx" ON "sales_commission_entries"("competence");

-- CreateIndex
CREATE INDEX "sales_commission_entries_competence_agentId_idx" ON "sales_commission_entries"("competence", "agentId");

-- CreateIndex
CREATE INDEX "sales_commission_entries_movementId_idx" ON "sales_commission_entries"("movementId");

-- CreateIndex
CREATE INDEX "sales_commission_entries_agentId_competence_idx" ON "sales_commission_entries"("agentId", "competence");

-- CreateIndex
CREATE UNIQUE INDEX "sales_commission_closings_competence_key" ON "sales_commission_closings"("competence");

-- CreateIndex
CREATE INDEX "sales_commission_dispatches_competence_agentId_idx" ON "sales_commission_dispatches"("competence", "agentId");

-- AddForeignKey
ALTER TABLE "sales_agents" ADD CONSTRAINT "sales_agents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_clients" ADD CONSTRAINT "sales_clients_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "sales_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_clients" ADD CONSTRAINT "sales_clients_finderId_fkey" FOREIGN KEY ("finderId") REFERENCES "sales_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_clients" ADD CONSTRAINT "sales_clients_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "sales_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_clients" ADD CONSTRAINT "sales_clients_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "sales_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_clients" ADD CONSTRAINT "sales_clients_directorId_fkey" FOREIGN KEY ("directorId") REFERENCES "sales_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_rules" ADD CONSTRAINT "sales_commission_rules_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_movements" ADD CONSTRAINT "sales_commission_movements_importId_fkey" FOREIGN KEY ("importId") REFERENCES "sales_commission_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_movements" ADD CONSTRAINT "sales_commission_movements_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_entries" ADD CONSTRAINT "sales_commission_entries_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "sales_commission_movements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_entries" ADD CONSTRAINT "sales_commission_entries_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_entries" ADD CONSTRAINT "sales_commission_entries_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "sales_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_commission_dispatches" ADD CONSTRAINT "sales_commission_dispatches_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "sales_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

