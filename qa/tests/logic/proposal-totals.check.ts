// Synthetic check of a proposal's money chain — no browser, no database.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/proposal-totals.check.ts
// One chain (lib/pricing/totals) writes every proposal's discount, tax and total, each step in whole cents, and
// the builder's sheet rounds with the same function. So Subtotal − Discount + Tax on any screen adds up to the
// Total under it, and the builder and the client's page print one number. The 2026-12-09 finding: a $4,705.15
// job at 10% off and 6.5% tax read $4,509.88 in the builder and $4,509.89 on the client's page, because the
// server saved the long numbers.
import { proposalTotals, round2, taxRateLabel } from "../../../src/lib/pricing/totals";
import { computeTotals, round2 as sheetRound } from "../../../src/components/v3/manual-card-lab/manual-focus/manual-focus-math";
import { computeTotals as consoleTotals, type ConsoleLine } from "../../../src/lib/estimate/console-model";
import type { Draft, Line } from "../../../src/components/v3/manual-card-lab/manual-focus/manual-focus-types";

let failures = 0;
let passes = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) passes++;
  else failures++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};
const cents = (n: number) => Math.round(n * 100);
const whole = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7;

// ── round2: whole cents, a true half going up ──
ok("470.515 → 470.52 (stored a hair under the half)", round2(470.515) === 470.52, String(round2(470.515)));
ok("1.005 → 1.01", round2(1.005) === 1.01, String(round2(1.005)));
ok("2.675 → 2.68", round2(2.675) === 2.68, String(round2(2.675)));
ok("0.1 + 0.2 → 0.3", round2(0.1 + 0.2) === 0.3);
ok("just under a half stays down", round2(470.5149) === 470.51 && round2(0.004) === 0);
ok("a negative rounds the same way, mirrored", round2(-470.515) === -470.52);
ok("a tiny negative is 0, not −0", Object.is(round2(-0.001), 0));
ok("not a number stays not a number", Number.isNaN(round2(Number.NaN)));
ok("the builder's sheet rounds with this very function", sheetRound === round2);

// ── the rate on the label is the rate that was charged ──
ok("6.25% is printed 6.25%, not 6.3%", taxRateLabel(0.0625) === "6.25%", taxRateLabel(0.0625));
ok("6.5%, 8.25%, 8.875%, 10%", taxRateLabel(0.065) === "6.5%" && taxRateLabel(0.0825) === "8.25%" && taxRateLabel(0.08875) === "8.875%" && taxRateLabel(0.1) === "10.0%", [0.065, 0.0825, 0.08875, 0.1].map(taxRateLabel).join(" "));
ok("no tax is 0.0%, as before", taxRateLabel(0) === "0.0%" && taxRateLabel(Number.NaN) === "0.0%");

// ── the finding, to the cent ──
{
  const t = proposalTotals(4705.15, { isPercent: true, amount: 10 }, 0.065);
  ok("$4,705.15 at 10% off: discount $470.52", t.discountTotal === 470.52, String(t.discountTotal));
  ok("…tax at 6.5% on $4,234.63 is $275.25", t.taxable === 4234.63 && t.taxTotal === 275.25, `${t.taxable} ${t.taxTotal}`);
  ok("…total $4,509.88", t.total === 4509.88, String(t.total));
  ok("…and the printed lines add up to it", cents(t.subtotal) - cents(t.discountTotal) + cents(t.taxTotal) === cents(t.total));
}

// ── the edges ──
{
  const none = proposalTotals(1000, null, 0.0825);
  ok("no discount: $1,000 + 8.25% = $1,082.50", none.discountTotal === 0 && none.taxTotal === 82.5 && none.total === 1082.5);
  const big = proposalTotals(500, { isPercent: false, amount: 900 }, 0.07);
  ok("a dollar discount stops at the job", big.discountTotal === 500 && big.taxTotal === 0 && big.total === 0);
  const pct = proposalTotals(500, { isPercent: true, amount: 250 }, 0.07);
  ok("a percent discount stops at 100%", pct.discountTotal === 500 && pct.total === 0);
  const noTax = proposalTotals(129 + 95 + 35, null, 0);
  ok("no tax: $259 stays $259", noTax.total === 259 && noTax.taxTotal === 0);
  const frac = proposalTotals(41.625 + 10.003, null, 0.1);
  ok("a subtotal with a fraction of a cent is brought to cents first", frac.subtotal === 51.63 && frac.taxTotal === 5.16 && frac.total === 56.79, JSON.stringify(frac));
  const bad = proposalTotals(Number.NaN, { isPercent: true, amount: Number.NaN }, Number.NaN);
  ok("nonsense in is zero out, never NaN", bad.subtotal === 0 && bad.discountTotal === 0 && bad.taxTotal === 0 && bad.total === 0);
}

// ── every step in whole cents, and the column adds up: 20,000 jobs ──
{
  let seed = 20261209;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const RATES = [0, 0.04, 0.0625, 0.065, 0.07, 0.0725, 0.0825, 0.08875, 0.095, 0.1025, 0.1035];
  let notWhole = 0, notAdd = 0, first = "";
  for (let i = 0; i < 20000; i++) {
    const subtotal = Math.round(rnd() * 3000000) / 100 + (i % 7 === 0 ? rnd() / 100 : 0);
    const kind = i % 3;
    const discount = kind === 0 ? null : kind === 1 ? { isPercent: true, amount: Math.round(rnd() * 400) / 10 } : { isPercent: false, amount: Math.round(rnd() * 200000) / 100 };
    const rate = RATES[i % RATES.length];
    const t = proposalTotals(subtotal, discount, rate);
    if (![t.subtotal, t.discountTotal, t.taxable, t.taxTotal, t.total].every(whole)) notWhole++;
    if (cents(t.subtotal) - cents(t.discountTotal) + cents(t.taxTotal) !== cents(t.total)) { notAdd++; first ||= JSON.stringify({ subtotal, discount, rate, t }); }
  }
  ok("20,000 jobs: every figure is in whole cents", notWhole === 0, `${notWhole} are not`);
  ok("20,000 jobs: Subtotal − Discount + Tax is the Total, to the cent", notAdd === 0, `${notAdd} do not add up — ${first}`);
}

