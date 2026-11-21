// THE VIEWER'S LINE OF FACTS, HELD TO ONE HEIGHT WHILE ITS NUMBERS RUN (2026-11-20). Pure. Owner: "when I move the
// toggles and the map it's kind of vibrating everything … make it very smooth, not shaking".
//
// The line over the picture — "30'-6\" × 12 ft deck · 375 sq ft · 4 in. high · Treated Southern pine 5/4x6" — wraps
// where the viewer is narrow. A deck dragged wider reads "30 ft", then "30'-6\"", then "31 ft": a character more, a
// character less, and near the end of a line that is one line, two lines, one line — the picture under it jumping by
// a line's height at every half foot. So the line's ROOM is set by the same words with every measure written at its
// widest (this), laid invisibly under the words themselves: the room no longer changes as a number does, only when
// the words do (another decking, a roof added).

/** A height at its widest ("12 ft 11 in."), a length ("30'-11\""), an area ("0,000"). */
const TALL = "00 ft 00 in.";
const LONG = `00'-00"`;
const AREA = "0,000";

/**
 * The facts with every measure at its widest: a height ("4 in. high", "2 ft high", "2 ft 6 in.") as a foot-and-inch
 * height, a length ("30 ft", "30'-6\"") as feet and inches, the area as four digits. Everything else — the decking's
 * name, a roof's pitch, a board's size — is left as it is.
 */
export function steadyFacts(facts: string): string {
  return facts.replace(/(\d+(?:\.\d+)? ft \d+(?:\.\d+)? in\.|\d+(?:\.\d+)? in\.|\d+(?:\.\d+)? ft(?= high))|(\d+'-\d+(?:\.\d+)?"|\d+(?:\.\d+)? ft(?! \d))|\d[\d,]*(?= sq ft)/g, (_m, tall, long) => (tall ? TALL : long ? LONG : AREA));
}
