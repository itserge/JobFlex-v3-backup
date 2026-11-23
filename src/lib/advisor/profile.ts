import "server-only";
// BUSINESS ADVISOR · ITS OWN NOTES ABOUT THE COMPANY (2026-11-23, stage 5; tables AdvisorThread, AdvisorMessage,
// AdvisorFact). What the owner said, the draft of what the Advisor understood, and — only after the owner's Save —
// the facts. Every row carries the company's id and every read asks by it. No JobFlex record is touched.
import { db } from "@/lib/db";
import { FIELD_IDS, FIELD_META, cleanDraft, emptyDraft, toFacts, type Draft, type FieldGroup, type FieldId } from "./understand";

export async function threadOf(org: string, userId: string): Promise<{ id: string; draft: Draft }> {
  const t = await db.advisorThread.upsert({ where: { organizationId_userId: { organizationId: org, userId } }, create: { organizationId: org, userId }, update: {}, select: { id: true, draftJson: true } });
  let draft = emptyDraft();
  if (t.draftJson) {
    try {
      draft = cleanDraft(JSON.parse(t.draftJson));
    } catch {
      draft = emptyDraft();
    }
  }
  return { id: t.id, draft };
}

/** The draft for the page, without making a thread for someone who has not typed anything yet. */
export async function readDraft(org: string, userId: string): Promise<Draft> {
  const t = await db.advisorThread.findUnique({ where: { organizationId_userId: { organizationId: org, userId } }, select: { draftJson: true } });
  if (!t?.draftJson) return emptyDraft();
  try {
    return cleanDraft(JSON.parse(t.draftJson));
  } catch {
    return emptyDraft();
  }
}

export async function writeDraft(org: string, threadId: string, draft: Draft | null): Promise<void> {
  await db.advisorThread.updateMany({ where: { id: threadId, organizationId: org }, data: { draftJson: draft && draft.fields.length ? JSON.stringify(cleanDraft(draft)) : null } });
}

export async function addMessage(org: string, threadId: string, role: "owner" | "advisor", body: string, meta: Record<string, unknown> | null = null, kind: "text" | "voice" = "text"): Promise<string> {
  const m = await db.advisorMessage.create({ data: { organizationId: org, threadId, role, kind, body: body.slice(0, 8000), metaJson: meta ? JSON.stringify(meta) : null }, select: { id: true } });
  return m.id;
}

export type SavedFact = { key: FieldId; label: string; group: FieldGroup; text: string; source: string; confirmedAt: string };

/** The facts the owner confirmed, as they stand now: one per key, in the page's order. */
export async function savedFacts(org: string): Promise<SavedFact[]> {
  const rows = await db.advisorFact.findMany({ where: { organizationId: org, status: "CONFIRMED" }, orderBy: { confirmedAt: "desc" }, select: { key: true, text: true, source: true, confirmedAt: true } });
  const seen = new Set<string>();
  const out: SavedFact[] = [];
  for (const r of rows) {
    if (seen.has(r.key) || !(FIELD_IDS as readonly string[]).includes(r.key)) continue;
    seen.add(r.key);
    const key = r.key as FieldId;
    out.push({ key, label: FIELD_META[key].label, group: FIELD_META[key].group, text: r.text, source: r.source, confirmedAt: r.confirmedAt.toISOString() });
  }
  return out.sort((a, b) => FIELD_IDS.indexOf(a.key) - FIELD_IDS.indexOf(b.key));
}

/**
 * The owner pressed Save: the ticked rows become facts, an older fact with the same key is retired (kept, dated),
 * the draft is emptied, and the Advisor's line saying what was saved is added — all or nothing.
 */
export async function confirmDraft(org: string, threadId: string, userId: string, draft: Draft, messageId: string | null): Promise<{ saved: number }> {
  const facts = toFacts(draft);
  if (!facts.length) return { saved: 0 };
  const now = new Date();
  await db.$transaction([
    db.advisorFact.updateMany({ where: { organizationId: org, status: "CONFIRMED", key: { in: facts.map((f) => f.key) } }, data: { status: "RETIRED", retiredAt: now } }),
    ...facts.map((f) => db.advisorFact.create({ data: { organizationId: org, key: f.key, text: f.text.slice(0, 300), valueJson: JSON.stringify(f.value), source: f.source, quote: f.quote.slice(0, 300), messageId, confirmedById: userId, confirmedAt: now } })),
    db.advisorThread.updateMany({ where: { id: threadId, organizationId: org }, data: { draftJson: null } }),
    db.advisorMessage.create({ data: { organizationId: org, threadId, role: "advisor", body: `Saved ${facts.length} ${facts.length === 1 ? "fact" : "facts"} you confirmed: ${facts.map((f) => FIELD_META[f.key].label).join(", ")}.` } }),
  ]);
  return { saved: facts.length };
}

/** The owner's latest own words in this conversation — the message a Save is traced back to. */
export async function lastOwnerMessageId(org: string, threadId: string): Promise<string | null> {
  const m = await db.advisorMessage.findFirst({ where: { organizationId: org, threadId, role: "owner" }, orderBy: { createdAt: "desc" }, select: { id: true } });
  return m?.id ?? null;
}