// ── the builder's sheet and the saved proposal are one number ──
{
  const line = (id: string, name: string, quantity: number, materialCost: number, laborCost: number): Line => ({ id, name, description: "", unit: "sqft", quantity, materialCost, laborCost });
  const draft = (over: Partial<Draft>): Draft => ({
    title: "Furnace", description: "", projectId: "", client: { mode: "none" }, address: "", addressAuto: true,
    lines: [line("a", "Furnace, installed", 1, 3105.15, 1600)], taxPct: 6.5, taxAuto: false, taxState: "",
    materialMarkupPct: 0, laborMarkupPct: 0, overheadPct: 0, profitPct: 0,
    discountPct: 0, discountFlat: 0, discountIsPercent: true,
    scopeOfWork: "", notes: "", terms: "",
    options: { hideBreakdown: false, laborOnly: false, showSignature: true, showScope: true },
    installments: [], files: [],
    ...over,
  } as Draft);
  const sheet = computeTotals(draft({ discountPct: 10 }));
  const saved = proposalTotals(sheet.preTax, { isPercent: true, amount: 10 }, 6.5 / 100);
  ok("the $4,705.15 furnace: the sheet says $4,509.88", sheet.preTax === 4705.15 && sheet.total === 4509.88, `${sheet.preTax} ${sheet.total}`);
  ok("…and so does the saved proposal", saved.total === sheet.total && saved.taxTotal === sheet.tax && saved.discountTotal === sheet.discountAmount, `${saved.total} ${saved.taxTotal} ${saved.discountTotal}`);

  let apart = 0, firstApart = "";
  const PRICES = [3105.15, 999.99, 0.35, 1234.565, 78.125, 15000, 41.625, 2499.5];
  const TAX = [0, 4, 6.25, 6.5, 7.25, 8.25, 8.875, 9.5, 10.25];
  for (const price of PRICES) for (const tax of TAX) for (const pct of [0, 2.5, 5, 10, 12.5, 15, 33.3]) for (const flat of [0, 25, 470.52]) {
    const d = draft({ lines: [line("a", "Work", 1, price, 1600), line("b", "More work", 3.5, 12.345, 7.77)], taxPct: tax, discountPct: pct, discountFlat: flat, discountIsPercent: flat === 0 });
    const s = computeTotals(d);
    const p = proposalTotals(s.preTax, flat === 0 ? { isPercent: true, amount: pct } : { isPercent: false, amount: flat }, tax / 100);
    if (s.total !== p.total || s.tax !== p.taxTotal || s.discountAmount !== p.discountTotal) { apart++; firstApart ||= JSON.stringify({ price, tax, pct, flat, sheet: [s.discountAmount, s.tax, s.total], saved: [p.discountTotal, p.taxTotal, p.total] }); }
  }
  ok("1,512 sheets: discount, tax and total match the saved proposal to the cent", apart === 0, `${apart} are apart — ${firstApart}`);
}

// ── the estimate console prints the chain its proposal is saved by ──
{
  const lines = [{ id: "a", name: "Furnace, installed", qty: 1, unit: "each", materialPrice: 3105.15, laborPrice: 1600, retailPrice: null }] as ConsoleLine[];
  const c = consoleTotals({ lines, discount: { mode: "pct", value: 10 }, taxPct: 6.5 });
  const p = proposalTotals(c.clientPrice, { isPercent: true, amount: 10 }, 0.065);
  ok("the console prices the $4,705.15 furnace at $4,509.88 too", c.clientPrice === 4705.15 && c.total === 4509.88, JSON.stringify(c));
  ok("…every figure from the quoted price on is in whole cents", [c.clientPrice, c.discountCash, c.taxable, c.taxCash, c.total].every(whole), JSON.stringify(c));
  ok("…and discount, tax and total are the saved proposal's", c.total === p.total && c.taxCash === p.taxTotal && c.discountCash === p.discountTotal, `${c.total} vs ${p.total}`);
  let apart = 0, first = "";
  for (const price of [999.99, 0.35, 1234.565, 78.125, 41.625]) for (const tax of [0, 6.25, 6.5, 8.875, 10.25]) for (const pct of [0, 5, 10, 12.5, 33.3]) {
    const cc = consoleTotals({ lines: [{ ...lines[0], materialPrice: price, qty: 3.5 }], discount: { mode: "pct", value: pct }, taxPct: tax });
    const pp = proposalTotals(cc.clientPrice, { isPercent: true, amount: pct }, tax / 100);
    if (cc.total !== pp.total || cc.taxCash !== pp.taxTotal || cc.discountCash !== pp.discountTotal) { apart++; first ||= JSON.stringify({ price, tax, pct, console: [cc.discountCash, cc.taxCash, cc.total], saved: [pp.discountTotal, pp.taxTotal, pp.total] }); }
  }
  ok("…125 more console estimates match their saved proposal to the cent", apart === 0, `${apart} are apart — ${first}`);
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
