// WOOD STUDIO · WHICH FINISH (2026-11-24). The owner: "Also finishes, offer the finishes, and what kind of oils or
// finishes I have to use." For the piece in the editor — a dining table that takes hot plates and spills, a side table
// that is mostly looked at, a cutting board that food touches — which of the studio's finishes (./consumables: coats,
// times and food-contact words are the makers' own, with their sources) suit it, in what order, and why.
//
// Two kinds of fact live here, kept apart: the MAKERS' figures (coats, hours between them, cure, coverage, what they
// say about food) are read from ./consumables and never altered; the RATINGS below (how well it protects, how easy it
// is, how it looks, how it is repaired) are the trade's common judgement of each KIND of finish, written by the studio
// and said to be that. A recommendation is advice to weigh, not a guarantee. Pure.

import type { WoodDesign } from "./design";
import { FINISHES, type Finish } from "./consumables";
import { speciesOf } from "./species";

export type FinishGuide = {
  /** What it is, in plain words. */
  what: string;
  /** How well it stands up to water, heat and wear: 1 (little) … 5 (the most of these). */
  protect: 1 | 2 | 3 | 4 | 5;
  /** How easy it is to put on well: 1 … 5. */
  ease: 1 | 2 | 3 | 4 | 5;
  /** Mending a scratch or a worn patch later. */
  repair: "easy" | "some" | "hard";
  look: string;
  /** How much it deepens and warms the wood's colour: 0 leaves it as it is … 1 the most. */
  tint: number;
  care: string;
};

/** The studio's rating of each finish — by its kind. Not the maker's claim. */
export const FINISH_GUIDE: Record<string, FinishGuide> = {
  "arm-r-seal": { what: "An oil-based urethane you wipe on: it builds a tough film.", protect: 5, ease: 4, repair: "some", look: "Warm amber; deepens the grain", tint: 0.55, care: "Wipe with a damp cloth. A worn top is scuff-sanded and given a fresh coat." },
  "gf-high-performance": { what: "A water-based polyurethane: a clear, hard film that dries in hours.", protect: 4, ease: 3, repair: "some", look: "Clear: keeps pale woods pale", tint: 0.06, care: "Wipe with a damp cloth. It raises the grain on the first coat: sand that coat smooth." },
  "rubio-2c": { what: "A hardwax oil: it bonds with the wood's surface in one coat instead of building a film.", protect: 3, ease: 5, repair: "easy", look: "Natural and matte: the wood feels like wood", tint: 0.4, care: "A worn or scratched spot is cleaned and re-oiled by itself, with no line showing." },
  "osmo-polyx": { what: "A hardwax oil in two thin coats.", protect: 3, ease: 4, repair: "easy", look: "Natural satin", tint: 0.4, care: "Spots are re-oiled by themselves. Refresh a table top every few years." },
  "minwax-fast-poly": { what: "A brush-on oil-based polyurethane: a thick, hard film.", protect: 4, ease: 3, repair: "hard", look: "Amber, with a visible film", tint: 0.6, care: "Tough, but a deep scratch means sanding and recoating the whole surface." },
  "watco-danish": { what: "A thin oil and varnish blend that soaks into the wood.", protect: 2, ease: 5, repair: "easy", look: "In the wood, low sheen, warm", tint: 0.5, care: "Little protection against water rings: for pieces that are handled more than used. Re-oil when it looks dry." },
  "howard-bbc": { what: "Food-grade mineral oil and wax.", protect: 1, ease: 5, repair: "easy", look: "Natural, soft sheen", tint: 0.35, care: "It washes out: oil the board again every few weeks, whenever it looks dry." },
  "odies-oil": { what: "A hardwax oil buffed into the wood.", protect: 3, ease: 4, repair: "easy", look: "Natural, soft sheen", tint: 0.4, care: "Spots are re-oiled by themselves." },
  none: { what: "Bare wood.", protect: 1, ease: 5, repair: "easy", look: "Pale and dry: it marks at the first spill", tint: 0, care: "Bare wood stains and moves faster with the weather." },
};

export function guideOf(id: string): FinishGuide {
  return FINISH_GUIDE[id] ?? FINISH_GUIDE.none;
}

/** How much the finish deepens the wood in the picture (./wood-3d). */
export function finishTint(id: string): number {
  return guideOf(id).tint;
}

export type FinishFit = "best" | "good" | "ok" | "avoid";

export type FinishRow = { finish: Finish; guide: FinishGuide; fit: FinishFit; badge: string; why: string; schedule: string };

const PALE = new Set(["hard-maple", "soft-maple", "white-ash", "yellow-birch", "sycamore", "basswood", "poplar", "beech", "eastern-white-pine"]);

/** The makers' own times as one line: coats, the wait between them, when it can be used. */
export function scheduleWords(f: Finish): string {
  if (!f.coats) return "Nothing to apply.";
  const parts = [`${f.coats} coat${f.coats === 1 ? "" : "s"}`];
  if (f.coats > 1) parts.push(f.recoatH !== null ? `${f.recoatH} h between coats` : "the maker prints no time between coats");
  if (f.lightUseH !== null) parts.push(`light use after ${f.lightUseH} h`);
  if (f.cureDays !== null) parts.push(`full cure in about ${f.cureDays} days`);
  return `${parts.join(" · ")} (the maker's figures)`;
}

