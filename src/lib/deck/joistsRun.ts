// WHICH WAY THE JOISTS RUN — THE STUDIO'S WORD ON THE OTHER WAY (2026-12-03; design.framing.joistsRun) — pure.
//
// Owner: "add an option to change the joists' direction if the user needs it — make it smart." Beside the choice the
// studio says what the OTHER way would be on this very deck: the joist the tables pick, how long it runs, how many
// beams and posts carry it, and what it does to the price — so a contractor sees the trade before turning the frame,
// not after. Nothing is guessed: the other way is the same design with the joists turned, built and priced by the same
// engine (lib/deck/frame, lib/deck/pricing), and its failing checks are counted the same way.
//
// Where the deck cannot be turned (design joistTurn) the studio says why, in a line, and offers nothing.

import { ftIn } from "./codeTables";
import { deckChecks } from "./checks";
import { JOISTS_RUN_LABEL, joistTurn, normalizeDeckDesign, type DeckDesign, type JoistsRun } from "./design";
import { priceDeck, type DeckPackage, type DeckPriceOptions } from "./pricing";

/** One way of running the joists on this deck, as built. */
export interface JoistsRunSide {
  run: JoistsRun;
  joistSize: string;
  spacingIn: number;
  /** The longest joist, inches. */
  longestJoistIn: number;
  beams: number;
  beamSizes: string[];
  /** The deck's own posts (a roof's posts through it are not counted). */
  posts: number;
  /** A double deck's lower floor: the places it is let into the upper deck's posts. */
  seats: number;
  subtotal: number;
  /** Checks that fail built this way. */
  fails: number;
}

export interface JoistsRunCompare {
  /** The deck can be turned (design joistTurn). */
  can: boolean;
  /** Why it cannot, in the studio's words. */
  why: string | null;
  /** The deck as it is framed now; null where there is no deck frame. */
  now: JoistsRunSide | null;
  /** The same deck with its joists the other way; null where it cannot be turned. */
  other: JoistsRunSide | null;
  /** The line under the choice. */
  hint: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dollars = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

/** Which deck the answer is for: the main one, or the second (a lower level in front, a double deck's lower floor). */
export type JoistsRunLevel = "upper" | "lower";

function sideOf(pkg: DeckPackage, level: JoistsRunLevel = "upper"): JoistsRunSide | null {
  const f = level === "lower" ? (pkg.structure.lower?.frame ?? null) : pkg.frame;
  if (!f) return null;
  return {
    run: f.turned ? "along" : "out",
    joistSize: f.joistSize,
    spacingIn: f.spacingIn,
    longestJoistIn: Math.max(0, ...f.sticks.filter((st) => st.role === "joist").map((st) => st.lengthIn)),
    beams: f.beams.length,
    beamSizes: [...new Set(f.beams.map((b) => String(b.spec.size)))],
    posts: f.posts.filter((p) => !p.roof).length,
    seats: f.seats.length,
    subtotal: pkg.subtotal,
    fails: deckChecks(pkg.structure).filter((c) => c.level === "fail").length,
  };
}

/** What one way is, in a clause: "2x10 joists up to 15'-6" long on 2 beams (4x8) and 6 posts". */
export function joistsRunWords(side: JoistsRunSide): string {
  // (A lower floor hung on the upper deck's posts has none of its own: said so, not "0 posts".)
  const stands = side.posts === 0 && side.seats > 0 ? ", hung on the upper deck's posts" : side.seats > 0 ? `, ${plural(side.posts, "post")} of its own and the upper deck's` : ` and ${plural(side.posts, "post")}`;
  return `${side.joistSize} joists up to ${ftIn(Math.round(side.longestJoistIn))} long on ${plural(side.beams, "beam")}${side.beamSizes.length ? ` (${side.beamSizes.join(", ")})` : ""}${stands}`;
}

/**
 * The deck as it is framed (`pkg`, the studio's own package for `design`) beside the same deck with its joists the
 * other way. `opts`: the shop's price book and market, as the package was priced with. `level`: the main deck's
 * joists, or the second deck's own (2026-12-07 — design.lower.joistsRun): the price is the whole job's either way.
 */
export function compareJoistsRun(design: DeckDesign, pkg: DeckPackage, opts: DeckPriceOptions = {}, level: JoistsRunLevel = "upper"): JoistsRunCompare {
  const turn = joistTurn(design);
  const now = sideOf(pkg, level);
  if (!turn.can || !now) {
    const why = turn.why ?? (level === "lower" ? "There is no second deck here." : null);
    return { can: false, why, now, other: null, hint: why ?? "" };
  }
  const to: JoistsRun = now.run === "along" ? "out" : "along";
  const next = level === "lower" ? { ...design, lower: { ...design.lower, joistsRun: to === "along" ? ("along" as const) : undefined } } : { ...design, framing: { ...design.framing, joistsRun: to } };
  const other = sideOf(priceDeck(normalizeDeckDesign(next), opts), level);
  if (!other) return { can: true, why: null, now, other: null, hint: "" };
  const delta = other.subtotal - now.subtotal;
  const price = Math.abs(delta) < 1 ? "the same price" : `about ${dollars(delta)} ${delta > 0 ? "more" : "less"}`;
  // What turning would do to the checks: said only where the two ways differ.
  const checks =
    other.fails > now.fails
      ? ` ${plural(other.fails, "check")} would fail that way.`
      : now.fails > 0 && other.fails === 0
        ? " Every check passes that way."
        : now.fails > other.fails
          ? ` ${plural(now.fails - other.fails, "fewer check", "fewer checks")} would fail that way.`
          : "";
  return { can: true, why: null, now, other, hint: `${JOISTS_RUN_LABEL[to]} instead: ${joistsRunWords(other)} — ${price}.${checks}` };
}
