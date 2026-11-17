-- PRODUCTION SCHEMA, 2026-11-17 — Meta's geography for the ads map (multi-account plan part 5; lib/ads/sync readGeo,
-- lib/ads/adsMap): AdGeoStat, each campaign's spend / impressions / clicks / reach per region and day, as Meta reports
-- them with its region breakdown. Apply BEFORE the deploy that writes it. Postgres (Neon).
--
-- ADDITIONS ONLY: one new table, its indexes and foreign keys (to AdAccount and AdCampaign, cascade). No existing row
-- or column is changed. Re-runnable.

BEGIN;

CREATE TABLE IF NOT EXISTS "AdGeoStat" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "state" TEXT,
    "spendCents" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "reach" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AdGeoStat_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AdGeoStat_accountId_date_idx" ON "AdGeoStat"("accountId", "date");

CREATE UNIQUE INDEX IF NOT EXISTS "AdGeoStat_campaignId_date_region_key" ON "AdGeoStat"("campaignId", "date", "region");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdGeoStat_accountId_fkey') THEN
    ALTER TABLE "AdGeoStat" ADD CONSTRAINT "AdGeoStat_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "AdAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdGeoStat_campaignId_fkey') THEN
    ALTER TABLE "AdGeoStat" ADD CONSTRAINT "AdGeoStat_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;

-- Check after:
--   SELECT count(*) FROM information_schema.columns WHERE table_name = 'AdGeoStat';  -- 10
