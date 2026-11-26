"use server";
import { db } from "@/lib/db";
import { requireManager } from "@/lib/orgContext";

export type SearchHitType = "client" | "proposal" | "lead";

export interface SearchHit {
  type: SearchHitType;
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}

type Has = (word: string) => { contains: string };

/** Set once the database refused `mode` (SQLite, the local stand): later searches go plain at once. */
let plainOnly = false;

/**
 * Production is Postgres, where `contains` is case-sensitive unless it carries `mode: "insensitive"` — "megan
 * brooks" found nothing for "Megan Brooks" (audit WORK-010, 2026-11-25). SQLite has no `mode` and its LIKE already
 * ignores ASCII case, so the first refusal falls back to plain `contains` (as lib/assistant/find).
 */
async function tolerant<T>(run: (has: Has) => Promise<T>): Promise<T> {
  if (!plainOnly) {
    try {
      return await run((w) => ({ contains: w, mode: "insensitive" }) as { contains: string });
    } catch (err) {
      if (!/Unknown argument `mode`/.test(err instanceof Error ? err.message : "")) throw err;
      plainOnly = true;
    }
  }
  return run((w) => ({ contains: w }));
}

/**
 * Global search across clients, proposals, and leads for the current org.
 * Backs the Cmd+K palette (the topbar's "Search clients, proposals, leads…"). Returns at most ~5 hits per entity,
 * freshest first. Case is ignored on every database.
 */
export async function globalSearch(rawQuery: string): Promise<SearchHit[]> {
  const q = rawQuery.trim().slice(0, 100);
  if (q.length < 2) return [];

  const { organizationId } = await requireManager();

  const [clients, proposals, leads] = await tolerant((has) =>
    Promise.all([
      db.client.findMany({
        where: {
          organizationId,
          deletedAt: null,
          OR: [{ name: has(q) }, { email: has(q) }, { phone: { contains: q } }, { address: has(q) }, { city: has(q) }],
        },
        select: { id: true, name: true, email: true, city: true },
        orderBy: { updatedAt: "desc" },
        take: 5,
      }),
      db.proposal.findMany({
        where: {
          organizationId,
          OR: [{ title: has(q) }, { address: has(q) }, { client: { is: { name: has(q) } } }],
        },
        select: {
          id: true,
          title: true,
          status: true,
          client: { select: { name: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 5,
      }),
      db.lead.findMany({
        where: {
          organizationId,
          OR: [{ name: has(q) }, { email: has(q) }, { phone: { contains: q } }, { address: has(q) }, { city: has(q) }, { projectType: has(q) }],
        },
        select: { id: true, name: true, projectType: true, status: true },
        orderBy: { updatedAt: "desc" },
        take: 5,
      }),
    ]),
  );

  const hits: SearchHit[] = [];

  for (const c of clients) {
    hits.push({
      type: "client",
      id: c.id,
      title: c.name,
      subtitle: c.email ?? c.city ?? null,
      href: `/dashboard/clients/${c.id}`,
    });
  }
  for (const p of proposals) {
    hits.push({
      type: "proposal",
      id: p.id,
      title: p.title,
      subtitle: p.client?.name ?? p.status.toLowerCase(),
      href: `/dashboard/proposals/${p.id}`,
    });
  }
  for (const l of leads) {
    hits.push({
      type: "lead",
      id: l.id,
      title: l.name,
      subtitle: l.projectType ?? l.status.toLowerCase(),
      href: `/dashboard/leads/${l.id}`,
    });
  }

  return hits;
}
