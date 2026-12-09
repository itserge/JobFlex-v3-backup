import "server-only";
// THE COMPANY'S PAPERS FOR ITS PROPOSALS — the database half (2026-12-08; the rules are ./shared).
//
//   · companyDocUpload    — where a paper goes before it moves: the store's mode and the path (and the local PUT link
//                           in development), after the type and the size are checked.
//   · recordCompanyDoc    — the row for a file that landed, checked to be under this company's folder; its kind and
//                           its name are read off the file's own name.
//   · companyDocs         — the company's list, the way every screen shows it.
//   · updateCompanyDoc / removeCompanyDoc — the name, the kind, "goes with every proposal"; and off the list (the
//                           file stays: a proposal accepted with it keeps reading it).
//   · proposalDocState    — one proposal in the office: every paper with its tick, or what was agreed to.
//   · setProposalDocs     — the office's own ticks for one proposal.
//   · docsOfProposal      — what a proposal carries right now: the frozen ones once accepted, else the list by its
//                           ticks. The client's page, the accept route, the email and the PDF all read it here.
//   · acceptedDocsWrite   — the freeze, as one write for the acceptance's own transaction.
//   · proposalDocFile     — one paper's stored file for the client's link, only while the proposal carries it.
//
// The two tables are read behind a catch wherever a client's page depends on them: a missing table costs the papers,
// never the proposal.
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isPrivateFileUnder, kindOfUrl, presignedGet, readLocal, safePathname, storageMode } from "@/lib/media/privateStore";
import { uploadTicket } from "@/lib/media/signedLink";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import {
  COMPANY_DOC_MAX_BYTES,
  COMPANY_DOC_MAX_COUNT,
  DOC_KIND_LABEL,
  attachedDocs,
  cleanCompanyDocName,
  companyDocFolder,
  companyDocKindOf,
  companyDocNameOf,
  companyDocPathname,
  companyDocRefusal,
  companyDocSize,
  companyDocTag,
  companyDocTypeOf,
  guessCompanyDocKind,
  isSettledStatus,
  opensInBrowser,
  parseAcceptedDocs,
  parseDocIds,
  proposalDocHref,
  safeCompanyDocFile,
  sortCompanyDocs,
  type AcceptedDoc,
  type CompanyDocKind,
  type CompanyDocRow,
  type PortalDocs,
} from "./shared";

const SELECT = { id: true, kind: true, name: true, fileName: true, contentType: true, bytes: true, attachDefault: true, position: true, removedAt: true } as const;
type Stored = { id: string; kind: string; name: string; fileName: string; contentType: string; bytes: number; attachDefault: boolean; position: number; removedAt: Date | null };

const rowOf = (d: Stored): CompanyDocRow & { position: number } => ({
  id: d.id,
  kind: companyDocKindOf(d.kind),
  name: d.name,
  fileName: d.fileName,
  contentType: d.contentType,
  bytes: d.bytes,
  attachDefault: d.attachDefault,
  removed: d.removedAt != null,
  position: d.position,
});

const frozenOf = (d: CompanyDocRow): AcceptedDoc => ({ id: d.id, name: d.name, kind: d.kind, fileName: d.fileName, contentType: d.contentType, bytes: d.bytes });

// ── before the upload ────────────────────────────────────────────────────────

export type CompanyDocUpload = { ok: true; mode: "blob" | "local"; pathname: string; contentType: string; uploadUrl?: string } | { ok: false; error: string; status: number };

/** Where a paper goes: a PDF, a Word file or a picture up to 25 MB, under company-docs/<company>/. */
export function companyDocUpload(organizationId: string, name: string | null | undefined, contentType: string | null | undefined, bytes: number): CompanyDocUpload {
  const no = companyDocRefusal(name, contentType, bytes);
  const type = companyDocTypeOf(contentType, name);
  if (no || !type) return { ok: false, error: no ?? "A PDF, a Word file or a picture, please.", status: !type ? 415 : bytes > COMPANY_DOC_MAX_BYTES ? 413 : 400 };
  const mode = storageMode();
  const pathname = safePathname(companyDocPathname(organizationId, name, type));
  if (mode === "blob") return { ok: true, mode, pathname, contentType: type };
  if (mode === "local") {
    const ticket = uploadTicket(pathname, type, Math.min(COMPANY_DOC_MAX_BYTES, Math.ceil(bytes * 1.01) + 1024));
    return { ok: true, mode, pathname, contentType: type, uploadUrl: `/api/crew/upload-local?ticket=${encodeURIComponent(ticket)}` };
  }
  return { ok: false, error: "File storage is not set up on this server yet — a document cannot be kept.", status: 503 };
}

