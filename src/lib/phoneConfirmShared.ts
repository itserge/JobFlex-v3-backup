// THE OWNER'S MOBILE PHONE, CONFIRMED BEFORE WORK (owner, 2026-12-10) — the pure half: the words, the countries of the
// window's picker and how a typed number becomes E.164. Imported by the window (browser) and by the server (lib/phoneConfirm,
// actions/phoneConfirm, lib/phoneGate), so nothing here reads a database or a request.

/** What every refused write says while the phone is owed (lib/phoneGate). */
export const PHONE_FIRST = "Confirm your phone first";

/** "Send again" waits this long after a code went out (the sign-up's own 30 s). */
export const PHONE_RESEND_MS = 30_000;
/** Wrong codes before the code is spent and a new one is needed. */
export const PHONE_MAX_TRIES = 5;
/** A code lives this long (Twilio Verify's own ten minutes). */
export const PHONE_CODE_MS = 10 * 60_000;

export interface PhoneCountry {
  /** ISO 3166 code: the picker's value. */
  iso: string;
  name: string;
  /** The country calling code, digits only. */
  dial: string;
  /** The national number's length, digits, without the country code or a trunk 0. */
  min: number;
  max: number;
  /** The picker's example. */
  example: string;
}

/** The picker's countries — the United States first and chosen by default. */
export const PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { iso: "US", name: "United States", dial: "1", min: 10, max: 10, example: "(555) 123-4567" },
  { iso: "CA", name: "Canada", dial: "1", min: 10, max: 10, example: "(555) 123-4567" },
  { iso: "MX", name: "Mexico", dial: "52", min: 10, max: 10, example: "55 1234 5678" },
  { iso: "GB", name: "United Kingdom", dial: "44", min: 10, max: 10, example: "7400 123456" },
  { iso: "IE", name: "Ireland", dial: "353", min: 9, max: 9, example: "85 012 3456" },
  { iso: "AU", name: "Australia", dial: "61", min: 9, max: 9, example: "412 345 678" },
  { iso: "NZ", name: "New Zealand", dial: "64", min: 8, max: 10, example: "21 123 4567" },
  { iso: "DE", name: "Germany", dial: "49", min: 10, max: 11, example: "1512 3456789" },
  { iso: "FR", name: "France", dial: "33", min: 9, max: 9, example: "6 12 34 56 78" },
  { iso: "ES", name: "Spain", dial: "34", min: 9, max: 9, example: "612 34 56 78" },
  { iso: "IT", name: "Italy", dial: "39", min: 9, max: 10, example: "312 345 6789" },
  { iso: "NL", name: "Netherlands", dial: "31", min: 9, max: 9, example: "6 12345678" },
  { iso: "PL", name: "Poland", dial: "48", min: 9, max: 9, example: "512 345 678" },
  { iso: "UA", name: "Ukraine", dial: "380", min: 9, max: 9, example: "50 123 4567" },
  { iso: "IL", name: "Israel", dial: "972", min: 9, max: 9, example: "50 123 4567" },
  { iso: "BR", name: "Brazil", dial: "55", min: 10, max: 11, example: "11 91234 5678" },
  { iso: "IN", name: "India", dial: "91", min: 10, max: 10, example: "81234 56789" },
  { iso: "PH", name: "Philippines", dial: "63", min: 10, max: 10, example: "905 123 4567" },
];

export const DEFAULT_PHONE_COUNTRY = "US";

export const phoneCountry = (iso: string | null | undefined): PhoneCountry =>
  PHONE_COUNTRIES.find((c) => c.iso === (iso ?? "").toUpperCase()) ?? PHONE_COUNTRIES[0];

// The +1 area codes that are not the United States or Canada (lib/phone's own list): a number there has its own country.
const NOT_US_CA = new Set(["242", "246", "264", "268", "284", "345", "441", "473", "649", "658", "664", "721", "758", "767", "784", "809", "829", "849", "868", "869", "876", "900"]);

export type ParsedPhone = { ok: true; e164: string } | { ok: false; error: string };

/** The number typed under the chosen country → E.164, or the words that say what is wrong with it. A number typed with
 *  its own "+" and country code wins over the picker. */
export function parsePhone(isoRaw: string | null | undefined, typed: string | null | undefined): ParsedPhone {
  const raw = (typed ?? "").trim();
  if (!raw) return { ok: false, error: "Enter your mobile number" };
  if (/[a-z]/i.test(raw)) return { ok: false, error: "Enter a mobile number without letters or an extension" };
  let digits = raw.replace(/\D/g, "");
  let c = phoneCountry(isoRaw);
  if (raw.startsWith("+")) {
    const byCode = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((x) => digits.startsWith(x.dial));
    if (!byCode) return { ok: false, error: "We can't text that country yet. Use a US or Canadian mobile, or pick the country from the list." };
    if (byCode.dial !== c.dial) c = byCode;
    digits = digits.slice(c.dial.length);
  } else if (c.dial === "1" && digits.length === 11 && digits.startsWith("1")) {
    digits = digits.slice(1);
  } else if (c.dial !== "1" && digits.startsWith(c.dial) && digits.length - c.dial.length >= c.min) {
    digits = digits.slice(c.dial.length);
  }
  if (c.dial !== "1" && digits.startsWith("0")) digits = digits.slice(1); // the trunk 0 a local number is dialled with
  if (digits.length < c.min) return { ok: false, error: "That number is too short. Check it." };
  if (digits.length > c.max) return { ok: false, error: "That number is too long. Check it." };
  if (c.dial === "1") {
    const m = /^([2-9]\d{2})([2-9]\d{2})\d{4}$/.exec(digits);
    if (!m) return { ok: false, error: `That isn't a valid ${c.name === "Canada" ? "Canadian" : "US"} number. Check it.` };
    if (NOT_US_CA.has(m[1])) return { ok: false, error: "That number isn't in the US or Canada. Pick its country from the list." };
  }
  return { ok: true, e164: `+${c.dial}${digits}` };
}

/** "+1 (202) 555-0123" for a US/Canadian number, "+44 7400 123456" otherwise — what the window and Settings show. */
export function showPhone(e164: string | null | undefined): string {
  const v = (e164 ?? "").trim();
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(v);
  if (us) return `+1 (${us[1]}) ${us[2]}-${us[3]}`;
  const c = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((x) => v.startsWith(`+${x.dial}`));
  return c ? `+${c.dial} ${v.slice(c.dial.length + 1)}` : v;
}

/** The last four digits, for logs: never a whole number. */
export const phoneTail = (e164: string): string => `…${e164.slice(-4)}`;
