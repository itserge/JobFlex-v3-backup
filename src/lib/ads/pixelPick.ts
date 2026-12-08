// THE PERSON'S ONE PIXEL (2026-11-18, owner: "every landing works with its own Pixel, and every event of a person who
// came from that landing goes to it alone — up to StartTrial") — client-safe and pure. lib/ads/pixelMap builds the map
// from Admin → Advertising → Meta accounts on the server; the root layout's Pixel snippet runs PIXEL_PICK_JS (the same
// rule as pickPixel below, written out as plain script because it runs before React), initialises ONLY the Pixel it
// returns and sends every event to it by id (fbq trackSingle). lib/ads/pixelClient sends Lead, CompleteRegistration
// and StartTrial to that same Pixel.
//
// THE RULE (owner, 2026-11-18):
//   · the server knows the person (a signed-in company, a pending sign-up): its Pixel — the page's <meta name="jf-pixel">;
//   · a first visit (no `jf_px` cookie): the Pixel of the link's `?tool=` word, then of the landing's industry
//     (`?industry=` / `?trade=`) — owner, 2026-12-08: an ad account's own word wins over the hero it opens
//     (`?industry=decking&tool=jobflex-ads`: the Deck hero, the Second Ads Account's Pixel), as lib/ads/touch does,
//     else the default — and the person is bound to it for 30 days (`jf_px`, beside jf_attr);
//   · bound already, and this visit is an AD LINK (fbclid, utm_*, Meta's jf_c) to a landing: that landing's Pixel, and the
//     binding moves to it; an ad link to the main page binds the default;
//   · bound already, anything else (moving around the site, a landing opened by hand): the bound Pixel stays.
//   · A bound Pixel that is off in the panel (switched off, deleted, emptied): the default for this page, the binding
//     kept — so switching it back on brings it back without a deploy.
// Only digits ever reach the page or the cookie.
import type { PixelMap } from "@/lib/ads/pixelMap";
import { KEY_PAGE_PREFIXES } from "@/lib/keyPages";
import { MARKETING_OK_JS } from "@/lib/consent";
import { OUTSIDE_PAGE_RE } from "@/lib/outsidePages";

/** The cookie that binds a person to a Pixel (the Pixel id itself). */
export const PIXEL_COOKIE = "jf_px";
export const PIXEL_MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days, as jf_attr
/** The server's word on this person's Pixel: `<meta name="jf-pixel" content="…">` (components/meta-pixel-hint). */
export const PIXEL_HINT_NAME = "jf-pixel";

const ID = /^\d{10,20}$/;
export const isPixelId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

/** The Pixel is on the page: the live site (VERCEL_ENV=production), or a stand off Vercel that asks for it
 *  (META_PIXEL_STAND=1 — a local dev server or a local production build; never on any Vercel deployment). The layout
 *  and the events' due rules read the same answer. */
export function pixelLive(): boolean {
  return process.env.VERCEL_ENV === "production" || (process.env.META_PIXEL_STAND === "1" && !process.env.VERCEL);
}

export interface PixelPick {
  /** The Pixel this page initialises and sends to. */
  px: string;
  /** What `jf_px` should hold after this page (null: leave it). */
  bind: string | null;
  /** Why: account | landing | default | ad landing | ad default | kept | fallback: … | no map. */
  why: string;
}

/** The Pixel for this page. `map` null = the map could not be read (then: the server's word, else the bound Pixel,
 *  else `fallback` — nothing is bound). `path` = location.pathname. */
