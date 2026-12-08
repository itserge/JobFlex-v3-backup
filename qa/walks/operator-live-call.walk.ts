// THE OPERATOR ON A LIVE VOICE LINE, IN A BROWSER (2026-11-22; the owner after the AI desk's calls: "can you make ai
// operator speak like that as well?"). The line itself — WebRTC to OpenAI — cannot be had on a stand, so the browser's
// RTCPeerConnection is stood in for by a fake whose data channel this walk drives: what the page SENDS on the line is
// read, and the line's own events (the voice called its tool, the person is speaking, the voice said this) are played
// to the page. Everything else is real: the key is made by /api/assistant/live from the stand's model address, and a
// request the voice hands over goes through /api/assistant/turn and the engine, as a typed one does.
//
//   · a tap on the dial opens the line for whoever has the live voice on: the key is for one conversation (never the
//     company's), the session carries the Operator's instructions, the company's voice and the one tool
//   · the Operator speaks first; the person's words and the voice's show on the sheet as they come
//   · a request from the voice goes through the engine — it is in the conversation on the screen — and its answer
//     goes back to the voice, with "wait for their yes" on a read-back; the yes goes the same way
//   · the voice's turns are asked for by the page: after the person's turn is over and written down (a turn with
//     numbers in it goes to the voice with its written version first), and never into one that is being spoken
//   · JobFlex's answer is said in its own words — a read-back whole — and a yes is listened for the quick way
//   · after the voice asked for an address the line listens the patient way, and the usual way after
//   · a goodbye closes the line and its minutes are noted; a tap on the dial closes it too
//   · the line cannot be opened → the tap is the conversation of before; the listening refused → opened the plain way
//   · live voice off in Settings → the way before, and no key is asked for; the desk panel's Talk opens the line too
//
//   NODE_PATH="" npx --no-install tsx --tsconfig qa/tsconfig.json qa/walks/operator-live-call.walk.ts
// Wants on the stand: QA_BASE_URL, the owner qa@acme.test as a platform admin (the live voice is theirs while it is
// tested), the stand started with OPENAI_BASE_URL at qa/fixtures/assistant-fake-openai.ts — its address here as
// QA_FAKE_OPENAI.
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { baseUrl } from "../lib/env";
import { authFile, signInRole } from "../lib/roles";

let bad = 0;
let good = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  else good++;
  const more = extra === "" || extra === undefined ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : more}`);
};

const BASE = baseUrl();
const FAKE = (process.env.QA_FAKE_OPENAI || "http://127.0.0.1:4601").replace(/\/$/, "");
const NAV = { waitUntil: "domcontentloaded" as const, timeout: 300_000 };
const SHOTS = process.env.QA_WALK_SHOTS || "";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
const CARD = "[data-operator-speed-card]";

type Session = { instructions?: string; tools?: Array<{ name?: string }>; audio?: { input?: { turn_detection?: { type?: string; eagerness?: string; create_response?: boolean }; transcription?: { language?: string } }; output?: { voice?: string } } };
const realtime = async (set?: Record<string, unknown>): Promise<{ refuse: number; sessions: Session[] }> => {
  const res = await fetch(`${FAKE}/__fake/realtime`, set ? { method: "POST", body: JSON.stringify(set) } : undefined);
  return (await res.json()) as { refuse: number; sessions: Session[] };
};

// The browser's side of the line, stood in for. The page is handed this text as it stands.
const FAKE_LINE = `
  window.__rt = { sent: [], pcs: 0, closed: 0, dc: null, sdpAuth: [] };
  (() => {
    class FakeChannel {
      constructor() { this.readyState = "connecting"; this.onopen = null; this.onmessage = null; this.onclose = null; }
      send(data) { window.__rt.sent.push(JSON.parse(data)); }
      close() { if (this.readyState === "closed") return; this.readyState = "closed"; window.__rt.closed++; if (this.onclose) this.onclose(new Event("close")); }
    }
    class FakePC {
      constructor() { window.__rt.pcs++; this.connectionState = "new"; this.ontrack = null; this.onconnectionstatechange = null; this.dc = null; }
      addTrack() {}
      createDataChannel() { this.dc = new FakeChannel(); window.__rt.dc = this.dc; return this.dc; }
      async createOffer() { return { type: "offer", sdp: "v=0 fake-offer" }; }
      async setLocalDescription() {}
      async setRemoteDescription() {
        const dc = this.dc;
        setTimeout(() => { if (dc && dc.readyState !== "closed") { dc.readyState = "open"; if (dc.onopen) dc.onopen(new Event("open")); } }, 60);
      }
      close() { this.connectionState = "closed"; }
    }
    window.RTCPeerConnection = FakePC;
    window.__rt.emit = (ev) => { const dc = window.__rt.dc; if (dc && dc.readyState === "open" && dc.onmessage) dc.onmessage({ data: JSON.stringify(ev) }); };
  })();
