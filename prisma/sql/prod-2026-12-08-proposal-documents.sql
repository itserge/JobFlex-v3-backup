-- PRODUCTION SCHEMA, 2026-12-08 — the company's papers for its proposals: terms, warranty, policies (lib/companyDocs).
-- Two new tables:
--   CompanyDocument     — a file the company uploads once in Company → Branding: its kind, the name the client reads,
--                         where it is stored, and whether it goes with every proposal. A row's file never changes, and
--                         "Remove" only sets "removedAt", so a proposal accepted with a paper keeps reading it;
--   ProposalDocumentSet — one row for a proposal once somebody chose its papers or it was accepted: the office's own
--                         ticks, and what was agreed to at acceptance, frozen, with when and under which name.
-- Apply BEFORE the deploy that reads these.
-- Postgres (Neon).
--
-- ADDITIONS ONLY: two new tables with their indexes and foreign keys (ON DELETE CASCADE from Organization and from
-- Proposal). No existing table or row is changed, and the code before this one never names them. Re-runnable: every
-- statement guards itself. Written from `prisma migrate diff` (origin/main → this branch's production schema).
--
-- Prisma names: quoted camelCase.

BEGIN;

CREATE TABLE IF NOT EXISTS "CompanyDocument" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'OTHER',
    "name" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "attachDefault" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "uploadedById" TEXT,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CompanyDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ProposalDocumentSet" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "idsJson" TEXT,
    "acceptedJson" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "acceptedName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProposalDocumentSet_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CompanyDocument_organizationId_removedAt_idx" ON "CompanyDocument"("organizationId", "removedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "ProposalDocumentSet_proposalId_key" ON "ProposalDocumentSet"("proposalId");
CREATE INDEX IF NOT EXISTS "ProposalDocumentSet_organizationId_idx" ON "ProposalDocumentSet"("organizationId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CompanyDocument_organizationId_fkey') THEN
    ALTER TABLE "CompanyDocument" ADD CONSTRAINT "CompanyDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ProposalDocumentSet_proposalId_fkey') THEN
    ALTER TABLE "ProposalDocumentSet" ADD CONSTRAINT "ProposalDocumentSet_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;
