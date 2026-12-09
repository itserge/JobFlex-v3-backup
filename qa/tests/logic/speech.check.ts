// THE SPEAKING VOICE AFTER JANUARY 6 (2026-12-09, lib/sdk/speech + speechShared). The pure rules — which ways, in
// what order, for whom, before and after the old voice's last day; the WAV header; "read as written"; the price — and
// the ways themselves against a stand-in of OpenAI's own (this check's server: the Realtime API's socket at
// /v1/realtime, Chat Completions and /v1/audio/speech over HTTP). No real request is made; no database is read.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/speech.check.ts
import "../_lib/_server-only";
import http from "node:http";
import type { AddressInfo } from "node:net";
import * as WSModule from "ws";
import type { WebSocketServer as WSServer, ServerOptions } from "ws";

// (under tsx the named export may come through as `Server` only)
const WebSocketServer = ((WSModule as unknown as { WebSocketServer?: unknown }).WebSocketServer ?? (WSModule as unknown as { Server: unknown }).Server) as new (o: ServerOptions) => WSServer;

delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
process.env.OPENAI_API_KEY = "sk-qa-speech-only";

import { AS_WRITTEN_MIN, OLD_SPEECH_MODEL, PCM_RATE, STREAM_WAV_BYTES, VOICE_SWITCH_DEFAULT, cleanVoiceSwitch, readAsWritten, readExactly, speechCents, speechWays, wavHeader } from "../../../src/lib/sdk/speechShared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};

const BEFORE = new Date("2026-12-09T20:00:00Z");
const AFTER = new Date("2027-01-07T20:00:00Z");

// ── who hears what, in what order ──
{
  const admins = VOICE_SWITCH_DEFAULT;
  const everyone = cleanVoiceSwitch({ mode: "everyone", by: "Q", at: "2026-12-09T20:00:00Z" });
  check("never set: platform admins first", admins.mode === "admins" && cleanVoiceSwitch(null).mode === "admins" && cleanVoiceSwitch({ mode: "nobody" }).mode === "admins");
  check("a platform admin: the named replacement, then gpt-audio-1.5, then the old voice", JSON.stringify(speechWays(admins, { admin: true }, BEFORE)) === '["realtime","chat","old"]');
  check("everyone else, before Jan 6: the old voice first, the new ways behind it", JSON.stringify(speechWays(admins, { admin: false }, BEFORE)) === '["old","realtime","chat"]');
  check("switched to everyone: the new voice for all", JSON.stringify(speechWays(everyone, { admin: false }, BEFORE)) === '["realtime","chat","old"]');
  check("after Jan 6 everyone moves by itself, and the old voice is never asked for", JSON.stringify(speechWays(admins, { admin: false }, AFTER)) === '["realtime","chat"]' && !speechWays(everyone, { admin: true }, AFTER).includes("old"));
}

// ── what the model is told, and what it said ──
{
  const how = readExactly("Warm and quick.");
  check("the model is told to read the words, word for word, and how it should sound", /read the text you are given out loud, word for word, exactly as written/.test(how) && /Do not answer it/.test(how) && /How it should sound: Warm and quick\./.test(how));
  check("read as written: the same words are 100%", readAsWritten("The Smith deck is ready.", "The Smith deck is ready") === 1);
  check("…a figure read aloud is not counted against it", readAsWritten("It is $4,500 for 1420 Maple Street.", "It is four thousand five hundred dollars for fourteen twenty Maple Street") === 1);
  check("…something else said is caught", readAsWritten("Your deck proposal went to Dana Lee.", "Sure! How can I help you today?") < AS_WRITTEN_MIN);
  check("…and words left out count", readAsWritten("one two three four five", "one five") === 0.4);
}

