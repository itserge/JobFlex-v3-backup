// Admin · Do not email (2026-11-11) — the do-not-email list (lib/mailBlock): every address that asked us to stop,
// by JobFlex's own link, a "stop" reply or an admin (a company's "Don't email" is its own, never here). Search by part of an address (?q=), add one by hand,
// take one off. It stops marketing and automatic letters only; transactional ones still go (lib/mailBlockShared).
//
// AND THE UNDELIVERABLE LIST (2026-12-02, lib/mailBounce): every address a letter of ours came back from because it
// does not exist — "Address does not exist", the code (5.1.1) and the date. Those get nothing but sign-in codes and
// password resets; "Remove" makes one deliverable again.

import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { listMailBlocks } from "@/lib/mailBlock";
import { listMailBounces } from "@/lib/mailBounce";
import { bounceFromLegacy, bounceWords, type MailBounce } from "@/lib/mailBounceShared";
import { AdminMailBlockContent, type MailBlockRow } from "@/components/v3/admin-mail-block/mail-block-content";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JobFlex Admin · Do not email",
  description: "Addresses that get no marketing or automatic email from JobFlex or the companies on it, and addresses that do not exist.",
};

export default async function AdminMailBlockPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requirePlatformAdmin();
  const q = ((await searchParams).q ?? "").trim().toLowerCase().slice(0, 120);
  const [{ rows, total }, bounces] = await Promise.all([listMailBlocks({ q, take: 1000 }), listMailBounces({ q, take: 1000 })]);
  // One row per address: the undeliverable list's record wins over the do-not-email list's old "bounce" row.
  const bounceOf = new Map<string, MailBounce>(bounces.map((b) => [b.email, b]));
  const legacy = rows.filter((r) => r.source === "bounce");
  for (const r of legacy) if (!bounceOf.has(r.email)) bounceOf.set(r.email, bounceFromLegacy(r.email, r.reason, r.at));
  const blocks = rows.filter((r) => r.source !== "bounce");
  // Whose address it is: the companies it owns, and any other company that marked it "Don't email".
  const emails = [...new Set([...blocks.map((r) => r.email), ...bounceOf.keys()])];
  const [owners, orgs] = await Promise.all([
    emails.length ? db.membership.findMany({ where: { role: "OWNER", user: { email: { in: emails } } }, select: { user: { select: { email: true } }, organization: { select: { name: true } } } }) : [],
    db.organization.findMany({ where: { id: { in: [...new Set(blocks.map((r) => r.orgId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } }),
  ]);
  const ownerOf = new Map<string, string[]>();
  for (const o of owners) {
    const e = o.user?.email?.toLowerCase();
    if (e) ownerOf.set(e, [...(ownerOf.get(e) ?? []), o.organization.name]);
  }
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const bounceRows: MailBlockRow[] = [...bounceOf.values()]
    .sort((a, b) => (b.at || "").localeCompare(a.at || ""))
    .map((b) => ({
      email: b.email,
      reason: b.why ? `${bounceWords(b)}. ${b.why}` : bounceWords(b),
      source: "bounce",
      at: b.at || null,
      by: null,
      company: null,
      owns: ownerOf.get(b.email) ?? [],
      bounce: { code: b.code, label: bounceWords(b), count: b.count },
    }));
  const list: MailBlockRow[] = [
    ...bounceRows,
    ...blocks.map((r) => ({
      email: r.email,
      reason: r.reason,
      source: r.source,
      at: r.at || null,
      by: r.by ?? null,
      company: r.orgId ? (orgName.get(r.orgId) ?? null) : null,
      owns: ownerOf.get(r.email) ?? [],
    })),
  ];
  return <AdminMailBlockContent rows={list} total={total - legacy.length + bounceOf.size} q={q} />;
}
