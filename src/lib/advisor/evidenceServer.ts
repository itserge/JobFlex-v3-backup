import "server-only";
// BUSINESS ADVISOR · THE EVIDENCE LIBRARY, KEPT AND CHECKED (2026-11-24, stage 8; the rules are ./evidence). The
// AdvisorSource table, and the one place a source's page is fetched: `checkSource` reads the page the row links to
// and looks for the row's quotation on it. No model is asked anything here — finding words on a page is code's job.
// The library is JobFlex's own: no company's record is read or written.
import { db } from "@/lib/db";
import { pdfTextOf } from "@/lib/subQuotes/pdfText";
import type { SnapSource } from "./snapshot";
import { CHECK_BY_HAND, CHECK_FOUND, CHECK_NOT_FOUND, CHECK_SINCE, CHECK_TOO_BIG, CHECK_UNREACHABLE, EVIDENCE_CANDIDATES, EVIDENCE_TOPICS, GRADES, checkRefused, cleanSourceInput, htmlText, needsRecheck, quoteOnPage, reviewMonths, safeUrl, whyNotApprove, type EvidenceTopic, type Grade, type Source, type SourceInput, type SourceStatus } from "./evidence";

type Row = Awaited<ReturnType<typeof db.advisorSource.findMany>>[number];

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const toSource = (r: Row): Source => ({
  id: r.id,
  key: r.key,
  topic: (EVIDENCE_TOPICS as readonly string[]).includes(r.topic) ? (r.topic as EvidenceTopic) : "cash",
  publisher: r.publisher,
  title: r.title,
  docType: r.docType,
  url: r.url,
  publishedText: r.publishedText,
  quote: r.quote,
  claim: r.claim,
  appliesTo: r.appliesTo,
  limits: r.limits,
  license: r.license,
  grade: (GRADES as readonly string[]).includes(r.grade) ? (r.grade as Grade) : "D",
  note: r.note,
  status: r.status === "APPROVED" || r.status === "RETIRED" ? (r.status as SourceStatus) : "PROPOSED",
  checkedAt: iso(r.checkedAt),
  checkOk: r.checkOk,
  checkHow: r.checkHow === "auto" || r.checkHow === "hand" ? r.checkHow : null,
  checkNote: r.checkNote,
  checkedBy: r.checkedBy,
  approvedBy: r.approvedBy,
  approvedAt: iso(r.approvedAt),
  retiredAt: iso(r.retiredAt),
  nextReviewAt: iso(r.nextReviewAt),
});

/** Every source, the newest first within its topic. */
export async function listSources(): Promise<Source[]> {
  const rows = await db.advisorSource.findMany({ orderBy: [{ topic: "asc" }, { createdAt: "asc" }] });
  return rows.map(toSource);
}

/** The sources the Advisor may cite: approved ones only. */
export async function approvedSources(): Promise<Source[]> {
  const rows = await db.advisorSource.findMany({ where: { status: "APPROVED" }, orderBy: [{ topic: "asc" }, { createdAt: "asc" }] });
  return rows.map(toSource);
}

/** The approved sources in the shape the advice uses (./snapshot SnapSource). An empty library gives an empty list. */
export async function sourcesForAdvice(): Promise<SnapSource[]> {
  const list = await approvedSources().catch(() => [] as Source[]);
  return list.map((x) => ({ key: x.key, topic: x.topic, publisher: x.publisher, title: x.title, url: x.url, quote: x.quote, claim: x.claim, appliesTo: x.appliesTo, limits: x.limits, grade: x.grade, checkedAt: x.checkedAt }));
}

/** How many of the researched candidates are not in the library yet. */
export async function missingCandidates(): Promise<number> {
  const have = await db.advisorSource.findMany({ where: { key: { in: EVIDENCE_CANDIDATES.map((c) => c.key) } }, select: { key: true } });
  return EVIDENCE_CANDIDATES.length - have.length;
}

/** Adds the researched candidates that are not there yet, each as PROPOSED and unchecked. A row already there is left exactly as it is. */
export async function loadCandidates(by: string): Promise<number> {
  const have = new Set((await db.advisorSource.findMany({ where: { key: { in: EVIDENCE_CANDIDATES.map((c) => c.key) } }, select: { key: true } })).map((r) => r.key));
  let added = 0;
  for (const c of EVIDENCE_CANDIDATES) {
    if (have.has(c.key)) continue;
    await db.advisorSource.create({ data: { ...c, note: c.note ?? null, status: "PROPOSED", addedBy: by } });
    added++;
  }
  return added;
}

export type SaveResult = { ok: true; source: Source } | { ok: false; error: string };

