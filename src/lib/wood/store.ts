import "server-only";
// WOOD STUDIO · WHERE IT IS KEPT (2026-11-20). No tables of its own while it is an admin test: one SyncState row
// each, under the company's prefix (purged with a deleted company, like the deck drafts and the design studio's):
//   woodshop:<org>            the shop profile (./machines ShopProfile)
//   woodinv:<org>             the wood inventory (./inventory Inventory)
//   woodproj:<org>:<id>       a project: its design, every revision of it, and its actual costs once built
// Everything read back goes through the same cleaners the browser uses, so a hand-edited or older row can never put
// a value in front of the engines that a form could not.

import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { cleanShop, emptyShop, type ShopProfile } from "./machines";
import { cleanInventory, emptyInventory, type Inventory } from "./inventory";
import { cleanDesign, designSummary, type WoodDesign } from "./design";
import type { Actuals } from "./money";

const shopKey = (org: string) => `woodshop:${org}`;
const invKey = (org: string) => `woodinv:${org}`;
const PROJ = "woodproj:";
const projKey = (org: string, id: string) => `${PROJ}${org}:${id}`;

/** Revisions kept per project; the oldest goes when a new one comes. */
export const REVISIONS_MAX = 40;
/** Projects a company keeps. */
export const PROJECTS_MAX = 200;

export type Revision = { n: number; at: string; by: string | null; note: string; design: WoodDesign };

export type WoodProject = {
  v: 1;
  id: string;
  title: string;
  design: WoodDesign;
  rev: number;
  revisions: Revision[];
  actuals: Actuals | null;
  /** The plan's labor hours when the actuals were entered: what the shop's pace is learned from. */
  estLaborHours: number | null;
  createdAt: string;
  updatedAt: string;
  by: string | null;
};

export type ProjectRow = { id: string; title: string; summary: string; rev: number; updatedAt: string; kind: WoodDesign["kind"]; built: boolean };

function parse<T>(cursor: string | null | undefined): T | null {
  if (!cursor) return null;
  try {
    return JSON.parse(cursor) as T;
  } catch {
    return null;
  }
}

export async function readShop(org: string): Promise<ShopProfile> {
  const row = await db.syncState.findUnique({ where: { key: shopKey(org) }, select: { cursor: true } }).catch(() => null);
  const raw = parse<unknown>(row?.cursor);
  return raw ? cleanShop(raw) : emptyShop();
}

export async function writeShop(org: string, raw: unknown): Promise<ShopProfile> {
  const shop = { ...cleanShop(raw), updatedAt: new Date().toISOString() };
  const cursor = JSON.stringify(shop);
  await db.syncState.upsert({ where: { key: shopKey(org) }, create: { key: shopKey(org), cursor }, update: { cursor } });
  return shop;
}

export async function readInventory(org: string): Promise<Inventory> {
  const row = await db.syncState.findUnique({ where: { key: invKey(org) }, select: { cursor: true } }).catch(() => null);
  const raw = parse<unknown>(row?.cursor);
  return raw ? cleanInventory(raw) : emptyInventory();
}

export async function writeInventory(org: string, raw: unknown): Promise<Inventory> {
  const inv = { ...cleanInventory(raw), updatedAt: new Date().toISOString() };
  const cursor = JSON.stringify(inv);
  await db.syncState.upsert({ where: { key: invKey(org) }, create: { key: invKey(org), cursor }, update: { cursor } });
  return inv;
}

function cleanActuals(raw: unknown): Actuals | null {
  const o = raw as Partial<Actuals> | null;
  if (!o || typeof o !== "object") return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e7 ? Math.round(v * 100) / 100 : null);
  return { laborHours: n(o.laborHours), materials: n(o.materials), other: n(o.other), price: n(o.price), finishedAt: typeof o.finishedAt === "string" ? o.finishedAt.slice(0, 30) : null, note: typeof o.note === "string" ? o.note.slice(0, 500) : "" };
}

function readProjectRow(cursor: string): WoodProject | null {
  const o = parse<Partial<WoodProject>>(cursor);
  if (!o || o.v !== 1 || !o.id || !o.design) return null;
  const design = cleanDesign(o.design);
  return {
    v: 1,
    id: String(o.id),
    title: typeof o.title === "string" && o.title.trim() ? o.title.slice(0, 80) : design.title,
    design,
    rev: typeof o.rev === "number" ? o.rev : 1,
    revisions: (Array.isArray(o.revisions) ? o.revisions : []).filter((r) => r && typeof r === "object" && r.design).map((r) => ({ n: Number(r.n) || 0, at: String(r.at ?? ""), by: r.by ? String(r.by) : null, note: String(r.note ?? "").slice(0, 200), design: cleanDesign(r.design) })),
    actuals: cleanActuals(o.actuals),
    estLaborHours: typeof o.estLaborHours === "number" && o.estLaborHours > 0 ? o.estLaborHours : null,
    createdAt: String(o.createdAt ?? new Date(0).toISOString()),
    updatedAt: String(o.updatedAt ?? new Date(0).toISOString()),
    by: o.by ? String(o.by) : null,
  };
}

