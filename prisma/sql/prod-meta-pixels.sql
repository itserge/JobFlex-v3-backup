-- PRODUCTION SCHEMA, 2026-11-18 — one Pixel per landing, chosen in Admin → Advertising → Meta accounts
-- (lib/ads/pixelMap, lib/ads/visitorPixel, api/pixel-beacon). Postgres (Neon).
--
-- ADDITIONS ONLY, re-runnable:
--   · AdAccount."pixelEnabled" — the account's Pixel is loaded on its landings (every existing account: on, as today);
--   · AdAccount."pixelDefault" — the Pixel for every landing without its own (none marked = the Deck account's, as
--     today);
--   · "MetaPixelDay" — what the site sent to each Pixel per day (landing visits, Lead, StartTrial: the panel's 7 days).
-- The Pixel a pending signup and a company are bound to is kept in SyncState (`signup:<token>` JSON, `otp:<draft>`
-- JSON, `metaPixel:<orgId>`) — no column for it.
--
-- ORDER: apply this BEFORE the deploy that reads it. Prisma reads every AdAccount column, so without the two columns
-- the ad pages, the hourly ad read and the Pixel map fail (the map then falls back to the default Pixel alone).

BEGIN;

ALTER TABLE "AdAccount"
  ADD COLUMN IF NOT EXISTS "pixelEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "pixelDefault" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "MetaPixelDay" (
  "pixelId"   TEXT NOT NULL,
  "day"       TEXT NOT NULL,
  "visits"    INTEGER NOT NULL DEFAULT 0,
  "leads"     INTEGER NOT NULL DEFAULT 0,
  "trials"    INTEGER NOT NULL DEFAULT 0,
  "lastAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastEvent" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "MetaPixelDay_pkey" PRIMARY KEY ("pixelId", "day")
);

COMMIT;

-- Check after:
--   SELECT count(*) FROM information_schema.columns WHERE table_name = 'AdAccount' AND column_name IN ('pixelEnabled', 'pixelDefault');  -- 2
--   SELECT count(*) FROM "MetaPixelDay";  -- 0 on the first run
