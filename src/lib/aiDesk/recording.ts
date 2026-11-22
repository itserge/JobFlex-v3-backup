// A CALL'S RECORDING, PLAYED FROM JOBFLEX — pure, browser-safe.
//
// Owner, 2026-11-22, opening a call on the Calls page: the browser put up "Sign in — https://api.twilio.com" with a
// username and a password box. The page played the recording straight from Twilio's address (AiPhoneCall.recordingUrl),
// and Twilio asks for the ACCOUNT's own sign-in before it plays one — so every call with a recorded message showed
// Twilio's box to whoever opened it, and no recording could be heard. The page now plays `/api/phone/recording/<call>`:
// JobFlex checks the reader's session and company, fetches the recording itself with the account's access, and hands
// the audio over. Twilio's address — and its sign-in — never reach a browser.

/** The page's own address for a call's recording. */
export const recordingPath = (callId: string): string => `/api/phone/recording/${encodeURIComponent(callId)}`;

/**
 * A stored recording address, checked before JobFlex's Twilio access is sent to it: https, Twilio's API host (its
 * regional ones too), THIS account's Recordings, an .mp3 — nothing else. Null for anything that is not that, so a row
 * holding some other address can never draw the account's credentials out. Returns the host and the path to ask for.
 */
export function twilioRecording(url: string | null | undefined, accountSid: string): { origin: string; path: string; sid: string } | null {
  if (!url || !/^AC[0-9a-f]{32}$/.test(accountSid)) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.port || u.username || u.password || u.search || u.hash) return null;
  if (!/^api(\.[a-z0-9-]+){0,2}\.twilio\.com$/.test(u.hostname)) return null;
  const m = /^\/2010-04-01\/Accounts\/(AC[0-9a-f]{32})\/Recordings\/(RE[0-9a-f]{32})\.mp3$/.exec(u.pathname);
  if (!m || m[1] !== accountSid) return null;
  return { origin: `https://${u.hostname}`, path: u.pathname, sid: m[2] };
}

/**
 * The bytes a player asks for (`Range: bytes=0-`, `bytes=100-199`, `bytes=-500`) of a file `size` long. Null: no
 * range asked — send it whole. "unsatisfiable": a range outside the file (416). Safari will not play audio from an
 * address that does not answer ranges, and Twilio's own answer has none — so the whole file is fetched and cut here.
 */
export function byteRange(header: string | null | undefined, size: number): { start: number; end: number } | "unsatisfiable" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (size <= 0) return "unsatisfiable";
  if (m[1] === "") {
    const last = Number(m[2]);
    if (!(last > 0)) return "unsatisfiable";
    return { start: Math.max(0, size - last), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return "unsatisfiable";
  return { start, end };
}

/** Longer than any message the desk records (3 minutes is well under 2 MB); a guard, not a setting. */
export const RECORDING_MAX_BYTES = 30 * 1024 * 1024;
