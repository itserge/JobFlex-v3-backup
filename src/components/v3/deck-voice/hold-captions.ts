// WORDS ON THE SCREEN WHILE THE BUTTON IS HELD (owner, 2026-12-06: "a small message … will fill out the words that I'm
// saying"). Where the browser hears for itself its own guesses show already; where the server writes a hold down
// (use-deck-speech, record mode — an iPhone, and everyone on the Operator's new engine) nothing came back before the
// finger lifted. This has what was said so far written down every second or so, for the eye only.
//
// It can never cost the request itself:
//  · it records on its own — a second recorder on the same microphone; the take that is sent is not touched, cut or read;
//  · what it hears is only shown, never sent as the request;
//  · the server's hourly allowance of listening is the request's first: this takes a part of it and stops (PER_HOUR),
//    and a route that refuses it twice is not asked again for the rest of the visit.

/** A piece of the recording this often; each goes with all those before it (a piece alone is not a file). */
const SLICE_MS = 900;
/** Write-downs in one hold, and in an hour (api/assistant/transcribe allows 200 an hour for a company, requests included). */
const PER_HOLD = 14;
const PER_HOUR = 90;

const sentAt: number[] = [];
let refused = 0;

export type HoldCaptions = {
  /** Where it is written down (the same route the request goes to). */
  url: string;
  /** The language they speak, two letters. */
  language: string;
  /** The recording's type, as the request's own (empty: the browser's choice). */
  type: string;
  /** Somebody is talking: a silent start is not sent. */
  spoke: () => boolean;
  onWords: (text: string) => void;
};

/** Start showing the words of a hold; what it returns stops it (and drops an answer still on its way). */
export function startHoldCaptions(stream: MediaStream, o: HoldCaptions): () => void {
  if (refused >= 2 || typeof MediaRecorder === "undefined") return () => {};
  const chunks: Blob[] = [];
  const line = new AbortController();
  let over = false;
  let out = false;
  let left = PER_HOLD;
  let recorder: MediaRecorder;

  const writeDown = async () => {
    if (over || out || !left || !chunks.length || !o.spoke()) return;
    const now = Date.now();
    while (sentAt.length && now - sentAt[0] > 3_600_000) sentAt.shift();
    if (sentAt.length >= PER_HOUR) return;
    sentAt.push(now);
    left -= 1;
    out = true;
    const upTo = chunks.length;
    try {
      const type = recorder.mimeType || o.type || "audio/mp4";
      const form = new FormData();
      form.append("audio", new Blob(chunks, { type }), `voice.${/mp4|m4a|aac/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm"}`);
      form.append("language", o.language);
      const res = await fetch(o.url, { method: "POST", body: form, signal: line.signal });
      if (!res.ok) refused += 1;
      else {
        const body = (await res.json().catch(() => ({}))) as { text?: unknown };
        if (!over && typeof body.text === "string" && body.text.trim()) o.onWords(body.text.trim());
      }
    } catch {
      /* let go (the line was dropped), or no network: the request itself says so */
    }
    out = false;
    // More was said while that was written down.
    if (chunks.length > upTo && refused < 2) void writeDown();
  };

  try {
    recorder = new MediaRecorder(stream, o.type ? { mimeType: o.type } : undefined);
    recorder.ondataavailable = (e) => {
      if (over || !e.data.size) return;
      chunks.push(e.data);
      void writeDown();
    };
    recorder.start(SLICE_MS);
  } catch {
    return () => {};
  }
  return () => {
    if (over) return;
    over = true;
    line.abort();
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch {
      /* stopped */
    }
  };
}
