// The AI desk's setup, made to do what the screen shows (owner, 2026-11-22: "when i change in the AI desc different
// company set up and nature looks like its not getting and following new set up … when i name comany name should say
// hello smartspace closet not hello D … when applying link of the web side let option to read from web side and pre
// fill smart ai desk whats needed to unsfer call … more friendly and easy to set up"):
// the name callers hear, the hello that follows it, what a website read gives, a clean start for another kind of
// business, and the one-press setup from the website.
//   NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/ai-desk-setup.check.ts
import fs from "node:fs";
import path from "node:path";
import { defaultGreeting, renameGreeting } from "../../../src/lib/aiDesk/profile";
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
  check("the name callers hear is saved with the desk, and the hello and the line about the company follow it", /export async function setDeskName\(/.test(a) && /renameGreeting\(p\.greeting, oldName, newName\)/.test(a) && /nameLooksUnfinished\(name\)/.test(a));
  check("one press sets the desk up from the website: read, named, preset for its kind, written up, saved", /export async function setupDeskFromWebsite\(/.test(a) && /readSite\(organizationId, user\.id, onFile, websiteRaw\)/.test(a) && /buildPreset\(organizationId, business, facts\)/.test(a) && /composePrompt\(brief, facts, preset\.profile\)/.test(a) && /saveDeskSettings\(organizationId, \{ \.\.\.read, sayName, business, brief, profile, review, questions/.test(a));
  check("…the hello stays ours — a site never dictates how the phone is answered", /profile = \{ \.\.\.profile, greeting: helloFor\(facts\) \}/.test(a));
  check("…and the site's name is used only when the desk has none and the account's is another or no name", /read\.sayName \|\| \(site\.name && !nameLooksUnfinished\(site\.name\) && !same\(site\.name, onFile\.accountName\) \? site\.name : ""\)/.test(a));
  const ui = read("src/components/v3/ai-desk/desk-brief.tsx");
  check("the screen opens with the quick setup: the name callers hear, the website, and what is on the calls now", /data-desk-quick/.test(ui) && /data-desk-name-save/.test(ui) && /data-desk-setup-site/.test(ui) && /data-desk-on-calls/.test(ui));
  check("…says when what is typed is not on the calls yet", /data-desk-not-live="kind"/.test(ui) && /data-desk-not-live="brief"/.test(ui));
  check("…asks before a website replaces a desk that is already set up", /data-desk-setup-ask/.test(ui) && /written && !setupAsk/.test(ui));
  check("…and sends the kind of business with the description", /composeDeskProfile\(brief, business\)/.test(ui));
  check("…and offers the standard hello in one press when the saved one does not say the name callers hear", /data-desk-hello-off/.test(ui) && /data-desk-hello-fix/.test(ui) && /saveStandardHello\(hellos\[0\]\.text\)/.test(ui));
}

console.log(fails ? `ai-desk-setup: ${fails} of ${n} FAILED` : `ai-desk-setup: ${n} checks ok`);
process.exit(fails ? 1 : 0);
