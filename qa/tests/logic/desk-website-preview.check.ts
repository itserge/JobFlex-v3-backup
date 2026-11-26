// ONE WEBSITE PATH, WITH A PREVIEW (2026-11-26; lib/aiDesk/website websitePreviewRows, actions/aiDesk
// previewDeskFromWebsite / applyDeskWebsite / discardDeskWebsite). The AI desk audit of 2026-11-24: "one
// company-knowledge path with preview + Apply". There were two website buttons — one only filled the description box,
// the other read the site and saved everything at once, on the company's calls that minute with nothing shown first.
// Here: the preview's rows (what the desk says now against what it would say), and that reading saves nothing, Apply
// saves the draft the owner was shown (never words sent back by the browser), and the screen has one button.
// The whole flow in a browser: qa/walks/ai-desk-setup.walk.ts and ai-desk-manner.walk.ts.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/desk-website-preview.check.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WEBSITE_PREVIEW_MS, websitePreviewRows, type PreviewSide } from "../../../src/lib/aiDesk/website";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

const profile = (o: Partial<NonNullable<PreviewSide["profile"]>> = {}): NonNullable<PreviewSide["profile"]> => ({ greeting: "", about: "", services: [], serviceArea: "", hours: "", pricing: "", credentials: "", faqs: [], intake: [], ...o });
const flooring: PreviewSide = { name: "d", business: "flooring", profile: profile({ greeting: "Hello, it's d on a recorded line. How can I help you?", about: "d is a flooring company.", services: ["Hardwood", "Vinyl"], hours: "Mon–Fri 8–5", faqs: [{ q: "Do you refinish?" }], intake: ["How many rooms?"] }) };
const closets: PreviewSide = {
  name: "Hartwell Closets",
  business: "custom closets",
  profile: profile({
    greeting: "Hello, it's Hartwell Closets on a recorded line. How can I help you?",
    about: "Hartwell Closets designs and installs custom closets.",
    services: ["Walk-in closets", "Reach-in closets", "Pantries"],
    serviceArea: "Bellevue, Kirkland and Redmond",
    hours: "Mon–Fri 8–5",
    faqs: [{ q: "Do you offer financing?" }, { q: "How long does it take?" }, { q: "Do you do garages?" }],
    intake: ["What room is it for?", "Roughly how wide is the wall?", "When would you like it done?"],
  }),
};

// ── a desk that is already set up ──
let rows = websitePreviewRows(flooring, closets);
const row = (k: string) => rows.find((r) => r.key === k);
check("the rows come in the order a caller meets them", rows.map((r) => r.key).join(",") === "name,business,greeting,about,services,area,hours,faqs,intake", rows.map((r) => r.key));
check("the name callers hear: what it would be, against what it is now", row("name")?.label === "Callers hear" && row("name")?.next === "Hartwell Closets" && row("name")?.now === "d" && row("name")?.changed === true, row("name"));
check("the kind of business, against the one on the calls now", row("business")?.next === "custom closets" && row("business")?.now === "flooring" && row("business")?.changed === true);
check("the hello, word for word", row("greeting")?.next === "Hello, it's Hartwell Closets on a recorded line. How can I help you?" && row("greeting")?.now === "Hello, it's d on a recorded line. How can I help you?");
check("what the company does, as a list in words", row("services")?.next === "Walk-in closets, Reach-in closets, Pantries" && row("services")?.now === "Hardwood, Vinyl");
check("a part the desk said nothing on yet has an empty 'now'", row("area")?.now === "" && row("area")?.next === "Bellevue, Kirkland and Redmond" && row("area")?.changed === true);
check("a part that stays the same is marked as that — nothing to read twice", row("hours")?.changed === false && row("hours")?.next === "Mon–Fri 8–5");
check("the questions it can answer: how many, and the first two", row("faqs")?.next === "3 questions: Do you offer financing? · How long does it take? …" && row("faqs")?.now === "1 question: Do you refinish?", row("faqs"));
check("what it asks callers: how many, and the first two", row("intake")?.next === "3 questions: What room is it for? · Roughly how wide is the wall? …" && row("intake")?.now === "1 question: How many rooms?", row("intake"));
check("a part the site says nothing on is left out — never an empty 'would say'", !row("pricing") && !row("credentials") && rows.every((r) => r.next.trim().length > 0));

// ── a desk with nothing written yet ──
rows = websitePreviewRows({ name: "d", business: "", profile: null }, closets);
check("nothing written yet: every row is new, with nothing under 'now' but the name", rows.every((r) => r.changed) && rows.filter((r) => r.key !== "name").every((r) => r.now === "") && rows.find((r) => r.key === "name")?.now === "d", rows.map((r) => `${r.key}:${r.now}`));

// ── the same words are the same, however they are spaced or cased ──
rows = websitePreviewRows({ ...closets, name: "hartwell  closets" }, closets);
check("the same words, spaced or cased another way, are not a change", rows.find((r) => r.key === "name")?.changed === false && rows.every((r) => !r.changed));

