// THE OPERATOR'S LIVE EARS (2026-12-08; lib/assistant/liveEars says what they are and why). The microphone the page
// already has open, streamed to OpenAI's live transcription model while the person speaks: 24 kHz 16-bit PCM over a
// WebSocket, with the short-lived key api/assistant/hear handed over. The words come back as they are said
// (`onPartial`); when use-deck-speech's own meter hears the pause it calls `take()` — a commit — and the words of
// that piece come back final, with no upload after the last word.
//
// This only listens BESIDE the recorder, never instead of it: every piece is still recorded, and use-deck-speech
// writes it down the way before whenever `take()` answers null (the key refused, the connection never opened or
// dropped, the turn refused) or is late. So nothing here may throw, and every wait has an end.
//  · Sound is read from the first moment and kept (fifteen seconds at most) while the connection comes up, then sent
//    in order — the first words are not lost to the handshake.
//  · One connection per microphone opening; a key may be good for several (use-deck-speech keeps it, and stops
//    keeping them the first time a kept one is not taken).
//  · The session the key was made for is said once more when the connection opens (`session.update`): a service
//    that did not carry it over still transcribes; one that will not be told twice only refuses that one message,
//    which is let pass.
//  · `mark()` is what went wrong, as a number for the request's trace (numbers only): 1 no key, 2 never opened,
//    3 dropped, 4 refused by the service, 5 a turn that never came back. (use-deck-speech adds its own: 6–10.)
import { makeResampler } from "./stream-ears";

/** What OpenAI's Realtime API takes: 24 kHz (lib/assistant/liveEars HEAR_SAMPLE_RATE). */
export const LIVE_RATE = 24000;
/** Frames per read of the microphone: ~85 ms at 48 kHz. */
const FRAMES = 4096;
/** Sound kept while the connection is still coming up. */
const PENDING_MAX_SAMPLES = LIVE_RATE * 15;
/** A connection that has not opened by now never will: the page listens the way it did. */
const OPEN_MAX_MS = 4000;
/** Open, and the session has not been announced: sound goes anyway. */
const SESSION_WAIT_MS = 700;
/** A turn whose words have not come back by now is given up (the piece was written down the way before long ago). */
export const LIVE_TAKE_MAX_MS = 4000;
/** The name of the one message that says the session again (an error about it is let pass). */
const SESSION_EVENT = "jf_session";

export type LivePass = { key: string; url: string; session?: Record<string, unknown> | null };
export type LiveWords = { text: string; ms: number };
export type LiveEars = {
  /** The piece that just ended: its words, final — null when they cannot be had. */
  take: () => Promise<LiveWords | null>;
  /** What was heard since the last take is dropped (a take that started over on silence). */
  clear: () => void;
  /** The microphone is closing. `after`: a take is still awaited — the connection stays until it is back. */
  close: (after?: boolean) => void;
  /** What went wrong, if anything (the head of the file). */
  mark: () => number | null;
  /** A turn's words did come back on it. */
  worked: () => boolean;
  /** How long sound was sent, in seconds (for the cost page). */
  seconds: () => number;
};
export type LiveEvents = {
  /** The words of the piece being said, so far. `early`: before its turn was ended — they come while it is said. */
  onPartial: (text: string, early: boolean) => void;
};

type Waiting = { at: number; item: string | null; done: (w: LiveWords | null) => void; timer: number };