export async function listProjects(org: string): Promise<ProjectRow[]> {
  const rows = await db.syncState.findMany({ where: { key: { startsWith: `${PROJ}${org}:` } }, select: { cursor: true } }).catch(() => []);
  return rows
    .map((r) => readProjectRow(r.cursor))
    .filter((p): p is WoodProject => p !== null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((p) => ({ id: p.id, title: p.title, summary: designSummary(p.design), rev: p.rev, updatedAt: p.updatedAt, kind: p.design.kind, built: !!p.actuals?.finishedAt }));
}

export async function readProject(org: string, id: string): Promise<WoodProject | null> {
  if (!/^[a-f0-9-]{8,40}$/i.test(id)) return null;
  const row = await db.syncState.findUnique({ where: { key: projKey(org, id) }, select: { cursor: true } }).catch(() => null);
  return row ? readProjectRow(row.cursor) : null;
}

/** Saves the design; a design that changed since the last revision becomes a new revision (the old ones are kept). */
export async function writeProject(org: string, input: { id?: string | null; title?: string; design: unknown; note?: string }, by: string | null): Promise<WoodProject> {
  const design = cleanDesign(input.design);
  const now = new Date().toISOString();
  const id = input.id && /^[a-f0-9-]{8,40}$/i.test(input.id) ? input.id : randomUUID();
  const old = await readProject(org, id);
  if (!old) {
    const count = await db.syncState.count({ where: { key: { startsWith: `${PROJ}${org}:` } } }).catch(() => 0);
    if (count >= PROJECTS_MAX) throw new Error(`A company keeps at most ${PROJECTS_MAX} Wood Studio projects: delete an old one first.`);
  }
  const title = (input.title ?? design.title).trim().slice(0, 80) || design.title;
  const lastDesign = old?.revisions[old.revisions.length - 1]?.design;
  const changed = !lastDesign || JSON.stringify(lastDesign) !== JSON.stringify(design);
  const rev = (old?.rev ?? 0) + (changed ? 1 : 0);
  const revisions = changed ? [...(old?.revisions ?? []), { n: rev, at: now, by, note: (input.note ?? "").trim().slice(0, 200), design }].slice(-REVISIONS_MAX) : old!.revisions;
  const project: WoodProject = { v: 1, id, title, design, rev, revisions, actuals: old?.actuals ?? null, estLaborHours: old?.estLaborHours ?? null, createdAt: old?.createdAt ?? now, updatedAt: now, by };
  const cursor = JSON.stringify(project);
  if (cursor.length > 900_000) throw new Error("This project's history is too large to save: delete it and start again from its last design.");
  await db.syncState.upsert({ where: { key: projKey(org, id) }, create: { key: projKey(org, id), cursor }, update: { cursor } });
  return project;
}

export async function writeActuals(org: string, id: string, raw: unknown, estLaborHours: number | null): Promise<WoodProject | null> {
  const p = await readProject(org, id);
  if (!p) return null;
  const est = typeof estLaborHours === "number" && Number.isFinite(estLaborHours) && estLaborHours > 0 ? Math.round(estLaborHours * 100) / 100 : null;
  const next = { ...p, actuals: cleanActuals(raw), estLaborHours: est, updatedAt: new Date().toISOString() };
  await db.syncState.update({ where: { key: projKey(org, id) }, data: { cursor: JSON.stringify(next) } });
  return next;
}

export async function dropProject(org: string, id: string): Promise<void> {
  if (!/^[a-f0-9-]{8,40}$/i.test(id)) return;
  await db.syncState.deleteMany({ where: { key: projKey(org, id) } });
}

/** Actual ÷ estimated labor of this company's finished jobs — what the shop's own pace is learned from. */
export async function laborRatios(org: string): Promise<number[]> {
  const rows = await db.syncState.findMany({ where: { key: { startsWith: `${PROJ}${org}:` } }, select: { cursor: true } }).catch(() => []);
  const out: number[] = [];
  for (const r of rows) {
    const o = parse<{ actuals?: { laborHours?: number | null }; estLaborHours?: number | null }>(r.cursor);
    const act = o?.actuals?.laborHours;
    const est = o?.estLaborHours;
    if (typeof act === "number" && typeof est === "number" && est > 0) out.push(act / est);
  }
  return out;
}
