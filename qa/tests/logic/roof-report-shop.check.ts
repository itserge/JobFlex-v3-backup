// THE ROOF REPORT, SOLD (owner, 2026-11-19: "where the people going to order the report or buy it … With tariffs per
// bundle … add to admin statistics as well. How many was bought?" — and for the roof that will not measure: "give a
// chance to remeasure one more time with no charge. And if it's still a problem with this address, then don't charge
// him, and he can go to the next address"). The tariffs, what is accepted from a buyer, the rules of a buyer's
// balance, and the admin page's figures — the pure part of lib/roofReportShop. Nothing here pays or measures.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/roof-report-shop.check.ts
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_PRICE_SETTING, FAILS_A_DAY, MIN_CENTS_A_REPORT, REPORT_PACKS, REPORT_SAMPLE, REPORT_SHOP_PATH, TOKEN_LENGTH, TRIES_A_DAY, allPacksFor, centsFromText, cleanPriceSetting, fromPrice, keptPerReport, packsFor, packsLine, priceProblems, WALLET_REPORTS_KEPT, addPack, addressKey, addressLine, centsEach, cleanAddress, parseAddressLine, sameAddressLine, cleanCompany, cleanEmail, dollars, failureWords, isWalletToken, mayTry, packById,
  packSaves, reportFailed, reportMade, reportSales, setAside, shopNumbers, tokenFrom, walletPath, walletView, type ReportOrder, type ReportPurchase, type ReportWallet,
} from "../../../src/lib/roofReportShop/shared";
import { isKeyPage, withoutKey } from "../../../src/lib/keyPages";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

console.log("── the tariffs");
const [one, five, twenty] = REPORT_PACKS;
check("three packs: one report $9.99, five for $39, twenty for $129", REPORT_PACKS.length === 3 && one.cents === 999 && five.reports === 5 && five.cents === 3900 && twenty.reports === 20 && twenty.cents === 12900);
check("a pack lowers the price of each report: $9.99, $7.80, $6.45", centsEach(one) === 999 && centsEach(five) === 780 && centsEach(twenty) === 645);
check("…and says what it saves against single reports: 22% and 35%", packSaves(one) === 0 && packSaves(five) === 22 && packSaves(twenty) === 35, [packSaves(five), packSaves(twenty)]);
check("every report in every pack still pays for its roof ($2.50) and the card's fee", REPORT_PACKS.every((p) => centsEach(p) - 250 - Math.ceil((p.cents * 0.029 + 30) / p.reports) > 300), REPORT_PACKS.map((p) => centsEach(p)));
check("money reads as money", dollars(999) === "$9.99" && dollars(3900) === "$39" && dollars(12900) === "$129");
check("a pack is found by its id, and nothing else is", packById("five") === five && packById("fifty") === null && packById(null) === null);

