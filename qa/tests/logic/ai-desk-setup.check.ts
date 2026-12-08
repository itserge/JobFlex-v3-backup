// The AI desk's setup, made to do what the screen shows (owner, 2026-11-22: "when i change in the AI desc different
// company set up and nature looks like its not getting and following new set up … when i name comany name should say
// hello smartspace closet not hello D … when applying link of the web side let option to read from web side and pre
// fill smart ai desk whats needed to unsfer call … more friendly and easy to set up"):
// the name callers hear, the hello that follows it, what a website read gives, a clean start for another kind of
// business, and the one-press setup from the website.
//   NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/ai-desk-setup.check.ts
import fs from "node:fs";
import path from "node:path";
import { defaultGreeting, deskInstructions, EMPTY_PROFILE, factsFor, renameGreeting, renameProfile, standardHello } from "../../../src/lib/aiDesk/profile";
import { cleanSayName, DEFAULT_DESK, nameLooksUnfinished, parseDeskSettings } from "../../../src/lib/aiDesk/shared";
import { cleanWebsiteRead, websitePrompt } from "../../../src/lib/aiDesk/website";

let fails = 0;
let n = 0;
function check(what: string, cond: unknown, extra: unknown = "") {
  n++;
  if (!cond) {
    fails++;
    console.error(`  ✗ ${what}${extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
  }
}
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── the name callers hear ────────────────────────────────────────────────────────────────────────────────────
{
  check("a desk has no name of its own until one is set", DEFAULT_DESK.sayName === "" && parseDeskSettings(null).sayName === "" && parseDeskSettings("{}").sayName === "");
  check("the name is kept as typed, one line, no markup, 60 characters", parseDeskSettings(JSON.stringify({ sayName: "  Smart   Space\nCloset " })).sayName === "Smart Space Closet" && cleanSayName('<b>"Acme"</b>') === "b Acme /b" && cleanSayName("x".repeat(90)).length === 60 && cleanSayName(7) === "");
  check("'d' is not a name to answer the phone with; a real name is", nameLooksUnfinished("d") && nameLooksUnfinished("D.") && nameLooksUnfinished("") && nameLooksUnfinished("x1") && !nameLooksUnfinished("ABC") && !nameLooksUnfinished("Smart Space Closet"));
  // The hello follows the name.
  const hello = (name: string, says = {}) => defaultGreeting(name, says);
  check("a hello that was ours for the old name is made again for the new one — the owner's case, 'd'", renameGreeting(hello("d"), "d", "Smart Space Closet") === "Hello, it's Smart Space Closet on a recorded line. How can I help you?", renameGreeting(hello("d"), "d", "Smart Space Closet"));
  check("…saying what it said: no recorded line, or an AI assistant", renameGreeting(hello("d", { recorded: false }), "d", "Smart Space Closet") === "Hello, it's Smart Space Closet. How can I help you?" && renameGreeting(hello("Old Co", { ai: true }), "Old Co", "New Co") === hello("New Co", { ai: true }));
  const own = "Thanks for calling Ridgeline Roofing — where every roof matters. How can I help?";
  check("a hello the owner wrote keeps their words, with the old name replaced where it stands", renameGreeting(own, "Ridgeline Roofing", "Summit Roofing") === "Thanks for calling Summit Roofing — where every roof matters. How can I help?");
  check("…a one-letter name is never hunted through their words", renameGreeting("Thanks for calling. Did you need a hand today?", "d", "Smart Space Closet") === "Thanks for calling. Did you need a hand today?");
  check("…the name inside another word is left alone", renameGreeting("Welcome to Acme and Acmeville's best. Hello!", "Acme", "Zenith") === "Welcome to Zenith and Acmeville's best. Hello!");
  check("no hello at all: the ready one for the new name", renameGreeting("", "d", "Smart Space Closet") === hello("Smart Space Closet"));
  const facts = read("src/lib/aiDesk/facts.ts");
  check("wherever the desk speaks or writes, the company's name is the name callers hear", /name: sayName \|\| org\.name/.test(facts) && /accountName: org\.name/.test(facts) && /parseDeskSettings\(desk\.cursor\)\.sayName/.test(facts));
}

// ── a hello that still carries a name the company dropped (owner, 2026-11-22: "It's still not saying hello, it's smart
//    space" — the name saved, the screen saying so, the hello still "Hello, it's d") ─────────────────────────────────
{
  const hello = (name: string, says = {}) => defaultGreeting(name, says);
  const stale = hello("d");
  check("the case: the account was renamed after the desk was set up, so the name of a minute ago is not the one in the hello", renameGreeting(stale, "SmartSpace Closets", "SmartSpace") === stale);
  check("Save the name: a ready hello follows whatever name it carries", renameGreeting(stale, "SmartSpace Closets", "SmartSpace", { anyName: true }) === "Hello, it's SmartSpace on a recorded line. How can I help you?", renameGreeting(stale, "SmartSpace Closets", "SmartSpace", { anyName: true }));
  check("…saying what it said: no recorded line, an AI assistant", renameGreeting(hello("d", { recorded: false }), "X Co", "SmartSpace", { anyName: true }) === hello("SmartSpace", { recorded: false }) && renameGreeting(hello("Old Name", { ai: true }), "X Co", "SmartSpace", { anyName: true }) === hello("SmartSpace", { ai: true }) && renameGreeting(hello("Old Name", { ai: true, recorded: false }), "X Co", "SmartSpace", { anyName: true }) === hello("SmartSpace", { ai: true, recorded: false }));
  const ours = standardHello(stale);
  check("a ready hello is known by its shape: the name in it, what it says", ours?.name === "d" && ours.says.recorded && !ours.says.ai && standardHello(hello("J. R. Roofing Co."))?.name === "J. R. Roofing Co." && standardHello(hello("Smith & Sons", { ai: true }))?.says.ai === true && standardHello(hello("Acme", { recorded: false }))?.name === "Acme");
  const own = ["Thanks for calling Ridgeline Roofing — where every roof matters. How can I help?", "Hello, it's Bob. We fix roofs all over town. How can I help you?", "Hello, it's Acme, and this call is recorded. How can I help you?", "Hello, it's Acme on a recorded line. What do you need?", ""];
  check("the owner's own words are never taken for ours", own.every((g) => standardHello(g) === null), own.map((g) => standardHello(g)));
  check("…and stay theirs when the name is saved", renameGreeting(own[1], "X Co", "SmartSpace", { anyName: true }) === own[1] && renameGreeting(own[0], "X Co", "SmartSpace", { anyName: true }) === own[0]);
  // The line about the company.
  const p = { greeting: stale, about: "d is a custom closets company serving Snohomish and the area around it." };
  const r = renameProfile(p, "SmartSpace Closets", "SmartSpace", { anyName: true });
  check("the line about the company follows too, where it opens with the name the hello carried", r.greeting === hello("SmartSpace") && r.about === "SmartSpace is a custom closets company serving Snohomish and the area around it.", r);
  const r2 = renameProfile({ greeting: hello("Old Co"), about: "Old Co is a roofing company." }, "Old Co", "New Co");
  check("an account renamed: ours for the old name follows, hello and line", r2.greeting === hello("New Co") && r2.about === "New Co is a roofing company.", r2);
  const short = { greeting: hello("Dion"), about: "Dion Builders is a deck company." };
  const r3 = renameProfile(short, "Dion Builders LLC", "Dion Builders Inc");
  check("…but a hello the owner shortened by hand is not overwritten by an account rename", r3.greeting === short.greeting, r3);
  check("the same name saved again changes nothing", JSON.stringify(renameProfile({ greeting: hello("Acme"), about: "Acme is a deck company." }, "Acme", "Acme", { anyName: true })) === JSON.stringify({ greeting: hello("Acme"), about: "Acme is a deck company." }));
  // On a call, whatever the write-up still shows.
  const facts = factsFor({ name: "SmartSpace", phone: null, address: null, website: null, trades: [], hours: [], services: [], bookingUrl: null, timezone: "America/Los_Angeles" });
  const said = deskInstructions({ ...EMPTY_PROFILE, greeting: hello("SmartSpace"), knowledge: "d offers free in-home design consultations." }, facts, "ANSWER");
  check("a call is told the one name to say, also where the write-up shows an older one", /On the phone the company is called SmartSpace: say that name, also where a line below still shows an older one\./.test(said));
  const n = read("src/lib/aiDesk/numbers.ts");
  check("the account's business name changed in Settings: a desk with no name of its own follows, hello and line", /export async function deskFollowsAccountName\(/.test(n) && /if \(settings\.sayName \|\| !settings\.profile\) return;/.test(n) && /renameProfile\(settings\.profile, org\.name, newName\.trim\(\)\)/.test(n));
  const before = (rel: string, call: RegExp) => {
    const src = read(rel);
    const at = src.search(call);
    return at >= 0 && src.indexOf("organization.update", at) > at;
  };
  check("…from each screen that renames the account, before the account is updated", before("src/actions/accountSettings.ts", /if \(patch\.name !== undefined\) await deskFollowsAccountName\(organizationId, patch\.name\)/) && before("src/actions/companyName.ts", /await deskFollowsAccountName\(organizationId, parsed\.data\)/) && before("src/actions/company.ts", /if \(data\.name !== undefined\) await deskFollowsAccountName\(organizationId, data\.name\)/));
  const ui = read("src/components/v3/ai-desk/desk-brief.tsx");
  check("Use the standard hello also corrects the line about the company, and a name saved without the hello following is not shown as done", /renameProfile\(profile, savedName, savedName, \{ anyName: true \}\), greeting: text/.test(ui) && /setQuickNote\(\{ ok: r\.helloFollows/.test(ui));
}

// ── what a website read gives ────────────────────────────────────────────────────────────────────────────────
{
  const long = "We design and install custom closets, pantries and garage storage across the Seattle area. Free in-home design consultations.";
  const got = cleanWebsiteRead({ description: long, name: " Smart Space  Closet ", kind: "custom closets." });
  check("the description, the business's name and its kind", got.text === long && got.name === "Smart Space Closet" && got.kind === "custom closets", got);
  check("a web address or a sentence is not a name", cleanWebsiteRead({ description: long, name: "www.smartspacecloset.com", kind: "" }).name === "" && cleanWebsiteRead({ description: long, name: "The best custom closet company in all of the Seattle metro area", kind: "" }).name === "");
  check("junk is nothing", JSON.stringify(cleanWebsiteRead(null)) === '{"text":"","name":"","kind":""}' && cleanWebsiteRead({ description: "short", name: 5, kind: ["x"] }).text === "");
  const prompt = websitePrompt("d", [{ url: "https://x.test/", text: "We build closets." }]);
  check("the model is asked for the name as a person says it and the kind in a customer's words, only from the pages", /"name": ""/.test(prompt) && /"kind": ""/.test(prompt) && /Empty if the pages never name it/.test(prompt) && /two to five plain words/.test(prompt));
}

// ── the setup does what the screen shows ────────────────────────────────────────────────────────────────────
{
  const a = read("src/actions/aiDesk.ts");
  check("a preset for another kind of business starts clean — the old write-up is not carried over", /knowledge: sameBusiness \? \(current\.profile\?\.knowledge \?\? ""\) : ""/.test(a) && /Started fresh: what the desk knew about/.test(a) && /function sameKind\(/.test(a));
  check("Write it professionally takes the kind of business on the screen, and starts over from it when it changed", /composeDeskProfile\(briefRaw: string, businessRaw\?: string\)/.test(a) && /!sameKind\(business, read\.business\) \? await buildPreset/.test(a));
  check("the name callers hear is saved with the desk, and the hello and the line about the company follow it — whatever name a ready hello still carried", /export async function setDeskName\(/.test(a) && /renameProfile\(current\.profile, facts\.name, name, \{ anyName: true \}\)/.test(a) && /nameLooksUnfinished\(name\)/.test(a));
  check("…and \"Callers now hear\" is said only when the hello says the name — else the card's button is pointed to", /helloFollows: follows/.test(a) && /follows \? `Callers now hear/.test(a) && /Press "Use the standard hello"/.test(a));
  // One website path with a preview since 2026-11-26 (qa/tests/logic/desk-website-preview.check.ts has the rest).
  check("the website is read, named, preset for its kind and written up — and shown, not saved; Apply saves that draft", /export async function previewDeskFromWebsite\(/.test(a) && !/export async function setupDeskFromWebsite\(/.test(a) && /readSite\(organizationId, user\.id, onFile, websiteRaw\)/.test(a) && /buildPreset\(organizationId, business, facts\)/.test(a) && /composePrompt\(brief, facts, preset\.profile\)/.test(a) && /export async function applyDeskWebsite\(/.test(a) && /saveDeskSettings\(organizationId, \{ \.\.\.read, sayName, business, brief, profile, review, questions/.test(a));
  check("…the hello stays ours — a site never dictates how the phone is answered", /profile = \{ \.\.\.profile, greeting: helloFor\(facts\) \}/.test(a));
  check("…and the site's name is used only when the desk has none and the account's is another or no name", /read\.sayName \|\| \(site\.name && !nameLooksUnfinished\(site\.name\) && !same\(site\.name, onFile\.accountName\) \? site\.name : ""\)/.test(a));
  const ui = read("src/components/v3/ai-desk/desk-brief.tsx");
  check("the screen opens with the quick setup: the name callers hear, the website, and what is on the calls now", /data-desk-quick/.test(ui) && /data-desk-name-save/.test(ui) && /data-desk-site-read/.test(ui) && /data-desk-on-calls/.test(ui));
  check("…says when what is typed is not on the calls yet", /data-desk-not-live="kind"/.test(ui) && /data-desk-not-live="brief"/.test(ui));
  check("…shows a preview before a website changes anything, and says when applying replaces a desk already set up", /data-desk-web-preview/.test(ui) && /webPreview\.preview\.replaces \? `\$\{C\.webReplaces\} ` : ""/.test(ui) && /data-desk-web-apply/.test(ui));
  check("…and sends the kind of business with the description", /composeDeskProfile\(brief, business\)/.test(ui));
  check("…and offers the standard hello in one press when the saved one does not say the name callers hear", /data-desk-hello-off/.test(ui) && /data-desk-hello-fix/.test(ui) && /saveStandardHello\(hellos\[0\]\.text\)/.test(ui));
}

console.log(fails ? `ai-desk-setup: ${fails} of ${n} FAILED` : `ai-desk-setup: ${n} checks ok`);
process.exit(fails ? 1 : 0);
