-- PRODUCTION SCHEMA, 2026-11-17 — the first ad, kept for good (multi-account plan part 2; lib/ads/acquisition): one
-- Acquisition row per company (what first brought it, written once at signup), the admins' corrections of it
-- (AcquisitionCorrection, one row per field changed) and the later ads (AdInteraction). Apply BEFORE the deploy that
-- writes them. Postgres (Neon).
--
-- ADDITIONS ONLY: three new tables, their indexes and foreign keys (to Organization, cascade on its purge). No existing
-- row or column is changed; the code live today never names them. Re-runnable.

BEGIN;

CREATE TABLE IF NOT EXISTS "Acquisition" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "visitorId" TEXT,
    "source" TEXT NOT NULL,
    "productKey" TEXT,
    "adAccountExternalId" TEXT,
    "campaignExternalId" TEXT,
    "adsetExternalId" TEXT,
    "adExternalId" TEXT,
    "pixelId" TEXT,
    "platform" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "utmTerm" TEXT,
    "fbclid" TEXT,
    "landingPath" TEXT,
    "referrerHost" TEXT,
    "firstVisitAt" TIMESTAMP(3),
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "correctedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Acquisition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AcquisitionCorrection" (
    "id" TEXT NOT NULL,
    "acquisitionId" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "before" TEXT,
    "after" TEXT,
    "reason" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcquisitionCorrection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdInteraction" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "productKey" TEXT,
    "campaignExternalId" TEXT,
    "adsetExternalId" TEXT,
    "adExternalId" TEXT,
    "platform" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "landingPath" TEXT,

    CONSTRAINT "AdInteraction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Acquisition_organizationId_key" ON "Acquisition"("organizationId");

CREATE INDEX IF NOT EXISTS "Acquisition_productKey_registeredAt_idx" ON "Acquisition"("productKey", "registeredAt");

CREATE INDEX IF NOT EXISTS "Acquisition_campaignExternalId_idx" ON "Acquisition"("campaignExternalId");

CREATE INDEX IF NOT EXISTS "AcquisitionCorrection_acquisitionId_at_idx" ON "AcquisitionCorrection"("acquisitionId", "at");

CREATE INDEX IF NOT EXISTS "AdInteraction_organizationId_at_idx" ON "AdInteraction"("organizationId", "at");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Acquisition_organizationId_fkey') THEN
    ALTER TABLE "Acquisition" ADD CONSTRAINT "Acquisition_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AcquisitionCorrection_acquisitionId_fkey') THEN
    ALTER TABLE "AcquisitionCorrection" ADD CONSTRAINT "AcquisitionCorrection_acquisitionId_fkey" FOREIGN KEY ("acquisitionId") REFERENCES "Acquisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdInteraction_organizationId_fkey') THEN
    ALTER TABLE "AdInteraction" ADD CONSTRAINT "AdInteraction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;

-- Check after:
--   SELECT count(*) FROM information_schema.tables WHERE table_name IN ('Acquisition','AcquisitionCorrection','AdInteraction');  -- 3