console.log("── the prices, set in Admin (owner, 2026-11-20: \"where we can adjust the pricing at any time\")");
const shipped = packsFor(DEFAULT_PRICE_SETTING);
check("nothing changed in Admin: the packs on sale are the three as shipped", JSON.stringify(shipped) === JSON.stringify(REPORT_PACKS) && priceProblems(DEFAULT_PRICE_SETTING).length === 0);
const raised = { cents: { one: 1299, five: 4900, twenty: 14900 }, off: [] as Array<"one" | "five" | "twenty"> };
const rp = packsFor(raised);
check("new prices in Admin: every pack carries its new price, and the same number of reports as before", rp.map((p) => p.cents).join() === "1299,4900,14900" && rp.map((p) => p.reports).join() === "1,5,20" && priceProblems(raised).length === 0);
check("…what a pack saves is worked out against the single price IN FORCE, not the shipped one", packSaves(rp[1], rp) === Math.round((1 - 4900 / (1299 * 5)) * 100) && packSaves(rp[1], rp) !== packSaves(five) && packSaves(rp[0], rp) === 0, [packSaves(rp[1], rp), packSaves(rp[2], rp)]);
check("…“from” is the single report's price, and the line beside it lists the packs", fromPrice(rp) === "$12.99" && packsLine(rp) === "5 for $49 · 20 for $149" && fromPrice(shipped) === "$9.99" && packsLine(shipped) === "5 for $39 · 20 for $129");
check("…a pack is found among the packs on sale by its id, at its price there", packById("five", rp)?.cents === 4900 && packById("five")?.cents === 3900);
const noTwenty = { cents: DEFAULT_PRICE_SETTING.cents, off: ["twenty"] as Array<"one" | "five" | "twenty"> };
check("a pack taken off sale is not shown and cannot be bought; its line leaves the words", packsFor(noTwenty).map((p) => p.id).join() === "one,five" && packById("twenty", packsFor(noTwenty)) === null && packsLine(packsFor(noTwenty)) === "5 for $39" && priceProblems(noTwenty).length === 0);
check("…but a pack paid for before it came off sale is still found by its id, to be landed", packById("twenty")?.reports === 20);
check("…both packs off: only the single report is sold, and no line of packs is said", packsFor({ ...noTwenty, off: ["five", "twenty"] }).length === 1 && packsLine(packsFor({ ...noTwenty, off: ["five", "twenty"] })) === "" && allPacksFor({ ...noTwenty, off: ["five", "twenty"] }).filter((p) => !p.on).length === 2);
check("the single report can never be taken off sale", priceProblems({ cents: DEFAULT_PRICE_SETTING.cents, off: ["one"] }).some((t) => /always on sale/.test(t)));
check("a report is never sold under cost: $2.50 for a single one is refused, in words that say why", (() => { const pr = priceProblems({ cents: { one: 250, five: 3900, twenty: 12900 }, off: [] }); return pr.length > 0 && /under \$3/.test(pr[0]) && /at a loss/.test(pr[0]); })());
check("…and so is a pack whose reports would each go under cost (20 for $50 = $2.50 a report)", priceProblems({ cents: { one: 999, five: 3900, twenty: 5000 }, off: [] }).some((t) => /Pack of 20/.test(t) && /under/.test(t)) && MIN_CENTS_A_REPORT === 300);
check("a pack must cost less a report than a single report (5 for $50 against $9.99 is refused)", priceProblems({ cents: { one: 999, five: 5000, twenty: 12900 }, off: [] }).some((t) => /Pack of 5/.test(t) && /must cost less a report/.test(t)));
check("…and the bigger pack must be the cheaper a report (20 for $160 against 5 for $39 is refused)", priceProblems({ cents: { one: 999, five: 3900, twenty: 16000 }, off: [] }).some((t) => /bigger pack must be the cheaper/.test(t)));
check("…a pack that is off sale is not held to that (its price may wait)", priceProblems({ cents: { one: 999, five: 3900, twenty: 16000 }, off: ["twenty"] }).length === 0);
check("what is typed is read as money: 9.99, $39, 1,290.00 — and nothing else", centsFromText("9.99") === 999 && centsFromText("$39") === 3900 && centsFromText(" 1,290.00 ") === 129000 && centsFromText("9.999") === null && centsFromText("ten") === null && centsFromText("") === null && centsFromText("-5") === null);
check("a stored row is tidied: unknown packs and words dropped, a missing price is the shipped one", (() => { const c = cleanPriceSetting({ cents: { one: 1099.4, five: "39", fifty: 100 }, off: ["twenty", "fifty", 3] }); return c.cents.one === 1099 && c.cents.five === 3900 && c.cents.twenty === 12900 && c.off.join() === "twenty" && !("fifty" in c.cents); })());
check("…and nonsense reads as the shipped prices", JSON.stringify(cleanPriceSetting("x")) === JSON.stringify({ cents: DEFAULT_PRICE_SETTING.cents, off: [] }) && JSON.stringify(cleanPriceSetting(null).cents) === JSON.stringify(DEFAULT_PRICE_SETTING.cents));
check("what JobFlex keeps of a report is shown beside each price: the price less the roof ($2.50) and the card's fee", keptPerReport(one) === Math.round(999 - (999 * 0.029 + 30) - 250) && keptPerReport(twenty) === Math.round((12900 - (12900 * 0.029 + 30)) / 20 - 250) && keptPerReport(one) > 600 && keptPerReport(twenty) > 300, [keptPerReport(one), keptPerReport(five), keptPerReport(twenty)]);

