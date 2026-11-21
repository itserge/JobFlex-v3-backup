// WOOD STUDIO · LENGTHS, BOARD FEET AND WORDS (2026-11-20). Every length inside lib/wood is a number of INCHES — a shop
// in the US measures in inches and sixteenths, lumber is sold by the board foot (144 cubic inches), and a design that
// kept feet in one place and inches in another would be wrong in the cut list first. Pure: the browser and the server
// both run it.

/** The saw's kerf a cut list starts from: a full-kerf 10 in. blade removes 1/8 in. (thin-kerf: 3/32). Editable per shop. */
export const KERF_DEFAULT_IN = 0.125;

export function roundTo(x: number, places = 4): number {
  const k = 10 ** places;
  return Math.round(x * k) / k;
}

/** To the nearest step (a sixteenth unless told otherwise). */
export function snap(x: number, step = 1 / 16): number {
  return Math.round(x / step) * step;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** 34.5 → "34 1/2"; 0.75 → "3/4"; 3 → "3". Rounded to the nearest 1/denom. */
export function fmtFrac(x: number, denom = 16): string {
  if (!Number.isFinite(x)) return "—";
  const neg = x < 0;
  const n = Math.round(Math.abs(x) * denom);
  const whole = Math.floor(n / denom);
  const part = n % denom;
  if (!part) return `${neg && whole ? "-" : ""}${whole}`;
  const g = gcd(part, denom);
  const frac = `${part / g}/${denom / g}`;
  return `${neg ? "-" : ""}${whole ? `${whole} ${frac}` : frac}`;
}

/** 34.5 → `34 1/2"`. */
export function fmtIn(x: number, denom = 16): string {
  return `${fmtFrac(x, denom)}"`;
}

/** 74 → `6' 2"`; under two feet stays in inches. */
export function fmtFtIn(x: number): string {
  if (!Number.isFinite(x)) return "—";
  if (Math.abs(x) < 24) return fmtIn(x);
  const total = Math.round(x * 16) / 16;
  const ft = Math.floor(total / 12);
  const inch = total - ft * 12;
  return inch ? `${ft}' ${fmtIn(inch)}` : `${ft}'`;
}

/** Thickness × width × length, the order a cut list is read in. */
export function fmtDims(t: number, w: number, l: number): string {
  return `${fmtIn(t)} × ${fmtIn(w)} × ${fmtIn(l)}`;
}

/**
 * What a person types for a length → inches, or null when it is not a length. Reads: `34 1/2`, `34.5`, `3/4`,
 * `6'`, `6' 2 1/2"`, `6ft 2in`, `19mm`, `1.2 m`, `45 cm`. A bare number is inches.
 */
export function parseLen(text: string | number | null | undefined): number | null {
  if (typeof text === "number") return Number.isFinite(text) && text >= 0 ? text : null;
  const raw = (text ?? "").toString().trim().toLowerCase().replace(/[”″]/g, '"').replace(/[’′]/g, "'").replace(/,/g, ".");
  if (!raw) return null;
  const metric = raw.match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m)$/);
  if (metric) {
    const v = Number(metric[1]);
    return metric[2] === "mm" ? v / 25.4 : metric[2] === "cm" ? v / 2.54 : v / 0.0254;
  }
  const mixed = (s: string): number | null => {
    const t = s.trim();
    if (!t) return 0;
    const m = t.match(/^(?:(\d+(?:\.\d+)?)\s*)?(?:(\d+)\s*\/\s*(\d+))?$/);
    if (!m || (m[1] === undefined && m[2] === undefined)) return null;
    const whole = m[1] !== undefined ? Number(m[1]) : 0;
    const frac = m[2] !== undefined ? (Number(m[3]) ? Number(m[2]) / Number(m[3]) : NaN) : 0;
    const v = whole + frac;
    return Number.isFinite(v) ? v : null;
  };
  const feet = raw.match(/^(.*?)(?:'|ft|feet|foot)\s*(.*)$/);
  if (feet) {
    const f = mixed(feet[1]);
    const i = mixed(feet[2].replace(/("|in\.?|inch(?:es)?)\s*$/, ""));
    return f === null || i === null ? null : f * 12 + i;
  }
  const v = mixed(raw.replace(/("|in\.?|inch(?:es)?)\s*$/, ""));
  return v;
}

/** Board feet of one piece (or `qty` of them): thickness × width × length in inches, over 144. */
export function boardFeet(t: number, w: number, l: number, qty = 1): number {
  return (t * w * l * qty) / 144;
}

/** Square feet of a face. */
export function sqFt(w: number, l: number): number {
  return (w * l) / 144;
}

export function money(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  const neg = x < 0;
  const cents = Math.round(Math.abs(x) * 100);
  const whole = Math.floor(cents / 100).toLocaleString("en-US");
  const rest = cents % 100;
  return `${neg ? "−" : ""}$${whole}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

/** 0.384 → "38.4%"; a whole percent prints without the decimal. */
export function pctWords(x: number, places = 1): string {
  if (!Number.isFinite(x)) return "—";
  const v = roundTo(x * 100, places);
  return `${Number.isInteger(v) ? v : v.toFixed(places)}%`;
}

/** 200 → "3 h 20 min"; 45 → "45 min"; 480 → "8 h". */
export function minutesWords(min: number): string {
  if (!Number.isFinite(min)) return "—";
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Hours with one decimal — what a labor line is priced by. */
export function hoursOf(min: number): number {
  return roundTo(min / 60, 2);
}

// ── Rough lumber, by the quarter ─────────────────────────────────────────────────────────────────────────────────
// Hardwood is sold rough by the quarter inch: 4/4 is 1 in. as sawn. Jointing one face flat and planing the other
// parallel takes about a quarter inch in all, so the trade's working yields are 4/4 → 3/4, 5/4 → 1, 6/4 → 1 1/4,
// 8/4 → 1 3/4 (the NHLA surfaced sizes are 13/16 and 1 3/4 for 4/4 and 8/4 S2S). The allowance is the shop's to change.

export const MILLING_ALLOWANCE_IN = 0.25;

export type Quarter = { label: string; roughIn: number };

export const QUARTERS: readonly Quarter[] = [
  { label: "4/4", roughIn: 1 },
  { label: "5/4", roughIn: 1.25 },
  { label: "6/4", roughIn: 1.5 },
  { label: "8/4", roughIn: 2 },
  { label: "10/4", roughIn: 2.5 },
  { label: "12/4", roughIn: 3 },
  { label: "16/4", roughIn: 4 },
];

/** The thinnest rough stock a finished thickness can be milled from; null when it is past 16/4 (laminate it). */
export function quarterFor(finalThicknessIn: number, allowanceIn = MILLING_ALLOWANCE_IN): Quarter | null {
  return QUARTERS.find((q) => q.roughIn - allowanceIn >= finalThicknessIn - 1e-6) ?? null;
}

/** What a rough thickness is called: 1 → "4/4"; 1.75 → `1 3/4"`. */
export function quarterLabel(roughIn: number): string {
  return QUARTERS.find((q) => Math.abs(q.roughIn - roughIn) < 0.01)?.label ?? fmtIn(roughIn);
}

/** A short id for rows made in the browser (parts, machines, stock): not a secret, only unique on the page. */
export function shortId(prefix = ""): string {
  const r = Math.random().toString(36).slice(2, 10);
  return `${prefix}${Date.now().toString(36)}${r}`;
}
