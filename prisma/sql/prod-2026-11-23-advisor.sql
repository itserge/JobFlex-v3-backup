-- PRODUCTION SCHEMA, 2026-11-23 — the Business Advisor's own notes (lib/advisor, stage 5 of its staged build; an
-- internal test behind Admin → Business Advisor). Three new tables:
--   AdvisorThread  — one conversation per person per company, and the draft of what the Advisor understood from the
--                    owner's latest words (not a fact of the company until the owner presses Save);
--   AdvisorMessage — what was said in it: the owner's words and the Advisor's lines, with the model and its cost;
--   AdvisorFact    — a fact about the company its owner told the Advisor AND confirmed (never a JobFlex record).
-- Apply BEFORE the deploy that reads these.
-- Postgres (Neon).
--
-- ADDITIONS ONLY: three new tables with their indexes and foreign keys (ON DELETE CASCADE from Organization, User and
-- AdvisorThread). No existing table or row is changed. Re-runnable: every statement guards itself.
--
-- Prisma names: quoted camelCase.

BEGIN;

CREATE TABLE IF NOT EXISTS "AdvisorThread" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "draftJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdvisorThread_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdvisorMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'text',
    "body" TEXT NOT NULL,
    "metaJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdvisorMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdvisorFact" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "valueJson" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "quote" TEXT,
    "messageId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdvisorFact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AdvisorThread_organizationId_userId_key" ON "AdvisorThread"("organizationId", "userId");
CREATE INDEX IF NOT EXISTS "AdvisorMessage_threadId_createdAt_idx" ON "AdvisorMessage"("threadId", "createdAt");
CREATE INDEX IF NOT EXISTS "AdvisorMessage_organizationId_createdAt_idx" ON "AdvisorMessage"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "AdvisorFact_organizationId_status_key_idx" ON "AdvisorFact"("organizationId", "status", "key");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdvisorThread_organizationId_fkey') THEN
    ALTER TABLE "AdvisorThread" ADD CONSTRAINT "AdvisorThread_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdvisorThread_userId_fkey') THEN
    ALTER TABLE "AdvisorThread" ADD CONSTRAINT "AdvisorThread_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdvisorMessage_threadId_fkey') THEN
    ALTER TABLE "AdvisorMessage" ADD CONSTRAINT "AdvisorMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "AdvisorThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdvisorMessage_organizationId_fkey') THEN
    ALTER TABLE "AdvisorMessage" ADD CONSTRAINT "AdvisorMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdvisorFact_organizationId_fkey') THEN
    ALTER TABLE "AdvisorFact" ADD CONSTRAINT "AdvisorFact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;
