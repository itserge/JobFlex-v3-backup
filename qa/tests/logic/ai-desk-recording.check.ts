// A CALL'S RECORDING, PLAYED FROM JOBFLEX (owner, 2026-11-22: opening a call on the Calls page put up Twilio's own
// "Sign in" box — the page played the recording straight from Twilio's address, and Twilio asks for the account's
// sign-in). Pure: lib/aiDesk/recording — the page's own address, which stored addresses JobFlex will send its Twilio
// access to, and the byte ranges a player asks for.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/ai-desk-recording.check.ts
import { byteRange, recordingPath, twilioRecording } from "../../../src/lib/aiDesk/recording";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra === "" ? "" : " — " + (typeof extra === "string" ? extra : JSON.stringify(extra))}`);
};

const AC = `AC${"0123456789abcdef".repeat(2)}`;
const OTHER = `AC${"f".repeat(32)}`;
const RE = `RE${"a1b2c3d4".repeat(4)}`;
const good = `https://api.twilio.com/2010-04-01/Accounts/${AC}/Recordings/${RE}.mp3`;

/* ── the page's own address ── */
check("the page plays its own address for a call, never Twilio's", recordingPath("cmabc123") === "/api/phone/recording/cmabc123" && !/twilio/.test(recordingPath("cmabc123")));
check("…an id is never able to leave that folder", recordingPath("../../x?y") === "/api/phone/recording/..%2F..%2Fx%3Fy");

/* ── which stored addresses get the account's access ── */
const r = twilioRecording(good, AC);
check("a recording of this account on Twilio's API host is fetched", !!r && r.origin === "https://api.twilio.com" && r.path === `/2010-04-01/Accounts/${AC}/Recordings/${RE}.mp3` && r.sid === RE, r);
const regional = twilioRecording(good.replace("api.twilio.com", "api.dublin.ie1.twilio.com"), AC);
check("…Twilio's regional API hosts too", regional?.origin === "https://api.dublin.ie1.twilio.com");
check("nothing stored: nothing fetched", twilioRecording(null, AC) === null && twilioRecording("", AC) === null && twilioRecording("not an address", AC) === null);
check("another account's recording is not ours to fetch", twilioRecording(good.replace(AC, OTHER), AC) === null && twilioRecording(good, OTHER) === null);
check("no account on file: nothing fetched", twilioRecording(good, "") === null && twilioRecording(good, "AC123") === null);
const refused: Record<string, string> = {
  "plain http": good.replace("https://", "http://"),
  "another site": good.replace("api.twilio.com", "evil.example.com"),
  "a look-alike host": good.replace("api.twilio.com", "api.twilio.com.evil.example.com"),
  "a host that only ends like Twilio's": good.replace("api.twilio.com", "evilapi.twilio.com"),
  "not the API host": good.replace("api.twilio.com", "www.twilio.com"),
  "a sign-in inside the address": good.replace("https://", "https://user:pass@"),
  "a port": good.replace("api.twilio.com", "api.twilio.com:8443"),
  "a query": `${good}?x=1`,
  "a fragment": `${good}#x`,
  "another part of the account": good.replace("/Recordings/", "/Messages/"),
  "a path that climbs out": good.replace(`/Recordings/${RE}.mp3`, `/Recordings/../IncomingPhoneNumbers.json`),
  "the recording's record, not its sound": good.replace(".mp3", ".json"),
  "no file type": good.replace(".mp3", ""),
  "a recording id that is not one": good.replace(RE, "RE123"),
};
for (const [what, url] of Object.entries(refused)) check(`the account's access is never sent to ${what}`, twilioRecording(url, AC) === null, url.slice(0, 90));

/* ── the bytes a player asks for ── */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
check("no Range: the whole file", byteRange(null, 5000) === null && byteRange("", 5000) === null);
check("bytes=0- (how a player starts): the whole file as a range", same(byteRange("bytes=0-", 5000), { start: 0, end: 4999 }));
check("bytes=100-199", same(byteRange("bytes=100-199", 5000), { start: 100, end: 199 }));
check("bytes=4000- runs to the end", same(byteRange("bytes=4000-", 5000), { start: 4000, end: 4999 }));
check("an end past the file is cut at the file's end", same(byteRange("bytes=4000-99999", 5000), { start: 4000, end: 4999 }));
check("bytes=-500: the last 500", same(byteRange("bytes=-500", 5000), { start: 4500, end: 4999 }) && same(byteRange("bytes=-99999", 5000), { start: 0, end: 4999 }));
check("one byte", same(byteRange("bytes=0-0", 5000), { start: 0, end: 0 }) && same(byteRange("bytes=4999-4999", 5000), { start: 4999, end: 4999 }));
check("a start past the end can't be met", byteRange("bytes=5000-", 5000) === "unsatisfiable" && byteRange("bytes=9000-9100", 5000) === "unsatisfiable");
check("an end before its start can't be met; nor the last 0 bytes; nor any range of an empty file", byteRange("bytes=200-100", 5000) === "unsatisfiable" && byteRange("bytes=-0", 5000) === "unsatisfiable" && byteRange("bytes=0-", 0) === "unsatisfiable");
check("a Range in some other form is ignored — the whole file is sent", byteRange("items=0-5", 5000) === null && byteRange("bytes=0-5,10-15", 5000) === null && byteRange("bytes=-", 5000) === null && byteRange("bytes=a-b", 5000) === null);

if (bad) {
  console.log(`\n${bad} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
