// The desk's notes for the team (2026-10-16): the intake answers it writes into a booking or a message as short
// labelled lines — "Job: …", "Budget: …", "Email: …". Pure, so the QA reads it.

/** "Email: dana@example.com" in the desk's notes → the address, when it looks like one. */
export function emailFromNotes(text: string | null | undefined): string | null {
  const m = /(?:^|\n|;)\s*e-?mail\s*[:\-–]\s*([^\s,;]+@[^\s,;]+\.[a-z]{2,})/i.exec(text ?? "");
  return m ? m[1].toLowerCase().replace(/[.)]+$/, "") : null;
}


// ── WHAT THE DESK CAPTURED, AS FIELDS (owner, 2026-11-21, shown another company's call screen: "if our AI desk work like
// this, that's the way I want it" — a card of the details with a tick on each, not one summary line and a wall of
// transcript). The desk already writes what it learned as short labelled lines; this reads them back apart. ─────────

/** The labels the desk writes its notes under (voice/call.mjs TOOLS, lib/aiDesk/testCall DESK_TOOLS), longest first. */
const LABELS: ReadonlyArray<readonly [key: keyof IntakeDetails, pattern: string]> = [
  ["heard", "heard about us|how (?:they|did (?:you|they)) hear(?:d)?(?: about us)?|referr(?:al|ed by)|lead source"],
  ["decision", "decision(?: maker)?|who decides"],
  ["timeline", "timeline|timing|how soon|when"],
  ["details", "details?|scope"],
  ["address", "(?:job |property |service )?address"],
  ["budget", "budget"],
  ["access", "access"],
  ["email", "e-?mail"],
  ["job", "job|service|project|work"],
];

export type IntakeDetails = { job: string | null; details: string | null; timeline: string | null; budget: string | null; decision: string | null; email: string | null; heard: string | null; access: string | null; address: string | null };

const NO_DETAILS: IntakeDetails = { job: null, details: null, timeline: null, budget: null, decision: null, email: null, heard: null, access: null, address: null };
const ANY_LABEL = new RegExp(`(?:^|\\n|;\\s*|\\bon the call:\\s*|\\bin their words:\\s*)\\s*(${LABELS.map((l) => l[1]).join("|")}|texts?)(?:\\s*:\\s*|\\s+[\\-–]\\s+)`, "gi");

/**
 * "Job: exterior painting\nTimeline: as soon as possible\nHeard about us: Facebook" → each answer by its label. A label
 * counts only at the start of a line (or after a semicolon, or after the "On the call:" a booking's scope puts before
 * the notes), so "the job: it's urgent" inside a sentence is left alone. The first answer under a label wins.
 */
export function detailsFromNotes(text: string | null | undefined): IntakeDetails {
  const src = String(text ?? "");
  const out: IntakeDetails = { ...NO_DETAILS };
  const hits: Array<{ key: keyof IntakeDetails | null; from: number; at: number }> = [];
  for (const m of src.matchAll(ANY_LABEL)) {
    const word = m[1].toLowerCase();
    const key = LABELS.find((l) => new RegExp(`^(?:${l[1]})$`, "i").test(word))?.[0] ?? null;
    hits.push({ key, from: m.index ?? 0, at: (m.index ?? 0) + m[0].length });
  }
  hits.forEach((h, i) => {
    if (!h.key || out[h.key]) return;
    const end = hits[i + 1]?.from ?? src.length;
    // One answer is one line: what follows on the next lines without a label is somebody's sentence, not this field.
    const value = src.slice(h.at, end).split(/\n/)[0].replace(/[;\s]+$/, "").trim().slice(0, 300);
    if (value) out[h.key] = h.key === "email" ? value.toLowerCase().replace(/[.)]+$/, "") : value;
  });
  return out;
}

/** The desk's "Texts: yes" / "Texts: no" line — the caller's answer to "may we text you?"; null when it was not asked. */
export function textsAnswer(text: string | null | undefined): boolean | null {
  const m = /(?:^|\n|;)\s*texts?\s*[:\-–]\s*(yes|no)\b/i.exec(String(text ?? ""));
  return m ? m[1].toLowerCase() === "yes" : null;
}

/** The "Texts: yes/no" line is the desk's word to JobFlex, not part of what the team reads about the job. */
export function withoutTextsLine(text: string | null | undefined): string {
  return String(text ?? "").replace(/(^|\n)[ \t]*texts?[ \t]*[:\-–][ \t]*(?:yes|no)\b[^\n]*/gi, "$1").replace(/\n{2,}/g, "\n").trim();
}

export type CapturedRow = { key: string; label: string; value: string };

/**
 * The rows of the call's "Details captured" card, in the order a person reads a lead: who, how to reach them, where,
 * what, how soon — then the visit. Only what is known is a row (nothing is shown empty, nothing is invented).
 */
export function capturedRows(input: {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  /** The lead's description / scope — the desk's labelled lines are inside. */
  notes?: string | null;
  /** The visit it booked: "Thu, Nov 5 · 2:00 PM", and who is coming. */
  visit?: { when: string; with?: string | null } | null;
}): CapturedRow[] {
  const d = detailsFromNotes(input.notes);
  const rows: CapturedRow[] = [];
  const add = (key: string, label: string, value: string | null | undefined) => {
    const v = String(value ?? "").replace(/\s+/g, " ").trim();
    if (v) rows.push({ key, label, value: v.slice(0, 300) });
  };
  add("job", "Job", d.job);
  add("name", "Customer", input.name && input.name.trim().toLowerCase() !== "caller" ? input.name : null);
  add("phone", "Phone", input.phone);
  add("email", "Email", input.email || d.email);
  add("address", "Address", input.address || d.address);
  add("details", "Details", d.details);
  add("timeline", "Timeline", d.timeline);
  add("budget", "Budget", d.budget);
  add("decision", "Decides", d.decision);
  add("heard", "Found us", d.heard);
  add("access", "Access", d.access);
  add("visit", "Visit", input.visit?.when);
  add("with", "With", input.visit?.with);
  return rows;
}
