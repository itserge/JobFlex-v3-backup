// THE PITCH DECK AS A PDF — what can be decided without a server (owner, 2026-11-18: "pull out the pitch deck from the
// investors link, in a separate PDF file, presented with the blurb on the top, updated with all we have already in
// JobFlex — that we would send it to anyone we want"; then: "add Founder Dmitriy Apetenok CPO CTO and Serge Ermolov
// Co-founder CEO"). Pure and client-safe: the admin panel reads the team's first draft from here, the PDF
// (lib/pdf/PitchDeckPdf) its pages, and qa/tests/logic/pitch-deck-pdf.check.ts every rule.
//
// THE LINK IS NOT CHANGED BY ANY OF THIS. The investor link keeps its own deck (components/v3/investor-deck) and its
// rule that the founders are not on it (owner, 2026-10-25); the team is on the PDF only, because the owner sends the
// PDF by hand to people of their choosing.
import type { Catalog } from "@/lib/toolPlans/shared";

/** The owner's own blurb, word for word — the same text the investor link shows above its door
 *  (components/v3/investor-gate AboutJobFlex, 2026-11-04). The check reads that file and fails if the two part. */
export const PITCH_BLURB = {
  title: "JobFlex — AI-Powered Estimating & Business Management for Contractors",
  lede: "JobFlex is an all-in-one AI-powered platform designed for contractors across all construction and home improvement trades.",
  paragraphs: [
    "From roofing, HVAC, fencing, decking, and gutters to remodeling and general contracting, JobFlex simplifies estimating, project management, and business operations with intelligent automation.",
    "The platform combines AI-powered estimates, property measurements, material takeoffs, professional proposals, CRM, scheduling, payments, and customer financing solutions in one streamlined workspace.",
    "JobFlex also features a dedicated Homeowner Portal, allowing homeowners to submit projects and connect with contractors, creating new opportunities for business growth.",
  ],
  close: "Built for contractors of every specialty, JobFlex helps businesses save time, win more projects, and scale efficiently.",
  site: "jobflex.app",
} as const;

/** The founders as the owner gave them (2026-11-18). One person per line: "Name — role — a line about them" (the line
 *  is optional). The saved box wins; an emptied box is put back to this on the next read, so the page is never lost
 *  by accident — to leave the team off, the box holds a single dash. */
export const TEAM_DRAFT = ["Dmitriy Apetenok — Founder, CPO & CTO", "Serge Ermolov — Co-founder, CEO"].join("\n");

export interface PitchPerson {
  name: string;
  role: string;
  line: string;
}

/** The team box's lines as people. "-" alone = no team page. */
export function teamPeople(saved: string | null | undefined): PitchPerson[] {
  const text = (saved ?? "").trim() || TEAM_DRAFT;
  if (/^[-–—]$/.test(text)) return [];
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name = "", role = "", ...rest] = l.split(/\s+[—–]\s+|\s+-\s+/).map((x) => x.trim());
      return { name, role, line: rest.join(" — ") };
    })
    .filter((p) => p.name)
    .slice(0, 6);
}

// ── the prices a new shop sees today ─────────────────────────────────────────

export interface PitchPricing {
  /** "tools": the plans new sign-ups get (sizes + tools sold one by one); "classic": the earlier three plans. */
  model: "tools" | "classic";
  trialDays: number;
  sizes: Array<{ name: string; cents: number; note: string; highlight: boolean }>;
  tools: Array<{ label: string; cents: number; kind: "trade" | "office" }>;
}

