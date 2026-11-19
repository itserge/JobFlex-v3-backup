// THE SMART ASK (2026-11-19 — owner: "make smart messaging like pre-filled, and use the contractor's company who they
// are and what they need, the quote, and also text and email … So make it smart"). The pure half
// (lib/projectSubs/askWords): the letter a sub gets with a price request and the text's words, written from the
// company, the person, the job and the work; the trade said as a person ("a roofer"); the greeting each sub gets; the
// whole text cut to fit one text with the link whole; the letter as an email's paragraphs.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/project-ask-words.check.ts
import { TEXT_MAX, askDay, askLetter, askTextBody, askTextFor, greetingFor, jobLabel, letterEmailHtml, letterHtml, needOf, placeOf, tradeNoun, whoWeAre, type AskFrom, type AskJob, type AskWork } from "../../../src/lib/projectSubs/askWords";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

const from: AskFrom = { company: "DA Homes LLC", person: "Dmitriy Apetenok", phone: "(206) 555-0100", trades: ["Roofing", "Siding"], address: "1200 5th Ave, Seattle, WA 98101" };
const build: AskJob = { kind: "NEW_BUILD", name: "Hollywood Hills", number: 1006, address: "17 Ridge Rd, Bellevue, WA 98004" };
const remodel: AskJob = { kind: "REMODEL", name: "Lee kitchen", number: 1042, address: "88 Pine St\nSeattle, WA 98122" };
const roof: AskWork = { trade: "Roofing", stage: "Roofing and dry-in", startsAt: "2026-12-03", dueBy: "2026-11-25", plans: 2, files: 0 };

// ── The pieces ─────────────────────────────────────────────────────────────────────────────────────────────────────
check("the day as a sub reads it: weekday, month, day", askDay("2026-11-25") === "Wed, Nov 25" && askDay("2026-12-03") === "Thu, Dec 3" && askDay(null) === null && askDay("soon") === null, [askDay("2026-11-25"), askDay("2026-12-03")]);
check("the place off an address: the city and the state, or nothing", placeOf("17 Ridge Rd, Bellevue, WA 98004") === "Bellevue, WA" && placeOf("88 Pine St, Seattle, WA 98122") === "Seattle, WA" && placeOf(null) === null && placeOf("somewhere") === null, [placeOf("17 Ridge Rd, Bellevue, WA 98004")]);
check("…an address on two lines, and one with no ZIP, read the same", placeOf("88 Pine St\nSeattle, WA 98122") === "Seattle, WA" && placeOf("12618 NE 100th St, Kirkland, WA") === "Kirkland, WA" && placeOf("5 Main St, Redmond") === "Redmond", [placeOf("88 Pine St\nSeattle, WA 98122"), placeOf("12618 NE 100th St, Kirkland, WA"), placeOf("5 Main St, Redmond")]);
check("the trade said as a person: a roofer, an electrician, an HVAC contractor", tradeNoun("Roofing", null) === "a roofer" && tradeNoun("Electrical", null) === "an electrician" && tradeNoun("HVAC", null) === "an HVAC contractor" && tradeNoun("Plumbing", null) === "a plumber" && tradeNoun("Drywall", null) === "a drywall contractor");
check("…the stage's own words say it more exactly than its trade (framing, cabinets, gutters, excavation)", tradeNoun("Carpentry", "Framing and dry-in") === "a framing crew" && tradeNoun("Kitchen & Bath", "Cabinets and countertops") === "a cabinet installer" && tradeNoun(null, "Gutters and downspouts") === "a gutter installer" && tradeNoun("Concrete", "Site work and grading") === "an excavation contractor");
check("…a company's own trade word reads too, 'an' before a vowel; Other and nothing name no one", tradeNoun("Gutters", null) === "a gutters contractor" && tradeNoun("Elevators", null) === "an elevators contractor" && tradeNoun("Other", null) === null && tradeNoun(null, null) === null);
check("with no trade to name, the stage is the need: 'a subcontractor for the selections and materials'", needOf({ trade: null, stage: "Selections and materials" }).words === "a subcontractor for the selections and materials" && !needOf({ trade: null, stage: "Selections and materials" }).named && needOf({ trade: null, stage: "HVAC rough-in" }).words === "an HVAC contractor" && needOf({ trade: null, stage: null }).words === "a subcontractor");
check("what the company is: a general contractor, a home builder on a new build, its one trade, else a remodeling company", whoWeAre(["General Contractor", "Roofing"], "REMODEL") === "a general contractor" && whoWeAre(["Roofing", "Siding"], "NEW_BUILD") === "a home builder" && whoWeAre(["Roofing"], "REMODEL") === "a roofing company" && whoWeAre(["Insulation"], "REMODEL") === "an insulation company" && whoWeAre(["Kitchen & Bath", "Tile"], "REMODEL") === "a kitchen and bath remodeler" && whoWeAre([], "REMODEL") === "a remodeling company" && whoWeAre(["Roofing", "Siding"], "REMODEL") === "a remodeling company");
check("the job's label carries its number once", jobLabel(build) === "Hollywood Hills, #1006" && jobLabel({ name: "Oak St #1006", number: 1006 }) === "Oak St #1006" && jobLabel({ name: "Barn", number: null }) === "Barn");

