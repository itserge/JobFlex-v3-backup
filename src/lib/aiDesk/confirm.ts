// THE WRITTEN CONFIRMATION OF A VISIT THE DESK BOOKED (owner, 2026-11-21, after hearing another company's desk promise
// one: "if our AI desk work like this, that's the way I want it"). Until now a caller the desk booked got nothing in
// writing: the email was heard, not typed, so it is never mailed (lib/bookingBook), and the company's number may text
// only people who agreed. So the desk asks — "Can I text the confirmation to this number?" — and the caller's yes is
// kept before the text goes (lib/aiDesk/liveCall bookVisit). Pure: the words. The QA reads them.

/** What the brief says about a written confirmation — the caller's yes first (the company's number may text only people who agreed). */
export const CONFIRM_BY_TEXT =
  "TEXT CONFIRMATION: once the caller has picked a time, before book_visit, ask: \"Can I text the confirmation to this number?\" Put a line \"Texts: yes\" or \"Texts: no\" in the notes. If they said yes, tell them after booking that a text with the day, the time and the address is on its way. If they said no, read the appointment back and leave it there. Never promise an email.";
export const NO_WRITTEN_CONFIRMATION = "CONFIRMATION: the company does not send a text or an email from this call — never promise one. Read the appointment back clearly (the day, the time, the address) and tell them the team has it.";

/**
 * The text a caller gets after the desk books them and they said yes to it: what, when, with whom, where — and how to
 * change it. It always fits one text (`max`, the sender's limit): a long address is shortened, never the link or the
 * opt-out line behind it.
 */
export function bookedText(v: { company: string | null; service: string; when: string; who: string | null; address: string | null; manageHref: string }, max = 320): string {
  const company = ((v.company ?? "").replace(/\s+/g, " ").trim() || "Your contractor").slice(0, 40).trim();
  const head = `${company}: you're booked — ${v.service}, ${v.when}${v.who ? ` with ${v.who}` : ""}`;
  const tail = `. Change or cancel: ${v.manageHref} Reply STOP to opt out.`;
  const room = max - head.length - tail.length - " at ".length;
  const addr = (v.address ?? "").replace(/\s+/g, " ").trim();
  const where = addr && room >= 12 ? ` at ${addr.length <= room ? addr : `${addr.slice(0, room - 1).trimEnd()}…`}` : "";
  return `${head}${where}${tail}`;
}