export function pickPixel(
  map: PixelMap | null,
  input: { cookie: string | null; search: string; path: string; hint: string | null },
  fallback: string,
): PixelPick {
  const { cookie, hint } = input;
  if (!map) {
    if (isPixelId(hint)) return { px: hint, bind: hint, why: "no map" };
    return { px: isPixelId(cookie) ? cookie : fallback, bind: null, why: "no map" };
  }
  const on = (x: string | null): x is string => isPixelId(x) && (x === map.d || map.p.includes(x));
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(input.search);
  } catch {
    q = new URLSearchParams();
  }
  let landing: string | null = null;
  for (const k of ["tool", "industry", "trade"]) {
    const v = q.get(k);
    if (!v || landing) continue;
    const n = v.trim().toLowerCase().replace(/\s+/g, " ");
    landing = map.w[n] || map.w[n.replace(/[\s_]+/g, "-")] || null;
  }
  let ad = !!q.get("fbclid") || !!q.get("jf_c");
  q.forEach((v, k) => {
    if (/^utm_/.test(k) && v) ad = true;
  });
  if (isPixelId(hint)) return on(hint) ? { px: hint, bind: hint, why: "account" } : { px: map.d, bind: hint, why: "fallback: the account's Pixel is off" };
  if (!isPixelId(cookie)) {
    const px = landing || map.d;
    return { px, bind: px, why: landing ? "landing" : "default" };
  }
  if (ad && (landing || input.path === "/")) {
    const px = landing || map.d;
    return { px, bind: px, why: landing ? "ad landing" : "ad default" };
  }
  return on(cookie) ? { px: cookie, bind: null, why: "kept" } : { px: map.d, bind: null, why: "fallback: the bound Pixel is off" };
}

/** The same rule as a plain script function `jfPick(M, C, S, P, H, F)` returning {px, bind, why} — M the map (or null),
 *  C the cookie, S location.search, P location.pathname, H the server's word, F the fallback. Kept in step with
 *  pickPixel by qa/tests/logic/pixel-pick.check.ts, which runs both on the same cases. */
export const PIXEL_PICK_JS = `
function jfPick(M,C,S,P,H,F){
var ok=function(x){return typeof x==='string'&&/^\\d{10,20}$/.test(x);};
if(!M){return ok(H)?{px:H,bind:H,why:'no map'}:{px:ok(C)?C:F,bind:null,why:'no map'};}
var on=function(x){return ok(x)&&(x===M.d||M.p.indexOf(x)>=0);};
var q;try{q=new URLSearchParams(S||'');}catch(e){q=new URLSearchParams('');}
var u=null,ks=['tool','industry','trade'];
for(var i=0;i<ks.length;i++){var v=q.get(ks[i]);if(!v||u)continue;var n=String(v).trim().toLowerCase().replace(/\\s+/g,' ');u=M.w[n]||M.w[n.replace(/[\\s_]+/g,'-')]||null;}
var ad=!!q.get('fbclid')||!!q.get('jf_c');q.forEach(function(v,k){if(/^utm_/.test(k)&&v)ad=true;});
if(ok(H)){return on(H)?{px:H,bind:H,why:'account'}:{px:M.d,bind:H,why:"fallback: the account's Pixel is off"};}
if(!ok(C)){var f=u||M.d;return {px:f,bind:f,why:u?'landing':'default'};}
if(ad&&(u||P==='/')){var g=u||M.d;return {px:g,bind:g,why:u?'ad landing':'ad default'};}
return on(C)?{px:C,bind:null,why:'kept'}:{px:M.d,bind:null,why:'fallback: the bound Pixel is off'};
}
`;

/** The tab's copy of the map (sessionStorage), so the page after the landing — the sign-up — initialises at once. */
const MAP_STORE = "jf_px_map";
const MAP_STORE_MS = 60_000;

/** The layout's Pixel snippet: Meta's own loader, word for word, then ONE init with the person's Pixel and the PageView
 *  sent to it by id. The map comes from api/pixel-map (cached a minute at the edge, so a change in the panel is live
 *  within minutes, no deploy) — or from this tab's copy of it when it is under a minute old, so the sign-up page
 *  after the landing has its Pixel at once; if it does not come within 3 s, the server's word or the bound Pixel, else
 *  `fallback` (the Pixel the site has always loaded). The script is async and runs after the page is interactive — it
 *  never holds the sign-up form. A landing visit (PageView on /) is counted for the panel (api/pixel-beacon).
 *
 *  CONSENT (owner, 2026-11-30; lib/consent): nothing of Meta's is loaded, no cookie of the Pixel's is written and no
 *  event is sent unless marketing is allowed (jfMk — the visitor's own record, else the country's model, else GPC).
 *  The snippet listens to `jf:consent`: a yes starts the Pixel on this page without a reload (its PageView is this
 *  page's, nothing earlier is sent); a no revokes it (fbq consent revoke), takes window.__jfPixel away so
 *  lib/ads/pixelClient sends nothing, and lib/consent removes _fbp / _fbc. The binding (jf_px) is written only with
 *  the first allowed load. */
