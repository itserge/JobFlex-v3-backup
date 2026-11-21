// WOOD STUDIO · CAN THIS SHOP DO IT? (2026-11-20). Every step of a plan — plane a 7 in. board, rip a 38 in. panel,
// cut a 5/16 in. mortise — lists the ways it can be done, best first, each with what it needs: a machine, a machine
// big enough, a jig, a bit, enough clamps that open far enough. This engine checks each need against the shop's
// profile (./machines) and answers for every way:
//
//   ok        — the shop has it, and the figure that decides it was entered or confirmed;
//   confirm   — the machine is there but the deciding figure was never entered, or came from the catalog and was not
//               checked against the shop's own machine: the plan shows it, and does not call itself ready;
//   missing   — the shop lacks it, or it is too small — with what exactly is missing.
//
// A step is done the first `ok` way; failing that, the first `confirm` way; failing that it is blocked, and the plan
// says what would unblock it (a machine, a jig, a bit, more clamps, or sending the step out). Nothing is assumed. Pure.

import { capacity, clampsOpening, flagOn, hasKind, kindDef, listHas, machineName, type MachineKind, type ShopProfile, type Skill } from "./machines";
import { fmtIn } from "./units";

export type Need =
  /** A machine of this kind. */
  | { has: MachineKind }
  /** Its figure at least this (a planer's width ≥ the board's). */
  | { has: MachineKind; field: string; min: number }
  /** Its figure at most this (a planer's thinnest board ≤ the part's thickness). Unknown passes as "confirm". */
  | { has: MachineKind; field: string; max: number }
  /** A switch on it: a dado stack, a tapering jig, a plunge base. */
  | { has: MachineKind; flag: string }
  /** An item it lists: a bit, a plane, a Domino cutter. */
  | { has: MachineKind; item: string; list: string }
  /** This many clamps that open at least this far. */
  | { clamps: number; openingIn: number };

export type Way = {
  id: string;
  label: string;
  needs: Need[];
  /** Time against the step's own estimate (1 = as estimated; hand tools take longer). */
  time: number;
  /** The lowest skill the way is offered at. */
  skill: Skill;
  safety?: string;
  note?: string;
};

export type NeedResult = { need: Need; state: "ok" | "confirm" | "missing"; words: string };
export type WayResult = { way: Way; state: "ok" | "confirm" | "missing"; needs: NeedResult[] };
export type Choice = {
  /** The way the plan uses, null when every way is missing. */
  way: Way | null;
  state: "ok" | "confirm" | "blocked";
  results: WayResult[];
  /** One line: what is used, or what is missing. */
  words: string;
  /** The only way this shop has asks for more experience than its skill level: said on the step. */
  aboveSkill: boolean;
};

const SKILL_RANK: Record<Skill, number> = { beginner: 0, intermediate: 1, pro: 2 };

function labelOf(kind: MachineKind): string {
  return kindDef(kind).label.toLowerCase();
}

function fieldLabel(kind: MachineKind, field: string): string {
  return kindDef(kind).fields.find((f) => f.key === field)?.label.toLowerCase() ?? field;
}

/** A figure in its field's own unit: inches as fractions, millimetres and watts as numbers. */
function fmtField(kind: MachineKind, field: string, v: number): string {
  const unit = kindDef(kind).fields.find((f) => f.key === field)?.unit ?? "in";
  if (unit === "mm") return `${Math.round(v * 10) / 10} mm`;
  if (unit === "w") return `${Math.round(v)} W`;
  if (unit === "count") return `${Math.round(v)}`;
  return fmtIn(v);
}

function itemLabel(kind: MachineKind, list: string, item: string): string {
  return kindDef(kind).fields.find((f) => f.key === list)?.options?.find((o) => o.id === item)?.label ?? item;
}

