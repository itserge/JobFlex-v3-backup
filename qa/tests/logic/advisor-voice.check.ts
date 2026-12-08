// The Business Advisor, stage 6 (owner's prompt, 2026-11-23: "voice as a capability, not a blocker", section 69.2
// audio states, 69.6 voice error handling, VOICE-03, FLOAT-04 "do not compete for the microphone";
// lib/advisor/voice, hearServer, lib/micOwner, api/advisor/transcribe, components/v3/advisor/use-advisor-mic):
// a recording says it is recording, ends by itself, is never kept, and its words wait in the box for Send; typing
// always works; one JobFlex voice tool listens at a time.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-voice.check.ts
import fs from "node:fs";
import path from "node:path";
import { TEXT_MAX } from "../../../src/lib/advisor/understand";
import { MIC_WORDS, MIME_ORDER, OTHER_SCRIPT, TAKE_BITS_PER_SECOND, TAKE_MAX_BYTES, TAKE_MAX_SECONDS, TAKE_MIN_MS, billedSeconds, cleanHeard, clock, joinWords, micRefusal, micTaken } from "../../../src/lib/advisor/voice";
import { LIMIT_REACHED_VOICE } from "../../../src/lib/advisor/meter";
import { ADVISOR_NOT_YET, ADVISOR_STAGE, ADVISOR_TODAY } from "../../../src/lib/advisor/gate";
import { MIC_EVENT, holdMic, micHeldBy, noteMic } from "../../../src/lib/micOwner";