`;

type Sent = { type?: string; response?: { instructions?: string }; item?: { type?: string; role?: string; call_id?: string; output?: string; content?: Array<{ text?: string }> }; session?: { audio?: { input?: { turn_detection?: { type?: string; silence_duration_ms?: number } } } } };
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __rt: { sent: unknown[] } }).__rt.sent) as Promise<Sent[]>;
const emit = (page: Page, ev: Record<string, unknown>) => page.evaluate((e) => (window as unknown as { __rt: { emit: (x: unknown) => void } }).__rt.emit(e), ev);
const lineState = (page: Page) => page.evaluate(() => {
  const rt = (window as unknown as { __rt: { pcs: number; closed: number } }).__rt;
  return { pcs: rt.pcs, closed: rt.closed };
});
const toolCall = (page: Page, callId: string, request: string) => emit(page, { type: "response.function_call_arguments.done", name: "jobflex", call_id: callId, arguments: JSON.stringify({ request }) });
const outputOf = (list: Sent[], callId: string): { say?: string; then?: string; error?: string } | null => {
  const item = list.find((e) => e.type === "conversation.item.create" && e.item?.type === "function_call_output" && e.item.call_id === callId)?.item;
  return item?.output ? (JSON.parse(item.output) as { say?: string; then?: string; error?: string }) : null;
};
const waitOutput = async (page: Page, callId: string) => {
  for (let i = 0; i < 400; i++) {
    const out = outputOf(await sent(page), callId);
    if (out) return out;
    await page.waitForTimeout(250);
  }
  return null;
};

async function newPhone(ctx: BrowserContext, watchers: { live: Array<Record<string, unknown>>; turns: Array<Record<string, unknown>>; times: Array<Record<string, unknown>>; sdp: string[]; errors: string[] }) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => watchers.errors.push(e.message.slice(0, 160)));
  page.on("request", (r) => {
    const url = r.url();
    if (r.method() !== "POST") return;
    try {
      if (url.endsWith("/api/assistant/live")) watchers.live.push(JSON.parse(r.postData() || "{}") as Record<string, unknown>);
      if (url.endsWith("/api/assistant/turn")) {
        // A request to the Operator — or the page telling its own times for one (lib/assistant/trace), kept apart.
        const body = JSON.parse(r.postData() || "{}") as Record<string, unknown>;
        if (body.client) watchers.times.push(body);
        else watchers.turns.push(body);
      }
    } catch {
      /* not JSON */
    }
  });
  await page.route("https://api.openai.com/v1/realtime/calls", async (route) => {
    watchers.sdp.push(route.request().headers().authorization ?? "");
    await route.fulfill({ status: 201, contentType: "application/sdp", body: "v=0 fake-answer" });
  });
  return page;
}

async function setSpeed(page: Page, engine: "new" | "classic", voice: "live" | "classic" | null) {
  await page.goto(`${BASE}/dashboard/settings?tab=assistant`, NAV);
  await page.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 3000 }).catch(() => {});
  await page.locator(CARD).waitFor({ timeout: 120_000 });
  await page.locator(`${CARD} [data-operator-engine='${engine}']`).click();
  await page.locator(`${CARD} [data-operator-engine='${engine}'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  if (voice) {
    await page.locator(`${CARD} [data-operator-voice='${voice}']`).click();
    await page.locator(`${CARD} [data-operator-voice='${voice}'][aria-pressed='true']`).waitFor({ timeout: 30_000 });
  }
  // The server keeps a person's switch for a few seconds (lib/assistant/speed).
  await page.waitForTimeout(5500);
}