/** Adds a source, or corrects one. Changing the link or the quotation sends it back to PROPOSED, unchecked: what was approved was a different source. */
export async function saveSource(raw: unknown, id: string | null, by: string): Promise<SaveResult> {
  const clean = cleanSourceInput(raw);
  if (!clean.ok) return clean;
  const input: SourceInput = clean.input;
  const sameKey = await db.advisorSource.findUnique({ where: { key: input.key }, select: { id: true } });
  if (sameKey && sameKey.id !== id) return { ok: false, error: "Another source already has that short name." };
  if (!id) return { ok: true, source: toSource(await db.advisorSource.create({ data: { ...input, note: input.note ?? null, status: "PROPOSED", addedBy: by } })) };
  const before = await db.advisorSource.findUnique({ where: { id } });
  if (!before) return { ok: false, error: "That source is not in the library." };
  const reset = needsRecheck(before, input);
  const row = await db.advisorSource.update({
    where: { id },
    data: { ...input, note: input.note ?? null, ...(reset ? { status: before.status === "RETIRED" ? "RETIRED" : "PROPOSED", checkedAt: null, checkOk: null, checkHow: null, checkNote: null, checkedBy: null, approvedBy: null, approvedAt: null } : {}) },
  });
  return { ok: true, source: toSource(row) };
}

const MAX_BYTES = 12 * 1024 * 1024;
const BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 JobFlexEvidenceCheck/1.0";

/** Fetches the source's page and looks for its quotation there. Writes the result on the row; approves nothing. */
export async function checkSource(id: string, by: string): Promise<Source | null> {
  const row = await db.advisorSource.findUnique({ where: { id } });
  if (!row) return null;
  let ok = false;
  let note = CHECK_UNREACHABLE;
  const url = safeUrl(row.url);
  if (!url) note = "Its link is not a public https address.";
  else {
    try {
      const res = await fetch(url, { redirect: "follow", headers: { "user-agent": BROWSER, accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8", "accept-language": "en-US,en;q=0.9" }, signal: AbortSignal.timeout(25_000), cache: "no-store" });
      // A redirect must still end on a public https page.
      if (!safeUrl(res.url)) note = CHECK_UNREACHABLE;
      else if (!res.ok) note = checkRefused(res.status);
      else {
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.byteLength > MAX_BYTES) note = CHECK_TOO_BIG;
        else {
          const isPdf = /pdf/i.test(res.headers.get("content-type") ?? "") || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46);
          const text = isPdf ? (await pdfTextOf(bytes, 400)).text : htmlText(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
          ok = quoteOnPage(text, row.quote);
          note = ok ? CHECK_FOUND : CHECK_NOT_FOUND;
        }
      }
    } catch {
      note = CHECK_UNREACHABLE;
    }
  }
  // A check that fails takes an approval away: the Advisor must not go on citing words that are no longer there.
  // A site that merely refuses an automated read (or is unreachable) proves nothing, so an approval given after a
  // check by hand stays.
  const disproved = note === CHECK_NOT_FOUND;
  const keepHand = !ok && !disproved && row.checkOk === true && row.checkHow === "hand";
  const updated = await db.advisorSource.update({
    where: { id },
    data: keepHand ? { checkNote: `${CHECK_BY_HAND} ${CHECK_SINCE}` } : { checkedAt: new Date(), checkOk: ok, checkHow: "auto", checkNote: note, checkedBy: by, ...(disproved && row.status === "APPROVED" ? { status: "PROPOSED", approvedBy: null, approvedAt: null } : {}) },
  });
  return toSource(updated);
}

/** A platform admin opened the link and found the quotation: recorded as a check by hand, with their name. */
export async function confirmByHand(id: string, by: string): Promise<Source | null> {
  const row = await db.advisorSource.findUnique({ where: { id }, select: { id: true } });
  if (!row) return null;
  return toSource(await db.advisorSource.update({ where: { id }, data: { checkedAt: new Date(), checkOk: true, checkHow: "hand", checkNote: CHECK_BY_HAND, checkedBy: by } }));
}

export async function approveSource(id: string, by: string): Promise<SaveResult> {
  const row = await db.advisorSource.findUnique({ where: { id } });
  if (!row) return { ok: false, error: "That source is not in the library." };
  const why = whyNotApprove(toSource(row));
  if (why) return { ok: false, error: why };
  const next = new Date();
  next.setMonth(next.getMonth() + reviewMonths(row.key));
  return { ok: true, source: toSource(await db.advisorSource.update({ where: { id }, data: { status: "APPROVED", approvedBy: by, approvedAt: new Date(), retiredAt: null, nextReviewAt: next } })) };
}

/** Takes a source out of use. It is kept, dated; nothing is deleted. */
export async function retireSource(id: string): Promise<Source | null> {
  const row = await db.advisorSource.findUnique({ where: { id }, select: { id: true } });
  if (!row) return null;
  return toSource(await db.advisorSource.update({ where: { id }, data: { status: "RETIRED", retiredAt: new Date(), approvedBy: null, approvedAt: null } }));
}