// ── the company's list ───────────────────────────────────────────────────────

/** The company's papers, sorted for the screen. Removed ones only when asked. */
export async function companyDocs(organizationId: string, opts: { withRemoved?: boolean } = {}): Promise<CompanyDocRow[]> {
  const rows = await db.companyDocument.findMany({ where: { organizationId, ...(opts.withRemoved ? {} : { removedAt: null }) }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: SELECT });
  return sortCompanyDocs(rows.map(rowOf)).map(({ position: _p, ...d }) => d);
}

/** The row for a paper that landed in the store. */
export async function recordCompanyDoc(organizationId: string, input: { fileName: string; url: string; contentType: string | null; bytes: number | null }, actorId: string | null): Promise<CompanyDocRow> {
  if (!isPrivateFileUnder(input.url, companyDocFolder(organizationId))) throw new Error("That file is not one of this company's documents.");
  const type = companyDocTypeOf(input.contentType, input.fileName) ?? companyDocTypeOf(null, input.url);
  if (!type) throw new Error("A PDF, a Word file or a picture, please.");
  const live = await db.companyDocument.findMany({ where: { organizationId, removedAt: null }, select: { position: true } });
  if (live.length >= COMPANY_DOC_MAX_COUNT) throw new Error(`You already keep ${COMPANY_DOC_MAX_COUNT} documents — remove one you no longer use first.`);
  const kind = guessCompanyDocKind(input.fileName);
  const name = companyDocNameOf(input.fileName, kind);
  const bytes = Number.isFinite(input.bytes) && Number(input.bytes) > 0 ? Math.round(Number(input.bytes)) : 0;
  const created = await db.companyDocument.create({
    data: {
      organizationId,
      kind,
      name,
      fileName: safeCompanyDocFile(input.fileName, type),
      url: input.url,
      contentType: type,
      bytes,
      attachDefault: true,
      position: live.reduce((m, r) => Math.max(m, r.position), 0) + 1,
      uploadedById: actorId,
    },
    select: SELECT,
  });
  await logActivity({ organizationId, actorId, kind: TRAIL_KINDS.SETTINGS, summary: `Added the document "${name}" (${DOC_KIND_LABEL[kind]}) — it goes with every proposal`, meta: { companyDocumentId: created.id } }).catch(() => {});
  const { position: _p, ...row } = rowOf(created);
  return row;
}

/** The name, the kind, "goes with every proposal". */
export async function updateCompanyDoc(organizationId: string, id: string, patch: { name?: string; kind?: CompanyDocKind; attachDefault?: boolean }, actorId: string | null): Promise<CompanyDocRow> {
  const cur = await db.companyDocument.findFirst({ where: { id, organizationId, removedAt: null }, select: SELECT });
  if (!cur) throw new Error("That document is no longer on your list.");
  const data: { name?: string; kind?: string; attachDefault?: boolean } = {};
  if (patch.name !== undefined) {
    const name = cleanCompanyDocName(patch.name);
    if (!name) throw new Error("Give the document a name — it is what your client reads.");
    if (name !== cur.name) data.name = name;
  }
  if (patch.kind !== undefined && companyDocKindOf(patch.kind) !== companyDocKindOf(cur.kind)) data.kind = companyDocKindOf(patch.kind);
  if (patch.attachDefault !== undefined && patch.attachDefault !== cur.attachDefault) data.attachDefault = patch.attachDefault;
  if (!Object.keys(data).length) {
    const { position: _p, ...same } = rowOf(cur);
    return same;
  }
  const next = await db.companyDocument.update({ where: { id: cur.id }, data, select: SELECT });
  if (data.attachDefault !== undefined) {
    await logActivity({ organizationId, actorId, kind: TRAIL_KINDS.SETTINGS, summary: data.attachDefault ? `"${next.name}" now goes with every proposal` : `"${next.name}" no longer goes with every proposal — tick it on the ones that need it`, meta: { companyDocumentId: next.id } }).catch(() => {});
  }
  const { position: _p, ...row } = rowOf(next);
  return row;
}

/** Off the list. The file stays where it is: a proposal accepted with it keeps reading it. */
export async function removeCompanyDoc(organizationId: string, id: string, actorId: string | null): Promise<void> {
  const cur = await db.companyDocument.findFirst({ where: { id, organizationId, removedAt: null }, select: { id: true, name: true } });
  if (!cur) return;
  await db.companyDocument.update({ where: { id: cur.id }, data: { removedAt: new Date() } });
  await logActivity({ organizationId, actorId, kind: TRAIL_KINDS.SETTINGS, summary: `Removed the document "${cur.name}" — proposals already accepted with it keep it`, meta: { companyDocumentId: cur.id } }).catch(() => {});
}

