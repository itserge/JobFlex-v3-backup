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
//  · One connection per microphone opening; a key is good for several until it expires (OpenAI's pages say so;
//    use-deck-speech keeps it, and stops keeping them the first time a kept one is not taken).
//  · The session is said when the connection opens (`session.update`, as OpenAI's guide asks), the way the key was
//    made for it. Refused, it is said once more the plainest way — the model alone.
//  · `mark()` is what went wrong, as a number for the request's trace: 1 no key, 2 never opened, 3 dropped,
//    4 refused by the service, 5 a turn that never came back. (use-deck-speech adds its own: 6–11.)
//
// 2026-12-08, AFTER THE OWNER'S FIRST REAL TRY (five spoken requests: the first came back "refused by the service",
// and three microphone openings later the ears were left alone for the visit — every request was heard the way
// before). The connection had opened and the service had answered; but ANY error it sent while no turn was waiting
// ended the listening, and what it had refused could not be read — the mark was only a number. So:
//  · AN ERROR IS ABOUT ONE MESSAGE, NOT THE CONNECTION. It ends the turn it names (or, with no name on it, the turn
//    that is waiting); it never ends the listening by itself. Only a run of them does (STRAY_MAX).
//  · A PIECE IS WHATEVER THE SERVICE WROTE DOWN SINCE THE PIECE BEFORE — not "the one turn this page ended". Should
//    the service end a turn by itself, those words are already written down when the page's commit finds the buffer
//    empty and is refused; they are the piece's. `take()` asks for the rest and answers with all of it, in order.
//  · WHAT THE SERVICE SAID ABOUT ITSELF IS KEPT (`report()`): its own error code and which message it was about,
//    and which of its events were seen at all — identifiers and counts, never anybody's words — for the request's
//    trace. The error's sentence goes to the server's log only (api/assistant/hear).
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
/** The names of the messages that say the session (an error about one is never a turn's). */
const SESSION_EVENT = "jf_session";
const SESSION_PLAIN_EVENT = "jf_session_plain";
/** This many errors that name no message of ours, and the service is not listening: the page goes on the way before. */
export const STRAY_MAX = 6;
/** What was seen of the service, added up for the trace (`report().seen`). */
export const LIVE_SEEN = { created: 1, updated: 2, delta: 4, committed: 8, completed: 16, failed: 32, error: 64, second: 256 } as const;
/** The models the key may be asked for, in order (api/assistant/hear `rung`: 0 the live model, 1 the second). */
export const LIVE_RUNGS = 2;

/** `rung`: which model the key was made for (absent = the first). */
export type LivePass = { key: string; url: string; session?: Record<string, unknown> | null; plain?: Record<string, unknown> | null; rung?: number };
export type LiveWords = { text: string; ms: number };
/** What the service said about itself: its first error's code and the message it was about
 *  (`commit:input_audio_buffer_commit_empty`), the same for the session's own message, how many turns it ended by
 *  itself, whether words came while they were said, which events were seen (LIVE_SEEN), and — for the server's log
 *  only — that first error's sentence. */
export type LiveReport = { err: string | null; cfg: string | null; auto: number; early: boolean; seen: number; msg: string | null };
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
  report: () => LiveReport;
};
export type LiveEvents = {
  /** The words of the piece being said, so far. `early`: before its turn was ended — they come while it is said. */
  onPartial: (text: string, early: boolean) => void;
};

/** What the service wrote down, in the order it named it. `id` "" is words that came with no name on them yet. */
type Item = { id: string; text: string; final: boolean };
/** A piece waited for: its commit's name, the first of its items, and — once the commit is answered — where they end. */
type Waiting = { at: number; id: string; from: number; to: number | null; done: (w: LiveWords | null) => void; timer: number };

