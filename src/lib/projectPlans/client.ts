"use client";
// A BUILDING PLAN LEAVES THE BROWSER (2026-11-18) — the way a subcontractor document does (lib/subDocs/client):
// straight to the private store with a token from /api/projects/plans/upload-token, or to this machine's disk in
// development. The caller records the file after it lands (actions/projectPlans addProjectPlan).
import { upload } from "@vercel/blob/client";
import { planRefusal, planTypeOf } from "./shared";

export type UploadedPlan = { url: string; name: string; contentType: string; bytes: number };
export class PlanUploadError extends Error {}

const BASE = "/api/projects/plans";

async function wordsOf(res: Response, fallback: string): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text) as { error?: string };
    if (j.error) return j.error;
  } catch {
    /* plain text */
  }
  return text && text.length < 200 ? text : fallback;
}

function netWords(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  if (/network|failed to fetch|load failed|offline|timeout/i.test(m)) return "The connection dropped — check the signal and try again.";
  if (/too large|maximumSizeInBytes/i.test(m)) return "That file is over the size limit.";
  if (/content ?type/i.test(m)) return "A PDF or a picture of the sheets, please.";
  return m || "The upload failed.";
}

function putWithProgress(url: string, body: Blob, type: string, onProgress?: (pct: number) => void): Promise<{ url: string; bytes: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", type);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.max(1, Math.min(99, Math.round((e.loaded / e.total) * 100))));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as { url: string; bytes: number });
        } catch {
          reject(new PlanUploadError("The file went up but the answer was unreadable."));
        }
      } else {
        let msg = "The upload failed.";
        try {
          msg = (JSON.parse(xhr.responseText) as { error?: string }).error ?? msg;
        } catch {
          /* keep */
        }
        reject(new PlanUploadError(msg));
      }
    };
    xhr.onerror = () => reject(new PlanUploadError("The connection dropped — check the signal and try again."));
    xhr.send(body);
  });
}

/** One plan into the store. Throws PlanUploadError in plain words. */
export async function uploadProjectPlan(projectId: string, file: File, onProgress?: (pct: number) => void): Promise<UploadedPlan> {
  const no = planRefusal(file.name, file.type, file.size);
  const type = planTypeOf(file.type, file.name);
  if (no || !type) throw new PlanUploadError(no ?? "A PDF or a picture of the sheets, please.");
  onProgress?.(1);
  let ticket: Response;
  try {
    ticket = await fetch(`${BASE}/upload-ticket`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: file.name, contentType: type, bytes: file.size, projectId }) });
  } catch (err) {
    throw new PlanUploadError(netWords(err));
  }
  if (!ticket.ok) throw new PlanUploadError(await wordsOf(ticket, "The upload was refused."));
  const t = (await ticket.json()) as { mode: "blob" | "local"; pathname: string; uploadUrl?: string };
  if (t.mode === "blob") {
    try {
      const put = await upload(t.pathname, file, {
        access: "private",
        handleUploadUrl: `${BASE}/upload-token`,
        contentType: type,
        multipart: file.size > 8 * 1024 * 1024,
        clientPayload: JSON.stringify({ projectId }),
        onUploadProgress: (p) => onProgress?.(Math.max(1, Math.min(99, Math.round(p.percentage)))),
      });
      return { url: put.url, name: file.name, contentType: type, bytes: file.size };
    } catch (err) {
      throw new PlanUploadError(netWords(err));
    }
  }
  if (t.mode === "local" && t.uploadUrl) {
    const r = await putWithProgress(t.uploadUrl, file, type, onProgress);
    return { url: r.url, name: file.name, contentType: type, bytes: r.bytes };
  }
  throw new PlanUploadError("File storage is not set up on this server yet.");
}
