-- PRODUCTION SCHEMA, 2026-11-17 — a Pixel per product and Meta's Conversions API (multi-account plan part 3;
-- lib/ads/capi, lib/ads/pixelMap): four columns on AdAccount — whether the server sends its own copy of the
-- conversion events to the account's Pixel, and the last one it sent (when, which, the error). Apply BEFORE the deploy
-- that reads them. Postgres (Neon).
--
-- ADDITIONS ONLY: four nullable / defaulted columns. Every existing account reads capiEnabled = false — the Deck
-- account's tracking stays exactly as it is until an admin turns it on. Re-runnable.

BEGIN;

ALTER TABLE "AdAccount"
  ADD COLUMN IF NOT EXISTS "capiEnabled"   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "capiLastAt"    TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "capiLastEvent" TEXT,
  ADD COLUMN IF NOT EXISTS "capiLastError" TEXT;

COMMIT;

-- Check after:
--   SELECT count(*) FROM information_schema.columns WHERE table_name = 'AdAccount' AND column_name LIKE 'capi%';  -- 4
