// JobFlex's AI desk — the voice server. One small always-on process (Fly.io):
//   GET  /health                 → {ok:true}
//   WS   /twilio/stream          Twilio's media stream for one call (call.mjs)
//
// Env: OPENAI_API_KEY, VOICE_SERVER_SECRET (shared with the app), APP_URL
// (https://www.jobflex.app), PORT (8080), VOICE_MODEL (the model in use: gpt-realtime-mini), VOICE_MODEL_NEXT (its
// replacement: gpt-realtime-2.1-mini — the server asks whether it may call it, ./models.mjs), REALTIME_API (ga | beta),
// OPENAI_REALTIME_URL (the test harness points it at a fake).
import http from "node:http";
import { createHmac } from "node:crypto";
import { WebSocket as NodeWs, WebSocketServer } from "ws";
import { Call } from "./call.mjs";
import { createModelWatch } from "./models.mjs";

const PORT = Number(process.env.PORT) || 8080;
const APP_URL = (process.env.APP_URL || "").replace(/\/$/, "");
const SECRET = process.env.VOICE_SERVER_SECRET || "";
const API = process.env.REALTIME_API === "beta" ? "beta" : "ga";
// The model for each call (build 6): the one set (VOICE_MODEL) until its last day, then the replacement (./models.mjs);
// whether this key may call the replacement is asked of OpenAI at start and every ten minutes — free — and /health says it.
const models = createModelWatch({ log: (line) => log(line) });
const realtimeUrl = (model) => process.env.OPENAI_REALTIME_URL || `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`;

/**
 * WHICH BUILD THIS IS — a number that goes up when the server learns something the app relies on; /health says it, and
 * the app's go-live card (lib/aiDesk/readiness VOICE_BUILD) says when the server on Fly is older than the app.
 *   1  until 2026-11-21 (no number on /health)
 *   2  2026-11-21: the brief's own greeting and listening settings, the socket opened while the brief loads, one
 *      goodbye, a silent line hung up
 *   3  2026-11-22: the transcriber is told the company's languages (the brief's `transcribe`); a turn it could not
 *      write down stays in the record
 *   4  2026-11-22: an address or a number is listened to till its end and read a second time in writing; a short
 *      "No" over the desk is answered, not thrown away; no "you're all set" without a booking
 *   5  2026-11-22: "200 second street" is one street number (202nd); a street written down as a round hundred is
 *      asked about before it is said back; a question said in digits is answered like any detail
 *   6  2026-12-09: the model is chosen per call — the one set until 2027-01-20, then gpt-realtime-2.1-mini (./models.mjs);
 *      /health says which, why, and whether this key may call the replacement yet
 */
export const BUILD = 6;

/** The socket to OpenAI: Node's own (22 and newer — what runs on Fly); the `ws` package's on an older Node, so the
 *  rehearsal (test/live.mjs) runs on a laptop that has not been updated. Both take the headers and speak the same events. */
const RealtimeSocket = globalThis.WebSocket ?? NodeWs;

const log = (line) => console.log(`${new Date().toISOString()} ${line}`);

if (!APP_URL || !SECRET) {
  log("APP_URL and VOICE_SERVER_SECRET are required");
  process.exit(1);
}

/** JobFlex's internal API: one POST, the shared secret in a header, JSON back. */
export const app = {
  async post(path, body) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15_000);
    try {
      const r = await fetch(`${APP_URL}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-desk-secret": SECRET }, body: JSON.stringify(body), signal: ctl.signal });
      const text = await r.text();
      let json = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = { ok: false, error: `bad reply ${r.status}` };
      }
      if (!r.ok && json.ok !== false) json = { ok: false, error: `${r.status} ${json.error ?? ""}`.trim() };
      return json;
    } finally {
      clearTimeout(t);
    }
  },
};

/** The realtime socket for a call. It opens while the app answers with the call's brief; the Call sets the session up
 *  (session.update) once it has both. */
export function openOpenAI(model = models.current()) {
  return new Promise((resolve, reject) => {
    const headers = { Authorization: `Bearer ${process.env.OPENAI_API_KEY || ""}` };
    if (API === "beta") headers["OpenAI-Beta"] = "realtime=v1";
    let ws;
    try {
      ws = new RealtimeSocket(realtimeUrl(model), { headers });
    } catch (e) {
      reject(e);
      return;
    }
    const t = setTimeout(() => {
      try {
        ws.close();
      } catch {
        /* */
      }
      reject(new Error("realtime did not open in 8 s"));
    }, 8000);
    ws.addEventListener("open", () => {
      clearTimeout(t);
      resolve(ws);
    });
    ws.addEventListener("error", (e) => {
      clearTimeout(t);
      reject(new Error(e?.message || "realtime socket error"));
    });
  });
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url?.startsWith("/health")) {
    const m = models.state();
    // (`model`: the one the next call gets; `models`: why, what OpenAI last said about the replacement, and when)
    const body = { ok: true, model: m.model, api: API, build: BUILD, models: m };
    // The app proves the shared secret matches without either side sending it: an HMAC of its challenge.
    const challenge = new URL(req.url, "http://x").searchParams.get("challenge");
    if (challenge && /^[a-f0-9]{8,64}$/.test(challenge)) body.proof = createHmac("sha256", SECRET).update(challenge).digest("hex");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/twilio/stream")) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    // (one model for the whole call: the socket is opened for it and the session is set up for it)
    const model = models.current();
    new Call({ twilio: ws, openAI: () => openOpenAI(model), app, log, api: API, model });
  });
});

server.listen(PORT, () => {
  log(`voice server (build ${BUILD}) on :${PORT} → ${APP_URL} · model ${models.current()} (${API}) · access to the replacement asked of OpenAI now and every 10 min`);
  models.start();
});
