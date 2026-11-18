// A project's building plans (2026-11-18): what may go up (a PDF or a picture of the sheets, to 100 MB, by its type
// or its ending) and where (the project's own plans folder, a name the store takes); and ASK THE PLAN's rules — a
// sheet indexed from its own words, the index kept only whole, the pick cleaned (a sheet once, inside the set, six at
// most) and made from the sheets' words when the model cannot be asked, a sheet's rows cleaned (a number that is not
// there stays blank; units the trade's), ONE list out of several sheets without adding the same window up, the
// to-buy line's name, and the lists kept.
//   npx tsx qa/tests/logic/project-plans.check.ts
import { PLAN_MAX_BYTES, planFolder, planHref, planNameOf, planPathname, planRefusal, planSize, planTag, planTypeOf, safePlanFile } from "../../../src/lib/projectPlans/shared";
import { answerByRules, askWords, buyName, cleanAnswer, cleanIndex, cleanPick, cleanSaved, cleanSheet, listAsText, MAX_READ_SHEETS, noteFromText, pickByWords, textIndexes, unitOf, type SheetNote, type SheetRows } from "../../../src/lib/projectPlans/ask";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

// ── what may go up ──
check("a PDF and pictures are plans, by the browser's word", planTypeOf("application/pdf", "x") === "application/pdf" && planTypeOf("image/jpg", "x") === "image/jpeg" && planTypeOf("IMAGE/PNG; charset=x", null) === "image/png");
check("a browser that names no type is believed by the ending", planTypeOf("", "A-set.PDF") === "application/pdf" && planTypeOf("application/octet-stream", "sheet.jpeg") === "image/jpeg");
check("anything else is not a plan — a named type is not overruled by the ending", planTypeOf("text/plain", "notes.pdf") === null && planTypeOf("application/zip", "set.zip") === null && planTypeOf("", "model.dwg") === null);
check("a refusal is in plain words: not a plan, empty, too big", /PDF or a picture/.test(planRefusal("notes.txt", "text/plain", 10) ?? "") && /empty/.test(planRefusal("a.pdf", "application/pdf", 0) ?? "") && /101 MB — the limit is 100 MB/.test(planRefusal("a.pdf", "application/pdf", PLAN_MAX_BYTES + 1024 * 1024) ?? ""), planRefusal("a.pdf", "application/pdf", PLAN_MAX_BYTES + 1024 * 1024));
check("a 100 MB PDF goes up", planRefusal("a.pdf", "application/pdf", PLAN_MAX_BYTES) === null);
const stored = planPathname("proj1", "Smith house — permit set (rev 2).pdf", "application/pdf", 1_700_000_000_000);
check("it lands in the project's own plans folder under a name the store takes", stored === "projects/proj1/plans/1700000000000-Smith-house-permit-set-rev-2.pdf" && stored.startsWith(planFolder("proj1")), stored);
const long = planPathname("p", `${"very-long-name-".repeat(20)}.pdf`, "application/pdf", 1_700_000_000_000).split("/").pop()!;
check("a long name leaves room for the store's own ending (a path part over 120 is refused later)", long.length + 31 <= 120, long.length);
check("a name with nothing in it is still a file", safePlanFile("***.png", "image/png") === "plan.png" && safePlanFile(null, "image/jpeg") === "plan.jpg");
check("the list shows the file's name without its ending", planNameOf("Maple_house_permit_set.pdf") === "Maple house permit set" && planNameOf("") === "Building plan");
check("sizes read like a person says them", planSize(840 * 1024) === "840 KB" && planSize(2.4 * 1024 * 1024) === "2.4 MB" && planSize(12.4 * 1024 * 1024) === "12 MB" && planSize(64 * 1024 * 1024) === "64 MB" && planSize(null) === "");
check("the row's tag and the office's stream", planTag("application/pdf") === "PDF" && planTag("image/jpeg") === "JPG" && planHref("f1") === "/api/projects/plans/file/f1" && planHref("f1", true) === "/api/projects/plans/file/f1?download=1");

