// ROOF DIAGRAM · THE JOB, FROM THE BROWSER (2026-11-17) — what the diagram card and the tracing tool both do with the
// two routes (app/api/admin/roof-diagram): start a drawing, read where it is, wait for it to end. The drawing goes on
// on the server whether the page stays or not; these only ask.

import type { JobStatus } from "@/lib/roofTrace/jobState";

export type DiagramState = { status: JobStatus; hasDraft: boolean; saved: boolean };
export type DiagramAnswer = ({ ok: true } & DiagramState & { started?: boolean }) | { ok: false; error: string };

const POLL_MS = 4000;

async function ask(path: string, init?: RequestInit): Promise<DiagramAnswer> {
  try {
    const res = await fetch(path, { ...init, cache: "no-store", headers: init?.body ? { "Content-Type": "application/json" } : undefined });
    const j = (await res.json().catch(() => null)) as DiagramAnswer | { ok: false; error?: string } | null;
    if (j?.ok) return j;
    return { ok: false, error: (j && "error" in j && j.error) || "The diagram's status could not be read just now." };
  } catch {
    return { ok: false, error: "The connection dropped. The drawing goes on on the server — it will be picked up here." };
  }
}

/** Ask for the diagram: started only when none is on file and none is running, unless `again` asks for a new one. */
export const startDiagram = (id: string, again = false) => ask("/api/admin/roof-diagram/start", { method: "POST", body: JSON.stringify(again ? { id, again: true } : { id }) });
export const readDiagram = (id: string) => ask(`/api/admin/roof-diagram/status?id=${encodeURIComponent(id)}`);

/**
 * Wait for a running drawing: asks every few seconds, tells `onState` each answer, and comes back when it is no
 * longer running (or `stopped()` says the page has gone). A dropped connection is asked again, not given up on.
 */
export async function waitForDiagram(id: string, onState: (s: DiagramState) => void, stopped: () => boolean = () => false): Promise<DiagramState | null> {
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    if (stopped()) return null;
    const s = await readDiagram(id);
    if (stopped()) return null;
    if (!s.ok) continue;
    onState(s);
    if (s.status.state !== "running") return s;
  }
}