// ── The letter ─────────────────────────────────────────────────────────────────────────────────────────────────────
const L = askLetter(from, build, roof);
console.log(`\n--- the letter (new build, roofing, plans) ---\n${L}\n---\n`);
check("who it is from, what the company is and where: 'This is Dmitriy Apetenok with DA Homes LLC — we're a home builder in Seattle, WA.'", L.startsWith("This is Dmitriy Apetenok with DA Homes LLC — we're a home builder in Seattle, WA."));
check("…the job and where it is, and what they need: 'We're building a new home in Bellevue, WA (Hollywood Hills, #1006) and we're looking for a roofer.'", L.includes("We're building a new home in Bellevue, WA (Hollywood Hills, #1006) and we're looking for a roofer."));
check("…when it starts, the plans, the ask with the reply-by day", L.includes("We'd like the work to start around Thu, Dec 3.") && L.includes("The building plans are attached (2 files).") && L.includes("send us your price by Wed, Nov 25?") && L.includes("your link opens the plans and a box for your price"));
check("…signed with the person's name, the company and its phone", L.endsWith("Thank you,\nDmitriy Apetenok\nDA Homes LLC · (206) 555-0100"));
check("…four paragraphs, nothing left blank or 'null'", L.split("\n\n").length === 4 && !/undefined|null|NaN|\(\)|  /.test(L));
const R = askLetter({ ...from, person: null, phone: null, trades: ["General Contractor"], address: null }, remodel, { trade: null, stage: "Selections and materials", startsAt: null, dueBy: null, plans: 0, files: 1 });
console.log(`--- the letter (remodel, no person, phone, start or reply-by day; one file) ---\n${R}\n---\n`);
check("a remodel with less known: the company alone, no city, the stage as the need, one file, no day", R.startsWith("This is DA Homes LLC — we're a general contractor.") && R.includes("We have a remodel in Seattle, WA (Lee kitchen, #1042) and we're looking for a subcontractor for the selections and materials.") && R.includes("A file is attached.") && R.includes("send us your price?") && R.includes("your link opens the files and a box") && R.endsWith("Thank you,\nDA Homes LLC") && !/start around|undefined|null/.test(R));
check("plans and other files together", askLetter(from, build, { ...roof, plans: 1, files: 2 }).includes("The building plans are attached, with 2 more files.") && askLetter(from, build, { ...roof, plans: 1, files: 0 }).includes("The building plans are attached. Could you") && askLetter(from, build, { ...roof, plans: 0, files: 3 }).includes("3 files are attached."));
check("a company with no name still reads", askLetter({ ...from, company: "  " }, build, roof).includes("with Our company"));

