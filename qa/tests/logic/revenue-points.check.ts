// The Revenue chart's days (lib/revenuePoints, 2026-11-26 — owner: "why in admin revenue page are not updating"): the
// page had shown the read of Nov 22 for four days, every read since going quiet right after the bill previews, where
// the old loop went through every payment twice for every day with a new date formatter each time. The new one must
// draw the same points, day for day, and stay fast however long the history. Plain numbers in, no Stripe call.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/revenue-points.check.ts
import { revenueDate } from "../../../src/lib/revenue-contract";
import { MAX_DAYS, revenuePoints, type PointsInput } from "../../../src/lib/revenuePoints";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
};

// ── the old code, as it was in lib/revenue-contract and lib/revenue-server (origin/main 25824bd6) ────────────────
const oldRevenueDate = (seconds: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(seconds * 1000));
function oldPoints({ now, today, mrr, collected, movements, coverage, future, horizon }: PointsInput) {
  const first = Math.min(now, ...movements.map(m => m.at), ...coverage.map(c => c.start));
  const startDay = oldRevenueDate(first), endDay = oldRevenueDate(horizon);
  const points = [];
  for (let day = startDay; day <= endDay;) {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "shortOffset" }).formatToParts(new Date(day + "T20:00:00Z")).find(p => p.type === "timeZoneName")?.value;
    const hours = Number(offset?.replace("GMT", "") || -8);
    const end = Date.parse(day + "T23:59:59Z") / 1000 - hours * 3600;
    const actual = day <= today, current = day === today;
    const at = current ? now : end;
    const histMrr = current ? mrr : coverage.filter(c => c.start <= at && c.end > at).reduce((a, c) => a + c.amount, 0);
    const projected = mrr + future.filter(e => e.at <= at).reduce((a, e) => a + e.mrrDelta, 0);
    const cash = collected + future.filter(e => e.at <= at).reduce((a, e) => a + e.cash, 0);
    points.push({ date: day, mrr: actual ? Math.round(histMrr) : null, arr: actual ? Math.round(histMrr * 12) : null, collected: actual ? movements.filter(m => oldRevenueDate(m.at) <= day).reduce((a, m) => a + m.amount, 0) : null, daily: actual ? movements.filter(m => oldRevenueDate(m.at) === day).reduce((a, m) => a + m.amount, 0) : null, forecastMrr: !actual || current ? Math.round(projected) : null, forecastArr: !actual || current ? Math.round(projected * 12) : null, forecastCollected: !actual || current ? cash : null });
    day = new Date(Date.parse(day + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
  }
  return points;
}

// a repeatable random book: payments, refunds, paid periods, cancellations and renewals around a "now"
function book(seed: number, payments: number, days: number): PointsInput {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const now = 1_795_722_046, horizon = now + 30 * 86400, first = now - days * 86400;
  const movements = Array.from({ length: payments }, () => ({ at: Math.floor(first + rnd() * (now - first)), amount: rnd() < 0.08 ? -Math.round(rnd() * 9500) : [4500, 9500, 19900, 5900][Math.floor(rnd() * 4)] }));
  const coverage = Array.from({ length: Math.ceil(payments * 0.8) }, () => { const start = Math.floor(first + rnd() * (now - first)); return { start, end: start + 30 * 86400, amount: [4500, 9500, 19900][Math.floor(rnd() * 3)] }; });
  const future = Array.from({ length: 40 }, () => ({ at: Math.floor(now + rnd() * 31 * 86400), mrrDelta: rnd() < 0.3 ? -9500 : rnd() < 0.5 ? 4500 : 0, cash: rnd() < 0.6 ? 9500 : 0 }));
  return { now, today: oldRevenueDate(now), mrr: 626_096, collected: movements.reduce((a, m) => a + m.amount, 0), movements, coverage, future, horizon };
}

// 1. the date helper says what it said, every hour across two years (both clock changes included)
{
  let differ = 0, sample = "";
  for (let s = 1_735_689_600; s < 1_798_761_600; s += 3600) if (revenueDate(s) !== oldRevenueDate(s)) { differ++; sample ||= `${s}: ${revenueDate(s)} vs ${oldRevenueDate(s)}`; }
  check("the date helper gives the same Pacific day as before, every hour of 2025–2026", differ === 0, sample);
  check("…and it is YYYY-MM-DD", /^\d{4}-\d{2}-\d{2}$/.test(revenueDate(1_795_722_046)), revenueDate(1_795_722_046));
}

// 2. the same points, day for day
for (const [seed, payments, days] of [[7, 0, 0], [11, 1, 3], [42, 60, 120], [99, 250, 420], [2026, 300, 520]] as const) {
  const input = book(seed, payments, days);
  const a = JSON.stringify(oldPoints(input)), b = JSON.stringify(revenuePoints(input).points);
  check(`the same points as the old loop — ${payments} payments over ${days} days`, a === b, a === b ? "" : { old: a.slice(0, 300), new: b.slice(0, 300) });
}
// a payment dated after today (Stripe's clock ahead of ours) is never in the history, as before
{
  const input = book(5, 30, 60);
  const ahead = { ...input, movements: [...input.movements, { at: input.now + 3 * 86400, amount: 9500 }] };
  check("a payment dated after today stays out of the history, as before", JSON.stringify(oldPoints(ahead)) === JSON.stringify(revenuePoints(ahead).points));
}

// 3. fast whatever the size: the old loop on this book took minutes
{
  const input = book(1, 3000, 900);
  const t = performance.now();
  const r = revenuePoints(input);
  const ms = performance.now() - t;
  check(`3,000 payments over 900 days: ${ms.toFixed(0)} ms (under 1 s)`, ms < 1000 && r.points.length === 931, { ms, n: r.points.length });
}

// 4. a wrong, very old date draws ten years, not fifty-six — and the money before it is still in the running total
{
  const input = book(3, 200, 300);
  const odd = { ...input, movements: [{ at: 10, amount: 777 }, ...input.movements] };
  const t = performance.now();
  const r = revenuePoints(odd);
  const ms = performance.now() - t;
  const today = r.points.find((p) => p.date === input.today);
  check(`a payment dated 1970 caps the history at ${MAX_DAYS} days (${ms.toFixed(0)} ms)`, r.points.length === MAX_DAYS + 1 && r.cappedFrom === "1969-12-31" && ms < 1000, { n: r.points.length, cappedFrom: r.cappedFrom, ms });
  check("…and today's collected still counts that old payment", today?.collected === input.collected + 777, { today: today?.collected, want: input.collected + 777 });
}

// 5. a payment with no date is left out rather than stopping the read
{
  const input = book(8, 40, 50);
  const r = revenuePoints({ ...input, movements: [...input.movements, { at: Number.NaN, amount: 100 }] });
  check("a payment with no date is left out, the rest drawn", JSON.stringify(r.points) === JSON.stringify(oldPoints(input)));
}

if (bad) { console.log(`\n${bad} failed`); process.exit(1); }
console.log("\nall passed");