console.log("── what a buyer may type");
check("an email is tidied and checked", cleanEmail("  Pat@Summit-Roofing.COM ") === "pat@summit-roofing.com" && cleanEmail("pat@roofing") === null && cleanEmail("") === null && cleanEmail(42) === null);
check("a company name is needed; a phone is kept only when it is one", cleanCompany("  Summit   Ridge Roofing ", "(509) 555-0142")?.name === "Summit Ridge Roofing" && cleanCompany("Summit", "(509) 555-0142")?.phone === "(509) 555-0142" && cleanCompany("Summit", "call me")?.phone === null && cleanCompany("S", "") === null);
const addr = cleanAddress({ address: " 1742  Harlow Pine Ct ", city: "Spokane", state: "wa", zip: "99208" })!;
check("an address comes in four parts: street with a number, city, two-letter state, ZIP", !!addr && addr.address === "1742 Harlow Pine Ct" && addr.state === "WA" && addressLine(addr) === "1742 Harlow Pine Ct, Spokane, WA 99208");
check("…a part missing or wrong is no address", cleanAddress({ address: "Harlow Pine Ct", city: "Spokane", state: "WA", zip: "99208" }) === null && cleanAddress({ address: "1742 Harlow Pine Ct", city: "Spokane", state: "Washington", zip: "9920" }) === null && cleanAddress({ address: "1742 Harlow Pine Ct", city: "", state: "WA", zip: "99208" }) === null);
check("one address is one key, however it was typed", addressKey(addr) === addressKey(cleanAddress({ address: "1742 harlow pine ct.", city: "SPOKANE", state: "WA", zip: "99208-1234" })!) && addressKey(addr) !== addressKey({ ...addr, address: "1744 Harlow Pine Ct" }));
// ONE FIELD (owner, 2026-11-20: "make it in one row and with auto finder the address"): a line typed out in full is read
// into its four parts the same as a suggestion picked from the list.
const line = (t: string) => JSON.stringify(parseAddressLine(t));
check("a whole line typed: street, city, state and ZIP — with ', USA' after, a ZIP+4, a comma before the ZIP", line("12629 NE 100th Pl, Kirkland, WA 98033-5292, USA") === JSON.stringify({ address: "12629 NE 100th Pl", city: "Kirkland", state: "WA", zip: "98033-5292" }) && line("418 Pecan Hollow Dr, Dallas, TX, 75201") === JSON.stringify({ address: "418 Pecan Hollow Dr", city: "Dallas", state: "TX", zip: "75201" }), [line("12629 NE 100th Pl, Kirkland, WA 98033-5292, USA"), line("418 Pecan Hollow Dr, Dallas, TX, 75201")]);
check("…the state written out, and a unit kept with the street", parseAddressLine("6232 97th drive, lake stevens, Washington, 98258")?.state === "WA" && parseAddressLine("12 Main St, Apt 4, Springfield, IL 62701")?.address === "12 Main St, Apt 4");
check("…not an address: no city, no ZIP, a state that is not one, no commas to tell street from city", ["Kirkland, WA 98033", "12629 NE 100th Pl, Kirkland, WA", "12629 NE 100th Pl, Kirkland, ZZ 98033", "12629 NE 100th Pl Kirkland WA 98033", "", null].every((t) => parseAddressLine(t) === null));
check("the same house however its line was written: a ZIP+4 and a 5-digit ZIP, any case and commas", sameAddressLine("12629 NE 100th Pl, Kirkland, WA 98033-5292", "12629 ne 100th pl, kirkland, wa 98033") && !sameAddressLine("12629 NE 100th Pl, Kirkland, WA 98033", "12631 NE 100th Pl, Kirkland, WA 98033"));
const token = tokenFrom(new Uint8Array(Array.from({ length: TOKEN_LENGTH }, (_, i) => (i * 37 + 11) % 256)));
check("a page's link is 28 letters and digits that cannot be misread, and only such a string is one", token.length === TOKEN_LENGTH && isWalletToken(token) && !/[ilo01]/.test(token) && !isWalletToken(token.slice(1)) && !isWalletToken(`${token.slice(0, -1)}!`) && !isWalletToken(null));