async function openSheet(page: Page, live: "1" | "0") {
  await page.goto(`${BASE}/mobile-assistant-v1`, NAV);
  await page.locator("button.op-core").waitFor({ timeout: 300_000 });
  await page.waitForFunction((want) => window.localStorage.getItem("jf-operator-live") === want, live, { timeout: 60_000 });
  await page.waitForFunction(() => document.querySelector(".op-main")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });
  await page.waitForTimeout(400);
}
const text = async (page: Page, sel: string) => ((await page.locator(sel).first().textContent().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();

/** A surname nobody on the stand has yet: the walk's changes are really made, and a second run must not meet the first's. */
const surname = () => `L${Array.from({ length: 7 }, () => "abcdefghijklmnopqrstuvwxyz"[Math.floor(Math.random() * 26)]).join("")}`;

async function main() {
  await realtime({ reset: true });
  const maria = `Maria ${surname()}`;
  const john = `John ${surname()}`;
  // …and a number nobody has: a client is known by phone as well as by name.
  const phone = () => `425-${String(200 + Math.floor(Math.random() * 700))}-${String(1000 + Math.floor(Math.random() * 9000))}`;
  const mariaPhone = phone();
  const johnPhone = phone();
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const watchers = { live: [] as Array<Record<string, unknown>>, turns: [] as Array<Record<string, unknown>>, times: [] as Array<Record<string, unknown>>, sdp: [] as string[], errors: [] as string[] };
  try {
    const signed = await signInRole(browser, "owner");
    if (!signed.ok) {
      console.log(`skip — ${signed.note}`);
      return;
    }
    const ctx = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 390, height: 844 }, hasTouch: true, permissions: ["microphone"] });
    await ctx.addInitScript(FAKE_LINE);
    const page = await newPhone(ctx, watchers);

    // ── Settings: the live voice is on with the new engine, and says what it is ──
    await setSpeed(page, "new", "live");
    check("Settings → AI Operator: the live voice has its own switch under the new engine, on", (await page.locator(`${CARD} [data-operator-voice='live'][aria-pressed='true']`).count()) === 1 && /hears you directly/.test(await text(page, CARD)) && /cents a minute/.test(await text(page, CARD)));

    // ── a tap on the dial opens the line ──
    await openSheet(page, "1");
    const dial = page.locator("button.op-core");
    await dial.tap();
    await page.locator('[data-operator-call="live"]').waitFor({ timeout: 60_000 });
    const made = await realtime();
    const session = made.sessions[0] ?? {};
    check("the tap asks JobFlex for a key and opens the line with it — never with the company's own key", watchers.live.length === 1 && Object.keys(watchers.live[0]).length === 0 && watchers.sdp.length === 1 && /^Bearer ek_fake_/.test(watchers.sdp[0]), { live: watchers.live, sdp: watchers.sdp });
    check("the key is for the Operator's own session: its instructions, the one tool that reaches JobFlex, a hang-up", /You are the JobFlex AI Operator, on a live voice line/.test(session.instructions ?? "") && JSON.stringify((session.tools ?? []).map((t) => t.name)) === '["jobflex","hang_up"]', (session.tools ?? []).map((t) => t.name));
    check("…listening for the end of a thought, in the person's language, in the company's voice", session.audio?.input?.turn_detection?.type === "semantic_vad" && session.audio.input.turn_detection.eagerness === "medium" && session.audio.input.turn_detection.create_response === false && session.audio.input.transcription?.language === "en" && typeof session.audio.output?.voice === "string", session.audio);
    const first = (await sent(page))[0];
    check("the Operator speaks first: the line is live", first?.type === "response.create" && /Say exactly these words/.test(first.response?.instructions ?? "") && /What do you need\?/.test(first.response?.instructions ?? ""), first);
    check("the sheet says it is a live voice: the stamp, the clock, how to end it", /Live voice/.test(await text(page, "[data-operator-call]")) && /tap the dial to end/.test(await text(page, "[data-operator-call]")) && /Live · tap the dial to end/.test(await text(page, ".op-headText")), await text(page, "[data-operator-call]"));
    await shot(page, "1-line-open");

    // The line's own events, as it sends them: a turn of the voice's from start to end, a turn of the person's.
    const voiceTurn = async (words: string, over = true) => {
      await emit(page, { type: "response.created" });
      await emit(page, { type: "output_audio_buffer.started" });
      await emit(page, { type: "response.output_audio_transcript.delta", delta: words });
      if (!over) return;
      await emit(page, { type: "response.output_audio_transcript.done", transcript: words });
      await emit(page, { type: "output_audio_buffer.stopped" });
      await emit(page, { type: "response.done" });
    };
    const endVoiceTurn = async (words: string) => {
      await emit(page, { type: "response.output_audio_transcript.done", transcript: words });
      await emit(page, { type: "output_audio_buffer.stopped" });
      await emit(page, { type: "response.done" });
    };
    const personTurn = async (itemId: string, words: string | null) => {
      await emit(page, { type: "input_audio_buffer.speech_started" });
      await emit(page, { type: "input_audio_buffer.speech_stopped" });
      await emit(page, { type: "input_audio_buffer.committed", item_id: itemId });
      if (words !== null) await emit(page, { type: "conversation.item.input_audio_transcription.completed", item_id: itemId, transcript: words });
    };
    const turnsAsked = async () => (await sent(page)).filter((e) => e.type === "response.create");
    const notes = async () => (await sent(page)).filter((e) => e.item?.role === "system").map((e) => e.item?.content?.[0]?.text ?? "");
    const updates = async () => (await sent(page)).filter((e) => e.type === "session.update").map((e) => e.session?.audio?.input?.turn_detection);
    await voiceTurn("Hi. What do you need?");

    // ── what is said shows as it comes ──
    await emit(page, { type: "input_audio_buffer.speech_started" });
    await emit(page, { type: "conversation.item.input_audio_transcription.delta", item_id: "item_1", delta: "How many proposals" });
    await emit(page, { type: "conversation.item.input_audio_transcription.delta", item_id: "item_1", delta: " are waiting?" });
    await page.waitForTimeout(200);
    check("the person's words show while they talk", (await text(page, "[data-operator-call-words]")) === "How many proposals are waiting?", await text(page, "[data-operator-call-words]"));
    await emit(page, { type: "input_audio_buffer.speech_stopped" });

    // ── the voice's turns are asked for by the page: after the person's, never into one being spoken ──
    check("nothing is asked of the voice while they are still talking", (await turnsAsked()).length === 1);
    await emit(page, { type: "input_audio_buffer.committed", item_id: "item_1" });
    await emit(page, { type: "conversation.item.input_audio_transcription.completed", item_id: "item_1", transcript: "How many proposals are waiting?" });
    await page.waitForTimeout(200);
    check("their turn is over and written down: the voice's turn is asked for", (await turnsAsked()).length === 2 && (await notes()).length === 0, (await sent(page)).map((e) => e.type));
    await voiceTurn("One sec.", false);
    await page.waitForTimeout(200);
    check("the voice's words show while it talks", (await text(page, "[data-operator-call-words]")) === "One sec.", await text(page, "[data-operator-call-words]"));

    // ── a request from the voice goes through the engine ──
    await toolCall(page, "call_1", "How many proposals are waiting?");
    const out1 = await waitOutput(page, "call_1");
    const turn1 = watchers.turns[watchers.turns.length - 1];
    check("the voice's request goes through the Operator's own engine, as a spoken one", turn1?.text === "How many proposals are waiting?" && turn1.spoken === true, turn1);
    check("…its answer goes back to the voice", typeof out1?.say === "string" && out1.say.length > 3 && !out1.error, out1);
    check("…but the turn that says it is not asked for into the one still being spoken", (await turnsAsked()).length === 2, (await sent(page)).map((e) => e.type));
    await endVoiceTurn("One sec.");
    await page.waitForTimeout(200);
    const said1 = (await turnsAsked())[2];
    check("…it is asked for the moment that turn is over — told to say JobFlex's own words, all of them", /Say this to them now/.test(said1?.response?.instructions ?? "") && (said1?.response?.instructions ?? "").includes((out1?.say ?? "###").replace(/"/g, "'")) && /nothing left out and nothing added/.test(said1?.response?.instructions ?? ""), said1);
    await voiceTurn(out1?.say ?? "");
    await page.waitForFunction(() => document.querySelector(".op-main")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });
    // THE LINE'S OWN CLOCK (2026-12-03): the request's trace is told how long the person waited on the live line —
    // from the line noticing they had stopped to the request going out, and from the answer to its first sound.
    await page.waitForTimeout(600);
    const told1 = watchers.times[watchers.times.length - 1] as { trace?: unknown; client?: { sentMs?: unknown; heardMs?: unknown; answeredMs?: unknown; voiceMs?: unknown } } | undefined;
    check("the line's own times go with the request: the wait before it went out, and the answer's first sound", typeof told1?.trace === "string" && typeof told1.client?.sentMs === "number" && (told1.client.sentMs as number) >= 0 && typeof told1.client?.answeredMs === "number" && typeof told1.client?.voiceMs === "number" && (told1.client.voiceMs as number) >= 0, told1);
    check("…and how long the written version took, when it landed before the request went out", typeof told1?.client?.heardMs === "number" && (told1.client.heardMs as number) <= (told1.client?.sentMs as number), told1?.client);
    check("the request and the answer are in the conversation on the screen, like any other", (await page.locator(".op-main").textContent())?.includes("How many proposals are waiting?") === true && (await page.locator(".op-main").textContent())?.includes((out1?.say ?? "###").slice(0, 12)) === true);
    await shot(page, "2-answered");

    // ── a change is read back whole, and waits for a yes — said by voice ──
    const asked2 = (await turnsAsked()).length;
    await emit(page, { type: "input_audio_buffer.speech_started" });
    await emit(page, { type: "input_audio_buffer.speech_stopped" });
    await emit(page, { type: "input_audio_buffer.committed", item_id: "item_2" });
    await page.waitForTimeout(150);
    check("an ordinary turn is answered the moment it is over — it does not wait to be written down", (await turnsAsked()).length === asked2 + 1);
    await emit(page, { type: "conversation.item.input_audio_transcription.completed", item_id: "item_2", transcript: `Add a new client: ${maria}, ${mariaPhone}` });
    await page.waitForTimeout(200);
    check("…its written version follows as a note when it has numbers in it, without a second turn", (await notes()).length === 1 && ((await notes())[0] ?? "").startsWith(`NOTE-TAKER — their last words, as a second listener wrote them down: "Add a new client: ${maria}, ${mariaPhone}"`) && (await turnsAsked()).length === asked2 + 1, await notes());
    await voiceTurn("On it.", false);
    await toolCall(page, "call_2", `Add a new client: ${maria}, ${mariaPhone}`);
    const out2 = await waitOutput(page, "call_2");
    const turn2 = watchers.turns[watchers.turns.length - 1];
    check("what was written down goes to JobFlex with the voice's request — two listeners for the numbers", turn2?.text === `Add a new client: ${maria}, ${mariaPhone}` && turn2.heard === `Add a new client: ${maria}, ${mariaPhone}`, turn2);
    check("a change comes back as a read-back, and the voice is told to wait for the yes", /Say yes to do it, or no\.$/.test(out2?.say ?? "") && out2?.then === "Wait for their yes or no.", out2);
    await endVoiceTurn("On it.");
    await page.waitForTimeout(200);
    const said2 = (await turnsAsked()).pop();
    check("…the turn that says it carries the whole read-back, then stops for the yes", (said2?.response?.instructions ?? "").includes((out2?.say ?? "###").replace(/"/g, "'")) && /Then stop and wait for their yes or no\./.test(said2?.response?.instructions ?? ""), said2);
    await page.waitForFunction(() => document.querySelector(".op-main")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });
    check("…and the card with Do it and Cancel is on the screen meanwhile", (await page.getByRole("button", { name: /^Do it$/ }).count()) >= 1);
    await voiceTurn(out2?.say ?? "");
    await page.waitForTimeout(200);
    const u1 = await updates();
    check("after a read-back the line listens for a short answer: a yes is not kept waiting", u1.length === 1 && u1[0]?.type === "server_vad" && u1[0].silence_duration_ms === 700, u1);
    await personTurn("item_3", "Yes.");
    await page.waitForTimeout(200);
    await voiceTurn("", false);
    await toolCall(page, "call_3", "yes");
    const out3 = await waitOutput(page, "call_3");
    check("the spoken yes goes the same way, and the change is made", typeof out3?.say === "string" && !/Say yes to do it/.test(out3.say) && !out3.error && watchers.turns[watchers.turns.length - 1]?.text === "yes", out3);
    await endVoiceTurn("");
    await voiceTurn(out3?.say ?? "Done.");
    await page.waitForTimeout(200);
    const u2 = await updates();
    check("…and the usual way of listening is back after it", u2.length === 2 && u2[1]?.type === "semantic_vad", u2);

    // ── an address: waited for, written down, said back ──
    await voiceTurn("Where's the address for the roof estimate?");
    await page.waitForTimeout(200);
    const u3 = await updates();
    check("the voice asked for an address: a breath between its pieces is waited through", u3.length === 3 && u3[2]?.type === "server_vad" && u3[2].silence_duration_ms === 1500, u3);
    await personTurn("item_4", "The address is one four one zero three, three hundred second street southeast.");
    await page.waitForTimeout(200);
    const n2 = (await notes()).pop() ?? "";
    check("the address goes to the voice as it was written down, with its numbers as figures", /with the numbers as figures: "The address is 14103, 302nd street southeast\."/.test(n2), n2);
    await voiceTurn("One-four-one-oh-three, three hundred second Street Southeast — right?");
    await page.waitForTimeout(200);
    check("…it is still listening the patient way while it checks the address back", (await updates()).length === 3);
    await personTurn("item_5", "Yes, that's right.");
    await page.waitForTimeout(200);
    await voiceTurn("One sec.");
    await page.waitForTimeout(200);
    const u4 = await updates();
    check("…and the usual way is back once it has it", u4.length === 4 && u4[3]?.type === "semantic_vad", u4);
    // A turn whose written version is slow in coming is answered without it — and the note still follows.
    const askedTurns = (await turnsAsked()).length;
    await voiceTurn("And the city and ZIP?");
    await page.waitForTimeout(200);
    await personTurn("item_6", null);
    await page.waitForTimeout(400);
    check("while a detail is being given a turn waits a moment for its written version…", (await turnsAsked()).length === askedTurns);
    await page.waitForTimeout(900);
    check("…and is answered without it when it is slow", (await turnsAsked()).length === askedTurns + 1);
    const noted = (await notes()).length;
    await emit(page, { type: "conversation.item.input_audio_transcription.completed", item_id: "item_6", transcript: "Kent, 98042." });
    await page.waitForTimeout(200);
    check("…the note still reaches the voice when it lands, without a second turn", (await notes()).length === noted + 1 && (await turnsAsked()).length === askedTurns + 1);
    await voiceTurn("And the street?");
    // A cough while a detail is awaited is not a turn.
    const before6 = (await turnsAsked()).length;
    await personTurn("item_7", "");
    await page.waitForTimeout(300);
    check("a turn in which nothing was said is not answered", (await turnsAsked()).length === before6);
    // A street written down as a round hundred is asked about before it is said back — once.
    await personTurn("item_8", "It's 200th Street Southeast.");
    await page.waitForTimeout(200);
    const careful = (await notes()).pop() ?? "";
    check("a street that came out as a round hundred: the voice is told to ask which it is before saying it back", /CAREFUL — "200th" is how "two hundred second" \(202nd\) is often written down by mistake/.test(careful) && /"Is that two-zero-zero, or two-zero-two\?"/.test(careful), careful);
    await voiceTurn("Is that two-zero-zero, or two-zero-two?");
    await personTurn("item_9", "200th Street.");
    await page.waitForTimeout(200);
    check("…once: the same street again is only written down", !/CAREFUL/.test((await notes()).pop() ?? "CAREFUL"));
    await voiceTurn("Got it.");

    // ── a Do it tapped on the screen is news for the voice ──
    await page.waitForFunction(() => document.querySelector(".op-main")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });
    await voiceTurn("On it.", false);
    await toolCall(page, "call_4", `Add a new client: ${john}, ${johnPhone}`);
    await waitOutput(page, "call_4");
    await endVoiceTurn("On it.");
    await voiceTurn(`Add ${john}? Say yes to do it, or no.`);
    await page.waitForFunction(() => document.querySelector(".op-main")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });
    const before = (await sent(page)).length;
    await page.getByRole("button", { name: /^Do it$/ }).last().click({ timeout: 30_000 });
    await page.waitForFunction((n) => (window as unknown as { __rt: { sent: unknown[] } }).__rt.sent.length > n + 1, before, { timeout: 90_000 });
    const after = (await sent(page)).slice(before);
    const news = after.find((e) => e.item?.role === "system");
    check("Do it tapped on the screen in the middle of the conversation: the voice is told, and tells them", /^JOBFLEX: They tapped Do it on the screen\./.test(news?.item?.content?.[0]?.text ?? "") && after.some((e) => e.type === "response.create" && /News from the app/.test(e.response?.instructions ?? "")), after.map((e) => e.item?.content?.[0]?.text ?? e.type));
    await voiceTurn("Done.");

    // ── a goodbye closes the line ──
    await emit(page, { type: "response.function_call_arguments.done", name: "hang_up", call_id: "call_bye", arguments: "{}" });
    await emit(page, { type: "output_audio_buffer.stopped" });
    await page.locator("[data-operator-call]").waitFor({ state: "detached", timeout: 30_000 });
    await page.waitForTimeout(400);
    const ended = watchers.live.find((b) => typeof b.ended === "number");
    check("the voice's goodbye closes the line, and its minutes are noted", (await lineState(page)).closed === 1 && typeof ended?.ended === "number" && (ended.ended as number) >= 1, { line: await lineState(page), ended });
    check("…the sheet is back to hold to talk", /Hold to talk · tap for live/.test(await text(page, ".op-headText")), await text(page, ".op-headText"));

    // ── a tap on the dial closes it too ──
    await dial.tap();
    await page.locator('[data-operator-call="live"]').waitFor({ timeout: 60_000 });
    await dial.tap();
    await page.locator("[data-operator-call]").waitFor({ state: "detached", timeout: 30_000 });
    check("a tap on the dial ends the conversation", (await lineState(page)).closed === 2);
    check("no script error on the sheet", watchers.errors.length === 0, watchers.errors);

    // ── the listening refused: the line is opened the plain way, and is not retuned ──
    await realtime({ reset: true, refuse: 400 });
    await openSheet(page, "1");
    await dial.tap();
    await page.locator('[data-operator-call="live"]').waitFor({ timeout: 60_000 });
    const plain = (await realtime()).sessions[0] ?? {};
    check("an API that will not take the way of listening is asked again the plain way — the conversation still happens", plain.audio?.input?.turn_detection?.type === "server_vad" && plain.audio.input.transcription?.language === undefined, plain.audio?.input);
    await emit(page, { type: "response.created" });
    await emit(page, { type: "response.output_audio_transcript.done", transcript: "Where's the address for the roof estimate?" });
    await emit(page, { type: "response.done" });
    await page.waitForTimeout(200);
    check("…and such a line is left to listen as it was opened", (await sent(page)).filter((e) => e.type === "session.update").length === 0);
    await dial.tap();
    await page.locator("[data-operator-call]").waitFor({ state: "detached", timeout: 30_000 });

    // ── the line cannot be opened: the tap is the conversation of before ──
    await realtime({ reset: true, refuse: 500 });
    await openSheet(page, "1");
    const pcs = (await lineState(page)).pcs;
    await dial.tap();
    await page.waitForFunction(() => /Live/.test(document.querySelector(".op-stp")?.textContent ?? ""), undefined, { timeout: 60_000 });
    await page.waitForTimeout(600);
    check("no key, no line — and the tap still starts a live conversation, the way before", (await page.locator("[data-operator-call]").count()) === 0 && (await lineState(page)).pcs === pcs && /Listening — just talk\.|Hearing you|Writing that down/.test(await text(page, ".op-listen")), await text(page, ".op-listen"));
    await dial.tap();
    await page.waitForTimeout(500);

    // ── live voice off in Settings ──
    await realtime({ reset: true });
    await setSpeed(page, "new", "classic");
    check("Settings: off says it is the way before", /the way before/.test(await text(page, CARD)) && (await page.locator(`${CARD} [data-operator-voice='classic'][aria-pressed='true']`).count()) === 1);
    await openSheet(page, "0");
    const asked = watchers.live.length;
    await dial.tap();
    await page.waitForFunction(() => /Live/.test(document.querySelector(".op-stp")?.textContent ?? ""), undefined, { timeout: 60_000 });
    await page.waitForTimeout(500);
    check("off: the tap is the conversation of before, and no key is asked for", watchers.live.length === asked && (await page.locator("[data-operator-call]").count()) === 0);
    await dial.tap();
    await page.waitForTimeout(400);

    // ── the desk panel's Talk ──
    const desk = await browser.newContext({ storageState: authFile("owner"), viewport: { width: 1440, height: 900 }, permissions: ["microphone"] });
    await desk.addInitScript(FAKE_LINE);
    const dw = { live: [] as Array<Record<string, unknown>>, turns: [] as Array<Record<string, unknown>>, sdp: [] as string[], errors: [] as string[] };
    const dp = await newPhone(desk, dw);
    await setSpeed(dp, "new", "live");
    await dp.goto(`${BASE}/dashboard`, NAV);
    await dp.locator("[data-tour-root] button", { hasText: /Not now|Skip/ }).first().click({ timeout: 4000 }).catch(() => {});
    const box = dp.getByPlaceholder(/Ask or tell JobFlex|Or type here/).first();
    if (!(await box.isVisible().catch(() => false))) await dp.locator("button[aria-label^='AI Operator']").first().click();
    await box.waitFor({ timeout: 60_000 });
    await dp.waitForFunction(() => window.localStorage.getItem("jf-operator-live") === "1", undefined, { timeout: 60_000 });
    await dp.getByRole("button", { name: /Talk to the AI Operator/ }).click();
    await dp.locator('[data-operator-call="live"]').waitFor({ timeout: 60_000 });
    check("the desk panel's Talk opens the same line", dw.sdp.length === 1 && /^Bearer ek_fake_/.test(dw.sdp[0]) && /Live voice — just talk/.test(await text(dp, "[data-operator-call]")), await text(dp, "[data-operator-call]"));
    await toolCall(dp, "call_d1", "How many proposals are waiting?");
    const outD = await waitOutput(dp, "call_d1");
    check("…a request from the voice is answered there too", typeof outD?.say === "string" && !outD.error && dw.turns[dw.turns.length - 1]?.spoken === true, outD);
    await dp.waitForFunction(() => document.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false", undefined, { timeout: 60_000 });
    const beforeD = (await sent(dp)).length;
    const typedBox = dp.getByPlaceholder(/Or type here/).first();
    await typedBox.fill("What needs my attention today?");
    await typedBox.press("Enter");
    await dp.waitForFunction((n) => (window as unknown as { __rt: { sent: unknown[] } }).__rt.sent.some((e, i) => i >= n && (e as { item?: { role?: string } }).item?.role === "system"), beforeD, { timeout: 90_000 });
    const typedNews = (await sent(dp)).slice(beforeD).find((e) => e.item?.role === "system");
    check("…and something typed in the middle of the conversation is answered by the voice", /^JOBFLEX: /.test(typedNews?.item?.content?.[0]?.text ?? ""), typedNews);
    await emit(dp, { type: "response.function_call_arguments.done", name: "hang_up", call_id: "call_dbye", arguments: "{}" });
    await emit(dp, { type: "output_audio_buffer.stopped" });
    await dp.getByRole("button", { name: /Talk to the AI Operator/ }).waitFor({ timeout: 30_000 });
    check("…and its goodbye turns Talk off", (await dp.locator("[data-operator-call]").count()) === 0 && dw.errors.length === 0, dw.errors);
    await shot(dp, "3-desk-panel");
    await desk.close();
  } finally {
    await realtime({ reset: true }).catch(() => null);
    await browser.close();
    console.log(bad ? `operator-live-call walk: ${bad} FAILED, ${good} ok` : `operator-live-call walk: ${good} checks ok`);
    process.exitCode = bad ? 1 : 0;
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
