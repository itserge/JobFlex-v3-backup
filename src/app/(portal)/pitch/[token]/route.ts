// GET /pitch/<token> — the pitch deck for whoever holds one of its links (owner, 2026-11-18: "add a custom link as
// well, to send the link to anyone"). No door and no sign-in: the link is the key, made and closed on /admin/investors
// (lib/pitchDeckLinks). It answers with the PDF itself, shown in the browser — the same file the admin downloads, made
// at that moment, with the live figures only when the link was made with them. A closed or unknown link gets a plain
// "not active". Search engines are told to stay out, and each address may ask 30 times an hour.
import { createElement } from "react";
import { after } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { livePitchLink, notePitchOpen } from "@/lib/pitchDeckLinks";
import { buildPitchPdfData } from "@/lib/pitchDeckPdfData";
import { pitchFileName } from "@/lib/pitchDeckPdfShared";
import { PitchDeckPdfDocument } from "@/lib/pdf/PitchDeckPdf";
import { HOUR, ipFromRequest, rateLimitShared } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };
const plain = (text: string, status: number) => new Response(text, { status, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const gate = await rateLimitShared(`pitch-deck:${ipFromRequest(req)}`, 30, HOUR);
  if (!gate.ok) return plain("Too many requests. Try again in an hour.", 429);
  const link = await livePitchLink(token);
  if (!link) return plain("This pitch deck link is not active. Ask JobFlex for a new one — jobflex.app", 404);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") ?? (host?.startsWith("localhost") || host?.startsWith("127.0.0.1") ? "http" : "https");
  try {
    // A reader's open reads the figures as they are kept; only an admin's own download asks Meta again.
    const data = await buildPitchPdfData({ figures: link.figures, origin: host ? `${proto}://${host}` : null, refresh: false });
    const pdf = await renderToBuffer(createElement(PitchDeckPdfDocument, { data }) as unknown as Parameters<typeof renderToBuffer>[0]);
    after(() => notePitchOpen(link.token));
    return new Response(new Uint8Array(pdf), {
      headers: { ...HEADERS, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${pitchFileName(data.deck.unit.today, link.figures)}"`, "Content-Length": String(pdf.length) },
    });
  } catch (err) {
    console.error("[pitch-deck-link] could not be made", err);
    return plain("The pitch deck could not be opened just now. Try again in a minute.", 500);
  }
}
