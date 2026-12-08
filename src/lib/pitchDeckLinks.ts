import "server-only";
// THE PITCH DECK'S LINKS (owner, 2026-11-18: "add a custom link as well, to send the link to anyone"). Kept in
// SyncState, no table of their own: one row `pitchDeckLinks` with every link (written only by an admin's own actions),
// and one small row per link, `pitchDeckOpen:<token>`, for how often it was opened — apart, so a reader opening the
// link can never write over the list (or bring a closed link back).
import { randomInt } from "node:crypto";
import { db } from "@/lib/db";
import { MAX_PITCH_LINKS, PITCH_TAIL_ALPHABET, PITCH_TAIL_LENGTH, isPitchToken, pitchToken, type PitchLink, type PitchLinkRow } from "@/lib/pitchDeckPdfShared";

export const PITCH_LINKS_KEY = "pitchDeckLinks";
const OPEN_KEY = "pitchDeckOpen:";

function clean(raw: unknown): PitchLink[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { links?: unknown }).links) ? (raw as { links: unknown[] }).links : [];
  const out: PitchLink[] = [];
  for (const x of list) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    if (typeof r.token !== "string" || !isPitchToken(r.token)) continue;
    out.push({
      token: r.token,
      name: typeof r.name === "string" ? r.name.slice(0, 60) : "",
      figures: r.figures === true,
      madeAt: typeof r.madeAt === "string" ? r.madeAt : new Date(0).toISOString(),
      madeBy: typeof r.madeBy === "string" ? r.madeBy : null,
      enabled: r.enabled === true,
      closedAt: typeof r.closedAt === "string" ? r.closedAt : null,
    });
  }
  return out;
}

export async function readPitchLinks(): Promise<PitchLink[]> {
  try {
    const row = await db.syncState.findUnique({ where: { key: PITCH_LINKS_KEY }, select: { cursor: true } });
    return clean(row?.cursor ? JSON.parse(row.cursor) : null);
  } catch {
    return [];
  }
}

async function writePitchLinks(links: PitchLink[]): Promise<void> {
  // Live links are never dropped; of the closed ones the newest are kept, for the record.
  const live = links.filter((l) => l.enabled);
  const closed = links.filter((l) => !l.enabled).slice(0, Math.max(0, MAX_PITCH_LINKS - live.length));
  const kept = new Set([...live, ...closed].map((l) => l.token));
  const cursor = JSON.stringify({ links: links.filter((l) => kept.has(l.token)) });
  await db.syncState.upsert({ where: { key: PITCH_LINKS_KEY }, create: { key: PITCH_LINKS_KEY, cursor }, update: { cursor } });
}

/** The live links, newest first, each with how often it was opened. */
export async function pitchLinkRows(): Promise<PitchLinkRow[]> {
  const links = (await readPitchLinks()).filter((l) => l.enabled);
  if (!links.length) return [];
  const rows = await db.syncState.findMany({ where: { key: { in: links.map((l) => OPEN_KEY + l.token) } }, select: { key: true, cursor: true } }).catch(() => []);
  const opened = new Map<string, { n: number; at: string | null }>();
  for (const r of rows) {
    try {
      const v = JSON.parse(r.cursor) as { n?: unknown; at?: unknown };
      opened.set(r.key.slice(OPEN_KEY.length), { n: Number(v.n) > 0 ? Math.floor(Number(v.n)) : 0, at: typeof v.at === "string" ? v.at : null });
    } catch {
      /* a broken count reads as none */
    }
  }
  return links.map((l) => ({ ...l, opens: opened.get(l.token)?.n ?? 0, lastOpenAt: opened.get(l.token)?.at ?? null }));
}

const tail = () => Array.from({ length: PITCH_TAIL_LENGTH }, () => PITCH_TAIL_ALPHABET[randomInt(PITCH_TAIL_ALPHABET.length)]).join("");

export type MadePitchLink = { ok: true; link: PitchLink } | { ok: false; error: string };

export async function makePitchLink(input: { name: string; figures: boolean }, by: string | null): Promise<MadePitchLink> {
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 60);
  const links = await readPitchLinks();
  if (links.filter((l) => l.enabled).length >= MAX_PITCH_LINKS) return { ok: false, error: `There are ${MAX_PITCH_LINKS} live links already. Close one you no longer need, then make this one.` };
  let token = pitchToken(name, tail());
  for (let i = 0; i < 4 && links.some((l) => l.token === token); i++) token = pitchToken(name, tail());
  if (!isPitchToken(token) || links.some((l) => l.token === token)) return { ok: false, error: "The link could not be made. Try again." };
  const link: PitchLink = { token, name, figures: input.figures, madeAt: new Date().toISOString(), madeBy: by, enabled: true, closedAt: null };
  await writePitchLinks([link, ...links]);
  return { ok: true, link };
}

/** Close one link: whoever opens it afterwards is told it is not active. True when a live link was closed. */
export async function closePitchLink(token: string): Promise<boolean> {
  const links = await readPitchLinks();
  const at = links.findIndex((l) => l.token === token && l.enabled);
  if (at < 0) return false;
  links[at] = { ...links[at], enabled: false, closedAt: new Date().toISOString() };
  await writePitchLinks(links);
  return true;
}

/** The link a reader holds, when it is one of ours and still live. */
export async function livePitchLink(token: string): Promise<PitchLink | null> {
  if (!isPitchToken(token)) return null;
  return (await readPitchLinks()).find((l) => l.token === token && l.enabled) ?? null;
}

/** One more open of a link. Counted on a row of its own; two opens at the same instant may count as one. */
export async function notePitchOpen(token: string): Promise<void> {
  if (!isPitchToken(token)) return;
  const key = OPEN_KEY + token;
  try {
    const row = await db.syncState.findUnique({ where: { key }, select: { cursor: true } });
    let n = 0;
    try {
      n = Number((JSON.parse(row?.cursor ?? "{}") as { n?: unknown }).n) || 0;
    } catch {
      n = 0;
    }
    const cursor = JSON.stringify({ n: n + 1, at: new Date().toISOString() });
    await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
  } catch {
    /* a count that could not be kept never stops the deck from opening */
  }
}
