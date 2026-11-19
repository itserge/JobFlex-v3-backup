"use server";

// ADMIN · ROOF TRACE — read, save and clear the hand-traced roof lines of one measurement (2026-11-16, owner: "for
// admin only"). Platform admins only, like the roof lab and the estimator's roof diagram card these sit behind.
// The automatic drawing is not an action: it can take five minutes, longer than a page's action may run, so it is the
// server's own job (app/api/admin/roof-diagram, lib/roofTrace/job); its result is read here with the saved drawing.

import { db } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { roofDiagramFrame, type RoofLabDrawing } from "@/lib/roofFacets/server";
import { loadAutoDraft, type AutoDraft } from "@/lib/roofTrace/autoServer";
import { clearRoofTrace, loadRoofTrace, saveRoofTrace } from "@/lib/roofTrace/server";
import { cleanTrace, type RoofTrace } from "@/lib/roofTrace/trace";

type Fail = { ok: false; error: string };
const badId = (id: unknown) => typeof id !== "string" || !id || id.length > 64;

/**
 * What the roof diagram's card begins with (2026-11-18): the patch of ground and the photo to draw on. `engine` says
 * whether the roof has Google's height map behind it (the facet drawing under "More"); when it has none the diagram is
 * still drawn, on an aerial photo alone, and `why` is the reason there is no height-map drawing.
 */
export async function getRoofDiagramFrame(measurementId: string): Promise<{ ok: true; drawing: RoofLabDrawing; engine: boolean; why: string | null } | Fail> {
  await requirePlatformAdmin();
  if (badId(measurementId)) return { ok: false, error: "Pick a roof first." };
  try {
    const r = await roofDiagramFrame(measurementId);
    if (!r.ok) return { ok: false, error: r.reason };
    const { ok: _ok, engine, why, ...drawing } = r;
    void _ok;
    return { ok: true, drawing, engine, why };
  } catch (err) {
    console.error("[roof-diagram] frame failed:", err);
    return { ok: false, error: "The roof's picture could not be read just now. Open the roof again to retry." };
  }
}

export async function getRoofTrace(measurementId: string): Promise<{ ok: true; trace: RoofTrace | null; auto: AutoDraft | null } | Fail> {
  await requirePlatformAdmin();
  if (badId(measurementId)) return { ok: false, error: "Pick a roof first." };
  try {
    const [trace, auto] = await Promise.all([loadRoofTrace(measurementId), loadAutoDraft(measurementId).catch(() => null)]);
    return { ok: true, trace, auto };
  } catch (err) {
    console.error("[roof-trace] read failed:", err);
    return { ok: false, error: "The saved drawing could not be read just now. Try again." };
  }
}

export async function saveRoofTraceAction(measurementId: string, drawing: unknown): Promise<{ ok: true; trace: RoofTrace } | Fail> {
  const admin = await requirePlatformAdmin();
  if (badId(measurementId)) return { ok: false, error: "Pick a roof first." };
  const cleaned = cleanTrace(drawing);
  if (!cleaned.ok) return { ok: false, error: cleaned.reason };
  if (!cleaned.body.lines.length) return { ok: false, error: "There are no lines to save. Draw at least one, or use Clear to remove the saved drawing." };
  try {
    const exists = await db.roofMeasurement.findUnique({ where: { id: measurementId }, select: { id: true } });
    if (!exists) return { ok: false, error: "That roof measurement is not on file." };
    const by = (admin as { email?: string | null; name?: string | null }).name || (admin as { email?: string | null }).email || null;
    return { ok: true, trace: await saveRoofTrace(measurementId, cleaned.body, by) };
  } catch (err) {
    console.error("[roof-trace] save failed:", err);
    return { ok: false, error: "The drawing could not be saved just now. Your lines are still here — try Save again." };
  }
}

export async function clearRoofTraceAction(measurementId: string): Promise<{ ok: true } | Fail> {
  await requirePlatformAdmin();
  if (badId(measurementId)) return { ok: false, error: "Pick a roof first." };
  try {
    await clearRoofTrace(measurementId);
    return { ok: true };
  } catch (err) {
    console.error("[roof-trace] clear failed:", err);
    return { ok: false, error: "The saved drawing could not be removed just now. Try again." };
  }
}