const money = (cents: number) => (cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`);

/** The new plans' sizes and tools, with the prices in force, in a card's few words. */
export function toolsPricing(cat: Catalog, trialDays: number, highlightId = "professional"): PitchPricing {
  return {
    model: "tools",
    trialDays,
    sizes: cat.plans.map((p) => {
      const people = p.seats <= 1 && p.seatCents === null ? "the owner alone" : `up to ${p.seats} people${p.seatCents ? `, then ${money(p.seatCents)} each` : ""}`;
      const tools = p.includedTrade === "all" ? "every tool included" : p.officeIncluded ? `the office tools and any ${p.includedTrade} trade tools included` : "";
      return { name: p.name, cents: p.cents, note: [people, tools].filter(Boolean).join("; "), highlight: p.id === highlightId };
    }),
    tools: cat.tools.map((t) => ({ label: t.label, cents: t.cents, kind: t.kind })),
  };
}

/** The earlier plans, as the catalogue holds them. */
export function classicPricing(plans: ReadonlyArray<{ name: string; priceCents: number; trialDays: number; highlight: boolean }>): PitchPricing {
  return { model: "classic", trialDays: plans[0]?.trialDays ?? 0, sizes: plans.map((p) => ({ name: p.name, cents: p.priceCents, note: "", highlight: p.highlight })), tools: [] };
}

/** The plan the examples measure against: the marked one, else the middle one. */
export function referencePlan(pricing: PitchPricing): { name: string; cents: number } | null {
  const p = pricing.sizes.find((s) => s.highlight) ?? pricing.sizes[Math.floor(pricing.sizes.length / 2)] ?? null;
  return p && p.cents > 0 ? { name: p.name, cents: p.cents } : null;
}

// ── the pages ────────────────────────────────────────────────────────────────

export type PitchPageId =
  | "blurb" | "problem" | "value" | "calculator" | "product" | "estimators" | "projects" | "office" | "homeowners" | "model" | "financing"
  | "market" | "why-now" | "traction" | "recurring" | "unit" | "customer-cost" | "judge" | "competition" | "go-to-market" | "roadmap" | "team" | "ask";

/** The live figures' pages: left out of the copy made without figures. */
export const FIGURE_PAGES: ReadonlySet<PitchPageId> = new Set<PitchPageId>(["traction", "recurring", "unit", "customer-cost", "judge"]);

/** How many comparison rows one page holds. */
export const COMPARE_ROWS_PER_PAGE = 17;

/** The PDF's pages, in order. A page with nothing to say is not made: no figures asked for, no MRR read, no
 *  comparison rows, no "what's next" words, no team. A long comparison runs over more than one page. */
export function pitchPages(a: { figures: boolean; recurring: boolean; compareRows: number; roadmap: number; team: number }): PitchPageId[] {
  const out: PitchPageId[] = ["blurb", "problem", "value", "calculator", "product", "estimators", "projects", "office", "homeowners", "model", "financing", "market", "why-now"];
  if (a.figures) {
    out.push("traction");
    if (a.recurring) out.push("recurring");
    out.push("unit", "customer-cost", "judge");
  }
  for (let i = 0; i < Math.ceil(a.compareRows / COMPARE_ROWS_PER_PAGE); i++) out.push("competition");
  out.push("go-to-market");
  if (a.roadmap > 0) out.push("roadmap");
  if (a.team > 0) out.push("team");
  out.push("ask");
  return out;
}

/** The PDF's built-in typefaces carry Western European letters only: a sign they lack prints as nothing, or as the
 *  wrong letter. The live sentences (lib/investorModel, lib/investorRecurring) use a few such signs; said in letters. */
export function pdfSafe(text: string): string {
  return text
    .replace(/≈\s?/g, "about ")
    .replace(/[−‒]/g, "-")
    .replace(/→/g, "to")
    .replace(/≥\s?/g, "at least ")
    .replace(/≤\s?/g, "up to ")
    .replace(/[✓✔]/g, "yes")
    .replace(/ /g, " ");
}

/** "JobFlex-pitch-deck-2026-11-18.pdf" — the day in the name, so two copies are never confused. */
export function pitchFileName(day: string, figures: boolean): string {
  return `JobFlex-pitch-deck-${day}${figures ? "" : "-no-figures"}.pdf`;
}

// ── a link to send ───────────────────────────────────────────────────────────
// (owner, 2026-11-18: "add a custom link as well, to send the link to anyone".) A pitch deck link opens the PDF for
// whoever holds it — no door, no approval; that is the point of it, and why it is a thing apart from the investor
// link. Each link is the owner's own: named for whom it is for, with or without the live figures, counted when it is
// opened, closed with one click.

export interface PitchLink {
  /** The link's ending: "acme-capital-8f3k2m9q4t", or the ten signs alone when it has no name. */
  token: string;
  /** Whom it is for, as the owner typed it ("Acme Capital"); may be empty. */
  name: string;
  figures: boolean;
  madeAt: string;
  madeBy: string | null;
  enabled: boolean;
  closedAt: string | null;
}

export interface PitchLinkRow extends PitchLink {
  opens: number;
  lastOpenAt: string | null;
}

/** How many links are kept, closed ones included (the oldest closed go first). */
export const MAX_PITCH_LINKS = 60;
/** No l, 1, i, o, 0: a link read aloud or retyped stays right. */
export const PITCH_TAIL_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const PITCH_TAIL_LENGTH = 10;

/** A typed name as a link can carry it: "Acme Capital (NY)" → "acme-capital-ny". */
export function linkSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
}

/** The link's ending: the name, then ten signs nobody can guess. A name alone could be guessed — and a guessed link
 *  would show the deck (and, on a link made with them, the figures) to someone it was never sent to. */
export function pitchToken(name: string, tail: string): string {
  const slug = linkSlug(name);
  return slug ? `${slug}-${tail}` : tail;
}

const TOKEN = new RegExp(`^(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?[${PITCH_TAIL_ALPHABET}]{${PITCH_TAIL_LENGTH}}$`);
export const isPitchToken = (value: string): boolean => value.length <= 48 && TOKEN.test(value);

export const pitchLinkUrl = (origin: string, token: string): string => `${origin.replace(/\/+$/, "")}/pitch/${token}`;
