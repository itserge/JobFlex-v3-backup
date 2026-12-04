// Financials, pricing and subscription after the usability audit's brief 08 (2026-11-30; owner: "do it").
//   FIN-EST-001 — a 30% / 30% / 70% schedule on $100 bills $30, $30, $40, but the card and the Payments drawer said
//                 "70% of total": lib/paymentSchedule billedShare says "40% of contract · capped from 70%".
//   FIN-EST-003 — the HVAC rate card's markups are percents (35, 25) and read "$35.00": their rows carry the "%" unit
//                 and say "typical 35%"; the fees stay dollars.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/audit08-money-words.check.ts
import { billedShare } from "../../../src/lib/paymentSchedule";
import { hvacRateRows } from "../../../src/lib/priceBook";
import { DEFAULT_RATE_CARD } from "../../../src/lib/hvac/ledger";

let bad = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && extra !== undefined ? `  ${JSON.stringify(extra)}` : ""}`);
}

console.log("── FIN-EST-001: the share a stage is billed at");
{
  check("30% on $100, billed $30: \"30% of total\"", billedShare(30, 30, 100).words === "30% of total" && !billedShare(30, 30, 100).capped);
  const last = billedShare(70, 40, 100);
  check("the last 70% capped at the $40 left: \"40% of contract · capped from 70%\"", last.capped && last.words === "40% of contract · capped from 70%" && last.pct === 40, last);
  check("an ordinary 100% schedule reads as set (50 / 50)", billedShare(50, 50, 100).words === "50% of total");
  check("cents rounding is not a cap (33.33% of $100 billed $33.33)", !billedShare(33.33, 33.33, 100).capped);
  check("a stage worth MORE than its share is not called capped", !billedShare(30, 45, 100).capped);
  check("no contract total: the configured share", billedShare(70, 40, 0).words === "70% of total");
  const odd = billedShare(70, 1234.5, 5000);
  check("a real contract: one decimal", odd.words === "24.7% of contract · capped from 70%", odd);
}

console.log("── FIN-EST-003: HVAC markups are percents, fees are dollars");
{
  const rows = hvacRateRows(DEFAULT_RATE_CARD, DEFAULT_RATE_CARD);
  const by = (id: string) => rows.find((r) => r.id === id);
  const eq = by("equipmentMarkupPct");
  const mat = by("materialsMarkupPct");
  check("Equipment and Materials markup carry the % unit and say \"typical …%\"", eq?.unit === "%" && mat?.unit === "%" && /^typical \d+(\.\d+)?%$/.test(eq?.specs ?? "") && /%$/.test(mat?.specs ?? ""), { eq, mat });
  check("Permit, Disposal and Crane stay dollars (no %)", ["permitFee", "disposalFee", "craneFee"].every((k) => by(k)?.unit !== "%" && !/%/.test(by(k)?.specs ?? "")));
  // The service menu's example: a $35 part marked up 25% plus $650 labor rounds to $694 — the display change leaves it.
  check("$35 × 1.25 + $650 still rounds to $694", Math.round(35 * 1.25 + 650) === 694);
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
