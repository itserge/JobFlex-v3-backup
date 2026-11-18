"use server";
// THE PITCH DECK'S LINKS, FROM /admin/investors (owner, 2026-11-18). Every export of this file is a public endpoint:
// each one checks for a platform admin itself.
import { requirePlatformAdmin } from "@/lib/orgContext";
import { closePitchLink, makePitchLink, pitchLinkRows } from "@/lib/pitchDeckLinks";
import type { PitchLinkRow } from "@/lib/pitchDeckPdfShared";

type Answer = { ok: true; links: PitchLinkRow[]; made?: string } | { ok: false; error: string };

export async function makePitchLinkAction(input: Record<string, unknown> = {}): Promise<Answer> {
  const admin = await requirePlatformAdmin();
  try {
    const r = await makePitchLink({ name: typeof input.name === "string" ? input.name : "", figures: input.figures === true }, admin.email ?? null);
    if (!r.ok) return r;
    return { ok: true, links: await pitchLinkRows(), made: r.link.token };
  } catch {
    return { ok: false, error: "The link could not be made. Try again." };
  }
}

export async function closePitchLinkAction(token: unknown): Promise<Answer> {
  await requirePlatformAdmin();
  try {
    if (typeof token === "string") await closePitchLink(token);
    return { ok: true, links: await pitchLinkRows() };
  } catch {
    return { ok: false, error: "The link could not be closed. Try again." };
  }
}