let fails = 0;
let n = 0;
function ok(cond: unknown, what: string) {
  n++;
  if (!cond) { fails++; console.error(`  ✗ ${what}`); }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function main() {
  // ── the limits of one recording ──────────────────────────────────────────────
  {
    eq(TAKE_MAX_SECONDS, 120, "one recording runs two minutes at most");
    ok(TAKE_MAX_BYTES <= 4.4 * 1024 * 1024, "the largest upload stays under what the host accepts in one request");
    ok((TAKE_BITS_PER_SECOND * TAKE_MAX_SECONDS) / 8 < TAKE_MAX_BYTES / 2, "two minutes at the asked quality is well under the size limit");
    ok(TAKE_MIN_MS >= 500 && TAKE_MIN_MS <= 1500, "a slip of the thumb is not sent");
    ok(MIME_ORDER.includes("audio/mp4") && MIME_ORDER[0].startsWith("audio/webm"), "the formats cover Chrome and Safari");
    eq([clock(0), clock(7), clock(59.9), clock(60), clock(119.9), clock(120), clock(-3), clock(Number.NaN)], ["0:00", "0:07", "0:59", "1:00", "1:59", "2:00", "0:00", "0:00"], "the clock reads like a clock");
  }

  // ── what was heard, as it goes into the box ──────────────────────────────────
  {
    eq(cleanHeard("  We do   roofing\nand gutters.  "), "We do roofing and gutters.", "one line of single spaces");
    for (const quiet of ["Thank you.", "Thanks for watching!", "thank you so much", "you", "Hmm", "...", "♪♪", "Please subscribe.", "Subtitles by the community", "Okay.", "Bye!"]) eq(cleanHeard(quiet), "", `what a quiet room produces is not the owner's words: ${JSON.stringify(quiet)}`);
    eq(cleanHeard("Thank you for asking, we do roofing."), "Thank you for asking, we do roofing.", "a sentence that only starts that way is kept");
    eq([cleanHeard(null), cleanHeard(42), cleanHeard({ text: "x" }), cleanHeard("   ")], ["", "", "", ""], "anything that is not words is nothing");
    eq(cleanHeard("a".repeat(TEXT_MAX + 500)).length, TEXT_MAX, "never longer than one message");
    eq(joinWords("", "We do roofing."), "We do roofing.", "an empty box takes what was heard");
    eq(joinWords("We do roofing. ", " Two crews."), "We do roofing. Two crews.", "what was typed stays, and what was heard follows it");
    eq(joinWords("Typed only", ""), "Typed only", "hearing nothing changes nothing");
    eq(joinWords("a".repeat(TEXT_MAX - 2), "bcdef").length, TEXT_MAX, "together they still fit one message");
    ok(OTHER_SCRIPT.test("Президеншиал руф") && !OTHER_SCRIPT.test("Presidential roof, two crews — $80K"), "English written in another alphabet is noticed");
  }

  // ── what a recording is priced at ────────────────────────────────────────────
  {
    eq(billedSeconds(64_000, 30), 30, "the length the page reports, when the file agrees");
    eq(billedSeconds(64_000, "30"), 30, "…also when it arrives as text, as a form sends it");
    eq(billedSeconds(1_600_000, 5), 100, "a file too large for the length it claims is priced by its size");
    eq(billedSeconds(200_000, 999), TAKE_MAX_SECONDS, "never more than the limit");
    eq([billedSeconds(200_000, undefined), billedSeconds(200_000, "soon"), billedSeconds(200_000, -4), billedSeconds(200_000, 0)], [120, 120, 120, 120], "with no usable length it is priced as a full recording, never as free");
    eq(billedSeconds(900, 0.4), 1, "at least one second");
  }

  // ── what goes wrong, in words ────────────────────────────────────────────────
  {
    eq([micRefusal("NotAllowedError"), micRefusal("SecurityError"), micRefusal("NotFoundError"), micRefusal("OverconstrainedError"), micRefusal("AbortError"), micRefusal(undefined)], ["blocked", "blocked", "noMic", "noMic", "failed", "failed"], "a browser's refusal, read");
    ok(/type it below/i.test(MIC_WORDS.blocked) && /set Microphone to Allow/.test(MIC_WORDS.blocked), "VOICE-03: a blocked microphone points at typing first, then says how to allow it");
    ok(/type it below/i.test(MIC_WORDS.noMic) && /type it below/i.test(MIC_WORDS.unsupported) && /type it below/i.test(MIC_WORDS.nothing), "no microphone, no recorder, nothing heard: each points at typing");
    ok(/still here/.test(MIC_WORDS.failed) && /try again/.test(MIC_WORDS.failed) && /discard/.test(MIC_WORDS.failed), "VOICE-03: a failed transcription keeps the recording and offers both ways on");
    ok(/could not be started/.test(MIC_WORDS.startFailed) && /type it below/i.test(MIC_WORDS.startFailed) && !/still here/.test(MIC_WORDS.startFailed), "a microphone that will not start says that — and never that a recording is being held, when there is none");
    ok(/Fix anything/.test(MIC_WORDS.heard) && /press Send/.test(MIC_WORDS.heard), "what was heard is to be read and fixed before Send");
    ok(/2 minutes/.test(MIC_WORDS.heardAtLimit) && /tell me the rest/.test(MIC_WORDS.heardAtLimit), "at the limit it says so and asks for the rest in another part");
    ok(/background/.test(MIC_WORDS.heardHidden) && /another JobFlex voice tool/.test(MIC_WORDS.heardTaken), "it says why it stopped by itself");
    ok(/thrown away/.test(MIC_WORDS.kept) && /never kept/.test(MIC_WORDS.kept), "it says the recording is not kept");
    eq(micTaken("The AI Operator's live call"), "The AI Operator's live call is using the microphone. Stop it there, then tap the microphone here again.", "a microphone in use names who has it");
    ok(/cannot turn a recording into text until tomorrow/.test(LIMIT_REACHED_VOICE) && /Nothing was sent/.test(LIMIT_REACHED_VOICE), "at the day's limit a recording is refused in words");
  }

  // ── one microphone at a time ─────────────────────────────────────────────────
  {
    eq(micHeldBy(), null, "on a server there is no microphone to hold");
    noteMic("x", {} as MediaStream);
    holdMic("y")();
    eq(micHeldBy(), null, "…and announcing there does nothing");
    const heard: string[] = [];
    const listeners: ((e: Event) => void)[] = [];
    (globalThis as unknown as { window: unknown }).window = { dispatchEvent: (e: Event) => (listeners.forEach((l) => l(e)), true), addEventListener: (_: string, l: (e: Event) => void) => listeners.push(l) };
    listeners.push((e) => heard.push(`${e.type}:${(e as CustomEvent<{ who: string }>).detail.who}`));
    const track = { readyState: "live" };
    const stream = { getTracks: () => [track] } as unknown as MediaStream;
    eq(micHeldBy(), null, "nothing is listening: the microphone is free");
    noteMic("The AI desk practice call", stream);
    eq(micHeldBy(), "The AI desk practice call", "a tool with a live stream holds it");
    eq(micHeldBy("The AI desk practice call"), null, "…but never against itself");
    eq(heard, [`${MIC_EVENT}:The AI desk practice call`], "taking it is announced, with the name");
    track.readyState = "ended";
    eq(micHeldBy(), null, "the stream ended: the microphone is free, with no release call to forget");
    const letGo = holdMic("JobFlex voice (the AI Operator or Deck Studio)");
    eq(micHeldBy("The Business Advisor"), "JobFlex voice (the AI Operator or Deck Studio)", "a tool listening without a stream holds it while it says so");
    letGo();
    eq(micHeldBy("The Business Advisor"), null, "…and not a moment after it lets go");
    letGo();
    eq(micHeldBy(), null, "letting go twice is harmless");
    noteMic("broken", { getTracks: () => { throw new Error("gone"); } } as unknown as MediaStream);
    eq(micHeldBy(), null, "a stream that cannot be asked is not held");
    delete (globalThis as unknown as { window?: unknown }).window;
  }

  // ── the server side ──────────────────────────────────────────────────────────
  {
    const route = code("src/app/api/advisor/transcribe/route.ts");
    const at = (needle: string) => { const i = route.indexOf(needle); ok(i >= 0, `the route has ${needle}`); return i; };
    const order = [at("await requireOrg()"), at("canUseAdvisor(ctx.user, ctx.organizationId)"), at("isLimitedRole(ctx.role)"), at("readPilot(ctx.organizationId, ctx.user.id)"), at("await readMeter(new Date(), org)"), at("req.formData()"), at("audio.size > TAKE_MAX_BYTES"), at("await hearOwner("), at("addSpend(heard.cents, new Date(), org)")];
    ok(order.every((v, i) => i === 0 || v > order[i - 1]), "the route: sign-in, the lock, the role, the day's limit, the upload, its size, the model, the price added — in that order");
    ok(/if \(!\(await canUseAdvisor\(ctx\.user, ctx\.organizationId\)\)\) return no\("Not found\.", 404\);/.test(route) && /\} catch \{\s*return no\("Not found\.", 404\);/.test(route), "anyone the lock refuses, signed in or not, gets the same 'Not found'");
    ok(/if \(!meter\.open\) return no\(LIMIT_REACHED_VOICE, 429\);/.test(route), "at the day's limit no recording is read");
    ok(!/actorForSession|refusal\(|assistantOpenFor|@\/lib\/assistant\//.test(route), "the AI Operator's own gate and switch open nothing here");
    ok(!/from "@\/lib\/db"|\bdb\.|@vercel\/blob|node:fs|writeFile|addMessage|advisorMessage|advisorFact/.test(route), "the route writes nothing: not the sound, not the words");
    ok(/return NextResponse\.json\(\{ text: heard\.text \}\);/.test(route), "what goes back is the words, and only the words");
    ok(!/console\.\w+\([^)]*heard\.text(?!\.length| \?)/.test(route), "the words are not written to the server's log");
    const hear = code("src/lib/advisor/hearServer.ts");
    ok(!/from "@\/lib\/db"|\bdb\.|@vercel\/blob|node:fs|writeFile/.test(hear), "the file that asks the speech model reads and writes no database and no file");
    ok(/toFile\(Buffer\.from\(await audio\.arrayBuffer\(\)\)/.test(hear), "the sound is held in memory for the call, nowhere else");
    ok(/audio\.transcriptions\.create\(\{ file, model, \.\.\.\(language \? \{ language \} : \{\}\) \}\)/.test(hear), "the speech model gets the sound — and, only on the retry, the language — no record, no name, no text");
    ok(/text = await ask\(model\);/.test(hear) && /if \(OTHER_SCRIPT\.test\(text\)\) \{\s*const again = await ask\(FALLBACK_MODEL, "en"\)/.test(hear), "stage 21: the first try keeps the language spoken (Spanish or English); only a reply in another alphabet is tried again, told English");
    ok(/cents \+= hearCents\(seconds\);/.test(hear) && hear.indexOf("cents += hearCents(seconds);") > hear.indexOf("audio.transcriptions.create("), "each transcription that answered is priced; one that failed is not");
    ok(/return \{ ok: true, text: cleanHeard\(text\), model, cents \};/.test(hear), "what comes back passes the quiet-room filter");
    const action = code("src/actions/advisor.ts");
    ok(/const kind = how === "voice" \? "voice" : "text";/.test(action), "'spoken' is one of two values; anything else a page sends is 'typed'");
    ok(/readOwnerWords\(said, thread\.draft, kind === "voice" \? "owner_voice" : "owner_text"\)/.test(action), "a fact read from spoken words says so");
  }

  // ── the page side ────────────────────────────────────────────────────────────
  {
    const hook = code("src/components/v3/advisor/use-advisor-mic.ts");
    ok(/const URL_HEAR = "\/api\/advisor\/transcribe";/.test(hook) && (hook.match(/fetch\(/g) ?? []).length === 1 && /fetch\(URL_HEAR,/.test(hook), "a recording goes to the Advisor's own route and nowhere else");
    ok(!/use-deck-speech|\/api\/assistant\/|\/api\/deck\//.test(hook), "it is not the AI Operator's listener, and does not use its routes");
    ok(!/localStorage|sessionStorage|indexedDB|createObjectURL|download/.test(hook), "the recording is never stored or offered as a file");
    ok(hook.indexOf("micHeldBy(me.current)") > 0 && hook.indexOf("micHeldBy(me.current)") < hook.indexOf("getUserMedia({"), "it asks whether another tool is listening before it opens the microphone");
    ok(/noteMic\(me\.current, got\);/.test(hook), "and announces itself when it has it");
    ok(/export function useAdvisorMic\(onHeard: \(text: string\) => void, who: string = ME\)/.test(hook) && /who !== me\.current && stateNow\.current === "recording"\) finish\("taken"\)/.test(hook), "each of the Advisor's microphones has its own name, so two on one page take turns like any two voice tools");
    ok(/go\("idle", kind === "noMic" \? MIC_WORDS\.noMic : MIC_WORDS\.startFailed, true\)/.test(hook), "a microphone that will not start is said in its own words");
    ok(/if \(mine !== run\.current \|\| !alive\.current\) \{\s*for \(const t of got\.getTracks\(\)\) t\.stop\(\);/.test(hook), "a microphone that arrives after Cancel, or after the page was left, is closed again at once");
    ok(/document\.addEventListener\("visibilitychange", hidden\)/.test(hook) && /finish\("hidden"\)/.test(hook), "it never records in the background: a hidden page ends the recording");
    ok(/window\.addEventListener\(MIC_EVENT, taken\)/.test(hook) && /finish\("taken"\)/.test(hook), "FLOAT-04: another tool taking the microphone ends the recording");
    ok(/if \(s >= TAKE_MAX_SECONDS\) finish\("limit"\);/.test(hook), "it ends by itself at the limit");
    const cleanup = hook.slice(hook.lastIndexOf("return () => {"));
    ok(/sending\.current\?\.abort\(\)/.test(cleanup) && /kept\.current = null/.test(cleanup) && /recorder\.current\.stop\(\)/.test(cleanup) && /release\(\)/.test(cleanup), "leaving the page stops the recording, drops it, and releases the microphone");
    ok(/if \(reason === "cancel" \|\| !alive\.current\) return go\("idle"\);/.test(hook), "Cancel throws the recording away: nothing is sent");
    ok(/if \(res\.status >= 500\) \{\s*kept\.current = take;/.test(hook) && /catch \{[\s\S]*?kept\.current = take;/.test(hook), "VOICE-03: a server or network failure keeps the recording for another try");
    ok(/kept\.current = null;\s*return go\("idle", said, true\);/.test(hook), "a refusal a second try cannot change (the lock, the limit) keeps nothing");
    const page = code("src/components/v3/advisor/advisor-page.tsx");
    const cb = page.slice(page.indexOf("useAdvisorMic((heard) => {"), page.indexOf("const typing ="));
    ok(cb.length > 40 && /setWords\(\(typed\) => joinWords\(typed, heard\)\)/.test(cb) && !/tellAdvisor|start\(/.test(cb), "what was heard only fills the box: nothing is sent to the reader until the owner presses Send");
    ok(/tellAdvisor\(words, spoken \? "voice" : "text"\)/.test(page), "Send says whether the words were spoken");
    ok(/data-mic-stop/.test(page) && /data-mic-cancel/.test(page) && /data-mic-clock/.test(page) && /<b>Recording<\/b>/.test(page), "while recording the screen says so, with a clock, a Stop and a Cancel");
    ok(/data-mic-retry/.test(page) && /data-mic-discard/.test(page), "a failed transcription offers Try again and Discard");
    ok(/\{MIC_WORDS\.kept\}/.test(page), "the page says the recording is not kept");
    ok(page.indexOf("data-advisor-mic") < page.indexOf("data-advisor-words"), "the microphone comes first, and the box to type in is right under it — always there");
    // The older voice tools only announce: their own behaviour is as it was.
    const speech = code("src/components/v3/deck-voice/use-deck-speech.ts");
    const call = code("src/components/v3/assistant/use-operator-call.ts");
    const desk = code("src/components/v3/ai-desk/desk-test.tsx");
    ok(/React\.useEffect\(\(\) => \(micHeld \? holdMic\(MIC_NAME\) : undefined\), \[micHeld\]\);/.test(speech), "the AI Operator's and Deck Studio's listener says when it is listening, and stops saying it in the effect's cleanup");
    ok(/noteMic\("The AI Operator's live call", c\.mic\);/.test(call) && /noteMic\("The AI desk practice call", mic\);/.test(desk), "the live call and the practice call say so with their stream");
    ok(![speech, call, desk].some((f) => /micHeldBy|MIC_EVENT/.test(f)), "none of them waits on, or is stopped by, anyone: they only announce");
  }

  // ── what the page says about itself ──────────────────────────────────────────
  {
    ok(ADVISOR_STAGE.now >= 6 && ADVISOR_STAGE.of === 25, "stage 6 or later, of 25");
    ok(ADVISOR_TODAY.some((l) => /by talking or typing/.test(l)), "what works today says: talk or type");
    ok(ADVISOR_NOT_YET.some((l) => /does not talk back/.test(l) && /English only/.test(l)) && !ADVISOR_NOT_YET.some((l) => /microphone comes with stage 6/.test(l)), "what is not there yet says: it does not talk back, English only");
  }

  console.log(fails ? `advisor-voice: ${fails} of ${n} FAILED` : `advisor-voice: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}

main();
