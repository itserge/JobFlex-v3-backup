// Proposals, Quotes and the estimating tools after the usability audit's brief 03 (2026-11-30; owner: "here is next
// audit"). lib/proposals/listPlace: the Proposals list's tab, Type, the new "Made with", status and page in the
// address (WORK-009: Type Roof → page 2 → Open → Back landed on All, page 1 of 16); lib/proposalKind toolCounts: the
// Made with menu; lib/projectSubs/quotesPlace: the Quotes queue's filters and sort in the address and the project
// desk's way back to it (CON-002: Quoted → a project → "Quotes & Proposals" came back on Every status).
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/audit03-places.check.ts
import { PROPOSALS_START, proposalsOfType, proposalsPlaceSearch, readProposalsPlace } from "../../../src/lib/proposals/listPlace";
import { PROPOSAL_TOOLS, TOOL_WORDS, isProposalTool, proposalKindOf, toolCounts } from "../../../src/lib/proposalKind";
import { QUOTES_START, quotesPlaceSearch, quotesReturnHref, readQuotesPlace } from "../../../src/lib/projectSubs/quotesPlace";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
};

console.log("── Proposals: the list's place in the address");
{
  const fresh = readProposalsPlace("");
  check("a fresh Proposals opens on All, every type, any tool, page 1", JSON.stringify(fresh) === JSON.stringify(PROPOSALS_START));
  check("…and writes nothing into the address", proposalsPlaceSearch("", fresh) === "");
  const roof2 = proposalsPlaceSearch("", { ...PROPOSALS_START, kind: "roof", page: 2 });
  check("Type Roof, page 2 is written", roof2 === "?type=roof&page=2", roof2);
  const back = readProposalsPlace(roof2);
  check("…and read back, so Back from an opened proposal lands on it", back.kind === "roof" && back.page === 2 && back.tab === "all");
  const bp = readProposalsPlace(proposalsPlaceSearch("", { ...PROPOSALS_START, tool: "blueprint" }));
  check("Made with Blueprint estimator survives Back", bp.tool === "blueprint" && bp.kind === "ALL");
  const acc = proposalsPlaceSearch("", { tab: "accepted", kind: "deck", tool: "ALL", status: "SENT", page: 3 });
  check("the status chip is the All list's: not written on Accepted", acc === "?tab=accepted&type=deck&page=3", acc);
  const sent = readProposalsPlace("?status=sent");
  check("a status is read whatever its case", sent.status === "SENT");
  const odd = readProposalsPlace("?tab=paid&type=boat&made=hammer&status=WON&page=-4");
  check("anything odd falls back to the start", JSON.stringify(odd) === JSON.stringify(PROPOSALS_START), JSON.stringify(odd));
  check("page 1 is never written", proposalsPlaceSearch("", { ...PROPOSALS_START, kind: "fence", page: 1 }) === "?type=fence");
  const kept = proposalsPlaceSearch("?ref=mail&type=roof&page=4", { ...PROPOSALS_START, kind: "hvac" });
  check("another parameter is left as it is; the old choices are replaced", kept === "?ref=mail&type=hvac", kept);
  check("Fence studio's shortcut opens Proposals on Type Fence", proposalsOfType("fence") === "/dashboard/proposals?type=fence");
}

console.log("── Proposals: Made with");
{
  check("the tools are listed in one order, each with its words", PROPOSAL_TOOLS.length === 10 && PROPOSAL_TOOLS.every((t) => !!TOOL_WORDS[t]));
  check("a tool word is recognised, anything else is not", isProposalTool("blueprint") && isProposalTool("smart") && !isProposalTool("Blueprint") && !isProposalTool("") && !isProposalTool(null));
  const counts = toolCounts([{ tool: "manual" }, { tool: "blueprint" }, { tool: "roof" }, { tool: "blueprint" }]);
  check("counts in the menu's order, tools with none left out", counts.map((c) => `${c.key}:${c.count}`).join(",") === "roof:1,blueprint:2,manual:1", JSON.stringify(counts));
  check("…named the way the row's tooltip names them", counts[1].label === "Blueprint estimator");
  const fromPlans = proposalKindOf({ title: "Second-floor addition", events: [{ summary: 'Converted "Second-floor addition" AI estimate to proposal', meta: JSON.stringify({ source: "blueprint" }) }] });
  check("a Blueprint estimator proposal is filed under Blueprint estimator, its work under Remodel", fromPlans.tool === "blueprint" && fromPlans.family === "remodel", JSON.stringify(fromPlans));
}

console.log("── Quotes: the queue's place in the address");
{
  const fresh = readQuotesPlace(new URLSearchParams(""));
  check("a fresh Quotes opens on everything, newest first", JSON.stringify(fresh) === JSON.stringify(QUOTES_START));
  check("…and writes nothing into the address", quotesPlaceSearch("", fresh) === "");
  const quoted = quotesPlaceSearch("", { ...QUOTES_START, status: "QUOTED" });
  check("Quoted is written as ?status=QUOTED", quoted === "?status=QUOTED", quoted);
  check("…and read back, from the address or from the server's params", readQuotesPlace(new URLSearchParams(quoted)).status === "QUOTED" && readQuotesPlace({ status: "QUOTED" }).status === "QUOTED");
  const all = { q: "smith", project: "cmabc123", trade: "Drywall", status: "AWARDED", min: "1000", max: "$9,000", from: "2026-11-01", to: "2026-11-30", sort: "amount-desc" as const };
  const round = readQuotesPlace(new URLSearchParams(quotesPlaceSearch("", all)));
  check("project, trade, status, amount, dates, search and sort all survive", JSON.stringify(round) === JSON.stringify(all), JSON.stringify(round));
  const odd = readQuotesPlace({ status: "WON", sort: "random", project: "../../x", min: "a lot", from: "next week" });
  check("an unknown status, sort or a strange project id is dropped", JSON.stringify(odd) === JSON.stringify(QUOTES_START), JSON.stringify(odd));
  check("a server param given twice takes the first", readQuotesPlace({ status: ["PAID", "QUOTED"] }).status === "PAID");
  const kept = quotesPlaceSearch("?tab=x&status=PAID", { ...QUOTES_START, sort: "company" });
  check("another parameter is kept; a cleared filter leaves the address", kept === "?tab=x&sort=company", kept);
}

console.log("── Quotes: the project desk's way back");
{
  check("the queue's own address, with its filters, is used", quotesReturnHref("/dashboard/quotes?status=QUOTED&sort=amount-desc", "/dashboard/quotes") === "/dashboard/quotes?status=QUOTED&sort=amount-desc");
  check("the plain queue is used as it is", quotesReturnHref("/dashboard/quotes", "/dashboard/quotes") === "/dashboard/quotes");
  check("the phone's desk only goes to the phone's queue", quotesReturnHref("/dashboard/quotes?status=QUOTED", "/mobile-quotes-v1") === null && quotesReturnHref("/mobile-quotes-v1?status=PAID", "/mobile-quotes-v1") === "/mobile-quotes-v1?status=PAID");
  check("nothing kept, or anything else, is never followed", [null, "", "https://evil.test/dashboard/quotes", "/dashboard/quotesX?a=1", "/dashboard/quotes#x", "/dashboard/quotes?a= b", "//dashboard/quotes"].every((k) => quotesReturnHref(k, "/dashboard/quotes") === null));
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