// ── the sound ──
{
  const h = wavHeader(48_000);
  const dv = new DataView(h.buffer);
  const tag = (at: number) => String.fromCharCode(...h.slice(at, at + 4));
  check("a WAV header: 44 bytes, RIFF/WAVE, PCM mono 16-bit at 24 kHz, the sound's length", h.length === 44 && tag(0) === "RIFF" && tag(8) === "WAVE" && tag(12) === "fmt " && tag(36) === "data" && dv.getUint16(20, true) === 1 && dv.getUint16(22, true) === 1 && dv.getUint32(24, true) === PCM_RATE && dv.getUint16(34, true) === 16 && dv.getUint32(40, true) === 48_000 && dv.getUint32(4, true) === 48_036);
  const st = new DataView(wavHeader(STREAM_WAV_BYTES).buffer);
  check("…a stream's header says the largest length a WAV may (players read until it ends)", st.getUint32(40, true) === STREAM_WAV_BYTES && st.getUint32(4, true) === 0xffffffff);
  check("the price: the realtime voice below the chat model, and a reply is a fraction of a cent", speechCents("realtime", "x".repeat(150)) < speechCents("chat", "x".repeat(150)) && speechCents("realtime", "x".repeat(150)) <= 0.5 && speechCents("old", "hi") === 0.05);
}

// ── against a stand-in OpenAI ──
type Mode = { realtime: "ok" | "refuse" | "close"; chat: "ok" | "fail"; old: "ok" | "fail" };
const mode: Mode = { realtime: "ok", chat: "ok", old: "ok" };
const seen: { session: Record<string, unknown> | null; item: string | null; chat: Record<string, unknown> | null; old: Record<string, unknown> | null; auth: string | null; path: string | null } = { session: null, item: null, chat: null, old: null, auth: null, path: null };
const PCM = Buffer.alloc(4800, 7); // 0.1 s of sound
const SAID = "The Smith deck is ready.";

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (req.url?.startsWith("/v1/chat/completions")) {
      seen.chat = JSON.parse(body);
      if (mode.chat === "fail") {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: { message: "not today", type: "invalid_request_error" } }));
      }
      return res.end(JSON.stringify({ id: "c1", object: "chat.completion", created: 1, model: "gpt-audio-1.5", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: null, audio: { id: "a1", data: Buffer.from("ID3-chat-mp3").toString("base64"), transcript: SAID, expires_at: 2 } } }] }));
    }
    if (req.url?.startsWith("/v1/audio/speech")) {
      seen.old = JSON.parse(body);
      if (mode.old === "fail") {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: { message: "gone" } }));
      }
      res.setHeader("content-type", "audio/mpeg");
      return res.end(Buffer.from("ID3-old-mp3"));
    }
    res.statusCode = 404;
    res.end("{}");
  });
});
const wss = new WebSocketServer({ server, path: "/v1/realtime" });
wss.on("connection", (ws, req) => {
  seen.auth = String(req.headers.authorization ?? "");
  seen.path = req.url ?? "";
  if (mode.realtime === "close") return ws.close(1011);
  ws.send(JSON.stringify({ type: "session.created", session: {} }));
  ws.on("message", (raw) => {
    const ev = JSON.parse(String(raw)) as { type: string; session?: Record<string, unknown>; item?: { content?: Array<{ text?: string }> } };
    if (ev.type === "session.update") seen.session = ev.session ?? null;
    if (ev.type === "conversation.item.create") seen.item = ev.item?.content?.[0]?.text ?? null;
    if (ev.type === "response.create") {
      if (mode.realtime === "refuse") return ws.send(JSON.stringify({ type: "error", error: { code: "model_not_found", message: "no access" } }));
      ws.send(JSON.stringify({ type: "response.output_audio_transcript.delta", delta: "The Smith deck " }));
      ws.send(JSON.stringify({ type: "response.output_audio.delta", delta: PCM.toString("base64") }));
      ws.send(JSON.stringify({ type: "response.output_audio_transcript.delta", delta: "is ready." }));
      ws.send(JSON.stringify({ type: "response.output_audio.delta", delta: PCM.toString("base64") }));
      ws.send(JSON.stringify({ type: "response.done", response: { status: "completed" } }));
    }
  });
});

