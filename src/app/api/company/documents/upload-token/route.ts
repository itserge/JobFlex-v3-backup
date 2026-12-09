import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { requireManager } from "@/lib/orgContext";
import { COMPANY_DOC_MAX_BYTES, COMPANY_DOC_TYPES, companyDocFolder } from "@/lib/companyDocs/shared";
import { privateToken } from "@/lib/media/privateStore";
import { pageLockedResponse } from "@/lib/customPageAccess";

export const runtime = "nodejs";

// STRAIGHT FROM THE OFFICE'S BROWSER TO THE PRIVATE STORE (2026-12-08): the upload token for one of the company's
// papers — its terms, a warranty, a policy — handed to an owner or a manager, under that company's own folder only,
// for a PDF, a Word file or a picture up to 25 MB. The browser records the file after it lands
// (actions/companyDocuments addCompanyDocument, which checks the folder again).
export async function POST(req: Request) {
  const storeToken = privateToken();
  if (!storeToken) return NextResponse.json({ error: "File storage is not set up on this server." }, { status: 503 });
  let organizationId: string;
  try {
    organizationId = (await requireManager()).organizationId;
  } catch {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }
  const lock = await pageLockedResponse(organizationId, "company");
  if (lock) return lock;
  let body: HandleUploadBody;
  try {
    body = (await req.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  try {
    const json = await handleUpload({
      body,
      request: req,
      token: storeToken,
      onBeforeGenerateToken: async (pathname) => {
        // company-docs/<company>/<file> — the company named in the path must be the caller's.
        if (!/^company-docs\/[A-Za-z0-9_-]+\/[^/]+$/.test(pathname) || !pathname.startsWith(companyDocFolder(organizationId))) throw new Error("Wrong folder");
        return {
          allowedContentTypes: [...COMPANY_DOC_TYPES],
          maximumSizeInBytes: COMPANY_DOC_MAX_BYTES,
          addRandomSuffix: true,
          validUntil: Date.now() + 60 * 60_000,
          tokenPayload: JSON.stringify({ organizationId }),
        };
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload refused";
    return NextResponse.json({ error: message }, { status: message === "Not authorized" ? 403 : 400 });
  }
}