/**
 * The finishes for this piece, the ones that suit it best first. What decides it: does food touch it; how hard is its
 * life (a dining table against a side table); is the wood pale (an oil-based finish yellows it) or dark (it deepens
 * it); is there epoxy.
 */
export function finishAdvice(d: WoodDesign): { headline: string; rows: FinishRow[] } {
  const food = d.kind === "board";
  const use = d.kind === "table" ? d.table.use : null;
  const hard = use === "dining" || use === "kitchen" || use === "desk" || use === "coffee" || use === "bench";
  const pale = PALE.has(d.species);
  const name = speciesOf(d.species)?.name.toLowerCase() ?? "this wood";
  const river = d.kind === "table" && d.table.top.kind === "river";
  const what = food ? (d.board.use === "counter" ? "a countertop food is prepared on" : d.board.use === "block" ? "a butcher block" : "a cutting board") : use ? `a ${use === "side" ? "side table" : use === "console" ? "console table" : use === "bench" ? "bench" : use === "desk" ? "desk" : `${use} table`}` : "a box";
  const rows: FinishRow[] = FINISHES.filter((f) => f.id !== "none").map((f): FinishRow => {
    const g = guideOf(f.id);
    let fit: FinishFit = "good";
    let badge = "";
    let why = "";
    if (food) {
      if (f.food) {
        fit = "best";
        badge = "Made for food";
        why = `The maker says of food contact: “${f.food.replace(/\s*\(the maker's words\)$/i, "")}”. It soaks in, does not chip into the food, and is renewed in a minute.`;
      } else {
        fit = "avoid";
        badge = "Not for a board";
        why = f.kind === "film" ? "A film is cut through by knives and flakes; and its maker makes no food-contact claim." : "Its maker makes no food-contact claim. On a surface food is cut on, use one that does.";
      }
    } else {
      if (f.kind === "board-oil") {
        fit = "avoid";
        badge = "For boards only";
        why = "Mineral oil never hardens: on furniture it stays soft and marks. It is for cutting boards.";
      } else {
        if (pale && g.tint > 0.3) {
          why = `It will turn ${name} a little yellow as it ages.`;
        }
        if (pale && g.tint < 0.2) {
          why = `Clear: it keeps ${name} as pale as it is now.`;
        }
        if (!pale && g.tint >= 0.4) {
          why = why || `It deepens ${name}'s colour and makes the grain glow.`;
        }
        if (hard && g.protect <= 2) {
          fit = "ok";
          badge = "Light duty";
          why = `Little protection for ${what}: water rings and hot cups mark it. Fine if you like the look and will re-oil it.`;
        }
        if (!why) why = g.protect >= 4 ? "A hard film: the most protection against spills, heat and wear." : g.repair === "easy" ? "No film to chip: a scratch is mended by re-oiling just that spot." : g.what;
        if (river && f.kind === "film") why += " Over epoxy, sand to 320 first or the film shows every scratch.";
      }
    }
    return { finish: f, guide: g, fit, badge, why, schedule: scheduleWords(f) };
  });
  // the order: by how well each suits this piece — and the first of each sort gets its name
  const scored = rows.map((r) => {
    const g = r.guide;
    let s = r.fit === "avoid" ? -100 : r.fit === "ok" ? -20 : 0;
    s += food ? (r.finish.food ? 100 : 0) : g.protect * (hard ? 14 : 6) + g.ease * 5 + (g.repair === "easy" ? 8 : 4) + (pale ? (g.tint < 0.2 ? 14 : g.tint > 0.3 ? -10 : 0) : g.tint >= 0.4 ? 4 : 0);
    return { r, s };
  }).sort((a, b) => b.s - a.s);
  const ordered = scored.map((x) => x.r);
  if (!food) {
    const usable = ordered.filter((r) => r.fit === "good");
    const tough = usable.slice().sort((a, b) => b.guide.protect - a.guide.protect || b.guide.ease - a.guide.ease)[0];
    const natural = usable.filter((r) => r.guide.repair === "easy" && r.guide.protect >= 3).sort((a, b) => b.guide.ease - a.guide.ease)[0];
    const clear = pale ? usable.filter((r) => r.guide.tint < 0.2)[0] : undefined;
    if (ordered[0]) {
      ordered[0].fit = "best";
      ordered[0].badge = hard ? (ordered[0] === clear ? "Best: tough and stays pale" : "Best for daily use") : "Best for this piece";
    }
    if (tough && tough !== ordered[0] && !tough.badge) tough.badge = "Toughest";
    if (natural && natural !== ordered[0] && !natural.badge) natural.badge = "Most natural · easy to repair";
    if (clear && clear !== ordered[0] && !clear.badge) clear.badge = "Keeps it pale";
    const first = ordered[0];
    const second = natural && natural !== first ? natural : usable.find((r) => r !== first);
    return {
      headline: first ? `For ${what} in ${name}: ${first.finish.name.split(" (")[0]} — ${first.guide.protect >= 4 ? "a hard film, the most protection" : "easy to put on and to repair"}${second ? `. Want ${second.guide.repair === "easy" ? "a natural look you can touch up yourself" : "another way"}? ${second.finish.name.split(" (")[0]}.` : "."}` : "",
      rows: ordered,
    };
  }
  const first = ordered[0];
  return { headline: first ? `For ${what}: ${first.finish.name.split(" (")[0]} — food-safe, soaks in, and you renew it in a minute. Film finishes are for furniture, not for a surface a knife cuts.` : "", rows: ordered };
}