async function main() {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const { makeSpeech, readVoiceSwitch, streamSpeech } = await import("../../../src/lib/sdk/speech");
  const ask = { text: SAID, voice: "marin", how: "Warm.", admin: true };

  check("no database: the switch is the default (platform admins first)", (await readVoiceSwitch(true)).mode === "admins");

  const a = await makeSpeech(ask, { now: BEFORE });
  const ah = new DataView(a.audio.buffer, a.audio.byteOffset, 44);
  check("a platform admin hears the named replacement: gpt-realtime-2.1-mini, a WAV of exactly the sound sent", a.way === "realtime" && a.model === "gpt-realtime-2.1-mini" && a.type === "audio/wav" && a.audio.length === 44 + PCM.length * 2 && ah.getUint32(40, true) === PCM.length * 2, { way: a.way, len: a.audio.length });
  check("…what it said comes back written, and is checked against what was asked", a.said === SAID && a.asWritten === 1);
  check("…the socket: the realtime model, the server's own key, audio out at 24 kHz PCM, the voice, the words as a user item", /\/v1\/realtime\?model=gpt-realtime-2\.1-mini$/.test(seen.path ?? "") && seen.auth === "Bearer sk-qa-speech-only" && JSON.stringify((seen.session as { audio?: unknown })?.audio) === JSON.stringify({ output: { format: { type: "audio/pcm", rate: 24000 }, voice: "marin" } }) && (seen.session as { type?: string })?.type === "realtime" && seen.item === SAID && /word for word/.test(String((seen.session as { instructions?: string })?.instructions)), { session: seen.session, item: seen.item, path: seen.path });

  mode.realtime = "refuse";
  const b = await makeSpeech(ask, { now: BEFORE });
  check("the realtime model refuses: gpt-audio-1.5 speaks, an mp3", b.way === "chat" && b.type === "audio/mpeg" && Buffer.from(b.audio).toString() === "ID3-chat-mp3" && b.said === SAID, { way: b.way });
  check("…asked for sound and words, the voice, mp3, the read-it rule apart from the words", JSON.stringify((seen.chat as { modalities?: unknown })?.modalities) === '["text","audio"]' && JSON.stringify((seen.chat as { audio?: unknown })?.audio) === '{"voice":"marin","format":"mp3"}' && (seen.chat as { messages?: Array<{ role: string; content: string }> })?.messages?.[1]?.content === SAID && /word for word/.test((seen.chat as { messages?: Array<{ content: string }> })?.messages?.[0]?.content ?? ""));

  mode.chat = "fail";
  const c = await makeSpeech(ask, { now: BEFORE });
  check("both new ways fail before Jan 6: the old voice still speaks", c.way === "old" && c.model === OLD_SPEECH_MODEL && Buffer.from(c.audio).toString() === "ID3-old-mp3", { way: c.way });
  seen.old = null;
  let threw = false;
  try {
    await makeSpeech({ ...ask, admin: false }, { now: AFTER });
  } catch {
    threw = true;
  }
  check("after Jan 6, with both new ways down: no voice (the page reads it itself) — and the old one is never asked", threw && seen.old === null);

  mode.realtime = "close";
  mode.chat = "ok";
  const d = await makeSpeech(ask, { now: BEFORE });
  check("the line closes before any sound: on to gpt-audio-1.5", d.way === "chat");

  mode.realtime = "ok";
  const old0 = seen.old;
  const e = await makeSpeech({ ...ask, admin: false }, { now: BEFORE });
  check("everyone else, before Jan 6: still the old voice, nothing new asked", e.way === "old" && seen.old !== old0);

  const s1 = await streamSpeech(ask, BEFORE);
  const bytes = s1.body instanceof Uint8Array ? s1.body : new Uint8Array(await new Response(s1.body).arrayBuffer());
  const sh = new DataView(bytes.buffer, bytes.byteOffset, 44);
  check("streamed: the realtime sound comes under a WAV header as it is made", s1.way === "realtime" && s1.type === "audio/wav" && !(s1.body instanceof Uint8Array) && bytes.length === 44 + PCM.length * 2 && sh.getUint32(40, true) === STREAM_WAV_BYTES, { way: s1.way, len: bytes.length });
  mode.realtime = "refuse";
  const s2 = await streamSpeech(ask, BEFORE);
  check("…a realtime model that refuses before its first sound falls through to the next way's whole file", s2.way === "chat" && s2.body instanceof Uint8Array && s2.type === "audio/mpeg");
  mode.realtime = "ok";
  const s3 = await streamSpeech({ ...ask, admin: false }, BEFORE);
  check("…everyone else's stream is still the old voice's mp3", s3.way === "old" && s3.type === "audio/mpeg");
}

main()
  .catch((err) => {
    bad++;
    console.error(err);
  })
  .finally(() => {
    wss.close();
    server.close();
    console.log(bad ? `\n${bad} failed` : "\nall ok");
    process.exit(bad ? 1 : 0);
  });