/** One of the company's own papers, for the office's link. A removed one still opens — an accepted proposal names it. */
export async function companyDocFile(organizationId: string, id: string): Promise<{ url: string; contentType: string; fileName: string } | null> {
  const f = await db.companyDocument.findFirst({ where: { id, organizationId }, select: { url: true, contentType: true, fileName: true } });
  return f ?? null;
}

// ── one proposal ─────────────────────────────────────────────────────────────

export type ProposalDocState = {
  /** The company's papers, each with whether this proposal carries it. Empty once the proposal is settled. */
  rows: Array<CompanyDocRow & { on: boolean }>;
  /** True when this proposal has its own ticks (it no longer follows the company's list). */
  own: boolean;
  /** The proposal is accepted, finished or paid: nothing here changes any more. */
  settled: boolean;
  /** What was agreed to, when the proposal is settled and papers went with it. */
  accepted: { on: string; name: string | null; docs: AcceptedDoc[] } | null;
};

const dayOf = (d: Date) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(d);

/** One proposal in the office: every paper with its tick — or, once settled, what was agreed to. */
export async function proposalDocState(organizationId: string, proposalId: string, scope: { ownerId?: string } = {}): Promise<ProposalDocState | null> {
  const p = await db.proposal.findFirst({ where: { id: proposalId, organizationId, ...scope }, select: { id: true, status: true, acceptedAt: true } });
  if (!p) return null;
  const set = await db.proposalDocumentSet.findUnique({ where: { proposalId: p.id }, select: { idsJson: true, acceptedJson: true, acceptedAt: true, acceptedName: true } });
  if (isSettledStatus(p.status)) {
    const docs = parseAcceptedDocs(set?.acceptedJson) ?? [];
    const at = set?.acceptedAt ?? p.acceptedAt;
    return { rows: [], own: false, settled: true, accepted: docs.length && at ? { on: dayOf(at), name: set?.acceptedName ?? null, docs } : null };
  }
  const all = await companyDocs(organizationId);
  const ids = parseDocIds(set?.idsJson);
  const on = new Set(attachedDocs(all, ids).map((d) => d.id));
  return { rows: all.map((d) => ({ ...d, on: on.has(d.id) })), own: ids != null, settled: false, accepted: null };
}

/** The office's own ticks for one proposal. `ids: null` puts it back on the company's list. */
export async function setProposalDocs(organizationId: string, proposalId: string, ids: string[] | null, scope: { ownerId?: string } = {}): Promise<ProposalDocState> {
  const p = await db.proposal.findFirst({ where: { id: proposalId, organizationId, ...scope }, select: { id: true, status: true } });
  if (!p) throw new Error("Proposal not found");
  if (isSettledStatus(p.status)) throw new Error("This proposal is already accepted — the documents your client agreed to stay as they are.");
  let idsJson: string | null = null;
  if (ids) {
    const live = new Set((await companyDocs(organizationId)).map((d) => d.id));
    idsJson = JSON.stringify([...new Set(ids)].filter((id) => live.has(id)));
  }
  await db.proposalDocumentSet.upsert({ where: { proposalId: p.id }, create: { organizationId, proposalId: p.id, idsJson }, update: { idsJson } });
  const state = await proposalDocState(organizationId, proposalId, scope);
  if (!state) throw new Error("Proposal not found");
  return state;
}

export type ProposalDocs = { docs: AcceptedDoc[]; accepted: { at: Date; name: string | null } | null };

/**
 * WHAT A PROPOSAL CARRIES RIGHT NOW. Settled (accepted, finished, paid): the frozen papers and nothing else — a
 * proposal accepted before the company kept any papers carries none, whatever the list says today. Open: the list by
 * the proposal's own ticks, or by "goes with every proposal". Never throws.
 */
export async function docsOfProposal(p: { id: string; organizationId: string; status: string }): Promise<ProposalDocs> {
  try {
    const set = await db.proposalDocumentSet.findUnique({ where: { proposalId: p.id }, select: { idsJson: true, acceptedJson: true, acceptedAt: true, acceptedName: true } });
    if (isSettledStatus(p.status)) {
      const docs = parseAcceptedDocs(set?.acceptedJson) ?? [];
      return { docs, accepted: docs.length && set?.acceptedAt ? { at: set.acceptedAt, name: set.acceptedName ?? null } : null };
    }
    const all = await companyDocs(p.organizationId);
    return { docs: attachedDocs(all, parseDocIds(set?.idsJson)).map(frozenOf), accepted: null };
  } catch (err) {
    console.warn("[companyDocs] could not read a proposal's documents:", err instanceof Error ? err.message : err);
    return { docs: [], accepted: null };
  }
}

