// THE COMPANY'S PAPERS FOR ITS PROPOSALS — the rules both sides share (2026-12-08 — owner: "we're missing where a user
// can upload his terms, policy, or warranty that automatically goes with proposal they're sending to the client, and
// when the client accepts the proposal, it accepts the terms, policy, or warranty … in the proposal it should be a
// checkbox … make it smart").
//
// A company uploads its papers once, in Company → Branding. Each one is a file (CompanyDocument) of a kind — terms,
// warranty, policy, other — and says whether it goes with every proposal by itself. One proposal may carry its own
// ticks instead (ProposalDocumentSet.idsJson); with none, it carries the company's list as it stands. The client reads
// them on the proposal page and agrees to them by accepting — and what they agreed to is frozen there, file for file.
// Pure: no database, no store.

export const DOC_KINDS = ["TERMS", "WARRANTY", "POLICY", "OTHER"] as const;
export type CompanyDocKind = (typeof DOC_KINDS)[number];

export const DOC_KIND_LABEL: Record<CompanyDocKind, string> = {
  TERMS: "Terms & conditions",
  WARRANTY: "Warranty",
  POLICY: "Policy",
  OTHER: "Other document",
};

export function companyDocKindOf(v: unknown): CompanyDocKind {
  const k = String(v ?? "").toUpperCase();
  return (DOC_KINDS as readonly string[]).includes(k) ? (k as CompanyDocKind) : "OTHER";
}

/** A PDF opens on the client's page in one tap; a picture too; a Word file is downloaded. */
export const COMPANY_DOC_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
] as const;
export type CompanyDocType = (typeof COMPANY_DOC_TYPES)[number];
export const COMPANY_DOC_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx";
export const COMPANY_DOC_MAX_BYTES = 25 * 1024 * 1024;
/** How many papers a company keeps on its list. */
export const COMPANY_DOC_MAX_COUNT = 12;
export const COMPANY_DOC_NAME_MAX = 80;

const EXT: Record<string, CompanyDocType> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
};
const ENDING: Record<CompanyDocType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/msword": "doc",
};

/** The file's type — by what the browser says, else by the file's ending; null for anything this list does not take. */
export function companyDocTypeOf(contentType: string | null | undefined, name: string | null | undefined): CompanyDocType | null {
  const t = (contentType ?? "").toLowerCase().split(";")[0].trim();
  if ((COMPANY_DOC_TYPES as readonly string[]).includes(t)) return t as CompanyDocType;
  if (t === "image/jpg") return "image/jpeg";
  const ext = (name ?? "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  // A browser that names no type (or a generic one) is believed by the ending.
  return !t || t === "application/octet-stream" ? (EXT[ext] ?? null) : null;
}

/** "PDF" / "JPG" / "WORD" — the tag on a row. */
export function companyDocTag(contentType: string | null | undefined): string {
  const t = companyDocTypeOf(contentType, null);
  if (!t) return "FILE";
  if (t === "application/pdf") return "PDF";
  if (t.startsWith("image/")) return ENDING[t].toUpperCase();
  return "WORD";
}

/** True when the client's browser shows it in place (a PDF, a picture); a Word file is saved to their device. */
export function opensInBrowser(contentType: string | null | undefined): boolean {
  const t = companyDocTypeOf(contentType, null);
  return !!t && (t === "application/pdf" || t.startsWith("image/"));
}

/** "12.4 MB", "840 KB". */
export function companyDocSize(bytes: number | null | undefined): string {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b <= 0) return "";
  return b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(b >= 10 * 1024 * 1024 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

/** Why a file can't go up, in plain words; null when it can. */
export function companyDocRefusal(name: string | null | undefined, contentType: string | null | undefined, bytes: number): string | null {
  if (!companyDocTypeOf(contentType, name)) return "A PDF, a Word file or a picture, please (PDF, DOCX, JPG, PNG).";
  if (!Number.isFinite(bytes) || bytes <= 0) return "That file is empty.";
  if (bytes > COMPANY_DOC_MAX_BYTES) return `That file is ${companyDocSize(bytes)} — the limit is ${companyDocSize(COMPANY_DOC_MAX_BYTES)}. Save it as a smaller PDF.`;
  return null;
}

/** The folder a company's papers live in; a record is refused for a file outside it. */
export const companyDocFolder = (organizationId: string) => `company-docs/${organizationId}/`;

/** "Acme Warranty (2026).pdf" → "Acme-Warranty-2026.pdf": a name the store takes, its ending kept. */
export function safeCompanyDocFile(name: string | null | undefined, type: CompanyDocType): string {
  const base = (name ?? "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    // 60, not more: the store adds a random ending, and a path part over 120 is not "safe" to it.
    .slice(0, 60);
  return `${base || "document"}.${ENDING[type]}`;
}

export const companyDocPathname = (organizationId: string, name: string | null | undefined, type: CompanyDocType, now = Date.now()) =>
  `${companyDocFolder(organizationId)}${now}-${safeCompanyDocFile(name, type)}`;

// ── the smart part: a file's name says what it is ─────────────────────────────

/** The kind a file's name points at: "Acme_Warranty_2026.pdf" → WARRANTY. A warranty is asked first — "Warranty
 *  terms.pdf" is a warranty — then a policy, then terms. */
export function guessCompanyDocKind(fileName: string | null | undefined): CompanyDocKind {
  const n = ` ${(fileName ?? "").toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9&]+/g, " ")} `;
  if (/ (warrant(y|ies)|guarantee|guaranty) /.test(n)) return "WARRANTY";
  if (/ (polic(y|ies)|cancel(lation)?|refunds?|privacy|safety|disclaimer|disclosure|notice|lien) /.test(n)) return "POLICY";
  if (/ (terms?|conditions?|t&c|tc|tcs|contract|agreement|fine print) /.test(n)) return "TERMS";
  return "OTHER";
}

/** The name the client reads, from the file's own: "acme_warranty-2026.pdf" → "Acme warranty 2026". A file named
 *  nothing useful ("scan0001.pdf", "document.pdf") takes its kind's name instead. */
export function companyDocNameOf(fileName: string | null | undefined, kind: CompanyDocKind = guessCompanyDocKind(fileName)): string {
  const raw = (fileName ?? "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s*-\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const empty = !raw || /^(scan|img|image|doc|document|file|untitled|new|copy|pdf)?[\s\d()]*$/i.test(raw);
  if (empty) return DOC_KIND_LABEL[kind];
  const words = /[a-z]/.test(raw) && /[A-Z]/.test(raw) ? raw : raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  return words.slice(0, COMPANY_DOC_NAME_MAX);
}

export function cleanCompanyDocName(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, COMPANY_DOC_NAME_MAX);
}

// ── which papers go with one proposal ─────────────────────────────────────────

/** A document as every screen reads it. */
export type CompanyDocRow = {
  id: string;
  kind: CompanyDocKind;
  name: string;
  fileName: string;
  contentType: string;
  bytes: number;
  attachDefault: boolean;
  removed: boolean;
};

/** What was agreed to at acceptance, frozen with the proposal. */
export type AcceptedDoc = { id: string; name: string; kind: CompanyDocKind; fileName: string; contentType: string; bytes: number };

/** The office's own ticks, as stored: null (or anything unreadable) = "the company's list as it stands". */
export function parseDocIds(json: string | null | undefined): string[] | null {
  if (json == null) return null;
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return null;
    return [...new Set(v.filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x)))];
  } catch {
    return null;
  }
}

