"use server";
// The browser sent the company's StartTrial / CompleteRegistration to its Pixel (components/dashboard/MetaStartTrial,
// MetaPixelOnce): kept on the server too, so no other browser of the company sends it again (lib/ads/visitorPixel).
import { requireOrg } from "@/lib/orgContext";
import { noteMetaSent, type MetaOnceEvent } from "@/lib/ads/visitorPixel";

export async function markMetaSent(event: MetaOnceEvent, px: string | null): Promise<void> {
  if (event !== "StartTrial" && event !== "CompleteRegistration") return;
  try {
    const ctx = await requireOrg();
    await noteMetaSent(event, ctx.organizationId, typeof px === "string" && /^\d{10,20}$/.test(px) ? px : null);
  } catch {
    /* signed out — nothing to keep */
  }
}