export function pixelSnippet(fallback: string): string {
  const d = ID.test(fallback) ? fallback : "";
  // A page whose address is its key (lib/keyPages — a roof report buyer's page): no Pixel is loaded on it, so Meta is
  // never told that address. A page for people who are not JobFlex's own visitors (lib/outsidePages — a contractor's
  // client, a homeowner, a crew member, a subcontractor, a partner): no Pixel either, whatever the consent, and the
  // snippet stops before it reads or writes the binding — it does not even listen for a later yes.
  return `
(function(){if(new RegExp(${JSON.stringify(OUTSIDE_PAGE_RE)}).test(location.pathname))return;if(${JSON.stringify(KEY_PAGE_PREFIXES)}.some(function(p){return location.pathname.indexOf(p)===0;}))return;var F='${d}',done=false,began=false,held,PX=null,quiet=false;${PIXEL_PICK_JS}${MARKETING_OK_JS}
function ck(){var m=document.cookie.match(/(?:^|; )${PIXEL_COOKIE}=(\\d{10,20})(?:;|$)/);return m?m[1]:null;}
function hn(){var e=document.querySelector('meta[name="${PIXEL_HINT_NAME}"]');return e?e.getAttribute('content'):null;}
function go(M){if(done)return;if(!jfMk()){held=M||held||null;return;}done=true;
if(M&&(typeof M.d!=='string'||!M.w||!M.p))M=null;
var c=ck(),r=jfPick(M,c,location.search,location.pathname,hn(),F),px=r.px||F;
if(!px)return;
if(r.bind&&r.bind!==c){try{document.cookie='${PIXEL_COOKIE}='+r.bind+'; path=/; max-age=${PIXEL_MAX_AGE_S}; samesite=lax'+(location.protocol==='https:'?'; secure':'');}catch(e){}}
if(/^fallback/.test(r.why)&&window.console)console.info('[metaPixel] '+r.why+' — '+px);
PX=px;window.__jfPixel=px;window.__jfPixelWhy=r.why;
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', px);
fbq('trackSingle', px, 'PageView');
try{window.dispatchEvent(new CustomEvent('jf:pixel',{detail:px}));}catch(e){}
if(location.pathname==='/'){try{navigator.sendBeacon('/api/pixel-beacon',JSON.stringify({px:px,ev:'PageView'}));}catch(e){}}}
function begin(){if(began)return;began=true;var K='${MAP_STORE}',S=null;try{var o=JSON.parse(sessionStorage.getItem(K)||'null');if(o&&o.M&&Date.now()-o.at<${MAP_STORE_MS})S=o.M;}catch(e){}
if(S)go(S);else setTimeout(function(){go(null);},3000);
try{fetch('/api/pixel-map',{credentials:'omit'}).then(function(r){return r.ok?r.json():null;}).then(function(M){try{if(M&&typeof M.d==='string'&&M.w&&M.p)sessionStorage.setItem(K,JSON.stringify({at:Date.now(),M:M}));}catch(e){}go(M);},function(){go(null);});}catch(e){go(null);}}
window.addEventListener('jf:consent',function(e){var ok=!!(e&&e.detail&&e.detail.marketing===true);
if(ok){if(!began)begin();else if(!done){if(held!==undefined)go(held);}else if(quiet&&window.fbq){quiet=false;window.__jfPixel=PX;try{fbq('consent','grant');}catch(x){}}}
else if(done&&!quiet){quiet=true;try{delete window.__jfPixel;}catch(x){window.__jfPixel=undefined;}try{if(window.fbq)fbq('consent','revoke');}catch(x){}}});
if(jfMk())begin();
})();
`;
}