function base64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Open the live ears on a microphone already granted. `pass` may still be on its way. */
export function openLiveEars(pass: Promise<LivePass | null>, stream: MediaStream, ctx: AudioContext, ev: LiveEvents): LiveEars {
  let ws: WebSocket | null = null;
  let ready = false;
  let closed = false;
  let problem: number | null = null;
  /** A turn that could not be had on a connection that otherwise works (4 refused, 5 never came back). */
  let miss: number | null = null;
  let worked = false;
  let sent = 0;
  let opening = 0;
  /** Sound and turn ends not sent yet, in order. */
  let pending: Array<Int16Array | "commit"> = [];
  let pendingSamples = 0;
  const texts = new Map<string, string>();
  const finals = new Map<string, string>();
  const waiting: Waiting[] = [];

  const send = (o: unknown) => {
    try {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
    } catch {
      /* the connection's own end is noticed by its events */
    }
  };
  const append = (pcm: Int16Array) => {
    sent += pcm.length;
    send({ type: "input_audio_buffer.append", audio: base64(pcm) });
  };

  let nodes: AudioNode[] = [];
  let reader: ScriptProcessorNode | null = null;
  try {
    const resample = makeResampler(ctx.sampleRate, LIVE_RATE);
    const source = ctx.createMediaStreamSource(stream);
    // A ScriptProcessor reads the microphone (every browser has one), through a silent gain to the output — Safari
    // reads a node only when it leads somewhere.
    reader = ctx.createScriptProcessor(FRAMES, 1, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    reader.onaudioprocess = (e) => {
      if (closed || problem !== null) return;
      const pcm = resample(e.inputBuffer.getChannelData(0));
      if (!pcm.length) return;
      if (ready) append(pcm);
      else {
        pending.push(pcm);
        pendingSamples += pcm.length;
        // Too long coming up: the oldest sound goes (never a turn's end).
        while (pendingSamples > PENDING_MAX_SAMPLES && pending.length > 1 && pending[0] !== "commit") pendingSamples -= (pending.shift() as Int16Array).length;
      }
    };
    source.connect(reader);
    reader.connect(mute);
    mute.connect(ctx.destination);
    nodes = [source, reader, mute];
  } catch {
    problem = 2;
  }

  const letGo = () => {
    if (reader) reader.onaudioprocess = null;
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        /* not connected */
      }
    }
    nodes = [];
  };
  const finish = (w: Waiting, words: LiveWords | null) => {
    const i = waiting.indexOf(w);
    if (i < 0) return;
    waiting.splice(i, 1);
    window.clearTimeout(w.timer);
    if (words) worked = true;
    w.done(words);
  };
  const shut = () => {
    window.clearTimeout(opening);
    letGo();
    for (const w of [...waiting]) finish(w, null);
    const socket = ws;
    ws = null;
    try {
      socket?.close();
    } catch {
      /* closed */
    }
  };
  /** It cannot be used (any more): everything waiting is answered null, and the page goes on the way before. */
  const giveUp = (code: number) => {
    if (closed || problem !== null) return;
    problem = code;
    shut();
  };
  /** The session is there: what was kept goes, in order, and sound goes straight out from now on. */
  const begin = () => {
    if (ready || closed || problem !== null) return;
    ready = true;
    window.clearTimeout(opening);
    for (const p of pending) {
      if (p === "commit") send({ type: "input_audio_buffer.commit" });
      else append(p);
    }
    pending = [];
    pendingSamples = 0;
  };
  /** A turn's words are final: whoever waits for that turn is answered. */
  const settle = () => {
    for (const w of [...waiting]) {
      if (w.item === null) continue;
      if (finals.has(w.item)) finish(w, { text: finals.get(w.item) ?? "", ms: Math.round(performance.now() - w.at) });
    }
  };

  if (problem === null) {
    void pass
      .then((p) => {
        if (closed || problem !== null) return;
        if (!p) return giveUp(1);
        const socket = new WebSocket(p.url, ["realtime", `openai-insecure-api-key.${p.key}`]);
        ws = socket;
        opening = window.setTimeout(() => {
          if (!ready) giveUp(2);
        }, OPEN_MAX_MS);
        socket.onopen = () => {
          if (p.session) send({ type: "session.update", event_id: SESSION_EVENT, session: p.session });
          window.setTimeout(begin, SESSION_WAIT_MS);
        };
        socket.onmessage = (m) => {
          if (closed || problem !== null || typeof m.data !== "string") return;
          let msg: { type?: unknown; item_id?: unknown; delta?: unknown; transcript?: unknown; error?: { event_id?: unknown } | null };
          try {
            msg = JSON.parse(m.data) as typeof msg;
          } catch {
            return;
          }
          const type = typeof msg.type === "string" ? msg.type : "";
          const item = typeof msg.item_id === "string" ? msg.item_id : "";
          if (/session\.(created|updated)$/.test(type)) begin();
          else if (type === "conversation.item.input_audio_transcription.delta") {
            const text = `${texts.get(item) ?? ""}${typeof msg.delta === "string" ? msg.delta : ""}`;
            texts.set(item, text);
            // (before its turn was ended: nobody is waiting for this piece yet)
            if (!finals.has(item) && text.trim()) ev.onPartial(text.trim(), !waiting.length);
          } else if (type === "input_audio_buffer.committed") {
            // The oldest turn still without a name is this one.
            const w = waiting.find((x) => x.item === null);
            if (w) w.item = item;
            settle();
          } else if (type === "conversation.item.input_audio_transcription.completed") {
            finals.set(item, typeof msg.transcript === "string" ? msg.transcript.trim() : (texts.get(item) ?? "").trim());
            // (its "committed" never came: the oldest turn waiting is the one that has just been written down)
            if (!waiting.some((x) => x.item === item)) {
              const w = waiting.find((x) => x.item === null);
              if (w) w.item = item;
            }
            settle();
          } else if (type === "conversation.item.input_audio_transcription.failed") {
            const w = waiting.find((x) => x.item === item) ?? waiting.find((x) => x.item === null);
            if (w) {
              miss = 5;
              finish(w, null);
            }
          } else if (type === "error") {
            // The session said twice and not taken the second time: the first still stands.
            if (msg.error && msg.error.event_id === SESSION_EVENT) return;
            // Refused: a turn that was waiting is answered null; with none waiting the session is not what was asked.
            const w = waiting[0];
            if (w) {
              miss = 4;
              finish(w, null);
            } else giveUp(4);
          }
        };
        socket.onerror = () => giveUp(ready ? 3 : 2);
        socket.onclose = () => giveUp(ready ? 3 : 2);
      })
      .catch(() => giveUp(1));
  }

  return {
    take: () =>
      new Promise<LiveWords | null>((resolve) => {
        if (closed || problem !== null) return resolve(null);
        const w: Waiting = { at: performance.now(), item: null, done: resolve, timer: 0 };
        w.timer = window.setTimeout(() => {
          miss = 5;
          finish(w, null);
        }, LIVE_TAKE_MAX_MS);
        waiting.push(w);
        // (words that came with no turn's name on them were this turn's)
        texts.delete("");
        if (ready) send({ type: "input_audio_buffer.commit" });
        else pending.push("commit");
      }),
    clear: () => {
      if (closed || problem !== null) return;
      texts.delete("");
      if (ready) send({ type: "input_audio_buffer.clear" });
      else {
        // Only the sound after the last turn's end is dropped.
        pending = pending.slice(0, pending.lastIndexOf("commit") + 1);
        pendingSamples = pending.reduce((n, p) => (p === "commit" ? n : n + p.length), 0);
      }
    },
    close: (after = false) => {
      if (closed) return;
      letGo();
      const end = () => {
        if (closed) return;
        closed = true;
        shut();
      };
      if (!after || !waiting.length || problem !== null) return end();
      // The last turn is still being written down: the connection stays for it, a few seconds at most.
      const poll = window.setInterval(() => {
        if (waiting.length && problem === null) return;
        window.clearInterval(poll);
        end();
      }, 100);
      window.setTimeout(() => {
        window.clearInterval(poll);
        end();
      }, LIVE_TAKE_MAX_MS + 500);
    },
    mark: () => problem ?? miss,
    worked: () => worked,
    seconds: () => Math.round(sent / LIVE_RATE),
  };
}