export function checkNeed(shop: ShopProfile, n: Need): NeedResult {
  if ("clamps" in n) {
    const have = clampsOpening(shop, n.openingIn);
    if (have >= n.clamps) return { need: n, state: "ok", words: `${n.clamps} clamps opening ${fmtIn(n.openingIn)}` };
    const anyUnknown = shop.machines.some((m) => m.kind === "clamps" && (typeof m.specs.qty !== "number" || typeof m.specs.openingIn !== "number"));
    if (anyUnknown) return { need: n, state: "confirm", words: `${n.clamps} clamps opening ${fmtIn(n.openingIn)} — enter how many clamps you have and how far they open` };
    return { need: n, state: "missing", words: `${n.clamps} clamps opening ${fmtIn(n.openingIn)} (you have ${have} that open that far)` };
  }
  if (!hasKind(shop, n.has)) return { need: n, state: "missing", words: `a ${labelOf(n.has)}` };
  if ("field" in n) {
    const cap = capacity(shop, n.has, n.field);
    const what = fieldLabel(n.has, n.field);
    const f = (v: number) => fmtField(n.has, n.field, v);
    if ("min" in n) {
      if (cap.state === "known") {
        if (cap.value + 1e-6 >= n.min) return cap.toConfirm ? { need: n, state: "confirm", words: `${machineName(cap.machine)}: ${what} ${f(cap.value)} (from the maker — check it on yours)` } : { need: n, state: "ok", words: `${machineName(cap.machine)} (${what} ${f(cap.value)})` };
        return { need: n, state: "missing", words: `a ${labelOf(n.has)} with ${what} of ${f(n.min)} (yours: ${f(cap.value)})` };
      }
      return { need: n, state: "confirm", words: `your ${labelOf(n.has)}'s ${what} — not entered yet (needs ${f(n.min)})` };
    }
    if (cap.state === "known") {
      if (cap.value <= n.max + 1e-6) return cap.toConfirm ? { need: n, state: "confirm", words: `${machineName(cap.machine)}: ${what} ${f(cap.value)} (from the maker — check it)` } : { need: n, state: "ok", words: `${machineName(cap.machine)} (${what} ${f(cap.value)})` };
      return { need: n, state: "missing", words: `a ${labelOf(n.has)} that takes ${f(n.max)} (yours: ${what} ${f(cap.value)})` };
    }
    // the limit was never entered: the machine is there, the figure is not — never assumed
    return { need: n, state: "confirm", words: `your ${labelOf(n.has)}'s ${what} — not entered yet` };
  }
  if ("flag" in n) {
    const m = flagOn(shop, n.has, n.flag);
    return m ? { need: n, state: "ok", words: `${machineName(m)}: ${fieldLabel(n.has, n.flag)}` } : { need: n, state: "missing", words: `${fieldLabel(n.has, n.flag)} (on your ${labelOf(n.has)})` };
  }
  if ("item" in n) {
    const m = listHas(shop, n.has, n.list, n.item);
    return m ? { need: n, state: "ok", words: `${itemLabel(n.has, n.list, n.item)}` } : { need: n, state: "missing", words: `${itemLabel(n.has, n.list, n.item)} (for your ${labelOf(n.has)})` };
  }
  return { need: n, state: "ok", words: labelOf(n.has) };
}

export function checkWay(shop: ShopProfile, way: Way): WayResult {
  const needs = way.needs.map((n) => checkNeed(shop, n));
  const state = needs.some((r) => r.state === "missing") ? "missing" : needs.some((r) => r.state === "confirm") ? "confirm" : "ok";
  return { way, state, needs };
}

/** The way a step is done in this shop. Ways above the shop's skill are offered only when nothing at its level works. */
export function chooseWay(shop: ShopProfile, ways: readonly Way[], skill: Skill = shop.skill): Choice {
  const results = ways.map((w) => checkWay(shop, w));
  const fits = (r: WayResult) => SKILL_RANK[r.way.skill] <= SKILL_RANK[skill];
  // the best way the shop has, in the order the ways are listed (best first): a figure still to confirm on the best
  // tool is asked for — never routed round to a worse tool that happens to have no open question
  const pick = results.find((r) => r.state !== "missing" && fits(r)) ?? results.find((r) => r.state !== "missing");
  if (pick) {
    const confirm = pick.needs.filter((n) => n.state === "confirm").map((n) => n.words);
    return { way: pick.way, state: pick.state === "ok" ? "ok" : "confirm", results, words: pick.state === "ok" ? pick.way.label : `${pick.way.label} — to confirm: ${confirm.join("; ")}`, aboveSkill: !fits(pick) };
  }
  const best = [...results].sort((a, b) => a.needs.filter((n) => n.state === "missing").length - b.needs.filter((n) => n.state === "missing").length)[0];
  const missing = best ? best.needs.filter((n) => n.state === "missing").map((n) => n.words) : [];
  return { way: null, state: "blocked", results, words: missing.length ? `Needs ${missing.join(", ")}` : "No way in this shop", aboveSkill: false };
}

/** Every missing need across the ways of a blocked step, shortest list first: what would unblock it. */
export function unblockOptions(c: Choice): string[] {
  if (c.state !== "blocked") return [];
  return c.results
    .map((r) => ({ label: r.way.label, missing: r.needs.filter((n) => n.state === "missing").map((n) => n.words) }))
    .sort((a, b) => a.missing.length - b.missing.length)
    .slice(0, 3)
    .map((o) => `${o.label}: needs ${o.missing.join(", ")}`);
}