// ── the index ──
const schedText = `WINDOW SCHEDULE MARK SIZE TYPE QTY REMARKS W1 3'-0" x 5'-0" DOUBLE HUNG 4 TEMPERED DOOR SCHEDULE MARK SIZE TYPE D1 3'-0" x 6'-8" ENTRY 1 GENERAL NOTES 1. ALL GLAZING WITHIN 24 IN. OF A DOOR TO BE TEMPERED.`;
const note = noteFromText(3, "A-5 WINDOW AND DOOR SCHEDULES", schedText);
check("a sheet with words is indexed from them: its title block, its schedules' own heads", note.page === 3 && note.title === "A-5 WINDOW AND DOOR SCHEDULES" && /WINDOW SCHEDULE/.test(note.about) && /DOOR SCHEDULE/.test(note.about) && /GENERAL NOTES/.test(note.about), note);
check("a sheet with no title block is called by its first drawing, or its number", noteFromText(2, "", "MAIN FLOOR PLAN 12'-0\"").title === "MAIN FLOOR PLAN" && noteFromText(7, "", "").title === "Sheet 7");
check("a scan (few words) gets a look; a CAD sheet does not", !textIndexes(12, "A-0 COVER") && !textIndexes(80, "short") && textIndexes(80, "x".repeat(400)));
const idx: SheetNote[] = [
  { page: 1, title: "A-0 COVER SHEET", about: "SHEET INDEX; GENERAL NOTES" },
  { page: 2, title: "A-1 MAIN FLOOR PLAN", about: "MAIN FLOOR PLAN; KITCHEN; W1 W2 D1" },
  { page: 3, title: "A-5 SCHEDULES", about: "WINDOW SCHEDULE; DOOR SCHEDULE" },
  { page: 4, title: "S-1 FOUNDATION PLAN", about: "FOUNDATION PLAN; FOOTING DETAILS; REBAR" },
];
check("a kept index comes back only whole and in order", cleanIndex(idx, 4)?.length === 4 && cleanIndex(idx.slice(0, 3), 4) === null && cleanIndex([idx[1], idx[0], idx[2], idx[3]], 4) === null && cleanIndex("x", 4) === null);

// ── the pick ──
const pick = cleanPick({ pages: [{ page: 3, why: "the schedule" }, { page: 3, why: "again" }, { page: 9, why: "not in the set" }, { page: 2.2, why: "drawn here" }, { page: "x" }], focus: " Every window mark ", cannot: "ignored when there are pages" }, 4);
check("the pick keeps a sheet once, inside the set, and no excuse beside pages", pick.pages.map((p) => p.page).join(",") === "3,2" && pick.focus === "Every window mark" && pick.cannot === "", pick);
check("six sheets at most are read for one question", cleanPick({ pages: Array.from({ length: 12 }, (_, i) => ({ page: i + 1, why: "" })) }, 40).pages.length === MAX_READ_SHEETS);
check("no sheet picked: the reason is kept", cleanPick({ pages: [], cannot: "The set has no electrical sheet." }, 4).cannot === "The set has no electrical sheet.");
check("the asked words, without the filler", askWords("Every window: its mark, size, type and how many of each").join(",") === "window", askWords("Every window: its mark, size, type and how many of each"));
const byWords = pickByWords("Every window: its mark, size, type and how many of each", idx);
check("without the model the sheets' own words choose: the schedule that says it first", byWords.pages[0]?.page === 3 && byWords.cannot === "", byWords);
check("and words on no sheet say so, with a hint", pickByWords("helicopter pad lights", idx).pages.length === 0 && /words the plans would use/.test(pickByWords("helicopter pad lights", idx).cannot));
check("footings are found on the foundation sheet", pickByWords("concrete footings and rebar", idx).pages[0]?.page === 4);

// ── a sheet's rows ──
const sheet = cleanSheet(3, "A-5 SCHEDULES", {
  seen: " The window schedule. ",
  rows: [
    { item: "Window W1", size: `3'-0" x 5'-0"`, qty: 4, unit: "EA", where: "", note: "double hung", sure: "high" },
    { item: "Window W2", size: `4'-0" x 4'-0"`, qty: null, unit: "", where: "", note: "casement", sure: "high" },
    { item: "", size: "x", qty: 1, unit: "each", where: "", note: "", sure: "high" },
    { item: "Baseboard", size: `3-1/4"`, qty: "212.456", unit: "linear feet", where: "Main floor", note: "", sure: "whatever" },
    { item: "Negative", size: "", qty: -3, unit: "sq ft", where: "", note: "", sure: "medium" },
  ],
});
check("a row without a name is dropped; the rest carry the sheet", sheet.rows.length === 4 && sheet.rows.every((r) => r.pages.join() === "3") && sheet.seen === "The window schedule.", sheet.rows.map((r) => r.item));
check("a number that is not on the sheet stays blank — and such a row is never 'sure'", sheet.rows[1].qty === null && sheet.rows[1].sure === "medium" && sheet.rows[3].qty === null, sheet.rows.map((r) => `${r.qty}/${r.sure}`));
check("a quantity is a number to the cent; an unknown sureness is the weakest", sheet.rows[2].qty === 212.46 && sheet.rows[2].sure === "low");
check("units are the trade's", sheet.rows[0].unit === "each" && sheet.rows[1].unit === "each" && sheet.rows[2].unit === "lf" && unitOf("Sq Ft") === "sf" && unitOf("cubic yards") === "cy" && unitOf("bundles") === "bundles");

