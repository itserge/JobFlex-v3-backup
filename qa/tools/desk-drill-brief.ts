// THE DESK'S REAL INSTRUCTIONS, FOR THE DRILL (voice/test/drill.mjs) — what a live call's brief carries for a sample
// flooring company: the preset profile, the manner (lib/aiDesk/profile deskManner) and the lines a call adds.
//   npx tsx --tsconfig tsconfig.json qa/tools/desk-drill-brief.ts [folder]      (default: voice/test/out)
// Run it again after the manner changes, so the rehearsal says what callers will hear.
import fs from "node:fs";
import path from "node:path";
import { deskInstructions, factsFor } from "../../src/lib/aiDesk/profile";
import { matchBusiness, presetProfile } from "../../src/lib/aiDesk/tradePresets";
import { NO_WRITTEN_CONFIRMATION } from "../../src/lib/aiDesk/confirm";
import { CALL_BACK_TOOL, CAN_CALL_BACK } from "../../src/lib/aiDesk/callBackShared";
import { DESK_TOOLS } from "../../src/lib/aiDesk/testCall";

const day = { open: "08:00", close: "17:00" };
const f = factsFor({ name: "Cedar Ridge Flooring", phone: "(425) 555-0100", address: "400 Main St, Kent, WA 98032", website: null, trades: ["Flooring"], hours: [null, day, day, day, day, day, null], services: [], bookingUrl: null, timezone: "America/Los_Angeles" });
const { packs } = matchBusiness("flooring");
const { profile } = presetProfile(packs, f);
const now = "Monday, November 23, 2026 at 10:05 AM";
const extras = [
  `THIS CALL: it is ${now} (${f.timezone}). The caller's number is +14255550142 — not a client the company knows yet.`,
  "Offer only times that open_times or check_time returns, and book only with book_visit. When the caller gives no other number, their phone is the number they are calling from.",
  NO_WRITTEN_CONFIRMATION,
].join("\n");
const out = path.resolve(process.argv[2] || path.join(__dirname, "../../voice/test/out"));
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "drill-instructions.txt"), `${deskInstructions(profile, f, "ANSWER", "none")}\n\n${extras}`);
fs.writeFileSync(path.join(out, "drill-greeting.txt"), profile.greeting);
// The call back scene (DRILL_SCENE=callback, 2026-11-23): the same desk on a call where it can call back itself —
// what lib/aiDesk/liveCall callBrief adds, and the tools that call's brief brings.
fs.writeFileSync(path.join(out, "drill-callback-instructions.txt"), `${deskInstructions(profile, f, "ANSWER", "none")}\n\n${extras}\n${CAN_CALL_BACK}`);
fs.writeFileSync(path.join(out, "drill-callback-tools.json"), JSON.stringify([...DESK_TOOLS, CALL_BACK_TOOL]));
console.log(`${out}: drill-instructions.txt (${fs.statSync(path.join(out, "drill-instructions.txt")).size} characters), drill-greeting.txt — "${profile.greeting}"`);
