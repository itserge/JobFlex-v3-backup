-- PRODUCTION SCHEMA, 2026-12-02 — the AI Operator's timing (lib/assistant/trace).
-- AssistantTrace: one row per request to the Operator — its Trace ID, how long
-- each stage took (the sign-in, the checks before the model, the model's
-- rounds, JobFlex's own look-ups and changes, keeping the answer, reading the
-- conversation back), how many database queries it made, and the page's own
-- times for a spoken request. Names and times only: never the words said or
-- answered. Rows older than thirty days are removed by the Operator's hourly
-- job. Postgres (Neon).
--
-- Apply BEFORE the deploy that writes it. The deploy also runs without it: a
-- request then simply is not measured (the write is caught), and the admin
-- page says the table is not there yet.
--
-- ADDITIONS ONLY: one new table, its two indexes and its two foreign keys
-- (ON DELETE CASCADE from Organization and User, so a purged company or a
-- deleted account takes its rows with it). No existing table, column, index
-- or constraint is altered, renamed or dropped, and no row is touched.
-- Re-runnable: every statement is IF NOT EXISTS or guarded, so a second run
-- changes nothing. To undo: DROP TABLE "AssistantTrace";
--
-- Prisma names: quoted camelCase.

BEGIN;

CREATE TABLE IF NOT EXISTS "AssistantTrace" (
  "id"             TEXT NOT NULL,                      -- the Trace ID: op_ + 16 hex digits
  "organizationId" TEXT NOT NULL,
  "userId"         TEXT NOT NULL,
  "channel"        TEXT NOT NULL,                      -- app | sms | voice
  "entry"          TEXT NOT NULL,                      -- turn | action | sms | answer
  "kind"           TEXT NOT NULL,                      -- model | quick | pick | closed | limit | error
  "spoken"         BOOLEAN NOT NULL DEFAULT false,
  "ok"             BOOLEAN NOT NULL DEFAULT true,
  "engine"         TEXT,
  "model"          TEXT,
  "rounds"         INTEGER NOT NULL DEFAULT 0,
  "tools"          TEXT NOT NULL DEFAULT '',
  "toolsShown"     INTEGER NOT NULL DEFAULT 0,
  "promptTokens"   INTEGER NOT NULL DEFAULT 0,
  "cachedTokens"   INTEGER NOT NULL DEFAULT 0,
  "totalMs"        INTEGER NOT NULL,
  "replyMs"        INTEGER,
  "firstMs"        INTEGER,
  "authMs"         INTEGER NOT NULL DEFAULT 0,
  "startMs"        INTEGER NOT NULL DEFAULT 0,
  "contextMs"      INTEGER NOT NULL DEFAULT 0,
  "modelMs"        INTEGER NOT NULL DEFAULT 0,
  "modelFirstMs"   INTEGER,
  "toolMs"         INTEGER NOT NULL DEFAULT 0,
  "keepMs"         INTEGER NOT NULL DEFAULT 0,
  "feedMs"         INTEGER NOT NULL DEFAULT 0,
  "dbCount"        INTEGER NOT NULL DEFAULT 0,
  "dbMs"           INTEGER NOT NULL DEFAULT 0,
  "spansJson"      TEXT NOT NULL DEFAULT '[]',
  "clientJson"     TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssistantTrace_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AssistantTrace_createdAt_idx" ON "AssistantTrace" ("createdAt");
CREATE INDEX IF NOT EXISTS "AssistantTrace_organizationId_createdAt_idx" ON "AssistantTrace" ("organizationId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AssistantTrace_userId_fkey') THEN
    ALTER TABLE "AssistantTrace" ADD CONSTRAINT "AssistantTrace_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AssistantTrace_organizationId_fkey') THEN
    ALTER TABLE "AssistantTrace" ADD CONSTRAINT "AssistantTrace_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;
