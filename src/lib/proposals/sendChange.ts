// WHAT CHANGED SINCE THE CLIENT LAST SAW IT (owner, 2026-11-28: "when I send a proposal and decide later to give a
// discount or something, make an option to send it updated … and if it's a discount then say here is a discount for
// you"). Pure, so the logic check reads it and the send, the preview and the Send box all agree.
//
// "Last saw" is the latest PricingSnapshot written when it was sent (lib/proposals/snapshot, reason "sent") or
// accepted (reason "accepted") — a later edit never rewrites those rows. Against it:
//   · first     — never sent before: the plain proposal email;
//   · discount  — the total is lower: "Good news — here is a discount for you", was / now / you save;
//   · updated   — the total is higher, or the lines or the discount moved at the same total: "your updated proposal";
//   · same      — sent before and nothing moved: sent again as it was (a nudge, or a copy of a signed one).

export type SendChangeKind = "first" | "same" | "discount" | "updated";

/** What the client was last shown — a PricingSnapshot row's fields. */
export interface SeenCopy {
  total: number;
  discountTotal: number;
  lineItemsJson: string;
  createdAt: Date;
}

/** The proposal as it stands now. */
export interface CurrentCopy {
  total: number;
  discountTotal: number;
  lineItems: Array<{ name: string; quantity: number | null; unitPrice: number; total: number }>;
}

export interface SendChange {
  kind: SendChangeKind;
  /** The total the client last saw; null when there is nothing to compare with. */
  was: number | null;
  now: number;
  /** How much lower the price is — a discount only, else 0. */
  off: number;
  /** When they were last sent (or accepted) it. */
  seenAt: Date | null;
}

const cents = (n: number | null | undefined) => Math.round((typeof n === "number" && Number.isFinite(n) ? n : 0) * 100);

function lineKey(l: { name?: unknown; quantity?: unknown; unitPrice?: unknown; total?: unknown }): string {
  return [
    String(l.name ?? "").trim().toLowerCase(),
    cents(typeof l.quantity === "number" ? l.quantity : 0),
    cents(typeof l.unitPrice === "number" ? l.unitPrice : 0),
    cents(typeof l.total === "number" ? l.total : 0),
  ].join("|");
}

function seenLines(json: string): Array<Record<string, unknown>> {
  try {
    const rows: unknown = JSON.parse(json);
    return Array.isArray(rows) ? rows.filter((r): r is Record<string, unknown> => !!r && typeof r === "object") : [];
  } catch {
    return [];
  }
}

/**
 * @param everSent the proposal has a `sentAt` — an older row sent before snapshots were kept still counts as sent.
 */
export function sendChange(seen: SeenCopy | null, now: CurrentCopy, everSent: boolean): SendChange {
  if (!everSent && !seen) return { kind: "first", was: null, now: now.total, off: 0, seenAt: null };
  if (!seen) return { kind: "same", was: null, now: now.total, off: 0, seenAt: null };
  const was = cents(seen.total);
  const is = cents(now.total);
  const base = { was: seen.total, now: now.total, seenAt: seen.createdAt };
  if (is < was) return { kind: "discount", ...base, off: (was - is) / 100 };
  if (is > was) return { kind: "updated", ...base, off: 0 };
  const before = seenLines(seen.lineItemsJson).map(lineKey).join("\n");
  const after = now.lineItems.map(lineKey).join("\n");
  const moved = before !== after || cents(seen.discountTotal) !== cents(now.discountTotal);
  return { kind: moved ? "updated" : "same", ...base, off: 0 };
}

/** The change carries something the client should look at again. */
export function isUpdate(kind: SendChangeKind): kind is "discount" | "updated" {
  return kind === "discount" || kind === "updated";
}

/** The client's page's "Updated" note — what the last send told them, while the proposal waits for their answer. */
export interface UpdateNote {
  kind: "discount" | "updated";
  title: string;
  /** "Was $12,400 · now $11,900 · you save $500", or null when the total did not move. */
  figures: string | null;
  ask: string;
}

/**
 * From the last SENT activity's `meta` (lib/proposals/sendCore writes `change` there). Null when the last send was
 * not an update, or the proposal is no longer waiting for the client (accepted, declined, paid).
 */
export function updateNote(meta: string | null | undefined, status: string, money: (n: number) => string): UpdateNote | null {
  if (status !== "SENT" && status !== "VIEWED") return null;
  let change: unknown = null;
  try {
    change = meta ? (JSON.parse(meta) as { change?: unknown }).change : null;
  } catch {
    return null;
  }
  if (!change || typeof change !== "object") return null;
  const c = change as { kind?: unknown; was?: unknown; now?: unknown; off?: unknown };
  if (c.kind !== "discount" && c.kind !== "updated") return null;
  const was = typeof c.was === "number" ? c.was : null;
  const now = typeof c.now === "number" ? c.now : null;
  const off = typeof c.off === "number" ? c.off : 0;
  const moved = was != null && now != null && Math.round(was * 100) !== Math.round(now * 100);
  if (c.kind === "discount") {
    return {
      kind: "discount",
      title: "Updated — a discount for you",
      figures: moved ? `Was ${money(was!)} · now ${money(now!)}${off > 0 ? ` · you save ${money(off)}` : ""}` : null,
      ask: "Please look it over and accept the updated proposal.",
    };
  }
  return {
    kind: "updated",
    title: "This proposal was updated",
    figures: moved ? `Was ${money(was!)} · now ${money(now!)}` : null,
    ask: "Please review the changes and accept the updated proposal.",
  };
}
