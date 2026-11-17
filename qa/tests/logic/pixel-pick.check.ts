// One Pixel per browser (lib/ads/pixelPick, 2026-11-17 — multi-account plan part 3): pickPixel and the plain script
// the layout runs (PIXEL_PICK_JS) agree on every case, and the snippet keeps Meta's loader and one init.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/pixel-pick.check.ts
import { PIXEL_PICK_JS, pickPixel, pixelSnippet } from "../../../src/lib/ads/pixelPick";
import type { PixelMap } from "../../../src/lib/ads/pixelMap";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};

const DECK = "1086396204114658";
const HVAC = "2222222222222222";
const ROOF = "3333333333333333";
const OTHER = "4444444444444444";
const M: PixelMap = { d: DECK, w: { hvac: HVAC, heating: HVAC, roof: ROOF, roofing: ROOF, deck: DECK }, c: { "220001": HVAC, "990001": OTHER } };
const ft = (o: object) => encodeURIComponent(JSON.stringify({ v: 1, t: 1, path: "/", ref: null, utm: {}, ids: {}, word: null, clicks: [], fbclid: null, ...o }));

/** The layout's script, run with a stand-in document and location. */
function runJs(map: PixelMap, cookie: string | null, search: string): string {
  const fn = new Function("M", "document", "location", `${PIXEL_PICK_JS}; return px;`);
  return fn(map, { cookie: cookie ? `a=1; jf_ft=${cookie}; b=2` : "a=1" }, { search });
}

const cases: Array<[string, string | null, string, string]> = [
  ["no first ad, no ad on the link → the Deck Pixel", null, "", DECK],
  ["HVAC landing link → HVAC's", null, "?tool=hvac", HVAC],
  ["…by its trade word too", null, "?industry=heating", HVAC],
  ["Meta's campaign id beats the word", null, "?tool=roof&jf_c=220001", HVAC],
  ["an unknown campaign falls back to the word", null, "?tool=roof&jf_c=123456", ROOF],
  ["an unknown word → the Deck Pixel", null, "?tool=plumbing", DECK],
  ["a product with no account of its own → the Deck Pixel", null, "?tool=fence", DECK],
  ["first ad HVAC, now on a Deck ad → still HVAC's", ft({ word: "hvac", ids: { campaign: "220001" } }), "?tool=deck", HVAC],
  ["first ad HVAC by word, a plain page later → HVAC's", ft({ word: "hvac" }), "", HVAC],
  ["first ad with no product, now a Roof link → the Deck Pixel (the first ad decides)", ft({ utm: { utm_source: "fb" } }), "?tool=roof", DECK],
  ["a broken first-ad cookie → read as no first ad (the link)", "%7Bbroken", "?tool=roof", ROOF],
  ["upper-case word", null, "?tool=HVAC", HVAC],
  ["a campaign of another account's Pixel", ft({ ids: { campaign: "990001" }, word: "deck" }), "", OTHER],
];
for (const [name, cookie, search, want] of cases) {
  const ts = pickPixel(M, cookie, search);
  const js = runJs(M, cookie, search);
  check(name, ts === want && js === want, { ts, js, want });
}

const snip = pixelSnippet(DECK);
check("snippet: Meta's loader, word for word", snip.includes("'https://connect.facebook.net/en_US/fbevents.js'") && snip.includes("n.callMethod.apply(n,arguments):n.queue.push(arguments)"));
check("snippet: exactly one init and one PageView", (snip.match(/fbq\('init'/g) ?? []).length === 1 && (snip.match(/fbq\('track', 'PageView'\)/g) ?? []).length === 1);
check("snippet: the default Pixel written in, a bad one refused", snip.includes(`d:'${DECK}'`) && pixelSnippet("x';alert(1);//").includes("d:''"));
check("snippet: a browser with no first ad and no ad link needs no map (no fetch)", /if\(!need\|\|typeof fetch!=='function'\)\{go\(D\);return;\}/.test(snip));

console.log(bad ? `\n${bad} FAILED` : "\nall good");
process.exit(bad ? 1 : 0);
