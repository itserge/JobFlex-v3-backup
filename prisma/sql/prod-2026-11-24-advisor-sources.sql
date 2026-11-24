-- PRODUCTION SCHEMA, 2026-11-24 — the Business Advisor's evidence library (lib/advisor/evidence, stage 8 of its staged
-- build; an internal test behind Admin → Business Advisor). One new table:
--   AdvisorSource — an outside source the Advisor may be allowed to cite: publisher, title, link, one short exact
--                   quotation, what it supports, where it applies, its licence, a grade, and whether a platform
--                   admin approved it. JobFlex's own, not a company's: no organizationId and no foreign key.
-- Apply BEFORE the deploy that reads it.
-- Postgres (Neon).
--
-- ADDITIONS ONLY: one new table with its two indexes. No existing table or row is changed. Re-runnable: every
-- statement guards itself.
--
-- Prisma names: quoted camelCase.

BEGIN;

CREATE TABLE IF NOT EXISTS "AdvisorSource" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "publisher" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "publishedText" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "claim" TEXT NOT NULL,
    "appliesTo" TEXT NOT NULL,
    "limits" TEXT NOT NULL,
    "license" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "note" TEXT,
    "checkedAt" TIMESTAMP(3),
    "checkOk" BOOLEAN,
    "checkHow" TEXT,
    "checkNote" TEXT,
    "checkedBy" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    "nextReviewAt" TIMESTAMP(3),
    "addedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdvisorSource_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AdvisorSource_key_key" ON "AdvisorSource"("key");
CREATE INDEX IF NOT EXISTS "AdvisorSource_status_topic_idx" ON "AdvisorSource"("status", "topic");

COMMIT;
