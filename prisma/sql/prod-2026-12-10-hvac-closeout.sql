-- PRODUCTION SCHEMA, 2026-12-10 — the HVAC job file's closeout (lib/hvac/closeout).
-- Three new columns:
--   ClientEquipment."removedAt"     — a unit taken out of service: it stays on the customer's file as history and is
--                                     no longer offered for new work;
--   ClientEquipment."replacedById"  — the unit that took its place, when one did;
--   HvacEstimate."closeoutJson"     — what was installed at the end of the job (model, serials, warranty), the unit it
--                                     replaced, the checks ticked and the start-up readings. Written once.
-- Apply BEFORE the deploy that reads these.
-- Postgres (Neon).
--
-- ADDITIONS ONLY: three nullable columns with no default. No existing row is changed, nothing is rewritten, and the
-- code before this one never names them. Re-runnable: every statement guards itself. Written from
-- `prisma migrate diff` (origin/main → this branch's production schema).
--
-- Prisma names: quoted camelCase.

BEGIN;

ALTER TABLE "HvacEstimate" ADD COLUMN IF NOT EXISTS "closeoutJson" TEXT;

ALTER TABLE "ClientEquipment" ADD COLUMN IF NOT EXISTS "removedAt" TIMESTAMP(3);
ALTER TABLE "ClientEquipment" ADD COLUMN IF NOT EXISTS "replacedById" TEXT;

COMMIT;