export function parseAcceptedDocs(json: string | null | undefined): AcceptedDoc[] | null {
  if (json == null) return null;
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return null;
    return v
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .filter((x) => typeof x.id === "string" && typeof x.name === "string")
      .map((x) => ({ id: String(x.id), name: String(x.name), kind: companyDocKindOf(x.kind), fileName: String(x.fileName ?? ""), contentType: String(x.contentType ?? ""), bytes: Number(x.bytes) || 0 }));
  } catch {
    return null;
  }
}

/** Kinds in the order a client reads them: terms, warranty, policies, the rest. */
const KIND_ORDER: Record<CompanyDocKind, number> = { TERMS: 0, WARRANTY: 1, POLICY: 2, OTHER: 3 };

/** The company's list, sorted the way every screen shows it. */
export function sortCompanyDocs<T extends { kind: CompanyDocKind; name: string; position?: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name));
}

/**
 * THE PAPERS ONE OPEN PROPOSAL CARRIES. With no ticks of its own, every paper the company marked "goes with every
 * proposal"; with its own ticks, exactly those — and never one the company has since removed.
 */
export function attachedDocs<T extends { id: string; attachDefault: boolean; removed: boolean }>(all: T[], ids: string[] | null): T[] {
  const live = all.filter((d) => !d.removed);
  if (!ids) return live.filter((d) => d.attachDefault);
  const want = new Set(ids);
  return live.filter((d) => want.has(d.id));
}

/** A proposal the client has said yes to (or that is finished or paid): its papers are the frozen ones, never the list. */
export function isSettledStatus(status: string | null | undefined): boolean {
  return status === "ACCEPTED" || status === "COMPLETED" || status === "PAID";
}

/** "Terms & conditions", "Terms & conditions and Warranty", "A, B and C". */
export function docNamesLine(names: string[]): string {
  const n = names.map((x) => x.trim()).filter(Boolean);
  if (n.length <= 1) return n[0] ?? "";
  return `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/** The heading over a proposal's papers on the client's page, from what is really there: "Terms & conditions",
 *  "Warranty", "Terms & warranty", "Terms, warranty & policies" — and "Documents" for anything else. */
export function papersTitle(kinds: CompanyDocKind[]): string {
  const has = new Set(kinds);
  const named = (["TERMS", "WARRANTY", "POLICY"] as const).filter((k) => has.has(k));
  if (!named.length) return "Documents";
  if (named.length === 1 && !has.has("OTHER")) return named[0] === "TERMS" ? "Terms & conditions" : named[0] === "WARRANTY" ? "Warranty" : "Policies";
  const words: string[] = named.map((k) => (k === "TERMS" ? "terms" : k === "WARRANTY" ? "warranty" : "policies"));
  if (has.has("OTHER")) words.push("documents");
  const line = words.length === 2 ? `${words[0]} & ${words[1]}` : `${words.slice(0, -1).join(", ")} & ${words[words.length - 1]}`;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** The client's link to one paper of a proposal. */
export const proposalDocHref = (publicId: string, docId: string, download = false) =>
  `/api/public-quote/${encodeURIComponent(publicId)}/document/${encodeURIComponent(docId)}${download ? "?download=1" : ""}`;

/** The office's link to one of its own papers. */
export const companyDocHref = (docId: string, download = false) => `/api/company/documents/file/${encodeURIComponent(docId)}${download ? "?download=1" : ""}`;

/** What the client's page shows for one paper. */
export type PortalDoc = { id: string; name: string; kind: CompanyDocKind; kindLabel: string; tag: string; size: string; href: string; inBrowser: boolean };

/** The client page's whole block: the papers, and — once accepted — when, and by whom. */
export type PortalDocs = { docs: PortalDoc[]; accepted: { on: string; name: string | null } | null };
