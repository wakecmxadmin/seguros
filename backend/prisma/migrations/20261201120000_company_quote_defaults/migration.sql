-- Perfil de cotação do cliente (ver src/quotes/client-defaults.ts).
ALTER TABLE "companies" ADD COLUMN "quoteDefaults" JSONB;