// ── long text is cut for the eye only ──
const long = "We build ".concat("custom closets and pantries ".repeat(30));
rows = websitePreviewRows(flooring, { ...closets, profile: profile({ ...closets.profile!, about: long }) });
check("a long part is cut to a few lines with an ellipsis", (rows.find((r) => r.key === "about")?.next.length ?? 0) <= 220 && /…$/.test(rows.find((r) => r.key === "about")?.next ?? ""), rows.find((r) => r.key === "about")?.next.length);
check("newlines and runs of spaces are one space", websitePreviewRows(flooring, { ...closets, profile: profile({ ...closets.profile!, about: "Line one.\n\n  Line   two." }) }).find((r) => r.key === "about")?.next === "Line one. Line two.");
check("no profile on the new side: only the name and the kind of business", websitePreviewRows(flooring, { name: "Hartwell Closets", business: "custom closets", profile: null }).map((r) => r.key).join(",") === "name,business");
check("a preview waits two hours for its Apply", WEBSITE_PREVIEW_MS === 2 * 3_600_000);

// ── where it is wired ──
const src = (p: string) => readFileSync(join(__dirname, "../../../src", p), "utf8");
const a = src("actions/aiDesk.ts");
const previewFn = a.slice(a.indexOf("export async function previewDeskFromWebsite("), a.indexOf("export async function applyDeskWebsite("));
const applyFn = a.slice(a.indexOf("export async function applyDeskWebsite("), a.indexOf("export async function discardDeskWebsite("));
check("reading the website saves NOTHING on the desk: the draft waits beside the company", previewFn.length > 200 && !/saveDeskSettings\(/.test(previewFn) && /db\.syncState\.upsert\(\{ where: \{ key \}, create: \{ key, cursor: JSON\.stringify\(draft\) \}/.test(previewFn) && /websiteDraftKey\(organizationId\)/.test(previewFn));
check("the preview compares the desk as saved with what the site would make it", /websitePreviewRows\(\{ name: onFile\.name, business: read\.profile \? read\.business : "", profile: read\.profile \}, \{ name: facts\.name, business, profile \}\)/.test(previewFn) && /replaces: Boolean\(read\.profile\)/.test(previewFn) && /toCheck: review\.length/.test(previewFn));
check("Apply takes nothing from the browser: it saves the draft the owner was shown", /export async function applyDeskWebsite\(\): Promise/.test(a) && /const draft = await readWebsiteDraft\(organizationId\);/.test(applyFn) && /saveDeskSettings\(organizationId, \{ \.\.\.read, sayName, business, brief, profile, review, questions/.test(applyFn));
check("…onto the settings as they are at that moment, and the draft is dropped", /const read = await readDeskSettings\(organizationId\);/.test(applyFn) && /db\.syncState\.deleteMany\(\{ where: \{ key: websiteDraftKey\(organizationId\) \} \}\)/.test(applyFn));
check("a draft that is gone or too old is said plainly", /That preview is no longer here — read your website again\./.test(applyFn) && /now\.getTime\(\) - at > WEBSITE_PREVIEW_MS\) return null/.test(a));
check("Discard drops the draft", /export async function discardDeskWebsite\(\)/.test(a) && /deleteMany\(\{ where: \{ key: websiteDraftKey\(organizationId\) \} \}\)/.test(a.slice(a.indexOf("export async function discardDeskWebsite("))));
check("all three are a manager's", (a.slice(a.indexOf("export async function previewDeskFromWebsite(")).match(/requireManager\(\)/g) ?? []).length >= 3);
check("the two old paths are gone: no button saves a website unseen", !/export async function setupDeskFromWebsite\(/.test(a) && !/export async function readDeskWebsite\(/.test(a));
check("the hello stays ours — a site never dictates how the phone is answered", /profile = \{ \.\.\.profile, greeting: helloFor\(facts\) \}/.test(previewFn));
const ui = src("components/v3/ai-desk/desk-brief.tsx");
check("the screen has ONE button that reads a website", (ui.match(/previewDeskFromWebsite\(site\)/g) ?? []).length === 1 && (ui.match(/data-desk-site-read/g) ?? []).length === 1 && !/setupDeskFromWebsite|readDeskWebsite/.test(ui));
check("the preview says it is not on the calls yet, row by row what would change, and three ways on", /data-desk-web-preview/.test(ui) && /data-desk-web-stamp/.test(ui) && /C\.webNotLive/.test(ui) && /data-web-row=\{r\.key\}/.test(ui) && /data-desk-web-apply/.test(ui) && /data-desk-web-box/.test(ui) && /data-desk-web-discard/.test(ui));
check("'only the description' adds it under the owner's own words and changes nothing on the calls", /setBrief\(\(b\) => \(b\.trim\(\) \? `\$\{b\.trim\(\)\}\\n\\n\$\{text\}` : text\)\.slice\(0, 4000\)\)/.test(ui) && /C\.webInBox/.test(ui));
check("the row over the description box only points to Quick setup", /data-desk-site-go/.test(ui) && /getElementById\("desk-quick-site"\)/.test(ui));
check("the handbook tells support there is one website button with a preview", /Read my website/.test(src("lib/support/handbook.ts")) && /Apply to the desk/.test(src("lib/support/handbook.ts")));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
