// GET /api/admin/investors/pitch-deck — the pitch deck as a PDF file (owner, 2026-11-18: "pull out the pitch deck
// from the investors link, in a separate PDF file … that we would send it to anyone we want"). Platform admins only:
// the file is the owner's to send. `?figures=0` leaves the live numbers out (lib/pdf/PitchDeckPdf). Made fresh on
// every request — the figures are the moment's, and the day is in the file's name.
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { buildPitchPdfData } from "@/lib/pitchDeckPdfData";
import { pitchFileName } from "@/lib/pitchDeckPdfShared";
import { PitchDeckPdfDocument } from "@/lib/pdf/PitchDeckPdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  try {
    await requirePlatformAdmin();
  } catch (err) {
    const forbidden = err instanceof Error && err.message === "Platform admin only";
    return new Response(forbidden ? "Platform admins only." : "Sign in to the admin console.", { status: forbidden ? 403 : 401, headers: NO_STORE });
  }
  const url = new URL(req.url);
  const figures = url.searchParams.get("figures") !== "0";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") ?? (host?.startsWith("localhost") || host?.startsWith("127.0.0.1") ? "http" : "https");
  try {
    const data = await buildPitchPdfData({ figures, origin: host ? `${proto}://${host}` : null });
    // The renderer wants a <Document> element; the component returns one (as the investor figures' route does).
    const pdf = await renderToBuffer(createElement(PitchDeckPdfDocument, { data }) as unknown as Parameters<typeof renderToBuffer>[0]);
    return new Response(new Uint8Array(pdf), {
      headers: { ...NO_STORE, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${pitchFileName(data.deck.unit.today, figures)}"`, "Content-Length": String(pdf.length) },
    });
  } catch (err) {
    console.error("[pitch-deck-pdf] could not be made", err);
    return new Response("The pitch deck could not be made just now. Try again in a minute.", { status: 500, headers: NO_STORE });
  }
}
