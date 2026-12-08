// WHAT WAS MEANT, CARRIED OUT ON THE DECK (2026-12-07).
//
// The owner, after his first spoken tries on the Operator's own screen: "it don't understand the command to modify the
// deck … he can't understand 'add steps around all 4 sides around the gazebo' … make sure the AI operator is following
// everything that you can manually modify in a deck studio … because sometimes I cannot say exactly how it read it in
// the code." The Operator used to hand the person's sentence to the Deck Studio's rule reader alone: what the rules
// could not read was "not caught", and what they half-read was done wrong (four tries, four plain flights).
//
// A change now takes three ways in, in this order — all of them end in the studio's OWN commands (lib/deck/voice
// commands, checked by schema checkCommands, carried out by run through the studio's doors), so nothing the Operator
// does to a deck is anything but what the studio's buttons do:
//   1. THE COMMANDS the Operator's model wrote for what the person meant (it sees the conversation and the deck as it
//      stands: "it", "the gazebo", "all the way around" are its to work out);
//   2. THE RULES (hear) on the person's own words — instant, the shop's taught phrases included;
//   3. THE STUDIO'S AI READER (schema READER_SYSTEM) for what neither read.
// What the studio refuses (box steps on a deck 5 ft up) is said in the studio's words, never guessed past.
//
// Pure: no database, no network — the reader is handed in (lib/assistant/build gives the real one), so the checks run
// this file as it is.
import type { DeckDesign } from "@/lib/deck/design";
import { designSummary, freshVoiceState, hear, runCommands, type BrainEnv, type Reply } from "@/lib/deck/voice/assistant";
import type { DeckCommand } from "@/lib/deck/voice/commands";
import { checkCommands } from "@/lib/deck/voice/schema";

/** What a reader made of a sentence: the commands (already checked), and what no command can do. */
export interface DeckReading {
  cmds: DeckCommand[];
  unsupported: string | null;
}
export type DeckReader = (text: string, summary: string) => Promise<DeckReading | null>;

export type DeckBy = "commands" | "rules" | "reader";

export interface DeckUnderstood {
  ok: true;
  /** The deck after the change. */
  design: DeckDesign;
  /** The commands that made it, in order: run again on the same deck they make the same deck (the build's payload). */
  cmds: DeckCommand[];
  /** What the studio did, in its own words. */
  did: string;
  /** Which way in read it (the trace's mark). */
  by: DeckBy;
  /** What could not be done or priced, said back. */
  notes: string[];
}
export type DeckChange = DeckUnderstood | { ok: false; say: string };

/** Commands that do nothing to a saved deck: the studio's screen (a view, a tab, a page), its undo, a yes. */
const SCREEN_ONLY = new Set<DeckCommand["do"]>(["view", "show", "go", "open", "undo", "redo", "confirm"] as DeckCommand["do"][]);

/** The model's `commands` argument — a JSON array (or one object) — as the commands that pass the studio's check. */
export function parseDeckCommands(raw: string | null | undefined): { cmds: DeckCommand[]; dropped: number } {
  const text = (raw ?? "").trim();
  if (!text) return { cmds: [], dropped: 0 };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    // A model that wrapped it in a code fence, or wrote words round it: the first [...] in it.
    const m = /\[[\s\S]*\]/.exec(text);
    try {
      v = m ? JSON.parse(m[0]) : null;
    } catch {
      v = null;
    }
  }
  if (v && typeof v === "object" && !Array.isArray(v)) v = Array.isArray((v as { cmds?: unknown }).cmds) ? (v as { cmds: unknown }).cmds : [v];
  const checked = checkCommands(v);
  const cmds = checked.cmds.filter((c) => !SCREEN_ONLY.has(c.do));
  return { cmds, dropped: checked.dropped };
}

