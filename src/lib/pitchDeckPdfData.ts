import "server-only";
// THE PITCH DECK PDF'S DATA (owner, 2026-11-18). Everything the PDF says that is not a fixed sentence, read at the
// moment it is asked for: the investor link's own deck data (lib/investorPitchData — the figures as the link's readers
// see them, the comparison, the owner's words for the raise and what is next), the prices a NEW shop sees today
// (the new plans when their switch is on, else the earlier ones — the same read as the landing page's), the founders
// (the saved box, else the owner's first words) and the screens.
import { promises as fs } from "node:fs";
import path from "node:path";
import { forReaders, investorReport } from "@/lib/investors";
import { readInvestorPitch } from "@/lib/investorPitch";
import { buildPitchData } from "@/lib/investorPitchData";
import { getPlanCatalog } from "@/lib/planCatalogServer";
import { readToolCatalog } from "@/lib/toolPlans/prices";
import { toolsPlansOn } from "@/lib/toolPlans/server";
import { storedTrialOffer } from "@/lib/trialOffer";
import { classicPricing, teamPeople, toolsPricing, type PitchPricing } from "@/lib/pitchDeckPdfShared";
import type { PitchPdfData, PitchPdfImage } from "@/lib/pdf/PitchDeckPdf";

/** The screens the PDF draws: public/investors/deck-pdf/<name>.jpg (JPG copies — the PDF library reads no WebP — of
 *  the investor tour's screens, and four newer ones from the tutorial films; every name and address on them made up). */
export const PITCH_IMAGES = [
  "ai-desk", "roof-estimator", "client-proposal", "calendar", "financials", "reviews", "fence-studio", "hvac-design", "deck-roof-3d", "smart-proposal", "blueprint",
  "homeowner-portal", "home-dashboard", "lead-offer", "projects-overview", "subs-quotes", "inbox-ai", "pipeline",
] as const;

/** One screen: from this server's own files (next.config traces the folder into the route), else over the site's own
 *  address; a screen that cannot be had leaves its frame empty — the PDF is never refused for a picture. */
async function loadImage(name: string, origin: string | null): Promise<PitchPdfImage> {
  try {
    return { data: await fs.readFile(path.join(process.cwd(), "public", "investors", "deck-pdf", `${name}.jpg`)), format: "jpg" };
  } catch {
    /* not on this server's disk — ask the site */
  }
  if (!origin) return null;
  try {
    const res = await fetch(`${origin}/investors/deck-pdf/${name}.jpg`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) return null;
    return { data: Buffer.from(await res.arrayBuffer()), format: "jpg" };
  } catch {
    return null;
  }
}

export async function buildPitchPdfData({ figures, origin = null, refresh = true }: {
  figures: boolean;
  /** This site's own address ("https://www.jobflex.app"), for a screen the disk does not have. */
  origin?: string | null;
  /** An admin's own download asks Meta for the spend again when the kept read is over an hour old (as /admin/investors
   *  does); a reader's open of a link reads what is kept (as the investor link does). */
  refresh?: boolean;
}): Promise<PitchPdfData> {
  const [report, plans, pitch, toolsOn, images] = await Promise.all([
    investorReport({ refreshMeta: figures && refresh }).then(forReaders),
    getPlanCatalog().catch(() => []),
    readInvestorPitch(),
    toolsPlansOn().catch(() => false),
    Promise.all(PITCH_IMAGES.map(async (name) => [name, await loadImage(name, origin)] as const)),
  ]);
  const deck = buildPitchData("", report, plans, pitch);
  let pricing: PitchPricing = classicPricing(deck.plans);
  if (toolsOn) {
    try {
      pricing = toolsPricing(await readToolCatalog(), storedTrialOffer().days);
    } catch {
      /* the prices could not be read: the earlier plans stand */
    }
  }
  return {
    deck,
    figures,
    pricing,
    team: teamPeople(pitch.team),
    images: Object.fromEntries(images),
    // Anywhere but the live site the figures are a test copy's: marked, so they are never taken for JobFlex's.
    sample: process.env.VERCEL_ENV !== "production",
  };
}