/** The client page's block, formatted on the server (lib/companyDocs/shared PortalDocs). */
export async function portalDocsOf(publicId: string, p: { id: string; organizationId: string; status: string }): Promise<PortalDocs> {
  const { docs, accepted } = await docsOfProposal(p);
  return {
    docs: docs.map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      kindLabel: DOC_KIND_LABEL[d.kind],
      tag: companyDocTag(d.contentType),
      size: companyDocSize(d.bytes),
      inBrowser: opensInBrowser(d.contentType),
      href: proposalDocHref(publicId, d.id, !opensInBrowser(d.contentType)),
    })),
    accepted: accepted ? { on: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(accepted.at), name: accepted.name } : null,
  };
}

/**
 * THE FREEZE — what was agreed to, written with the acceptance itself (pass the acceptance's transaction). A proposal
 * with no papers writes no row; but one that was accepted before, opened again and is accepted now WITHOUT papers has
 * its earlier record cleared, so it never shows papers this acceptance did not carry. The office's own ticks stay as
 * they were, for a proposal that is opened again.
 */
export async function acceptedDocsWrite(tx: Prisma.TransactionClient, p: { id: string; organizationId: string }, docs: AcceptedDoc[], at: Date, name: string | null): Promise<void> {
  if (!docs.length) {
    await tx.proposalDocumentSet.updateMany({ where: { proposalId: p.id, acceptedJson: { not: null } }, data: { acceptedJson: null, acceptedAt: null, acceptedName: null } });
    return;
  }
  const acceptedJson = JSON.stringify(docs);
  await tx.proposalDocumentSet.upsert({
    where: { proposalId: p.id },
    create: { organizationId: p.organizationId, proposalId: p.id, acceptedJson, acceptedAt: at, acceptedName: name },
    update: { acceptedJson, acceptedAt: at, acceptedName: name },
  });
}

/** A proposal the office marks accepted by hand (the client said yes on the phone): the papers it carried are frozen
 *  the same way, with no typed name. Best-effort — it never stops the status change. Call it BEFORE the status moves. */
export async function freezeDocsByOffice(p: { id: string; organizationId: string; status: string }): Promise<void> {
  try {
    if (isSettledStatus(p.status)) return;
    const { docs } = await docsOfProposal(p);
    await db.$transaction((tx) => acceptedDocsWrite(tx, p, docs, new Date(), null));
  } catch (err) {
    console.warn("[companyDocs] could not freeze a proposal's documents:", err instanceof Error ? err.message : err);
  }
}

/** One paper's stored file for the client's link — only while the proposal carries it (or was accepted with it). */
export async function proposalDocFile(publicId: string, docId: string): Promise<{ url: string; contentType: string; fileName: string } | null> {
  const p = await db.proposal.findUnique({ where: { publicId }, select: { id: true, organizationId: true, status: true, organization: { select: { deletedAt: true } } } });
  if (!p || p.organization.deletedAt) return null;
  const { docs } = await docsOfProposal(p);
  if (!docs.some((d) => d.id === docId)) return null;
  return companyDocFile(p.organizationId, docId);
}

// ── opening a file ───────────────────────────────────────────────────────────

/**
 * A stored paper as a Response. A file in the private store answers with a redirect to a short-lived store link, so
 * the browser's own PDF viewer opens it (the bytes never pass through this function); the local fallback streams it.
 * `download` (a Word file, or the Download button) sends it as a file to save.
 */
export async function companyDocResponse(f: { url: string; contentType: string; fileName: string }, opts: { range: string | null; download: boolean }): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const kind = kindOfUrl(f.url);
  if (kind === "private-blob") {
    const to = await presignedGet(f.url, 15 * 60_000, opts.download);
    return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "private, no-store" } });
  }
  if (kind === "local") {
    const r = await readLocal(f.url, opts.range, opts.download ? f.fileName : null);
    if (!r) return notFound();
    const headers: Record<string, string> = { ...r.headers, "Content-Type": f.contentType || r.headers["Content-Type"] };
    if (!opts.download) headers["Content-Disposition"] = `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._-]/g, "-")}"`;
    return new Response(r.body, { status: r.status, headers });
  }
  return notFound();
}
