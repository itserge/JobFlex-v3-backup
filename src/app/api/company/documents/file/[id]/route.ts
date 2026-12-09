import { requireProposalStaff } from "@/lib/orgContext";
import { companyDocFile, companyDocResponse } from "@/lib/companyDocs/server";
import { opensInBrowser } from "@/lib/companyDocs/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ONE OF THE COMPANY'S OWN PAPERS, FOR THE OFFICE (2026-12-08): the terms, a warranty or a policy, opened from
// Company → Branding or from a proposal's tick list. The reader's session is checked every time — anyone who works
// on proposals — and the file must be the company's. A PDF or a picture opens in the browser; a Word file, or
// `?download=1`, is saved.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return text("Not found", 404);
  let organizationId: string;
  try {
    organizationId = (await requireProposalStaff()).organizationId;
  } catch {
    return text("Not found", 404);
  }
  const f = await companyDocFile(organizationId, id);
  if (!f) return text("Not found", 404);
  const download = Boolean(new URL(req.url).searchParams.get("download")) || !opensInBrowser(f.contentType);
  try {
    return await companyDocResponse(f, { range: req.headers.get("range"), download });
  } catch (err) {
    console.warn("[company/documents/file] could not read the file:", err instanceof Error ? err.message : err);
    return text("File storage is not reachable right now.", 503);
  }
}

function text(body: string, status: number): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
