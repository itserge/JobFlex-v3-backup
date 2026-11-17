-- PRODUCTION SCHEMA, 2026-11-16 — advertising accounts (multi-account plan part 1; lib/ads, Admin → Advertising →
-- Meta accounts): the JobFlex products ads sell, each connected Meta ad account and the products it advertises, their
-- campaigns, each campaign's figures per day, and every read's log. Apply BEFORE the deploy that reads them.
-- Postgres (Neon).
--
-- ADDITIONS ONLY: six new tables, their indexes and foreign keys. No existing row or column is changed; the code live
-- today never names them (the investor link keeps reading SyncState adSpend / metaInsights as before). Re-runnable.

BEGIN;

CREATE TABLE IF NOT EXISTS "AdProduct" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#2D6CDF',
    "landingKeys" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdProduct_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdAccount" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'meta',
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "currency" TEXT,
    "timezone" TEXT,
    "pixelId" TEXT,
    "tokenSource" TEXT NOT NULL DEFAULT 'env',
    "tokenEnc" TEXT,
    "syncEnabled" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "statusDetail" TEXT,
    "pixelStatus" TEXT NOT NULL DEFAULT 'NONE',
    "pixelDetail" TEXT,
    "pixelLastFiredAt" TIMESTAMP(3),
    "pixelCheckedAt" TIMESTAMP(3),
    "lastSyncAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "lastError" TEXT,
    "campaignCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdAccountProduct" (
    "accountId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "primary" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdAccountProduct_pkey" PRIMARY KEY ("accountId","productId")
);

CREATE TABLE IF NOT EXISTS "AdCampaign" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT '',
    "effectiveStatus" TEXT NOT NULL DEFAULT '',
    "objective" TEXT,
    "productId" TEXT,
    "startAt" TIMESTAMP(3),
    "stopAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdCampaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdDailyStat" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "spendCents" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "linkClicks" INTEGER NOT NULL DEFAULT 0,
    "reach" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdDailyStat_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdSyncLog" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "campaigns" INTEGER NOT NULL DEFAULT 0,
    "rows" INTEGER NOT NULL DEFAULT 0,
    "days" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "AdSyncLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AdProduct_key_key" ON "AdProduct"("key");

CREATE UNIQUE INDEX IF NOT EXISTS "AdAccount_platform_externalId_key" ON "AdAccount"("platform", "externalId");

CREATE INDEX IF NOT EXISTS "AdAccountProduct_productId_idx" ON "AdAccountProduct"("productId");

CREATE UNIQUE INDEX IF NOT EXISTS "AdCampaign_accountId_externalId_key" ON "AdCampaign"("accountId", "externalId");

CREATE INDEX IF NOT EXISTS "AdDailyStat_accountId_date_idx" ON "AdDailyStat"("accountId", "date");

CREATE UNIQUE INDEX IF NOT EXISTS "AdDailyStat_campaignId_date_key" ON "AdDailyStat"("campaignId", "date");

CREATE INDEX IF NOT EXISTS "AdSyncLog_accountId_startedAt_idx" ON "AdSyncLog"("accountId", "startedAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdAccountProduct_accountId_fkey') THEN
    ALTER TABLE "AdAccountProduct" ADD CONSTRAINT "AdAccountProduct_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "AdAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdAccountProduct_productId_fkey') THEN
    ALTER TABLE "AdAccountProduct" ADD CONSTRAINT "AdAccountProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "AdProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdCampaign_accountId_fkey') THEN
    ALTER TABLE "AdCampaign" ADD CONSTRAINT "AdCampaign_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "AdAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdCampaign_productId_fkey') THEN
    ALTER TABLE "AdCampaign" ADD CONSTRAINT "AdCampaign_productId_fkey" FOREIGN KEY ("productId") REFERENCES "AdProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdDailyStat_accountId_fkey') THEN
    ALTER TABLE "AdDailyStat" ADD CONSTRAINT "AdDailyStat_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "AdAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdDailyStat_campaignId_fkey') THEN
    ALTER TABLE "AdDailyStat" ADD CONSTRAINT "AdDailyStat_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdSyncLog_accountId_fkey') THEN
    ALTER TABLE "AdSyncLog" ADD CONSTRAINT "AdSyncLog_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "AdAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;

-- Check after:
--   SELECT count(*) FROM information_schema.tables WHERE table_name IN ('AdProduct','AdAccount','AdAccountProduct','AdCampaign','AdDailyStat','AdSyncLog');  -- 6
