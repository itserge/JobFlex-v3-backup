import { NextResponse } from "next/server";
import { proposalDocFile, companyDocResponse } from "@/lib/companyDocs/server";
import { opensInBrowser } from "@/lib/companyDocs/shared";
import { rateLimitShared, ipFromRequest, HOUR } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ONE PAPER OF A PROPOSAL, FOR THE CLIENT (2026-12-08): the company's terms, warranty or policy as the proposal
// carries it. No sign-in — the proposal's own link is the key — but the paper must go with THIS proposal right now
// (or be one the client accepted it with): a company's other papers, and another company's, answer "Not found".
// A PDF or a picture opens in the browser; a Word file, or `?download=1`, is saved.
export async function GET(req: Request, ctx: { params: Promise<{ publicId: string; id: string }> }) {
  const { publicId, id } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(publicId) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return text("Not found", 404);
  const gate = await rateLimitShared(`quote-doc:${ipFromRequest(req)}`, 120, HOUR);
  if (!gate.ok) return NextResponse.json({ error: "Too many requests — try again later." }, { status: 429 });
  const f = await proposalDocFile(publicId, id).catch(() => null);
  if (!f) return text("Not found", 404);
  const download = Boolean(new URL(req.url).searchParams.get("download")) || !opensInBrowser(f.contentType);
  try {
    return await companyDocResponse(f, { range: req.headers.get("range"), download });
  } catch (err) {
    console.warn("[public-quote/document] could not read the file:", err instanceof Error ? err.message : err);
    return text("This document is not reachable right now — try again in a minute.", 503);
  }
}

function text(body: string, status: number): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