console.log("── a buyer's balance");
const empty: ReportWallet = { token, ref: "abc1234567", email: "pat@summit.example", company: { name: "Summit Ridge Roofing", phone: null }, credits: 0, bought: 0, used: 0, reports: [], tries: {}, mode: "live", createdAt: "2026-11-19T10:00:00.000Z" };
const t0 = new Date("2026-11-19T12:00:00.000Z");
check("with nothing on the page, an address cannot be sent: add a pack", (() => { const m = mayTry(empty, addr, t0); return !m.ok && m.code === "no-reports"; })());
const w5 = addPack(empty, five);
check("a pack of five paid: five reports to make", w5.credits === 5 && w5.bought === 5 && w5.used === 0);
check("…and a second pack adds to them", addPack(w5, one).credits === 6 && addPack(w5, one).bought === 6);
const held = setAside(w5);
check("an address sent: one report is set aside", mayTry(w5, addr, t0).ok && held.credits === 4 && held.used === 0);
const made = reportMade(held, addr, { id: "ro000000000000000001", at: t0.toISOString(), areaSqft: 2361 });
check("the roof measured: the report is used and listed, newest first", made.credits === 4 && made.used === 1 && made.reports.length === 1 && made.reports[0].address === addressLine(addr) && made.reports[0].areaSqft === 2361);
// the owner's rule for the roof that will not measure
const fail1 = reportFailed(held, addr, t0);
check("the roof NOT measured: the report goes back on the page at once — nothing is charged", fail1.credits === 5 && fail1.used === 0 && fail1.tries[addressKey(addr)]?.n === 1);
check("…the same address may be tried again, and the words say the second try is free too", mayTry(fail1, addr, t0).ok && /try once more/.test(failureWords(fail1, addr, "This address could not be found")) && /Nothing was taken/.test(failureWords(fail1, addr, null)));
const fail2 = reportFailed(setAside(fail1), addr, new Date(t0.getTime() + 60_000));
check("a second failure: the report is back again, and the address is closed for the day", fail2.credits === 5 && fail2.tries[addressKey(addr)]?.n === TRIES_A_DAY && (() => { const m = mayTry(fail2, addr, new Date(t0.getTime() + 120_000)); return !m.ok && m.code === "closed-address" && /another address/.test(m.error); })());
check("…the words send the buyer on to another address, with nothing taken", /another address/.test(failureWords(fail2, addr, "No roof was found at this address")) && /Nothing was taken/.test(failureWords(fail2, addr, null)));
const other = cleanAddress({ address: "88 Cedar Run Rd", city: "Spokane", state: "WA", zip: "99208" })!;
check("…and another address goes through with the same reports", mayTry(fail2, other, new Date(t0.getTime() + 120_000)).ok);
check("…the closed address opens again the next day, its count starting over", mayTry(fail2, addr, new Date(t0.getTime() + 25 * 3_600_000)).ok && reportFailed(setAside(fail2), addr, new Date(t0.getTime() + 25 * 3_600_000)).tries[addressKey(addr)]?.n === 1);
const notTheirs = reportFailed(held, addr, t0, false);
check("when measuring itself is down, the report goes back and NO try is counted against the address", notTheirs.credits === 5 && notTheirs.tries[addressKey(addr)] === undefined);
check("a roof that measures on the second try clears the address's count", reportMade(setAside(fail1), addr, { id: "ro000000000000000002", at: t0.toISOString(), areaSqft: 2361 }).tries[addressKey(addr)] === undefined);
check("across any run of orders, reports never appear or vanish: bought = left + used", [made, fail1, fail2, notTheirs].every((w) => w.bought === w.credits + w.used));
// One paid report must not become an endless run of free lookups: a page whose addresses keep failing rests for the day.
let unlucky = addPack(empty, one);
for (let i = 0; i < FAILS_A_DAY; i++) unlucky = reportFailed(setAside(unlucky), { ...addr, address: `${300 + Math.floor(i / 2)} Harlow Pine Ct` }, new Date(t0.getTime() + i * 1000));
check("six failed tries in a day (three addresses, twice each): the page rests until tomorrow, with its report still on it", unlucky.credits === 1 && (() => { const m = mayTry(unlucky, other, new Date(t0.getTime() + 60_000)); return !m.ok && m.code === "too-many-failures" && /Nothing was taken/.test(m.error) && /tomorrow/.test(m.error); })());
check("…five are not yet a rest, and the next day the page works again", (() => { let w = addPack(empty, one); for (let i = 0; i < FAILS_A_DAY - 1; i++) w = reportFailed(setAside(w), { ...addr, address: `${400 + i} Harlow Pine Ct` }, t0); return mayTry(w, other, t0).ok; })() && mayTry(unlucky, other, new Date(t0.getTime() + 25 * 3_600_000)).ok);
check("…a failure that was not the address's doing (measuring down) is never counted toward it", (() => { let w = addPack(empty, one); for (let i = 0; i < 20; i++) w = reportFailed(setAside(w), { ...addr, address: `${500 + i} Harlow Pine Ct` }, t0, false); return mayTry(w, other, t0).ok && w.credits === 1; })());
let many = addPack(empty, twenty);
for (let i = 0; i < 45; i++) many = reportFailed(setAside(many), { ...addr, address: `${100 + i} Harlow Pine Ct` }, new Date(t0.getTime() + i * 1000));
check("the list of failed tries stays small (the newest forty addresses)", Object.keys(many.tries).length === 40 && many.credits === 20);
let long = { ...empty, credits: WALLET_REPORTS_KEPT + 5, bought: WALLET_REPORTS_KEPT + 5 };
for (let i = 0; i < WALLET_REPORTS_KEPT + 5; i++) long = reportMade(setAside(long), { ...addr, address: `${100 + i} Harlow Pine Ct` }, { id: `ro${String(i).padStart(18, "0")}`, at: t0.toISOString(), areaSqft: 2000 });
check("a page lists its newest two hundred reports; every one is still counted", long.reports.length === WALLET_REPORTS_KEPT && long.used === WALLET_REPORTS_KEPT + 5 && long.credits === 0 && long.reports[0].address.startsWith(`${100 + WALLET_REPORTS_KEPT + 4} `));

