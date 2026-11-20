import "server-only";
// THE SUB'S OWN "PAY NOW" LINK — kept on an invoice (2026-11-20, ./payLink). One small row beside the tables
// (SyncState, the company's prefix — purged with a deleted company) per invoice: the address, and who put it there —
// the office (pasted), or JobFlex (found in the invoice's email or its PDF, on a payment site it knows). What the
// office pasted is never replaced by a found one; a found one is replaced by a newer found one.

import { db } from "@/lib/db";
import { describePayLink, type PayLink } from "./payLink";
import { payLinkKey } from "./shared";

export type PayLinkFrom = "office" | "email" | "pdf";
export type InvoicePayLink = PayLink & { from: PayLinkFrom };

type Stored = { url: string; from: PayLinkFrom; at: string };

function parse(cursor: string | null | undefined): InvoicePayLink | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(cursor) as Partial<Stored>;
    const link = describePayLink(v.url);
    const from: PayLinkFrom = v.from === "office" || v.from === "email" ? v.from : "pdf";
    return link ? { ...link, from } : null;
  } catch {
    return null;
  }
}

/** The pay links of these invoices, by invoice id. */
export async function payLinksOf(organizationId: string, invoiceIds: readonly string[]): Promise<Map<string, InvoicePayLink>> {
  const out = new Map<string, InvoicePayLink>();
  if (!invoiceIds.length) return out;
  const byKey = new Map(invoiceIds.map((id) => [payLinkKey(organizationId, id), id]));
  const rows = await db.syncState.findMany({ where: { key: { in: [...byKey.keys()] } }, select: { key: true, cursor: true } }).catch(() => []);
  for (const r of rows) {
    const link = parse(r.cursor);
    const id = byKey.get(r.key);
    if (link && id) out.set(id, link);
  }
  return out;
}

/** A link kept on an invoice. From the office: any https address fit to open (cleanPayUrl), replacing whatever was
 *  there. Found by JobFlex (email, pdf): only when nothing the office pasted is there. Returns what is on the invoice
 *  after; null when the address is not fit to keep. */
export async function keepPayLink(organizationId: string, invoiceId: string, rawUrl: string, from: PayLinkFrom): Promise<InvoicePayLink | null> {
  const link = describePayLink(rawUrl);
  if (!link) return null;
  // A found link is only ever one on a known payment site (payLinkOf chose it); a second guard here.
  if (from !== "office" && !link.known) return null;
  const key = payLinkKey(organizationId, invoiceId);
  if (from !== "office") {
    const now = parse((await db.syncState.findUnique({ where: { key }, select: { cursor: true } }).catch(() => null))?.cursor);
    if (now?.from === "office") return now;
  }
  const cursor = JSON.stringify({ url: link.url, from, at: new Date().toISOString() } satisfies Stored);
  await db.syncState.upsert({ where: { key }, create: { key, cursor }, update: { cursor } });
  return { ...link, from };
}

/** The link taken off an invoice. */
export async function dropPayLink(organizationId: string, invoiceId: string): Promise<void> {
  await db.syncState.deleteMany({ where: { key: payLinkKey(organizationId, invoiceId) } });
}