function base64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** An identifier the service used (an error's code, the field it names): letters, digits, `_ . [ ] -` — or "". */
export function liveIdent(x: unknown): string {
  return typeof x === "string" && /^[A-Za-z0-9_.[\]-]{1,60}$/.test(x) ? x.toLowerCase() : "";
}

/** THE SERVICE HAS NO SUCH MODEL FOR THIS ACCOUNT (2026-12-07 — the owner's tries after the first fix: the connection
 *  answered `model_not_found` and nothing else, every time). Not a turn's error and not the session's shape: asking
 *  again the same way can only be refused again. The page asks for the next model instead (use-deck-speech). */
export function modelRefused(r: Pick<LiveReport, "err" | "cfg"> | null | undefined): boolean {
  return !!r && /(^|[:|])model_not_found(@|\||$)/.test(`${r.err ?? ""}|${r.cfg ?? ""}`);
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
  let commits = 0;
  let strays = 0;
  let plain: Record<string, unknown> | null = null;
  let plainSaid = false;
  const said: LiveReport = { err: null, cfg: null, auto: 0, early: false, seen: 0, msg: null };
  /** Sound and turn ends not sent yet, in order. */
  let pending: Array<Int16Array | { commit: string }> = [];
  let pendingSamples = 0;
  const items: Item[] = [];
  /** Items before this one belonged to the pieces before. */
  let consumed = 0;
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
        while (pendingSamples > PENDING_MAX_SAMPLES && pending.length > 1 && pending[0] instanceof Int16Array) pendingSamples -= (pending.shift() as Int16Array).length;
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
    if (words && words.text) worked = true;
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
      if (p instanceof Int16Array) append(p);
      else send({ type: "input_audio_buffer.commit", event_id: p.commit });
    }
    pending = [];
    pendingSamples = 0;
  };
  /** The session as asked was not taken: it is said once more the plainest way. */
  const sayPlain = () => {
    if (plainSaid || !plain) return;
    plainSaid = true;
    send({ type: "session.update", event_id: SESSION_PLAIN_EVENT, session: plain });
  };

  /** The item the service names (made when first named). Words that came with no name yet were this one's. */
  const itemFor = (id: string): Item => {
    let it = items.find((x) => x.id === id);
    if (it) return it;
    if (id) {
      const loose = items.findIndex((x, i) => x.id === "" && !x.final && i >= consumed);
      if (loose >= 0) {
        items[loose].id = id;
        return items[loose];
      }
    }
    it = { id, text: "", final: false };
    items.push(it);
    return it;
  };
  /** A piece's commit is answered: its items are those the service has named since the piece before. */
  const answered = (w: Waiting, refused: boolean) => {
    if (w.to !== null) return;
    w.to = items.length;
    consumed = w.to;
    // Refused, with nothing written down for it: there are no words to wait for.
    if (refused && w.to === w.from) {
      miss = 4;
      finish(w, null);
    }
  };
  /** Every piece whose items are all final is answered with their words, in order. */
  const settle = () => {
    for (const w of [...waiting]) {
      if (w.to === null) continue;
      const mine = items.slice(w.from, w.to);
      if (!mine.length || !mine.every((x) => x.final)) continue;
      const text = mine
        .map((x) => x.text)
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      finish(w, { text, ms: Math.round(performance.now() - w.at) });
    }
  };
  /** The words so far of the piece being said — or, once its turn is ended, of the piece being written down. */
  const partial = () => {
    const w = waiting[0];
    const text = (w ? items.slice(w.from, w.to ?? items.length) : items.slice(consumed))
      .map((x) => x.text)
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) return;
    if (!waiting.length) said.early = true;
    ev.onPartial(text, !waiting.length);
  };

  if (problem === null) {
    void pass
      .then((p) => {
        if (closed || problem !== null) return;
        if (!p) return giveUp(1);
        plain = p.plain ?? null;
        // (which model this opening listens with is told with what was seen of the service)
        if (p.rung) said.seen |= LIVE_SEEN.second;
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
          let msg: { type?: unknown; item_id?: unknown; delta?: unknown; transcript?: unknown; error?: { event_id?: unknown; code?: unknown; type?: unknown; param?: unknown; message?: unknown } | null };
          try {
            msg = JSON.parse(m.data) as typeof msg;
          } catch {
            return;
          }
          const type = typeof msg.type === "string" ? msg.type : "";
          const id = typeof msg.item_id === "string" ? msg.item_id : "";
          if (/session\.(created|updated)$/.test(type)) {
            said.seen |= /created$/.test(type) ? LIVE_SEEN.created : LIVE_SEEN.updated;
            begin();
          } else if (type === "conversation.item.input_audio_transcription.delta") {
            said.seen |= LIVE_SEEN.delta;
            const it = itemFor(id);
            if (!it.final && typeof msg.delta === "string") it.text += msg.delta;
            partial();
          } else if (type === "input_audio_buffer.committed") {
            said.seen |= LIVE_SEEN.committed;
            if (id) itemFor(id);
            // The oldest piece whose commit is not answered yet is answered by this; with none waiting the service
            // ended the turn by itself, and its words are the next piece's.
            const w = waiting.find((x) => x.to === null);
            if (w) answered(w, false);
            else said.auto += 1;
            settle();
          } else if (type === "conversation.item.input_audio_transcription.completed") {
            said.seen |= LIVE_SEEN.completed;
            const it = itemFor(id);
            it.text = typeof msg.transcript === "string" ? msg.transcript.trim() : it.text.trim();
            it.final = true;
            // (its "committed" never came: the turn that waits is the one that has just been written down)
            const w = waiting.find((x) => x.to === null);
            if (w && items.indexOf(it) >= w.from) answered(w, false);
            settle();
          } else if (type === "conversation.item.input_audio_transcription.failed") {
            said.seen |= LIVE_SEEN.failed;
            const it = itemFor(id);
            it.text = "";
            it.final = true;
            miss = 5;
            const w = waiting.find((x) => x.to === null);
            if (w && items.indexOf(it) >= w.from) answered(w, false);
            settle();
          } else if (type === "error") {
            said.seen |= LIVE_SEEN.error;
            const e = msg.error ?? {};
            const about = typeof e.event_id === "string" ? e.event_id : "";
            const param = liveIdent(e.param);
            const code = `${liveIdent(e.code) || liveIdent(e.type) || "error"}${param ? `@${param}` : ""}`;
            if (said.msg === null && typeof e.message === "string") said.msg = e.message.replace(/\s+/g, " ").trim().slice(0, 300);
            // The session's own message: never a turn's. As asked it was not taken — the plainest way, once.
            if (about === SESSION_EVENT || about === SESSION_PLAIN_EVENT) {
              said.cfg = `${said.cfg ? `${said.cfg}|` : ""}${about === SESSION_PLAIN_EVENT ? "plain:" : ""}${code}`.slice(0, 160);
              if (about === SESSION_EVENT) sayPlain();
              return;
            }
            // About a turn's end: that turn is answered — with what the service had written down for it by itself,
            // or with nothing. With no name on it, the turn that is waiting is the one.
            const w = about ? waiting.find((x) => x.id === about) : waiting.find((x) => x.to === null);
            if (w) {
              said.err ??= `commit:${code}`;
              answered(w, true);
              settle();
              return;
            }
            // (a turn of ours already answered: nothing more to do with it)
            if (/^jf_commit_/.test(about)) {
              said.err ??= `commit:${code}`;
              return;
            }
            said.err ??= `${about ? "other" : "none"}:${code}`;
            // Before any turn was ended, an error with no name on it may be the session's: the plainest way, once.
            if (!about && !commits) sayPlain();
            if (++strays >= STRAY_MAX) giveUp(4);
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
        const w: Waiting = { at: performance.now(), id: `jf_commit_${++commits}`, from: consumed, to: null, done: resolve, timer: 0 };
        w.timer = window.setTimeout(() => {
          miss = 5;
          finish(w, null);
        }, LIVE_TAKE_MAX_MS);
        waiting.push(w);
        if (ready) send({ type: "input_audio_buffer.commit", event_id: w.id });
        else pending.push({ commit: w.id });
      }),
    clear: () => {
      if (closed || problem !== null) return;
      // (what the service wrote down by itself meanwhile is dropped with it)
      if (!waiting.length) consumed = items.length;
      if (ready) send({ type: "input_audio_buffer.clear", event_id: "jf_clear" });
      else {
        // Only the sound after the last turn's end is dropped.
        let last = -1;
        pending.forEach((p, i) => {
          if (!(p instanceof Int16Array)) last = i;
        });
        pending = pending.slice(0, last + 1);
        pendingSamples = pending.reduce((n, p) => (p instanceof Int16Array ? n + p.length : n), 0);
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
    report: () => ({ ...said }),
  };
}
