"use client";
// THE OPERATOR'S "ONE SEC." (2026-11-22). On a spoken turn the wait for a look-up is never silent: the moment the
// look-up starts it says a word or two (lib/assistant/stream ACK_LINES), in the shop's own voice. The clips are made
// ahead — when the microphone first comes on — so the words sound at once instead of after the voice has been made;
// one that is not ready yet is simply made then. Kept for the visit (this tab), never asked for twice.
import { ACK_LINES } from "@/lib/assistant/stream";

const clips = new Map<string, string>();
const asked = new Set<string>();
let said = 0;

/** Make the clips now (the microphone came on). Does nothing where a clip was already asked for. */
export function prepareAcks(speakUrl = "/api/assistant/speak"): void {
  if (typeof window === "undefined") return;
  for (const text of ACK_LINES) {
    if (asked.has(text)) continue;
    asked.add(text);
    void fetch(speakUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then((blob) => {
        if (blob.size) clips.set(text, URL.createObjectURL(blob));
      })
      // Not made (no voice here, a busy hour): asked again the next time the microphone comes on.
      .catch(() => asked.delete(text));
  }
}

/** The next thing to say — never the same twice in a row — and its clip when it is ready. */
export function nextAck(): { text: string; clip: string | null } {
  const text = ACK_LINES[said++ % ACK_LINES.length];
  return { text, clip: clips.get(text) ?? null };
}
