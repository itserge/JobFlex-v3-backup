// The person's one Pixel (lib/ads/pixelPick, 2026-11-18 — owner: every landing its own Pixel, every event of the person
// to it alone): pickPixel and the plain script the layout runs (PIXEL_PICK_JS) agree on every case, and the snippet
// keeps Meta's loader, one init and an addressed PageView.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/pixel-pick.check.ts
import { PIXEL_PICK_JS, pickPixel, pixelSnippet, type PixelPick } from "../../../src/lib/ads/pixelPick";
import type { PixelMap } from "../../../src/lib/ads/pixelMap";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};

const DECK = "1086396204114658";
const HVAC = "1479890520906247";
const ROOF = "4531679817160985";
const SECOND = "3175660096099820";
const OFF = "9999999999999999"; // a Pixel switched off in the panel
const F = DECK;
const M: PixelMap = {
  d: DECK,
  w: { hvac: HVAC, heating: HVAC, roofing: ROOF, roof: ROOF, roofer: ROOF, "kitchen & bath": "1142611684804480", "kitchen-bath": "1142611684804480", remodeler: "1142611684804480", decking: DECK, "jobflex-ads": SECOND },
  p: [DECK, HVAC, ROOF, "1142611684804480", SECOND],
  c: {},
};

/** The layout's script function, run as the browser runs it. */
function runJs(map: PixelMap | null, cookie: string | null, search: string, path: string, hint: string | null): PixelPick {
  const fn = new Function("M", "C", "S", "P", "H", "F", `${PIXEL_PICK_JS}; return jfPick(M, C, S, P, H, F);`);
  return fn(map, cookie, search, path, hint, F);
}

type Case = [string, PixelMap | null, string | null, string, string, string | null, Partial<PixelPick>];
const cases: Case[] = [
  ["first visit, main page → default, bound", M, null, "", "/", null, { px: DECK, bind: DECK }],
  ["first visit, roofing landing → roofing, bound", M, null, "?industry=roofing", "/", null, { px: ROOF, bind: ROOF }],
  ["…by an alias", M, null, "?industry=Roofers".toLowerCase().replace("roofers", "roofer"), "/", null, { px: ROOF, bind: ROOF }],
  ["…by ?trade=", M, null, "?trade=heating", "/", null, { px: HVAC, bind: HVAC }],
  ["…by ?tool= (no industry)", M, null, "?tool=remodeler", "/", null, { px: "1142611684804480" }],
  ["tool wins over industry (2026-12-08)", M, null, "?industry=hvac&tool=roof", "/", null, { px: ROOF }],
  ["the Deck hero on another account's word → that account's Pixel", M, null, "?industry=decking&tool=jobflex-ads", "/", null, { px: SECOND, bind: SECOND }],
  ["a tool word with no Pixel → the industry's", M, null, "?industry=hvac&tool=crm", "/", null, { px: HVAC }],
  ["bound Deck, ad on the Deck hero with the new word → rebound", M, DECK, "?industry=decking&tool=jobflex-ads&fbclid=x", "/", null, { px: SECOND, bind: SECOND }],
  ["Kitchen & Bath spelt out", M, null, "?industry=Kitchen%20%26%20Bath", "/", null, { px: "1142611684804480" }],
  ["a landing without its own Pixel → default", M, null, "?industry=plumbing", "/", null, { px: DECK, bind: DECK }],
  ["bound roofing, main page, no ad → roofing kept", M, ROOF, "", "/", null, { px: ROOF, bind: null }],
  ["bound roofing, HVAC landing, no ad → roofing kept", M, ROOF, "?industry=hvac", "/", null, { px: ROOF, bind: null }],
  ["bound roofing, HVAC landing with fbclid → HVAC, rebound", M, ROOF, "?industry=hvac&fbclid=IwAR1", "/", null, { px: HVAC, bind: HVAC }],
  ["bound roofing, HVAC landing with utm → HVAC, rebound", M, ROOF, "?industry=hvac&utm_source=fb", "/", null, { px: HVAC, bind: HVAC }],
  ["bound roofing, Meta jf_c on HVAC → HVAC", M, ROOF, "?industry=hvac&jf_c=1202", "/", null, { px: HVAC, bind: HVAC }],
  ["bound roofing, ad to the main page → default, rebound", M, ROOF, "?utm_source=fb", "/", null, { px: DECK, bind: DECK }],
  ["bound roofing, utm on /pricing (not a landing) → roofing kept", M, ROOF, "?utm_source=newsletter", "/pricing", null, { px: ROOF, bind: null }],
  ["bound roofing, register link with utm but no landing → kept", M, ROOF, "?utm_source=fb", "/auth/register", null, { px: ROOF, bind: null }],
  ["an empty utm is no ad", M, ROOF, "?industry=hvac&utm_source=", "/", null, { px: ROOF, bind: null }],
  ["bound Pixel switched off → default, binding kept", M, OFF, "", "/", null, { px: DECK, bind: null }],
  ["the server's word (a company) wins", M, ROOF, "?industry=hvac&fbclid=x", "/dashboard", HVAC, { px: HVAC, bind: HVAC }],
  ["the server's word off → default, still bound", M, null, "", "/dashboard", OFF, { px: DECK, bind: OFF }],
  ["a broken cookie is no binding", M, "12ab", "?industry=roofing", "/", null, { px: ROOF, bind: ROOF }],
  ["no map, bound → the bound Pixel, nothing written", null, ROOF, "?industry=hvac&fbclid=x", "/", null, { px: ROOF, bind: null }],
  ["no map, nothing → the fallback, nothing written", null, null, "?industry=roofing", "/", null, { px: DECK, bind: null }],
  ["no map, the server's word → it", null, null, "", "/dashboard", HVAC, { px: HVAC, bind: HVAC }],
];
for (const [name, map, cookie, search, path, hint, want] of cases) {
  const ts = pickPixel(map, { cookie, search, path, hint }, F);
  const js = runJs(map, cookie, search, path, hint);
  const okTs = Object.entries(want).every(([k, v]) => (ts as unknown as Record<string, unknown>)[k] === v);
  const same = ts.px === js.px && ts.bind === js.bind && ts.why === js.why;
  check(name, okTs && same, { ts, js, want });
}

