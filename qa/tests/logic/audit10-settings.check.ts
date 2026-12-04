// Settings, SmartBook, integrations and the Trade board after the usability audit's brief 10 (2026-12-01; owner:
// "Start brief 10").
//   SET-005 — the open Settings pane rides in the address (?tab= / ?sub=), so Back from Texting comes home to
//             SmartBook, and a clean visit still opens Account: settings-data settingsPlaceSearch + settingsPaneOf.
//   SET-004 — SmartBook's hours warning links to a page the account can open: lib/smartbook/settings smartBookHoursPlace.
//   SET-002 — what can really reach a lead with the ticks as they are: smartBookReach.
//   SET-003 — each integration at a glance, with four states kept apart: lib/integrationSummary.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/audit10-settings.check.ts
import { settingsPaneOf, settingsPlaceSearch } from "../../../src/components/v3/settings-blueprint/settings-data";
import { smartBookHoursPlace, smartBookReach } from "../../../src/lib/smartbook/settings";
import { integrationState, integrationSummary, processorProblem, type IntegrationFacts, type IntegrationKey } from "../../../src/lib/integrationSummary";

let bad = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && extra !== undefined ? `  ${JSON.stringify(extra)}` : ""}`);
}

console.log("── SET-005: the open pane in the address");
{
  check("picking SmartBook on a clean address writes ?tab=smartbook", settingsPlaceSearch("", "smartbook") === "?tab=smartbook");
  check("picking Account writes ?tab=account (the pane is always named)", settingsPlaceSearch("?tab=smartbook", "account") === "?tab=account");
  check("Integrations with a sub-tab writes both", settingsPlaceSearch("", "integrations", "meta") === "?tab=integrations&sub=meta");
  check("leaving Integrations drops the sub-tab", settingsPlaceSearch("?tab=integrations&sub=ramp", "smartbook") === "?tab=smartbook");
  check("the legacy ?pane= is dropped once a pane is picked", settingsPlaceSearch("?pane=billing", "smartbook") === "?tab=smartbook");
  const kept = settingsPlaceSearch("?stripe=connected&tab=payments", "integrations", "stripe");
  check("a one-time note (?stripe=) is left alone", kept.includes("stripe=connected") && kept.includes("tab=integrations") && kept.includes("sub=stripe"), kept);
  check("a sub-tab is never written for another pane", settingsPlaceSearch("", "billing", "stripe") === "?tab=billing");

  const subs = new Set(["gmail", "meta", "ramp", "quickbooks", "stripe", "square", "stax"]);
  check("a clean address opens Account", settingsPaneOf(null, null, subs) === "account");
  check("?tab=smartbook opens SmartBook (what Back returns to)", settingsPaneOf("smartbook", null, subs) === "smartbook");
  check("?sub=meta always means Integrations", settingsPaneOf("smartbook", "meta", subs) === "integrations");
  check("the old ?tab=payments still opens Integrations", settingsPaneOf("payments", null, subs) === "integrations");
  check("an unknown tab falls back to the server's pane, else Account", settingsPaneOf("nope", null, subs, "billing") === "billing" && settingsPaneOf("nope", null, subs) === "account");
}

console.log("── SET-004: where the hours SmartBook offers are set");
{
  const early = smartBookHoursPlace({ onlineBooking: true, deskOpen: true });
  check("an account with Online booking goes there", early.href === "/dashboard/booking" && early.label === "Online booking" && early.why === null);
  const most = smartBookHoursPlace({ onlineBooking: false, deskOpen: true });
  check("every other account goes to the AI desk's Booking step — never to the hidden page", most.href === "/dashboard/phone?tab=settings&step=booking" && most.label === "AI desk → Booking" && most.why === null, most);
  const none = smartBookHoursPlace({ onlineBooking: false, deskOpen: false });
  check("no AI desk on the plan: no link, and the reason", none.href === null && /isn't on your plan/.test(none.why ?? ""), none);
}

console.log("── SET-002: what can reach a lead with these ticks");
{
  const r = (text: boolean, email: boolean, textingNumber: boolean, textsUsed = false) => smartBookReach({ text, email, textingNumber, textsUsed });
  check("text + email, a number, texts left: nothing to say", r(true, true, true).length === 0);
  const a = r(true, true, false);
  check("text + email, no number: email alone works, and where to get a number", a.length === 1 && a[0].tone === "warn" && /by email only/.test(a[0].words) && /Nothing else is needed for email/.test(a[0].words) && a[0].fix === "texting", a);
  const b = r(true, false, false);
  check("text only, no number: it can't reach a lead — never \"SmartBook emails\"", b.length === 1 && /can't reach a lead/.test(b[0].words) && !/emails? until/.test(b[0].words) && b[0].fix === "texting", b);
  const c = r(true, false, true, true);
  check("text only, the month's texts used: says it stops, and to tick Email", c.length === 1 && /can't reach a lead until next month/.test(c[0].words) && /Tick Email/.test(c[0].words), c);
  const d = r(true, true, true, true);
  check("text + email, texts used: goes on by email", d.length === 1 && /goes on by email/.test(d[0].words));
  const e = r(false, true, false);
  check("email only: a quiet note, no texting number asked for", e.length === 1 && e[0].tone === "note" && /no texting number is needed/.test(e[0].words) && e[0].fix === null, e);
  const f = r(false, false, true);
  check("neither ticked: one warning, tick at least one", f.length === 1 && f[0].tone === "warn" && /Tick at least one/.test(f[0].words), f);
}

console.log("── SET-003: each integration at a glance");
{
  const F = (o: Partial<IntegrationFacts> = {}): IntegrationFacts => ({ comingSoon: false, connected: false, problem: null, lastMoved: null, ...o });
  check("four states stay apart", integrationState(F()) === "off" && integrationState(F({ comingSoon: true })) === "soon" && integrationState(F({ connected: true })) === "connected" && integrationState(F({ connected: true, problem: "x" })) === "attention");
  check("a connected provider is never \"coming soon\"", integrationState(F({ connected: true, comingSoon: true })) === "connected");

  const meta = integrationSummary("meta", F());
  check("Meta, before connecting: leads go INTO JobFlex and show in Leads", meta.moves === "Into JobFlex." && meta.lands.link === "Leads" && meta.lands.href === "/dashboard/leads" && meta.stateWord === "Not connected" && /Connect your Facebook Page/.test(meta.next), meta);
  const ramp = integrationSummary("ramp", F());
  check("Ramp, before connecting: an unmatched purchase waits in Financials → Expenses → Needs a job", ramp.lands.link === "Financials → Expenses → Needs a job" && ramp.lands.href === "/dashboard/financials?tab=expenses" && /no job waits/.test(ramp.lands.words), ramp.lands);

  const renew = integrationSummary("ramp", F({ connected: true, problem: "Ramp needs a new token — reconnect." }));
  check("a connected Ramp that needs a token is Needs attention, not Connected", renew.state === "attention" && renew.stateWord === "Needs attention" && renew.proof === "Ramp needs a new token — reconnect." && /Fix what the note below says/.test(renew.next), renew);

  const fresh = integrationSummary("ramp", F({ connected: true }));
  check("Connected with no sync yet says so — connected is not proof", fresh.state === "connected" && fresh.proof === "Connected, but nothing has synced yet.", fresh.proof);
  check("…and a sync that happened is dated", integrationSummary("ramp", F({ connected: true, lastMoved: "Nov 30, 2026" })).proof === "Last sync: Nov 30, 2026.");

  const qbSoon = integrationSummary("quickbooks", F({ comingSoon: true }));
  check("QuickBooks coming soon: no connect step is offered", qbSoon.state === "soon" && qbSoon.stateWord === "Coming soon" && /can't be connected/.test(qbSoon.next) && !/Connect /.test(qbSoon.next), qbSoon.next);
  check("QuickBooks keeps its scope: one way, and Ramp skipped", /one way/.test(qbSoon.moves) && /Ramp is skipped/.test(qbSoon.lands.words) && /invoices, payments, refunds and subcontractor invoices/.test(qbSoon.does));
  check("QuickBooks connected: nothing has gone yet", /nothing has gone to QuickBooks yet/.test(integrationSummary("quickbooks", F({ connected: true })).proof ?? ""));

  const metaOn = integrationSummary("meta", F({ connected: true, auto: false }));
  check("Meta connected, auto-import off: the next step is to turn it on", /New leads come in by themselves/.test(metaOn.next) && metaOn.proof === "Connected, but no lead has come in yet.", metaOn);

  const pay = (["stripe", "square", "stax"] as IntegrationKey[]).map((k) => integrationSummary(k, F()));
  check("payment processors: money in, each to its own account, shown in Financials", pay.every((p) => /^Money in:/.test(p.moves) && p.moves.includes(p.name) && p.lands.href === "/dashboard/financials"), pay.map((p) => p.moves));
  check("Stax says nothing about a last event it doesn't report", integrationSummary("stax", F({ connected: true })).proof === null);
  check("Gmail: out of JobFlex, to clients; connect step named plainly", integrationSummary("gmail", F()).next === "Connect Gmail below." && /Out of JobFlex/.test(integrationSummary("gmail", F()).moves));
  const all = (["gmail", "meta", "ramp", "quickbooks", "stripe", "square", "stax"] as IntegrationKey[]).map((k) => integrationSummary(k, F()));
  check("every provider has a purpose, a direction, a destination and a next step", all.every((x) => x.does && x.moves && x.lands.words && x.next));

  check("processor: restricted / expired / revoked / wrong mode each say what happened", ["restricted", "token_expired", "revoked", "mode_mismatch"].every((st) => (processorProblem("Square", st, null) ?? "").includes("Square")) && new Set(["restricted", "token_expired", "revoked", "mode_mismatch"].map((st) => processorProblem("Square", st, null))).size === 4);
  check("processor: the provider's own words win", processorProblem("Stripe", "restricted", "Verify your bank account.") === "Verify your bank account.");
  check("processor: connected and disconnected are not problems", processorProblem("Stripe", "connected", null) === null && processorProblem("Stripe", "disconnected", null) === null && processorProblem("Stax", "not_configured", null) === null);
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