const short = (s: string, max = 320) => {
  // (The studio says its own running price after a change — "Price $16,397 (up $5,897)." — the materials-and-labor
  //  subtotal on its screen. The Operator's answer carries the PROPOSAL's price, tax and all, beside the price before:
  //  two prices in one answer read as a mistake, so the studio's line is left out here.)
  const t = s.replace(/\bPrice \$[\d,]+(?:\.\d{2})?(?: \((?:up|down) \$[\d,]+(?:\.\d{2})?\))?\.\s*/g, "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max).replace(/[\s,;:(–—-]+\S*$/, "")}…`;
};

/** A thing the studio asked a price for (it cannot draw it): said back, never priced by a guess. */
function unpriced(r: Reply): string | null {
  const item = r.pending && "price" in r.pending ? (r.pending as { price?: { item?: string } }).price?.item : null;
  return item ? `I couldn't price "${item}" — add it in the proposal.` : null;
}

/**
 * The change, understood and carried out on a copy of the deck. Nothing is saved here.
 * `commands`: the model's own reading (JSON), or null. `read`: the studio's AI reader, or null where there is none.
 */
export async function understandDeck(design: DeckDesign, change: string, commands: string | null, env: BrainEnv, read: DeckReader | null = null): Promise<DeckChange> {
  const words = change.trim();
  const given = parseDeckCommands(commands);
  if (given.cmds.length) {
    const r = runCommands(given.cmds, design, freshVoiceState(), env, words);
    if (r.design) {
      const note = unpriced(r);
      return { ok: true, design: r.design, cmds: given.cmds, did: short(r.say), by: "commands", notes: note ? [note] : [] };
    }
    // Understood and refused by the studio, in its words (too high for box steps, no roof for a fan): that is the answer.
    if (r.say.trim()) return { ok: false, say: short(r.say, 500) };
  }
  if (!words) return { ok: false, say: "Say what to change on the deck." };
  const heard = hear(words, design, freshVoiceState(), env);
  let d = heard.design ?? design;
  const cmds: DeckCommand[] = heard.design ? heard.ran.filter((c) => !SCREEN_ONLY.has(c.do)) : [];
  const did: string[] = heard.design ? [heard.say] : [];
  const notes: string[] = [];
  let by: DeckBy = "rules";
  const firstNote = unpriced(heard);
  if (firstNote) notes.push(firstNote);
  // Read and answered or refused by the rules with nothing left over (a question, a limit): the studio's own words.
  if (!heard.design && !heard.unknown.length && heard.ran.length && heard.say.trim()) return { ok: false, say: short(heard.say, 500) };
  // What no rule read: the whole sentence when nothing was done, else the clauses left over.
  const left = heard.design ? heard.unknown : [words];
  for (const clause of left) {
    const got = read ? await read(clause, designSummary(d)).catch(() => null) : null;
    const use = (got?.cmds ?? []).filter((c) => !SCREEN_ONLY.has(c.do));
    if (use.length) {
      const r = runCommands(use, d, freshVoiceState(), env, clause);
      if (r.design) {
        d = r.design;
        cmds.push(...use);
        did.push(r.say);
        by = "reader";
        const note = unpriced(r);
        if (note) notes.push(note);
        continue;
      }
      if (r.say.trim() && !heard.design && left.length === 1) return { ok: false, say: short(r.say, 500) };
    }
    if (got?.unsupported) notes.push(`The Deck Studio can't do "${short(got.unsupported, 120)}" — add it in the proposal.`);
    else if (heard.design) notes.push(`I didn't catch "${short(clause, 120)}".`);
  }
  if (d === design) {
    const why = notes.join(" ") || heard.say.trim();
    return { ok: false, say: why ? short(why, 500) : `I couldn't work out that change to the deck. Say it another way — or open it in the Deck Studio.` };
  }
  return { ok: true, design: d, cmds, did: short(did.filter(Boolean).join(" ")), by, notes };
}

/** The stored commands run again on the deck they were planned for (the build's own run). Null: they change nothing now. */
export function replayDeck(design: DeckDesign, cmds: readonly DeckCommand[], env: BrainEnv, words = ""): { design: DeckDesign; did: string } | null {
  const use = checkCommands(cmds as unknown).cmds.filter((c) => !SCREEN_ONLY.has(c.do));
  if (!use.length) return null;
  const r = runCommands(use, design, freshVoiceState(), env, words);
  return r.design ? { design: r.design, did: short(r.say) } : null;
}