// ── one list out of several sheets ──
const plan: SheetRows = {
  page: 2,
  title: "A-1 MAIN FLOOR PLAN",
  seen: "The floor plan shows 8 window marks.",
  rows: [
    { item: "Window W1", size: `3'-0" x 5'-0"`, qty: 4, unit: "each", where: "Main floor", note: "counted on the plan", sure: "medium", pages: [2] },
    { item: "Window W2", size: `4'-0" x 4'-0"`, qty: 3, unit: "each", where: "Main floor", note: "counted on the plan", sure: "medium", pages: [2] },
    { item: "Window W4", size: `2'-0" x 2'-0"`, qty: null, unit: "each", where: "Garage", note: "", sure: "low", pages: [2] },
  ],
};
const sched: SheetRows = {
  page: 3,
  title: "A-5 SCHEDULES",
  seen: "The window schedule.",
  rows: [
    { item: "Window W1", size: `3'-0" x 5'-0"`, qty: 4, unit: "each", where: "", note: "double hung", sure: "high", pages: [3] },
    { item: "Window W2", size: `4'-0"x4'-0"`, qty: 2, unit: "each", where: "", note: "casement", sure: "high", pages: [3] },
  ],
};
const rules = answerByRules([plan, sched]);
const w1 = rules.rows.find((r) => r.item === "Window W1")!;
const w2 = rules.rows.find((r) => r.item === "Window W2")!;
check("by rules, the same window on two sheets is ONE line — never added up", rules.rows.length === 3 && w1.qty === 4 && w1.pages.join() === "2,3", rules.rows.map((r) => `${r.item} ${r.qty} p${r.pages}`));
check("the surer sheet's number is kept (the schedule's 2, not the plan's 3), with both sheets named", w2.qty === 2 && w2.pages.join() === "2,3" && w2.where === "Main floor", w2);
check("a line with no number keeps its blank", rules.rows.find((r) => r.item === "Window W4")!.qty === null);
check("and the builder is told to check the counts", rules.check.length === 1 && /more than one sheet/.test(rules.check[0]) && rules.pages.join() === "2,3");
check("one sheet's rows need no warning", answerByRules([sched]).check.length === 0 && /2 lines read off one sheet/.test(answerByRules([sched]).answer));
const merged = cleanAnswer({ answer: " 6 windows in 2 sizes. ", rows: [{ item: "Window W1", size: "3x5", qty: 4, unit: "ea", where: "", note: "", sure: "high", pages: [3, 2, 9, 3] }], check: ["a", "", "b", "c", "d", "e", "f"] }, [plan, sched]);
check("the model's list names only sheets that were read, and five checks at most", merged.rows[0].pages.join() === "2,3" && merged.check.length === 5 && merged.answer === "6 windows in 2 sizes." && merged.pages.join() === "2,3", merged);

// ── onto the to-buy list, and kept ──
check("a to-buy line carries the size and the spec", buyName({ item: "Window W1", size: `3'-0" x 5'-0"`, note: "double hung" }) === `Window W1 — 3'-0" x 5'-0" (double hung)` && buyName({ item: "Floor joists", size: "", note: "" }) === "Floor joists");
check("a long spec is left off the name, and the name fits the list", buyName({ item: "Beam B2", size: "3-1/2 x 11-7/8 LVL", note: "x".repeat(200) }) === "Beam B2 — 3-1/2 x 11-7/8 LVL" && buyName({ item: "y".repeat(120), size: "z".repeat(80), note: "" }).length <= 200);
const text = listAsText(rules.rows);
check("the copied list is a table: a head and a line a row, tabs between", text.split("\n").length === 4 && text.split("\n")[0] === "Item\tSize\tQty\tUnit\tWhere\tNote" && /^Window W4\t2'-0" x 2'-0"\t\teach\tGarage\t$/.test(text.split("\n")[3]), text.split("\n")[3]);
const saved = cleanSaved([{ id: "a1", at: "2026-11-18T10:00:00.000Z", question: "Windows", result: { answer: "x", rows: [{ item: "Window W1", size: "", qty: 4, unit: "each", where: "", note: "", sure: "high", pages: [3] }, { item: "" }], check: ["c"], pages: [3] } }, { id: 5 }, "junk", ...Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, question: "q", result: { rows: [] } }))]);
check("kept lists come back clean: eight at most, broken ones dropped", saved.length === 8 && saved[0].result.rows.length === 1 && saved[0].result.rows[0].pages.join() === "3" && cleanSaved("x").length === 0, saved.length);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
