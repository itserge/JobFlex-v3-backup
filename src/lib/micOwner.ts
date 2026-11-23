// ONE MICROPHONE AT A TIME (2026-11-23; the Business Advisor's stage 6 — its prompt: the Advisor and the AI Operator
// must not "compete for the microphone" or "share unintended transcripts"). JobFlex has several things that listen:
// the AI Operator and Deck Studio's voice (components/v3/deck-voice/use-deck-speech), the Operator's live call
// (components/v3/assistant/use-operator-call), the AI desk practice call (components/v3/ai-desk/desk-test) and the
// Business Advisor's recording (components/v3/advisor/use-advisor-mic). Until now nothing knew of the others.
//
// The rule is small on purpose, so it cannot break the tools that were here first — they only ANNOUNCE:
//   · A tool that holds a stream says so once, with the stream (`noteMic`): the microphone counts as held exactly as
//     long as that stream has a live track. There is no release call to forget.
//   · A tool that listens without a stream of its own (the browser's speech recognition) holds it for as long as it
//     says it is listening (`holdMic`), and lets go in the cleanup React always runs.
//   · A newcomer that is polite asks first (`micHeldBy`) and listens for others arriving (`MIC_EVENT`). The Advisor
//     does both: it will not start while another tool is listening, and it stops its own recording when one starts.
// Browser only; on the server every function is a no-op.

type Holder = { who: string; stream: MediaStream | null; on: boolean };

const KEY = "__jobflexMic";
/** Fired on `window` when a tool takes the microphone. `detail.who` is its name. */
export const MIC_EVENT = "jobflex:mic";

function holders(): Holder[] | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { [KEY]?: Holder[] };
  return (w[KEY] ??= []);
}

function live(h: Holder): boolean {
  if (!h.on) return false;
  if (!h.stream) return true;
  try {
    return h.stream.getTracks().some((t) => t.readyState === "live");
  } catch {
    return false;
  }
}

function announce(who: string): void {
  try {
    window.dispatchEvent(new CustomEvent(MIC_EVENT, { detail: { who } }));
  } catch {
    /* an old browser without CustomEvent: the others simply are not told */
  }
}

/** The name of a tool listening right now — other than `me` — or null when the microphone is free. */
export function micHeldBy(me?: string): string | null {
  const list = holders();
  if (!list) return null;
  for (let i = list.length - 1; i >= 0; i--) if (!live(list[i])) list.splice(i, 1);
  return list.find((h) => h.who !== me)?.who ?? null;
}

/** "I have the microphone": said once, right after the browser hands over the stream. Held while a track is live. */
export function noteMic(who: string, stream: MediaStream): void {
  const list = holders();
  if (!list) return;
  list.push({ who, stream, on: true });
  announce(who);
}

/** "I am listening" for a tool with no stream of its own. Returns the letting-go, for an effect's cleanup. */
export function holdMic(who: string): () => void {
  const list = holders();
  if (!list) return () => {};
  const h: Holder = { who, stream: null, on: true };
  list.push(h);
  announce(who);
  return () => {
    h.on = false;
  };
}
