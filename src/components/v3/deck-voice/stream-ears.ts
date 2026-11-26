// STREAMING EARS (2026-11-16, the owner: "i want it to be instant"): the microphone straight to AssemblyAI over a
// WebSocket, the words coming back while they are said, and the end of each sentence told by the speech model from
// tone and pace — instead of a quiet spell, an upload and a write-down (api/assistant/transcribe). The pass and the
// address come from api/assistant/ears (lib/assistant/streamEars); the audio never passes through JobFlex.
// The microphone is read on the page's one audio context at its own rate and sent as 16 kHz 16-bit PCM, a piece every
// ~85 ms (AssemblyAI asks for 50–100 ms). use-deck-speech decides what the words mean for the conversation; this only
// listens, pauses while the Operator talks, and says when the connection ends — `early` when it never began, so the
// page listens the way it did.

/** What AssemblyAI is sent: 16 kHz (lib/assistant/streamEars EARS_SAMPLE_RATE). */
const TARGET_RATE = 16000;
/** Frames per read of the microphone: ~85 ms at 48 kHz, ~93 ms at 44.1 kHz. */
const FRAMES = 4096;

export type StreamEarsEvents = {
  /** The words of the sentence being said, so far. */
  onPartial: (text: string) => void;
  /** A finished sentence, as the speech model wrote it. */
  onFinal: (text: string) => void;
  /** The connection ended or failed — `early` when it never began. Not called after close(). */
  onClosed: (early: boolean) => void;
};

export type StreamEars = {
  /** Stop sending sound (the Operator is talking); the connection stays open. */
  pause: () => void;
  resume: () => void;
  /** End the session (billing stops) and let the microphone's nodes go. */
  close: () => void;
};

/** Float samples at `fromRate` → 16-bit samples at 16 kHz: each one the average of the samples it covers (a cheap
 *  low-pass, so the high end doesn't fold into speech), the remainder carried into the next read. */
export function makeResampler(fromRate: number, toRate = TARGET_RATE): (input: Float32Array) => Int16Array {
  const step = fromRate / toRate;
  let carry = new Float32Array(0);
  let at = 0;
  return (input) => {
    const buf = new Float32Array(carry.length + input.length);
    buf.set(carry);
    buf.set(input, carry.length);
    const out = new Int16Array(Math.max(0, Math.floor((buf.length - at) / step) + 1));
    let k = 0;
    while (at + step <= buf.length) {
      const i0 = Math.floor(at);
      const i1 = Math.max(i0 + 1, Math.floor(at + step));
      let sum = 0;
      for (let i = i0; i < i1; i++) sum += buf[i];
      const v = Math.max(-1, Math.min(1, sum / (i1 - i0)));
      out[k++] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
      at += step;
    }
    const keep = Math.floor(at);
    carry = buf.slice(keep);
    at -= keep;
    return out.slice(0, k);
  };
}

type Turn = { type?: unknown; transcript?: unknown; utterance?: unknown; end_of_turn?: unknown; turn_order?: unknown };

/** Open the streaming ears on a microphone already granted. The connection starts at once; sound is sent from the
 *  moment AssemblyAI says the session began. */
export function openStreamEars(url: string, stream: MediaStream, ctx: AudioContext, ev: StreamEarsEvents): StreamEars {
  let began = false;
  let closed = false;
  let paused = false;
  /** The last sentence handed on, so a formatted copy of the same turn is not handed on twice. */
  let lastTurn = -1;
  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";
  const resample = makeResampler(ctx.sampleRate);
  const source = ctx.createMediaStreamSource(stream);
  // A ScriptProcessor reads the microphone (every browser has one; a worklet would need its own module file), through a
  // silent gain to the output — Safari reads a node only when it leads somewhere.
  const reader = ctx.createScriptProcessor(FRAMES, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  reader.onaudioprocess = (e) => {
    if (!began || paused || closed || ws.readyState !== WebSocket.OPEN) return;
    const pcm = resample(e.inputBuffer.getChannelData(0));
    if (pcm.length) ws.send(pcm.buffer);
  };
  source.connect(reader);
  reader.connect(mute);
  mute.connect(ctx.destination);

  const letGo = () => {
    reader.onaudioprocess = null;
    for (const n of [source, reader, mute]) {
      try {
        n.disconnect();
      } catch {
        /* not connected */
      }
    }
  };
  const finish = () => {
    if (closed) return;
    closed = true;
    letGo();
    ev.onClosed(!began);
  };

  ws.onmessage = (m) => {
    if (closed || typeof m.data !== "string") return;
    let msg: Turn;
    try {
      msg = JSON.parse(m.data) as Turn;
    } catch {
      return;
    }
    if (msg.type === "Begin") {
      began = true;
      return;
    }
    if (msg.type === "Termination") {
      finish();
      return;
    }
    if (msg.type !== "Turn") return;
    const order = typeof msg.turn_order === "number" ? msg.turn_order : -2;
    if (msg.end_of_turn === true) {
      if (order === lastTurn) return;
      lastTurn = order;
      const text = String((typeof msg.utterance === "string" && msg.utterance) || msg.transcript || "").trim();
      if (text) ev.onFinal(text);
      return;
    }
    const partial = String(msg.transcript ?? "").trim();
    if (partial) ev.onPartial(partial);
  };
  ws.onerror = () => finish();
  ws.onclose = () => finish();

  return {
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
    },
    close: () => {
      if (closed) return;
      closed = true;
      letGo();
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "Terminate" }));
      } catch {
        /* already closing */
      }
      // A moment for the goodbye to go, then the connection closes whatever was said back.
      window.setTimeout(() => {
        try {
          ws.close();
        } catch {
          /* closed */
        }
      }, 300);
    },
  };
}
