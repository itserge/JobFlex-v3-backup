// WHAT A SPEECH MODEL HEARD, MADE READY (2026-11-16): one place for what the server's ears (api/assistant/transcribe)
// and the streaming ears (components/v3/deck-voice/stream-ears) both clean up — the words a model makes out of a room
// with nobody talking in it, never a request, and spoken addresses written the way the Operator reads them
// (lib/assistant/address). Pure: the page uses it too.
import { tidySpokenAddress } from "@/lib/assistant/address";

/** What a speech model says to a room with nobody talking in it — never a request. ("Okay" and "bye" are left
 *  alone: one says yes to a read-back, the other ends a live conversation.) */
export const MADE_UP = /^(thank you( (so much|very much))?|thanks( for watching)?|thank you for watching|you|hmm+|uh+|um+|please subscribe|subtitles by .*|\.+|♪+)[.!?\s]*$/i;

/** Letters that aren't the Latin alphabet — an English word written in another script ("Президеншиал руф"). */
export const OTHER_SCRIPT = /[\u0400-\u04FF\u0590-\u06FF\u0900-\u0DFF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;

/** A finished piece of speech as the Operator should get it, or "" for room noise a model made words out of. */
export function cleanHeard(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t || MADE_UP.test(t)) return "";
  return tidySpokenAddress(t);
}
