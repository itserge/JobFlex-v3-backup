import "server-only";
// FINDING WHAT THE PERSON NAMED (2026-11-04): "the Smith roof", "Mike", "the
// Lee fence". One company only, case aside, a few rows each — the model picks
// or asks "1 or 2". Postgres matches case-insensitively with `mode`; SQLite
// (the stand) has no such mode and its LIKE ignores ASCII case anyway, so the
// first refusal falls back to plain `contains` (as lib/adminActivityRead).
import { db } from "@/lib/db";

const TAKE = 6;

type Has = (word: string) => { contains: string };

/** Set once a database refused `mode` (SQLite): every later search goes plain at once. */
let plainOnly = false;

/** Run a search with the case-insensitive filter, or without it where the database has none. */
async function tolerant<T>(run: (has: Has) => Promise<T>): Promise<T> {
  if (!plainOnly) {
    try {
      return await run((w) => ({ contains: w, mode: "insensitive" }) as { contains: string });
    } catch (err) {
      if (!/Unknown argument `mode`/.test(err instanceof Error ? err.message : "")) throw err;
      plainOnly = true;
    }
  }
  return run((w) => ({ contains: w }));
}

const STOP = new Set(["the", "a", "an", "for", "of", "to", "my", "our", "his", "her", "their", "job", "proposal", "estimate", "client", "customer", "project", "from", "yesterday", "today", "at", "on", "and", "with", "visit", "appointment", "meeting"]);
/** Every word that is not a stop word, however many. */
function keptWords(q: string): string[] {
  return q
    .split(/[\s,.;:!?'"()]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP.has(w.toLowerCase()));
}

/** The words worth searching: "the Smith roof proposal" → ["Smith", "roof"]. */
export function searchWords(q: string): string[] {
  return keptWords(q).slice(0, 4);
}

/** "My last three proposals", "latest estimates", "recent proposals" (2026-12-08 — the owner's "show me the last three
 *  proposals" found nothing: every word of it is a stop word or names no proposal): words that ask for the newest, and
 *  nothing else to look for. */
const NEWEST_WORDS = new Set(["last", "latest", "newest", "recent", "recently", "new"]);
const NEWEST_OTHER = new Set(["proposals", "estimates", "quotes", "bids", "sent", "made", "created", "one", "ones", "two", "three", "four", "five", "six", "few", "couple", "most", "all", "show", "me", "list", "give", "what", "are", "were", "is", "was", "did", "we", "i", "send", "make"]);
const COUNT_WORD: Record<string, number> = { one: 1, two: 2, couple: 2, three: 3, few: 3, four: 4, five: 5, six: 6 };
/** How many of the newest they asked for ("my last three proposals" → 3, "latest 2" → 2); five when they named no
 *  number, never more than six (an answer shows six cards at most). */
export function newestCount(q: string): number {
  for (const w of q.toLowerCase().split(/[\s,.;:!?'"()]+/)) {
    const n = /^\d+$/.test(w) ? Number(w) : COUNT_WORD[w];
    if (n) return Math.min(Math.max(n, 1), 6);
  }
  return 5;
}
export function asksNewest(q: string): boolean {
  // (every word, not the first four a search uses: "show me my last three proposals for Smith" names Smith)
  const words = keptWords(q).map((w) => w.toLowerCase());
  return words.some((w) => NEWEST_WORDS.has(w)) && words.every((w) => NEWEST_WORDS.has(w) || NEWEST_OTHER.has(w) || /^\d+$/.test(w));
}

/** Proposals where every word hits the title, the address or the client's name. */
export async function findProposals(organizationId: string, q: string, scope: { ownerId?: string }) {
  const words = searchWords(q);
  if (!words.length) return [];
  return tolerant((has) =>
    db.proposal.findMany({
      where: { organizationId, ...scope, AND: words.map((w) => ({ OR: [{ title: has(w) }, { address: has(w) }, { client: { name: has(w) } }] })) },
      select: {
        id: true,
        title: true,
        status: true,
        total: true,
        currency: true,
        address: true,
        sentAt: true,
        viewedAt: true,
        viewCount: true,
        createdAt: true,
        client: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: TAKE,
    }),
  );
}

export async function findClients(organizationId: string, q: string) {
  const t = q.trim().slice(0, 80);
  if (t.length < 2) return [];
  return tolerant((has) =>
    db.client.findMany({
      where: { organizationId, deletedAt: null, OR: [{ name: has(t) }, { email: has(t) }, { phone: has(t) }, { address: has(t) }] },
      select: { id: true, name: true, email: true, phone: true, address: true, city: true },
      orderBy: { createdAt: "desc" },
      take: TAKE,
    }),
  );
}

/** Jobs where every word hits the title or the client's name. */
export async function findJobs(organizationId: string, q: string) {
  const words = searchWords(q);
  if (!words.length) return [];
  return tolerant((has) =>
    db.job.findMany({
      where: { organizationId, AND: words.map((w) => ({ OR: [{ title: has(w) }, { client: { name: has(w) } }] })) },
      select: {
        id: true,
        title: true,
        status: true,
        startsAt: true,
        endsAt: true,
        proposalId: true,
        client: { select: { name: true } },
        events: { select: { id: true, startsAt: true, endsAt: true }, orderBy: { startsAt: "asc" }, take: 1 },
        assignments: { select: { worker: { select: { id: true, displayName: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: TAKE,
    }),
  );
}

/** Projects where every word hits the name or the client's name — or the number ("1042", "#1042") hits exactly (2026-11-05). */
export async function findProjects(organizationId: string, q: string) {
  const select = { id: true, name: true, number: true, status: true, client: { select: { name: true } }, updatedAt: true };
  const num = /^#?(\d{3,6})$/.exec(q.trim());
  if (num) {
    const byNumber = await db.project.findMany({ where: { organizationId, number: Number(num[1]) }, select, take: 1 });
    if (byNumber.length) return byNumber;
  }
  const words = searchWords(q);
  if (!words.length) return [];
  return tolerant((has) =>
    db.project.findMany({
      where: { organizationId, status: { not: "ARCHIVED" }, AND: words.map((w) => ({ OR: [{ name: has(w) }, { client: { name: has(w) } }] })) },
      select,
      orderBy: { updatedAt: "desc" },
      take: TAKE,
    }),
  );
}

export async function findLeads(organizationId: string, q: string) {
  const t = q.trim().slice(0, 80);
  if (t.length < 2) return [];
  return tolerant((has) =>
    db.lead.findMany({
      where: { organizationId, OR: [{ name: has(t) }, { email: has(t) }, { phone: has(t) }, { address: has(t) }] },
      select: { id: true, name: true, status: true, source: true, address: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: TAKE,
    }),
  );
}

/** Leads by name, with how to reach them and whose they are (2026-12-08: "text the lead Dana", "have the desk call
 *  him") — what a message or a call needs beside the name; lib/assistant/contact asks the guards. */
export async function findLeadContacts(organizationId: string, q: string) {
  const t = q.trim().slice(0, 80);
  if (t.length < 2) return [];
  return tolerant((has) =>
    db.lead.findMany({
      where: { organizationId, OR: [{ name: has(t) }, { email: has(t) }, { phone: has(t) }, { address: has(t) }] },
      select: { id: true, name: true, status: true, source: true, phone: true, email: true, city: true, projectType: true, assignedToId: true, claimedById: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: TAKE,
    }),
  );
}

/** Visits (appointments) still scheduled, a month back to four ahead, where every word hits the title, the client's or
 *  the lead's name (2026-11-05: "move my visit with Lee to 4"). */
export async function findVisits(organizationId: string, q: string, now = new Date()) {
  const words = searchWords(q);
  if (!words.length) return [];
  return tolerant((has) =>
    db.appointment.findMany({
      where: {
        organizationId,
        status: "SCHEDULED",
        startsAt: { gte: new Date(now.getTime() - 30 * 86_400_000), lte: new Date(now.getTime() + 120 * 86_400_000) },
        AND: words.map((w) => ({ OR: [{ title: has(w) }, { client: { name: has(w) } }, { lead: { name: has(w) } }] })),
      },
      select: {
        id: true,
        title: true,
        startsAt: true,
        endsAt: true,
        client: { select: { name: true } },
        lead: { select: { name: true } },
        assignments: { select: { worker: { select: { displayName: true } } } },
      },
      orderBy: { startsAt: "asc" },
      take: TAKE,
    }),
  );
}

/** The crew: every worker who hasn't declined, with whether texts reach them. */
export async function crewOf(organizationId: string) {
  return db.workerProfile.findMany({
    where: { organizationId, inviteStatus: { not: "DECLINED" } },
    select: { id: true, displayName: true, phone: true, smsOptIn: true, specialties: true },
    orderBy: { displayName: "asc" },
    take: 200,
  });
}

/** How a trade is said in a proposal's title when no estimator of its own marked it (a roof priced by Smart Proposal
 *  is "Roof replacement", a fence by lengths "Cedar fence"). */
const TRADE_TITLE: Record<string, readonly string[]> = {
  roof: ["roof", "shingle", "reroof"],
  deck: ["deck", "gazebo", "pergola", "porch"],
  fence: ["fence", "fencing"],
  hvac: ["hvac", "furnace", "heat pump", "air condition"],
  lawn: ["lawn", "yard", "mow"],
};

/** THE NEWEST PROPOSALS (2026-12-07, "open me the last roof proposal"): of a trade — its estimator's own mark, or the
 *  trade's word in the title — and/or where every word hits the title, the address or the client's name. Newest
 *  first, archived ones left out. With neither a trade nor words: simply the newest. */
export async function newestProposals(organizationId: string, scope: { ownerId?: string }, opts: { trade?: string | null; q?: string | null; take?: number } = {}) {
  const words = opts.q ? searchWords(opts.q) : [];
  const trade = opts.trade && TRADE_TITLE[opts.trade] ? opts.trade : null;
  return tolerant((has) =>
    db.proposal.findMany({
      where: {
        organizationId,
        ...scope,
        status: { not: "ARCHIVED" },
        AND: [
          ...(trade ? [{ OR: [{ trade }, ...TRADE_TITLE[trade].map((w) => ({ title: has(w) }))] }] : []),
          ...words.map((w) => ({ OR: [{ title: has(w) }, { address: has(w) }, { client: { name: has(w) } }] })),
        ],
      },
      select: { id: true, title: true, trade: true, status: true, total: true, currency: true, address: true, sentAt: true, viewedAt: true, viewCount: true, createdAt: true, client: { select: { name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: opts.take ?? 3,
    }),
  );
}
