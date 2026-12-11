// HOW LOUD THE MICROPHONE IS, RIGHT NOW (2026-12-10; the owner: "the voice lines that indicate that the voice is being
// recorded … like volume indicator kind of, when I speak the line becomes longer like other voices have"). The level
// meter that already listens for speech and the pause after it (components/v3/deck-voice/use-deck-speech) notes each
// reading here; a screen draws it. Nothing is recorded or sent: one number, and when it was read. Browser only.

let level = 0;
let readAt = 0;
/** A reading older than this is not "now": the microphone has gone, or its meter cannot read. */
const STALE_MS = 400;

/** The meter's reading (RMS of the samples, 0–1). */
export function noteLevel(rms: number): void {
  level = Number.isFinite(rms) && rms > 0 ? rms : 0;
  readAt = typeof performance !== "undefined" ? performance.now() : 0;
}

/** The latest reading, or null when there is none to draw (no meter, or none for a moment). */
export function micLevel(): number | null {
  if (!readAt || typeof performance === "undefined" || performance.now() - readAt > STALE_MS) return null;
  return level;
}
