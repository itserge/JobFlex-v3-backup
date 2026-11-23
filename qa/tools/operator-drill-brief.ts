// Writes what the Operator's practice conversation runs on (voice/test/operator-drill.mjs): the live voice's real
// instructions and session (lib/assistant/liveCall), for a made-up person at a made-up company.
//   npx tsx --tsconfig tsconfig.json qa/tools/operator-drill-brief.ts
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_LIVE_MODEL, liveGreet, liveHello, liveInstructions, liveListen, liveNews, liveSession } from "../../src/lib/assistant/liveCall";

const out = path.resolve(__dirname, "../../voice/test/out");
fs.mkdirSync(out, { recursive: true });
const person = { userName: "Alex Morgan", orgName: "Cedar Ridge Builders" };
const instructions = liveInstructions({
  ...person,
  lang: "en-US",
  now: new Date("2026-11-23T10:15:00-08:00"),
  timezone: "America/Los_Angeles",
  words: ["Sarah Lee", "Mike Johnson", "Ana", "Kent", "302nd St SE", "Trex", "TimberTech", "EagleView"],
});
const session = liveSession({ instructions, voice: "marin", model: process.env.VOICE_MODEL || DEFAULT_LIVE_MODEL, api: "ga", lang: "en-US" });
const brief = { session, listen: liveListen(session, "ga"), greet: liveGreet(liveHello(person.userName)), news: liveNews("The roof estimate for 14103 302nd St SE in Kent landed: 28 squares, $18,450. The proposal is on your screen.") };
fs.writeFileSync(path.join(out, "operator-drill.json"), JSON.stringify(brief, null, 1));
console.log(`written: ${path.join(out, "operator-drill.json")} · instructions ${instructions.length} characters`);
