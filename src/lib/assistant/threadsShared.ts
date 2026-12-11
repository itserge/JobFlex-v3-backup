// THE OPERATOR'S CONVERSATIONS (owner, 2026-12-10: "I want there to be conversations where the last five
// conversations are saved, and when there are more the last one used gets deleted, to not use a lot of data").
//
// The messages stay one stream per person (AssistantMessage — no schema change); a conversation is the stretches of
// time it was the one open. "New conversation" closes the open stretch and starts another; opening an older one
// gives it a new stretch from now. A message belongs to the conversation that was open when it was written, so a
// conversation can be gone back to and carried on. FIVE are kept: a sixth lets go of the one used longest ago — its
// words are cleared (lib/assistant/threads `forget`); the rows the monthly command count reads stay, empty.
//
// Pure (the check runs it); the reading and writing is lib/assistant/threads.

export const THREADS_KEPT = 5;
/** Before the first "New conversation", everything already said is one conversation, from the beginning. */
export const BEGINNING = "1970-01-01T00:00:00.000Z";
const TITLE_MAX = 80;

export type Span = { from: string; to: string | null };
export type Thread = { id: string; title: string | null; spans: Span[] };
export type Threads = { current: string; list: Thread[] };
/** One conversation as the screen lists it: newest used first. */
export type ThreadRow = { id: string; title: string; at: string; current: boolean };

const iso = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/** Tolerant: anything odd is no conversations at all (the one stream, as before). */
export function parseThreads(raw: string | null | undefined): Threads | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { current?: unknown; list?: unknown };
    if (typeof v.current !== "string" || !Array.isArray(v.list)) return null;
    const list: Thread[] = [];
    for (const x of v.list as unknown[]) {
      const o = x as { id?: unknown; title?: unknown; spans?: unknown };
      if (!o || typeof o.id !== "string" || !Array.isArray(o.spans)) continue;
      const spans: Span[] = [];
      for (const s of o.spans as unknown[]) {
        const from = iso((s as { from?: unknown })?.from);
        const to = (s as { to?: unknown })?.to === null ? null : iso((s as { to?: unknown })?.to);
        if (from && (to !== null || (s as { to?: unknown }).to === null)) spans.push({ from, to });
      }
      if (spans.length) list.push({ id: o.id, title: typeof o.title === "string" && o.title.trim() ? o.title.trim().slice(0, TITLE_MAX) : null, spans });
    }
    return list.some((t) => t.id === v.current) ? { current: v.current, list } : null;
  } catch {
    return null;
  }
}

/** When a conversation was last the open one (now, for the one open). */
export function lastUsed(t: Thread, now: Date): string {
  if (t.spans.some((s) => s.to === null)) return now.toISOString();
  return t.spans.reduce((m, s) => (s.to && s.to > m ? s.to : m), BEGINNING);
}

/** A request's words as a conversation's name. */
export function titleFrom(words: string | null | undefined): string | null {
  const t = (words ?? "").replace(/\s+/g, " ").trim();
  return t ? (t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1).trimEnd()}…` : t) : null;
}

const closed = (t: Thread, at: string): Thread => ({ ...t, spans: t.spans.map((s) => (s.to === null ? { ...s, to: at } : s)) });

/** "New conversation": the open one is closed, a new one opens now. The first time, everything said before becomes
 *  the first conversation (named by `before`, the last thing asked). More than five: the one used longest ago goes. */
export function startThread(state: Threads | null, now: Date, id: string, before: string | null): { state: Threads; dropped: Thread[] } {
  const at = now.toISOString();
  const list: Thread[] = state
    ? state.list.map((t) => (t.id === state.current ? closed(t, at) : t))
    : [{ id: `${id}-0`, title: titleFrom(before), spans: [{ from: BEGINNING, to: at }] }];
  list.push({ id, title: null, spans: [{ from: at, to: null }] });
  return keepFive({ current: id, list }, now);
}

/** Back to a conversation kept: the open one is closed, that one opens again from now. */
export function switchThread(state: Threads, id: string, now: Date): Threads {
  if (id === state.current || !state.list.some((t) => t.id === id)) return state;
  const at = now.toISOString();
  return { current: id, list: state.list.map((t) => (t.id === state.current ? closed(t, at) : t.id === id ? { ...t, spans: [...t.spans, { from: at, to: null }] } : t)) };
}

/** Five at most: the ones over go, the one used longest ago first — never the one open. */
export function keepFive(state: Threads, now: Date): { state: Threads; dropped: Thread[] } {
  const list = [...state.list];
  const dropped: Thread[] = [];
  while (list.length > THREADS_KEPT) {
    const old = list.filter((t) => t.id !== state.current).sort((a, b) => lastUsed(a, now).localeCompare(lastUsed(b, now)))[0];
    if (!old) break;
    dropped.push(old);
    list.splice(list.indexOf(old), 1);
  }
  return { state: { ...state, list }, dropped };
}

/** The conversations as listed: the open one first, then the newest used. `openAsked`: the open one's first request,
 *  its name until the name is kept. */
export function threadRows(state: Threads, now: Date, openAsked: string | null = null): ThreadRow[] {
  return state.list
    .map((t) => ({ id: t.id, title: t.title ?? (t.id === state.current ? titleFrom(openAsked) : null) ?? "New conversation", at: lastUsed(t, now), current: t.id === state.current }))
    .sort((a, b) => (a.current === b.current ? b.at.localeCompare(a.at) : a.current ? -1 : 1));
}

/** The time a conversation covers, as a database filter on `createdAt`. */
export function spansWhere(t: Thread): { OR: { createdAt: { gte: Date; lt?: Date } }[] } {
  return { OR: t.spans.map((s) => ({ createdAt: { gte: new Date(s.from), ...(s.to ? { lt: new Date(s.to) } : {}) } })) };
}
