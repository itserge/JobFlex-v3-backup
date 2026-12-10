// The one money chain of a proposal (2026-12-09): the discount comes off the subtotal, the tax goes on what is
// left, and every step lands on a whole cent — so Subtotal − Discount + Tax, as printed on any screen, adds up
// to the Total printed under it.
//
// Why it is here: the manual builder rounded each step (manual-focus-math) while the server saved the long
// numbers, and the client's page printed those. A $4,705.15 job at 10% off and 6.5% tax read $4,509.88 in one
// place and $4,509.89 in the other. Every writer of a proposal's totals goes through proposalTotals(), and the
// builder rounds with the same round2().

/** Whole cents, a true half going up. `n * 100` alone drifts on a half cent — 470.515 is stored a hair under
 *  it and would round down — so the binary tail is dropped first (15 significant digits). */
export function round2(n: number): number {
  if (!Number.isFinite(n)) return n;
  const cents = Math.round(Number((Math.abs(n) * 100).toPrecision(15)));
  if (cents === 0) return 0;
  return (n < 0 ? -cents : cents) / 100;
}

/** A tax rate for a label, as it is charged: "6.5%", "6.25%", "8.875%", and "0.0%" for none — never a rounded
 *  "6.3%" beside a tax worked out at 6.25% (the client's page printed that; 2026-12-09). `fraction` is 0–1. */
export function taxRateLabel(fraction: number): string {
  const pct = Number.isFinite(fraction) && fraction > 0 ? fraction * 100 : 0;
  const s = pct.toFixed(3).replace(/0+$/, "");
  return `${s.endsWith(".") ? `${s}0` : s}%`;
}

export type TotalsDiscount = { isPercent: boolean; amount: number } | null | undefined;

export type ProposalTotals = {
  /** The client-facing lines, summed, in cents. */
  subtotal: number;
  discountTotal: number;
  /** subtotal − discount: what the tax is charged on. */
  taxable: number;
  taxTotal: number;
  total: number;
};

/**
 * `subtotal` is the sum of the client-facing lines; `taxRate` is a FRACTION (0.065 = 6.5%). A percent
 * discount stops at 100% and a dollar discount at the subtotal — a discount larger than the job would make a
 * negative tax and a total that climbs as the discount grows.
 */
export function proposalTotals(subtotalIn: number, discount: TotalsDiscount, taxRate: number): ProposalTotals {
  const subtotal = round2(Number.isFinite(subtotalIn) ? subtotalIn : 0);
  const rate = Number.isFinite(taxRate) && taxRate > 0 ? taxRate : 0;
  const raw = discount ? (discount.isPercent ? (subtotal * Math.min(discount.amount, 100)) / 100 : discount.amount) : 0;
  const discountTotal = Math.min(Math.max(round2(Number.isFinite(raw) ? raw : 0), 0), Math.max(subtotal, 0));
  const taxable = round2(subtotal - discountTotal);
  const taxTotal = round2(taxable * rate);
  return { subtotal, discountTotal, taxable, taxTotal, total: round2(taxable + taxTotal) };
}