check("what a buyer's page is drawn from carries no secret: not the link's token, not its admin name, not the tries", (() => { const v = walletView(made) as unknown as Record<string, unknown>; return !("token" in v) && !("ref" in v) && !("tries" in v) && v.credits === 4 && v.email === made.email && Array.isArray(v.reports); })());
check("a buyer's page lives under the page that sold it", walletPath(token) === `${REPORT_SHOP_PATH}/my/${token}` && REPORT_SHOP_PATH === "/roof-report");

// The link is the key, so its address is never given to an analytics or advertising service (lib/keyPages).
check("a buyer's page is a page whose address is its key; the page that sells the report is not", isKeyPage(walletPath(token)) && !isKeyPage(REPORT_SHOP_PATH) && !isKeyPage("/") && !isKeyPage("/roof-report/sample/page-1.jpg"));
check("…and the key is folded out of any address a later page reports", withoutKey(walletPath(token)) === "/roof-report/my/key" && !withoutKey(walletPath(token)).includes(token) && withoutKey("/pricing") === "/pricing");

console.log("── the sample shown before buying");
const pub = (p: string) => path.join(process.cwd(), "public", p);
check("the sample is seven pages, in order, each with a name and a line about it", REPORT_SAMPLE.pages.length === 7 && REPORT_SAMPLE.pages.every((p, i) => p.n === i + 1 && p.name.length > 2 && p.note.length > 10));
check("…every page's picture is in the site's public folder, and so are the small ones the landing shows", REPORT_SAMPLE.pages.every((p) => existsSync(pub(REPORT_SAMPLE.page(p.n)))) && ([1, 3, 7] as const).every((n) => existsSync(pub(REPORT_SAMPLE.thumb(n)))), REPORT_SAMPLE.pages.filter((p) => !existsSync(pub(REPORT_SAMPLE.page(p.n)))).map((p) => p.n));
const samplePdf = existsSync(pub(REPORT_SAMPLE.pdf)) ? readFileSync(pub(REPORT_SAMPLE.pdf)) : null;
check("…the sample PDF is a real PDF of those seven pages", !!samplePdf && samplePdf.subarray(0, 4).toString() === "%PDF" && (samplePdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length === 7);
check("…light enough for a phone: no page picture over 400 KB, the small ones under 70 KB", REPORT_SAMPLE.pages.every((p) => statSync(pub(REPORT_SAMPLE.page(p.n))).size < 400_000) && ([1, 3, 7] as const).every((n) => statSync(pub(REPORT_SAMPLE.thumb(n))).size < 70_000));
check("the three ways to roof in the sample start at a 30-year shingle (no shorter life is offered)", /30-year/.test(REPORT_SAMPLE.pages[5].note) && /Presidential/.test(REPORT_SAMPLE.pages[5].note) && /metal/.test(REPORT_SAMPLE.pages[5].note));

console.log("── the admin's numbers");
const buy = (session: string, pack: "one" | "five" | "twenty", email: string, mode: "live" | "test" = "live"): ReportPurchase => ({ session, wallet: "w", email, company: "Co", pack, reports: packById(pack)!.reports, cents: packById(pack)!.cents, at: t0.toISOString(), mode });
const order = (id: string, ok: boolean, mode: "live" | "test" = "live"): ReportOrder => ({ id, wallet: "w", email: "a@x.example", address: "1 A St, Spokane, WA 99208", state: "WA", at: t0.toISOString(), ok, measurementId: ok ? "m" : null, areaSqft: ok ? 2000 : null, files: null, error: ok ? null : "not found", mode });
const purchases = [buy("cs_1", "one", "a@x.example"), buy("cs_2", "five", "a@x.example"), buy("cs_3", "twenty", "b@x.example"), buy("cs_4", "five", "c@x.example", "test")];
const orders = [order("o1", true), order("o2", true), order("o3", false), order("o4", true, "test")];
const n = shopNumbers(purchases, orders, "live");
check("how many were bought: three packs, 26 reports, $177.99, from two buyers", n.packs === 3 && n.reportsSold === 26 && n.cents === 999 + 3900 + 12900 && n.buyers === 2, n);
check("…two reports made, 24 still to make, one try that failed", n.reportsMade === 2 && n.reportsLeft === 24 && n.failedTries === 1);
check("…by pack: one of each", n.byPack.map((p) => p.count).join() === "1,1,1" && n.byPack[2].reports === 20 && n.byPack[1].cents === 3900);
const test = shopNumbers(purchases, orders, "test");
check("test-mode sales are kept apart from live money", test.packs === 1 && test.cents === 3900 && test.reportsMade === 1 && n.cents !== n.cents + test.cents);
check("nothing sold reads as zeros, not as an error", shopNumbers([], [], "live").packs === 0 && shopNumbers([], [], "live").byPack.length === 3);

// ── ADMIN → REVENUE: the sales on their own (owner, 2026-11-23: "then show separately in revenue") — what buyers paid
// at checkout, all time and lately; the same money the admin's roof-report page counts.
console.log("── the sales, for Admin → Revenue");
const NOW = Date.parse("2026-11-23T20:00:00.000Z");
const at = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString();
const sale = (session: string, pack: "one" | "five" | "twenty", daysAgo: number, email: string, mode: "live" | "test" = "live"): ReportPurchase => ({ ...buy(session, pack, email, mode), at: at(daysAgo) });
const sold = [sale("s1", "one", 0.5, "a@x.example"), sale("s2", "five", 6.9, " A@X.example "), sale("s3", "twenty", 12, "b@x.example"), sale("s4", "one", 40, "c@x.example"), sale("s5", "five", 2, "d@x.example", "test"), { ...sale("s6", "one", 1, "e@x.example"), at: "not a date" }, { ...sale("s7", "one", 1, "f@x.example"), cents: 0 }];
const rs = reportSales(sold, "live", NOW);
check("all time: four sales, 27 reports, $187.98 — test-mode money and broken rows are not sales", rs.sales === 4 && rs.reports === 27 && rs.cents === 999 + 3900 + 12900 + 999, JSON.stringify(rs));
check("…the same money the admin's roof-report page counts for those rows", rs.cents === shopNumbers(sold.slice(0, 4), [], "live").cents && rs.sales === shopNumbers(sold.slice(0, 4), [], "live").packs);
check("last 30 days leaves the sale of 40 days ago out: $177.99 from three sales", rs.last30.cents === 999 + 3900 + 12900 && rs.last30.sales === 3);
check("last 7 days: the two newest, $48.99 — a sale just inside the week counts, one 12 days old does not", rs.last7.cents === 999 + 3900 && rs.last7.sales === 2);
check("buyers are counted once whatever the case of their email: three", rs.buyers === 3);
check("the newest sale's day is kept", rs.lastAt === at(0.5));
check("the test mode's own sales read apart: one, $39", reportSales(sold, "test", NOW).sales === 1 && reportSales(sold, "test", NOW).cents === 3900 && reportSales(sold, "test", NOW).buyers === 1);
check("nothing sold reads as zeros and no date, not as an error", JSON.stringify(reportSales([], "live", NOW)) === JSON.stringify({ cents: 0, sales: 0, reports: 0, buyers: 0, last30: { cents: 0, sales: 0 }, last7: { cents: 0, sales: 0 }, lastAt: null }));
check("a sale stamped after 'now' (a clock a little ahead) is in the total, never in 'the last days'", reportSales([sale("s8", "one", -0.01, "g@x.example")], "live", NOW).sales === 1 && reportSales([sale("s8", "one", -0.01, "g@x.example")], "live", NOW).last7.sales === 0);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