// ── The text ───────────────────────────────────────────────────────────────────────────────────────────────────────
const T = askTextBody(from, build, roof);
console.log(`--- the text's words ---\n${T}\n---\n`);
check("the text: the first name and the company, what it is and where, what is needed and where, the day, plans", T === "this is Dmitriy with DA Homes LLC, a home builder in Seattle, WA. We're looking for a roofer for a new home in Bellevue, WA — could you quote it by Wed, Nov 25? The plans and a price box:", T);
check("…a remodel with no named trade says 'on a remodel'; no plans, 'Details and a price box:'", askTextBody(from, remodel, { trade: null, stage: "Selections and materials", startsAt: null, dueBy: null, plans: 0, files: 0 }).includes("We're looking for a subcontractor for the selections and materials on a remodel in Seattle, WA — could you quote it? Details and a price box:"));
const link = "https://www.jobflex.app/q/ck9z8y7x6w5v4u3t2s1r0q9p8";
const whole = askTextFor("DA Homes LLC", "Hi Mike,", T, link);
check("the whole text: the greeting, the words, the link — one text long", whole === `Hi Mike, ${T} ${link}` && whole.length <= TEXT_MAX, { len: whole.length });
const longWords = `${T} ${"We also need gutters, downspouts, the soffit vents and the ridge vent priced as options, with the colors listed. ".repeat(4)}`;
const cut = askTextFor("DA Homes LLC", "Hello Glass Bros Glazing and Windows Company,", longWords, link);
check("…words too long for one text are cut at a word before the link — the link never cut", cut.length <= TEXT_MAX && cut.endsWith(` ${link}`) && cut.includes("… ") && cut.startsWith("Hello Glass Bros Glazing and Windows Company, this is Dmitriy"), { len: cut.length, cut });
check("…words that leave the company out get it in front (the carriers want the business named)", askTextFor("DA Homes LLC", "Hi Mike,", "can you quote the roof by Friday?", link) === `DA Homes LLC: Hi Mike, can you quote the roof by Friday? ${link}`);

// ── The greeting ───────────────────────────────────────────────────────────────────────────────────────────────────
check("the greeting: the contact's first name, a person's first name, a business's whole name", greetingFor({ name: "Ridge Tile nov18", contactName: "Mike Brown" }) === "Hi Mike," && greetingFor({ name: "Sarah Lee" }) === "Hi Sarah," && greetingFor({ name: "Glass Bros wmwmy4gnj" }) === "Hello Glass Bros wmwmy4gnj," && greetingFor({ name: "Wall Pros", contactName: null }) === "Hello Wall Pros," && greetingFor({ name: "Northwest Roofing LLC", contactName: "" }) === "Hello Northwest Roofing LLC," && greetingFor({ name: "Cascade Electric" }) === "Hello Cascade Electric," && greetingFor({ name: "Acme" }) === "Hello Acme,", [greetingFor({ name: "Sarah Lee" }), greetingFor({ name: "Cascade Electric" })]);

// ── The email ──────────────────────────────────────────────────────────────────────────────────────────────────────
const H = letterHtml("Line one\nline two\n\n<b>Not bold</b> & more");
check("the letter as an email: a paragraph per blank line, a break per line, nothing taken as markup", H === '<p style="margin:0 0 14px">Line one<br>line two</p><p style="margin:0 0 14px">&lt;b&gt;Not bold&lt;/b&gt; &amp; more</p>', H);
const E = letterEmailHtml("Hi Mike,", L, "RFQ-1001", "<p><b>Roofing and dry-in</b></p><p>[the button]</p>");
check("the email: the greeting, the letter's four paragraphs, a rule, 'The request · RFQ-1001', then the request", E.startsWith('<p style="margin:0 0 14px">Hi Mike,</p><p style="margin:0 0 14px">This is Dmitriy Apetenok with DA Homes LLC') && (E.match(/<p style="margin:0 0 14px">/g) ?? []).length === 5 && E.includes("Dmitriy Apetenok<br>DA Homes LLC · (206) 555-0100</p><hr") && E.includes("The request · RFQ-1001</p><p><b>Roofing and dry-in</b></p><p>[the button]</p>") && E.endsWith("[the button]</p>"));

console.log(`\n${bad ? `${bad} FAILED` : "all passed"}`);
process.exit(bad ? 1 : 0);
