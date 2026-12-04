-- AI Operator: a reply keeps its own notes (2026-12-03) — the records its look-ups named, the tools that ran and the
-- turn's time, so the Operator's own screen can offer to open what an answer is about.
-- One new column that may be empty: nothing existing is read or changed, and the code before this one never names it.
-- Safe to run twice.
ALTER TABLE "AssistantMessage" ADD COLUMN IF NOT EXISTS "metaJson" TEXT;