const snip = pixelSnippet(DECK);
check("snippet: Meta's loader, word for word", snip.includes("'https://connect.facebook.net/en_US/fbevents.js'") && snip.includes("n.callMethod.apply(n,arguments):n.queue.push(arguments)"));
check("snippet: exactly one init, one PageView sent by id", (snip.match(/fbq\('init'/g) ?? []).length === 1 && (snip.match(/fbq\('trackSingle', px, 'PageView'\)/g) ?? []).length === 1 && !/fbq\('track',/.test(snip));
check("snippet: the fallback written in, a bad one refused", snip.includes(`F='${DECK}'`) && pixelSnippet("x';alert(1);//").includes("F=''"));
check("snippet: binds by the jf_px cookie for 30 days", snip.includes("'jf_px='+r.bind+'; path=/; max-age=2592000; samesite=lax'"));
check("snippet: reads the server's <meta name=jf-pixel>", snip.includes(`meta[name="jf-pixel"]`));
check("snippet: counts a landing visit only on /", snip.includes("if(location.pathname==='/'){try{navigator.sendBeacon('/api/pixel-beacon'"));
// A page whose address is its key (lib/keyPages, 2026-11-19 — a roof report buyer's page): Meta is never told it.
{
  const run = (pathname: string, cookie = "", gpc = false) => {
    const loaded: string[] = [];
    const fake = { location: { pathname, search: "", protocol: "https:" }, document: { cookie, querySelector: () => null, createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore: (t: { src?: string }) => loaded.push(String(t.src)) } }] }, sessionStorage: { getItem: () => JSON.stringify({ at: Date.now(), M: { d: DECK, w: {}, p: {} } }), setItem: () => undefined }, navigator: { sendBeacon: () => true, globalPrivacyControl: gpc }, addEventListener: () => undefined, console, fetch: () => Promise.resolve({ ok: false }), setTimeout: () => 0, CustomEvent: class {}, dispatchEvent: () => true } as Record<string, unknown>;
    fake.window = fake;
    // the snippet as a page runs it: every bare name (location, document, the fbq it defines) is the window's
    new Function("window", `with (window) {${snip}}`)(fake);
    return loaded;
  };
  check("snippet: on a roof report buyer's page no Pixel is loaded at all", run("/roof-report/my/abcdefghjkmnpqrstuvwxyz23456").length === 0 && snip.includes('["/roof-report/my/"]'));
  check("snippet: …and on the page that sells the report it is, as on every other page", run("/roof-report").some((src) => src.includes("fbevents.js")) && run("/").some((src) => src.includes("fbevents.js")));
  // CONSENT (owner, 2026-11-30; lib/consent): nothing of Meta's without marketing consent.
  const no = encodeURIComponent(JSON.stringify({ v: 1, at: "", analytics: false, marketing: false }));
  const yes = encodeURIComponent(JSON.stringify({ v: 1, at: "", analytics: true, marketing: true }));
  const loads = (cookie: string, gpc = false) => run("/", cookie, gpc).some((src) => src.includes("fbevents.js"));
  check("snippet: a notice country with no choice loads the Pixel", loads("jf_region=notice"));
  check("snippet: an opt-in country with no choice loads nothing", !loads("jf_region=optin"));
  check("snippet: …and loads it after a yes", loads(`jf_region=optin; jf_consent=${yes}`));
  check("snippet: a refusal loads nothing, in a notice country too", !loads(`jf_region=notice; jf_consent=${no}`));
  check("snippet: Global Privacy Control loads nothing", !loads("jf_region=notice", true));
  check("snippet: …unless the person said yes themselves", loads(`jf_region=notice; jf_consent=${yes}`, true));
  check("snippet: listens for the choice, revokes and grants without a reload", snip.includes("addEventListener('jf:consent'") && snip.includes("fbq('consent','revoke')") && snip.includes("fbq('consent','grant')"));
  check("snippet: no un-gated start", snip.includes("if(jfMk())begin();") && snip.includes("if(done)return;if(!jfMk())"));
  // PAGES FOR PEOPLE WHO ARE NOT OUR OWN VISITORS (owner, 2026-11-30; lib/outsidePages): never, even after a yes.
  const outside = ["/portal/q/abc", "/p/t", "/q/t/deposits", "/w/t", "/b/t", "/c/t", "/l/t", "/s/t", "/buy/t", "/book/acme", "/plan/t", "/request/t", "/home", "/home/k/project/t", "/homeowner/price/roof", "/r/acme", "/influencer/login", "/investors/t"];
  check("snippet: no Pixel on a client's, homeowner's, crew member's or partner's page — with a yes too", outside.every((p) => run(p, `jf_region=notice; jf_consent=${yes}`).length === 0));
  check("snippet: …and our own pages with a like first letter keep it", ["/pricing", "/cost/roof", "/security", "/switch", "/roof-report", "/blog", "/privacy"].every((p) => run(p, "jf_region=notice").some((src) => src.includes("fbevents.js"))));
}

console.log(bad ? `\n${bad} FAILED` : "\nall good");
process.exit(bad ? 1 : 0);
