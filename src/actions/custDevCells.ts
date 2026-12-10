"use server";
// CUSTOMER DEVELOPMENT · THE COMPANIES BEHIND A FIGURE (owner, 2026-12-09) — read on a click, platform admin only.
// The page knows which companies a figure counts (lib/custDev/model cellPick, handed over as `cells`); these read
// their details and one company's days (lib/custDev/companiesRead). Read only: nothing here writes.
//
// Kept for two minutes per server, so a panel opened again — or the same figure from another tab — is not read twice.
import { requirePlatformAdmin } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import type { CompanyRow, CompanyTimeline } from "@/lib/custDev/companies";

type Done<T> = ({ ok: true } & T) | { ok: false; error: string };
const KEEP_MS = 2 * 60_000;
const MAX_IDS = 5000;
const ID = /^[\w-]{6,64}$/;
const kept = new Map<string, { at: number; value: unknown }>();
function keep<T>(key: string, value: T): T {
  kept.set(key, { at: Date.now(), value });
  if (kept.size > 200) for (const [k, v] of kept) if (Date.now() - v.at > KEEP_MS) kept.delete(k);
  return value;
}
function kept_<T>(key: string): T | null {
  const v = kept.get(key);
  return v && Date.now() - v.at < KEEP_MS ? (v.value as T) : null;
}

export async function custDevCellCompanies(ids: unknown): Promise<Done<{ rows: CompanyRow[]; at: number }>> {
  await requirePlatformAdmin();
  const list = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === "string" && ID.test(x)))] : [];
  if (!list.length) return { ok: true, rows: [], at: Date.now() };
  if (list.length > MAX_IDS) return { ok: false, error: `Too many companies to list at once (${list.length}).` };
  const key = `rows:${[...list].sort().join(",")}`;
  const hit = kept_<{ rows: CompanyRow[]; at: number }>(key);
  if (hit) return { ok: true, ...hit };
  try {
    const { readCellCompanies } = await import("@/lib/custDev/companiesRead");
    const at = Date.now();
    return { ok: true, ...keep(key, { rows: await readCellCompanies(list, at), at }) };
  } catch (err) {
    logServerError("custdev-cell", err, { kind: "action" });
    return { ok: false, error: "The companies could not be read. Try again." };
  }
}

export async function custDevCompanyTimeline(orgId: unknown): Promise<Done<{ timeline: CompanyTimeline }>> {
  await requirePlatformAdmin();
  if (typeof orgId !== "string" || !ID.test(orgId)) return { ok: false, error: "That company is not there." };
  const key = `days:${orgId}`;
  const hit = kept_<CompanyTimeline>(key);
  if (hit) return { ok: true, timeline: hit };
  try {
    const { readCompanyTimeline } = await import("@/lib/custDev/companiesRead");
    const timeline = await readCompanyTimeline(orgId);
    if (!timeline) return { ok: false, error: "That company is not there." };
    return { ok: true, timeline: keep(key, timeline) };
  } catch (err) {
    logServerError("custdev-company", err, { kind: "action" });
    return { ok: false, error: "The company's activity could not be read. Try again." };
  }
}
