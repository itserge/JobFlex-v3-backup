"use server";
// THE COMPANY'S PAPERS FOR ITS PROPOSALS — what the screens call (2026-12-08; lib/companyDocs).
//
// Company → Branding keeps the list: an owner or a manager adds a paper after it lands in the store, names it, says
// what it is, says whether it goes with every proposal, and takes it off. A proposal's editor reads the list with
// that proposal's ticks and writes them — anyone who works on proposals, on their own proposals only where the role
// says so. Every action answers { ok } with words a person can read; none throws at the screen.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isOwnerOrManager, requireManager, requireProposalStaff } from "@/lib/orgContext";
import { requirePage } from "@/lib/customPageAccess";
import { companyDocs, proposalDocState, recordCompanyDoc, removeCompanyDoc, setProposalDocs, updateCompanyDoc, type ProposalDocState } from "@/lib/companyDocs/server";
import { COMPANY_DOC_NAME_MAX, DOC_KINDS, type CompanyDocRow } from "@/lib/companyDocs/shared";

type Fail = { ok: false; error: string };
const words = (err: unknown, fallback: string): Fail => ({ ok: false, error: err instanceof Error && err.message && err.message.length < 200 ? err.message : fallback });

const idInput = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** The company's list — for Company → Branding. Anyone on proposals may read it; only a manager changes it. */
export async function listCompanyDocuments(): Promise<{ ok: true; docs: CompanyDocRow[]; canEdit: boolean } | Fail> {
  try {
    const { organizationId, role } = await requireProposalStaff();
    return { ok: true, docs: await companyDocs(organizationId), canEdit: isOwnerOrManager(role) };
  } catch (err) {
    return words(err, "Couldn't load your documents.");
  }
}

const addInput = z.object({
  fileName: z.string().min(1).max(300),
  url: z.string().min(1).max(2000),
  contentType: z.string().max(200).nullable().optional(),
  bytes: z.number().finite().nonnegative().nullable().optional(),
});

/** A paper that just landed in the store joins the list (its kind and name are read off the file's name). */
export async function addCompanyDocument(raw: unknown): Promise<{ ok: true; doc: CompanyDocRow } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    await requirePage(organizationId, "company");
    const d = addInput.parse(raw);
    const doc = await recordCompanyDoc(organizationId, { fileName: d.fileName, url: d.url, contentType: d.contentType ?? null, bytes: d.bytes ?? null }, user.id);
    revalidatePath("/dashboard/company");
    return { ok: true, doc };
  } catch (err) {
    return words(err, "Couldn't save that document.");
  }
}

const updateInput = z.object({
  id: idInput,
  name: z.string().max(COMPANY_DOC_NAME_MAX * 2).optional(),
  kind: z.enum(DOC_KINDS).optional(),
  attachDefault: z.boolean().optional(),
});

export async function updateCompanyDocument(raw: unknown): Promise<{ ok: true; doc: CompanyDocRow } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    await requirePage(organizationId, "company");
    const d = updateInput.parse(raw);
    const doc = await updateCompanyDoc(organizationId, d.id, { name: d.name, kind: d.kind, attachDefault: d.attachDefault }, user.id);
    revalidatePath("/dashboard/company");
    return { ok: true, doc };
  } catch (err) {
    return words(err, "Couldn't save that change.");
  }
}

export async function removeCompanyDocument(rawId: unknown): Promise<{ ok: true } | Fail> {
  try {
    const { organizationId, user } = await requireManager();
    await requirePage(organizationId, "company");
    await removeCompanyDoc(organizationId, idInput.parse(rawId), user.id);
    revalidatePath("/dashboard/company");
    return { ok: true };
  } catch (err) {
    return words(err, "Couldn't remove that document.");
  }
}

/** One proposal's papers, for its editor: the list with this proposal's ticks, or what the client agreed to. */
export async function proposalDocuments(rawId: unknown): Promise<{ ok: true; state: ProposalDocState } | Fail> {
  try {
    const { organizationId, proposalScope } = await requireProposalStaff();
    const state = await proposalDocState(organizationId, idInput.parse(rawId), proposalScope);
    if (!state) return { ok: false, error: "Proposal not found." };
    return { ok: true, state };
  } catch (err) {
    return words(err, "Couldn't load this proposal's documents.");
  }
}

const setInput = z.object({ proposalId: idInput, ids: z.array(idInput).max(40).nullable() });

/** The ticks for one proposal. `ids: null` puts it back on "what goes with every proposal". */
export async function setProposalDocuments(raw: unknown): Promise<{ ok: true; state: ProposalDocState } | Fail> {
  try {
    const { organizationId, proposalScope } = await requireProposalStaff();
    const d = setInput.parse(raw);
    return { ok: true, state: await setProposalDocs(organizationId, d.proposalId, d.ids, proposalScope) };
  } catch (err) {
    return words(err, "Couldn't save that choice.");
  }
}
