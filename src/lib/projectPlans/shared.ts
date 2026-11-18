// THE PROJECT'S BUILDING PLANS — the rules both sides share (2026-11-18 — owner: "In remodelers and new builders, in
// projects, add option to upload the building plan. That way during the whole project that plan can be used for
// sending to contractors the plan and also for the remodeler or contractor to extract from that plan what they
// needed … quantity, sizing, or whatever it is. Make it smart.").
//
// A plan is one of the project's files (ProjectFile, kind PLAN) — so a request for quotes can attach it like any
// other project file, and the client's page can show it — but it goes up by its own door: straight from the browser
// to the private store, up to 100 MB (a permit set is no 8 MB photo), under projects/<project>/plans/. Pure.

export const PLAN_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export type PlanType = (typeof PLAN_TYPES)[number];
export const PLAN_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp";
export const PLAN_MAX_BYTES = 100 * 1024 * 1024;
/** How many plans a project keeps (a set, its revisions, a few details). */
export const PLAN_MAX_COUNT = 40;

const EXT: Record<string, PlanType> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** A PDF or a picture of a sheet — by what the browser says, else by the file's ending; null for anything else. */
export function planTypeOf(contentType: string | null | undefined, name: string | null | undefined): PlanType | null {
  const t = (contentType ?? "").toLowerCase().split(";")[0].trim();
  if ((PLAN_TYPES as readonly string[]).includes(t)) return t as PlanType;
  if (t === "image/jpg") return "image/jpeg";
  const ext = (name ?? "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  // A browser that names no type (or a generic one) is believed by the ending.
  return !t || t === "application/octet-stream" ? (EXT[ext] ?? null) : null;
}

/** The folder a project's plans live in; a record is refused for a file outside it. */
export const planFolder = (projectId: string) => `projects/${projectId}/plans/`;

/** "A-set rev 2.pdf" → "A-set-rev-2.pdf": a name the store takes, its ending kept. */
export function safePlanFile(name: string | null | undefined, type: PlanType): string {
  const ending = type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const base = (name ?? "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    // 60, not more: the store adds a 31-character random ending, and a path part over 120 is not "safe" to it.
    .slice(0, 60);
  return `${base || "plan"}.${ending}`;
}

export const planPathname = (projectId: string, name: string | null | undefined, type: PlanType, now = Date.now()) => `${planFolder(projectId)}${now}-${safePlanFile(name, type)}`;

/** The name the list shows: the file's own, without its ending. */
export function planNameOf(fileName: string | null | undefined): string {
  const n = (fileName ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return (n || "Building plan").slice(0, 120);
}

/** "12.4 MB", "840 KB". */
export function planSize(bytes: number | null | undefined): string {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b <= 0) return "";
  return b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(b >= 10 * 1024 * 1024 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

/** Why a file can't go up, in plain words; null when it can. */
export function planRefusal(name: string | null | undefined, contentType: string | null | undefined, bytes: number): string | null {
  if (!planTypeOf(contentType, name)) return "A PDF or a picture of the sheets, please (PDF, JPG, PNG).";
  if (!Number.isFinite(bytes) || bytes <= 0) return "That file is empty.";
  if (bytes > PLAN_MAX_BYTES) return `That file is ${planSize(bytes)} — the limit is ${planSize(PLAN_MAX_BYTES)}. Save the set as a smaller PDF, or upload it in parts.`;
  return null;
}

// ── "Send to subcontractors" ─────────────────────────────────────────────────
// The Plans card and the Subcontractors card are two cards on one page: the first says "a request with these
// plans", the second opens its request sheet with them ticked.
export const PLAN_SEND_EVENT = "jf:project-plans-send";
export type PlanSendDetail = { projectId: string; files: Array<{ id: string; name: string }> };

/** The stream the office reads a plan through (the viewer, "Ask the plan", Download). */
export const planHref = (fileId: string, download = false) => `/api/projects/plans/file/${fileId}${download ? "?download=1" : ""}`;

/** "PDF" / "JPG" / "PNG" — the tag on a plan's row. */
export function planTag(contentType: string | null | undefined): string {
  const t = planTypeOf(contentType, null);
  return t === "application/pdf" ? "PDF" : t === "image/png" ? "PNG" : t === "image/webp" ? "WEBP" : t === "image/jpeg" ? "JPG" : "FILE";
}
