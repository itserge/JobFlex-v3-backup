import "server-only";
// BUSINESS ADVISOR · ITS OWN NOTES ABOUT THE COMPANY (2026-11-23, stage 5; tables AdvisorThread, AdvisorMessage,
// AdvisorFact). What the owner said, the draft of what the Advisor understood, and — only after the owner's Save —
// the facts. Every row carries the company's id and every read asks by it. No JobFlex record is touched.
import { db } from "@/lib/db";
import { cleanKeptDecision, type KeptDecision } from "./decision";
import { cleanKeptReport, type KeptReport } from "./report";
import { cleanKept, isTopic, isTopicAnswer, type KeptSnapshot, type ToldFact, type TopicId } from "./snapshot";
import { FIELD_IDS, FIELD_META, cleanDraft, cleanValue, emptyDraft, toFacts, type Draft, type FieldGroup, type FieldId } from "./understand";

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

export async function addMessage(org: string, threadId: string, role: "owner" | "advisor", body: string, meta: Record<string, unknown> | null = null, kind: "text" | "voice" | "snapshot" | "decision" | "report" = "text"): Promise<string> {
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

/** When the owner last told the Advisor something and confirmed it — the "as of" of everything labelled told. Null when nothing was. */
export async function toldAsOf(org: string): Promise<string | null> {
  const r = await db.advisorFact.findFirst({ where: { organizationId: org, status: "CONFIRMED" }, orderBy: { confirmedAt: "desc" }, select: { confirmedAt: true } });
  return r ? r.confirmedAt.toISOString() : null;
}

// ── stage 7: what the first advice is made from, and where it is kept ────────

/**
 * Everything the owner confirmed, with its value: the twelve profile facts and their answers to the Advisor's own
 * questions (key `q.<topic>`). One per key, the newest. This is what the first advice may stand on.
 */
export async function toldFacts(org: string): Promise<ToldFact[]> {
  const rows = await db.advisorFact.findMany({ where: { organizationId: org, status: "CONFIRMED" }, orderBy: { confirmedAt: "desc" }, select: { key: true, text: true, valueJson: true } });
  const seen = new Set<string>();
  const out: ToldFact[] = [];
  for (const r of rows) {
    if (seen.has(r.key)) continue;
    const profile = (FIELD_IDS as readonly string[]).includes(r.key);
    if (!profile && !(r.key.startsWith("q.") && isTopic(r.key.slice(2)))) continue;
    seen.add(r.key);
    let value = null;
    if (profile) {
      try {
        value = cleanValue(JSON.parse(r.valueJson));
      } catch {
        value = null;
      }
    }
    out.push({ key: r.key, text: r.text, value });
  }
  return out;
}

/**
 * The owner tapped an answer to one of the Advisor's questions. It is kept as something they told it — they chose it
 * themselves, from choices code wrote — and an older answer to the same question is retired, dated, never deleted.
 */
export async function keepAnswer(org: string, userId: string, topic: TopicId, answer: string): Promise<boolean> {
  if (!isTopicAnswer(topic, answer)) return false;
  const now = new Date();
  const key = `q.${topic}`;
  await db.$transaction([
    db.advisorFact.updateMany({ where: { organizationId: org, status: "CONFIRMED", key }, data: { status: "RETIRED", retiredAt: now } }),
    db.advisorFact.create({ data: { organizationId: org, key, text: answer, valueJson: JSON.stringify({ kind: "answer", topic, answer }), source: "owner_answer", quote: answer, confirmedById: userId, confirmedAt: now } }),
  ]);
  return true;
}

/** The first advice, kept with the facts it stood on that day. A later one is added beside it; none is rewritten. */
export async function keepSnapshot(org: string, threadId: string, kept: KeptSnapshot, cost: { model: string; promptTokens: number; completionTokens: number; cents: number; dropped: number; critical: number }): Promise<string> {
  const said = kept.snapshot.advice.map((a, i) => `${i + 1}. ${a.title}`).join(" ");
  return addMessage(org, threadId, "advisor", `First advice. ${said}`, { kept, ...cost }, "snapshot");
}

/** The company's newest advice, or null when none was made (or the kept one cannot be read back). */
export async function latestSnapshot(org: string): Promise<KeptSnapshot | null> {
  const m = await db.advisorMessage.findFirst({ where: { organizationId: org, role: "advisor", kind: "snapshot" }, orderBy: { createdAt: "desc" }, select: { metaJson: true } });
  if (!m?.metaJson) return null;
  try {
    return cleanKept((JSON.parse(m.metaJson) as { kept?: unknown }).kept);
  } catch {
    return null;
  }
}

// ── stage 9: an answer to the owner's own question ───────────────────────────

/** The answer, kept with the question and the facts it stood on that day. A later one is added beside it. */
export async function keepDecision(org: string, threadId: string, kept: KeptDecision, cost: { model: string; promptTokens: number; completionTokens: number; cents: number; dropped: number; critical: number }): Promise<string> {
  return addMessage(org, threadId, "advisor", `Answer. ${kept.decision.answer}`, { keptDecision: kept, ...cost }, "decision");
}

/** The company's newest answer, or null when no question was answered yet (or the kept one cannot be read back). */
export async function latestDecision(org: string): Promise<KeptDecision | null> {
  const m = await db.advisorMessage.findFirst({ where: { organizationId: org, role: "advisor", kind: "decision" }, orderBy: { createdAt: "desc" }, select: { metaJson: true } });
  if (!m?.metaJson) return null;
  try {
    return cleanKeptDecision((JSON.parse(m.metaJson) as { keptDecision?: unknown }).keptDecision);
  } catch {
    return null;
  }
}


// ── stage 14: the Business Health Report ─────────────────────────────────────

/** The report's reading, kept with the facts it stood on that day. A later one is added beside it; none is rewritten (BHA-03). */
export async function keepReport(org: string, threadId: string, kept: KeptReport, cost: { model: string; promptTokens: number; completionTokens: number; cents: number; dropped: number; critical: number }): Promise<string> {
  const said = kept.report.priorities.map((p, i) => `${i + 1}. ${p.title}`).join(" ");
  return addMessage(org, threadId, "advisor", `Health report. ${said}`, { keptReport: kept, ...cost }, "report");
}


/** The company's newest reports, newest first: the one on screen and the earlier ones it is set beside (stage 14 part 3). */
export async function recentReports(org: string, take = 7): Promise<KeptReport[]> {
  const rows = await db.advisorMessage.findMany({ where: { organizationId: org, role: "advisor", kind: "report" }, orderBy: { createdAt: "desc" }, take, select: { metaJson: true } });
  const out: KeptReport[] = [];
  for (const m of rows) {
    if (!m.metaJson) continue;
    try {
      const kept = cleanKeptReport((JSON.parse(m.metaJson) as { keptReport?: unknown }).keptReport);
      if (kept) out.push(kept);
    } catch {
      /* a report that cannot be read back is left out */
    }
  }
  return out;
}
