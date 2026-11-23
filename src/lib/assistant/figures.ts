// SPOKEN NUMBERS AS FIGURES — the voice server's own `figures` (voice/call.mjs), in the app's language. A realtime
// voice mishears numbers its own way and a speech-to-text model writes them its own way ("three hundred second
// street" for 302nd Street, "one four one zero three" for 14103): the written version, with its numbers as figures,
// is the second opinion the desk's calls were fixed with on 2026-11-22 — and the Operator's live voice line gets the
// same (lib/assistant/liveCall liveNote). The voice server is deployed on its own and cannot import from here, so
// this is a copy: qa/tests/logic/assistant-live-call.check.ts holds the two to the same answers.
const ONES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS: Record<string, number> = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINALS: Record<string, number> = {
  first: 1, second: 2, seconds: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30,
  fortieth: 40, fiftieth: 50, sixtieth: 60, seventieth: 70, eightieth: 80, ninetieth: 90, hundredth: 100,
};
const CARDINAL_WORD = `(?:${[...Object.keys(ONES), ...Object.keys(TEENS), ...Object.keys(TENS), "zero", "oh", "hundred", "and"].join("|")})`;
const STREET_WORD = "(?:street|st|avenue|ave|place|pl|drive|dr|road|rd|way|court|ct|lane|ln|boulevard|blvd|circle|terrace|parkway)";
const ORDINAL_PHRASE = new RegExp(`\\b((?:${CARDINAL_WORD}[\\s-]+)*)(${Object.keys(ORDINALS).join("|")})\\b(?=(\\s+${STREET_WORD}\\b)?)`, "gi");
/** "200 second", "300 2nd", "100 twelfth" — where a street, a direction or the end of the sentence follows (never "200 second-hand", "200 square feet"). */
const HUNDRED_AND_ORDINAL = new RegExp(`\\b([1-9])00(?:th)?[\\s-]+(${Object.keys(ORDINALS).filter((w) => w !== "hundredth").join("|")}|\\d{1,2}(?:st|nd|rd|th))\\b(?=\\s+(?:${STREET_WORD}|north|south|east|west|northeast|northwest|southeast|southwest|ne|nw|se|sw)\\b|\\s*[,.;!?]|\\s*$)`, "gi");
const suffix = (n: number): string => (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
/** "three hundred" + "second" → 302; "one sixty" + "fourth" → 164; "two" + "twelfth" → 212. null = not a street number. */
function ordinalValue(words: string[], ordinal: string): number | null {
  const last = ORDINALS[ordinal.toLowerCase()];
  if (last === 100) return words.length === 1 && ONES[words[0]] ? ONES[words[0]] * 100 : null; // "nine hundredth"
  let hundreds = 0;
  let rest = words;
  const at = words.indexOf("hundred");
  if (at >= 0) {
    if (at > 1 || (at === 1 && !ONES[words[0]])) return null;
    hundreds = (at === 1 ? ONES[words[0]] : 1) * 100;
    rest = words.slice(at + 1);
  } else if (words.length && ONES[words[0]] && (words.length > 1 || last >= 10)) {
    // "one sixty-fourth", "two twelfth", "three oh second": the first figure is the hundreds.
    hundreds = ONES[words[0]] * 100;
    rest = words.slice(1);
  }
  let tens = 0;
  if (rest.length === 1 && TENS[rest[0]] && last < 10) tens = TENS[rest[0]];
  else if (rest.length === 1 && (rest[0] === "oh" || rest[0] === "zero") && last < 10) tens = 0;
  else if (rest.length) return null;
  return hundreds + tens + last;
}
/** A caller's written words with their numbers as figures: numbered streets ("302nd Street"), and digits said one by one ("14103"). */
export function figures(text: string): string {
  // "200 Second Street", "200 2nd St", "200 seconds" — the hundreds in figures and the rest in a word is what the
  // transcriber writes for "two hundred second" when it takes the first words for a number of their own (the owner's
  // real call on build 4, 2026-11-22: the desk read his 202nd Street back as 200). One street number.
  let out = String(text || "").replace(HUNDRED_AND_ORDINAL, (whole: string, hundreds: string, ordinal: string) => {
    const word = ordinal.toLowerCase();
    const rest = ORDINALS[word] ?? Number.parseInt(word, 10);
    if (!Number.isFinite(rest) || rest < 1 || rest > 99) return whole;
    const n = Number(hundreds) * 100 + rest;
    return `${n}${suffix(n)}`;
  });
  out = out.replace(ORDINAL_PHRASE, (whole: string, before: string, ordinal: string, street: string | undefined) => {
    // The number words before the ordinal, each with where it starts: a house number said just before the street
    // ("one two one zero three two hundred second street") is not part of the street's number — the longest run that
    // reads as one is taken, and what stands before it is left as it was.
    const found = [...before.matchAll(/[a-z]+/gi)].map((m) => ({ word: m[0].toLowerCase(), at: m.index ?? 0 }));
    for (let k = 0; k <= found.length; k++) {
      const words = found.slice(k).map((f) => f.word).filter((w) => w !== "and");
      const n = ordinalValue(words, ordinal);
      // A lone "second" or "first" is a word, not a street — unless a street follows it, or hundreds come before it.
      if (n === null || (!street && n < 100)) continue;
      return `${before.slice(0, k < found.length ? found[k].at : before.length)}${n}${suffix(n)}`;
    }
    return whole;
  });
  // "one-four-one-zero-three", "1-4-1-0-3", "three, zero, two": figures said one at a time are one number.
  out = out.replace(/\b(?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d)(?:[\s,-]+|\b(?=\W|$))){3,}/gi, (run: string) => {
    const tail = /[\s,-]+$/.exec(run)?.[0] ?? "";
    const digits = run.toLowerCase().split(/[\s,-]+/).filter(Boolean).map((w) => (w === "oh" || w === "zero" ? "0" : String(ONES[w] ?? w))).join("");
    return digits + tail;
  });
  return out;
}

/**
 * A street written down as a round hundred — "200th Street" — is how "two hundred second Street" (202nd) comes out of
 * a transcriber that drops the last word (the owner's own address on a real call to the desk, 2026-11-22; a practice
 * conversation with the Operator's live voice the same night followed a written "300th" three times). Neither the ear
 * nor the written version settles it; a question does. The hundred (200), or 0. As voice/call.mjs roundHundredStreet.
 */
export function roundHundredStreet(text: string): number {
  const m = new RegExp(`\\b([1-9])00(?:th)?\\s+${STREET_WORD}\\b`, "i").exec(String(text || ""));
  return m ? Number(m[1]) * 100 : 0;
}
export const DIGIT_WORD = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"] as const;
