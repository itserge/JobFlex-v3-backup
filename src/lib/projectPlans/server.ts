import "server-only";
// THE PROJECT'S BUILDING PLANS — the database half (2026-11-18; the rules are ./shared).
//
//   · planUpload  — where a plan goes before it moves: the store's mode and the path (and the local PUT link in
//                   development), after the type and the size are checked.
//   · recordPlan  — the project's file row (ProjectFile, kind PLAN) for a plan that landed, checked to be under
//                   that project's plans folder.
//   · plansOf     — the project's plans, newest first, for the Plans card.
//   · planFile    — one plan's stored file, for the stream route the viewer reads it through.
import { db } from "@/lib/db";
import { isPrivateFileUnder, safePathname, storageMode } from "@/lib/media/privateStore";
import { uploadTicket } from "@/lib/media/signedLink";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { PLAN_MAX_BYTES, PLAN_MAX_COUNT, planFolder, planNameOf, planPathname, planRefusal, planTypeOf, safePlanFile, type PlanType } from "./shared";

export type PlanRow = { id: string; name: string; contentType: string | null; bytes: number | null; at: string; clientVisible: boolean; by: string | null };

export type PlanUpload = { ok: true; mode: "blob" | "local"; pathname: string; contentType: string; uploadUrl?: string } | { ok: false; error: string; status: number };

/** Where a plan goes: a PDF or a picture up to 100 MB, under projects/<project>/plans/. */
export function planUpload(projectId: string, name: string | null | undefined, contentType: string | null | undefined, bytes: number): PlanUpload {
  const no = planRefusal(name, contentType, bytes);
  const type = planTypeOf(contentType, name);
  if (no || !type) return { ok: false, error: no ?? "A PDF or a picture of the sheets, please.", status: !type ? 415 : bytes > PLAN_MAX_BYTES ? 413 : 400 };
  const mode = storageMode();
  const pathname = safePathname(planPathname(projectId, name, type));
  if (mode === "blob") return { ok: true, mode, pathname, contentType: type };
  if (mode === "local") {
    const ticket = uploadTicket(pathname, type, Math.min(PLAN_MAX_BYTES, Math.ceil(bytes * 1.01) + 1024));
    return { ok: true, mode, pathname, contentType: type, uploadUrl: `/api/crew/upload-local?ticket=${encodeURIComponent(ticket)}` };
  }
  return { ok: false, error: "File storage is not set up on this server yet — a plan cannot be kept.", status: 503 };
}

/** The project's file row for a plan that landed in the store. */
export async function recordPlan(organizationId: string, projectId: string, input: { name: string; url: string; contentType: string | null; bytes: number | null }, actorId: string | null): Promise<{ id: string }> {
  const p = await db.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true, name: true, clientId: true } });
  if (!p) throw new Error("Project not found");
  if (!isPrivateFileUnder(input.url, planFolder(p.id))) throw new Error("That file is not one of this project's plans.");
  const type = planTypeOf(input.contentType, input.url);
  if (!type) throw new Error("A PDF or a picture of the sheets, please.");
  const have = await db.projectFile.count({ where: { organizationId, projectId: p.id, kind: "PLAN" } });
  if (have >= PLAN_MAX_COUNT) throw new Error(`This project already keeps ${PLAN_MAX_COUNT} plans — remove an old one first.`);
  const name = planNameOf(input.name);
  const row = await db.projectFile.create({
    data: { organizationId, projectId: p.id, name, kind: "PLAN", url: input.url, contentType: type, bytes: Number.isFinite(input.bytes) ? Math.round(Number(input.bytes)) : null, isLink: false, clientVisible: false, uploadedById: actorId },
    select: { id: true },
  });
  await logActivity({ organizationId, actorId, kind: TRAIL_KINDS.PROJECT, summary: `Added the building plan "${name}" to ${p.name}`, clientId: p.clientId, meta: { projectId: p.id, fileId: row.id } }).catch(() => {});
  return row;
}

/** The project's plans, newest first. Files only — a link kept as a "plan" in the client's files is not one to read. */
export async function plansOf(organizationId: string, projectId: string): Promise<PlanRow[]> {
  const rows = await db.projectFile.findMany({
    where: { organizationId, projectId, kind: "PLAN", isLink: false },
    orderBy: { createdAt: "desc" },
    take: PLAN_MAX_COUNT,
    select: { id: true, name: true, contentType: true, bytes: true, createdAt: true, clientVisible: true, uploadedById: true },
  });
  const ids = [...new Set(rows.map((r) => r.uploadedById).filter((x): x is string => !!x))];
  const who = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }).catch(() => []) : [];
  const nameOf = new Map(who.map((u) => [u.id, u.name]));
  return rows.map((r) => ({ id: r.id, name: r.name, contentType: r.contentType, bytes: r.bytes, at: r.createdAt.toISOString(), clientVisible: r.clientVisible, by: r.uploadedById ? (nameOf.get(r.uploadedById) ?? null) : null }));
}

/** One plan's stored file, for the stream route (/api/projects/plans/file/<id>): the viewer and "Ask the plan"
 *  read it through the reader's session, so nothing here is a link that runs out while a set is open. */
export async function planFile(organizationId: string, fileId: string): Promise<{ id: string; projectId: string; name: string; url: string; contentType: PlanType; fileName: string } | null> {
  const f = await db.projectFile.findFirst({ where: { id: fileId, organizationId, kind: "PLAN", isLink: false }, select: { id: true, projectId: true, name: true, url: true, contentType: true } });
  if (!f) return null;
  const type = planTypeOf(f.contentType, f.url) ?? "application/pdf";
  return { id: f.id, projectId: f.projectId, name: f.name, url: f.url, contentType: type, fileName: safePlanFile(f.name, type) };
}
