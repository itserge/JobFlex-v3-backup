// THE BROWSER'S ONE PIXEL (2026-11-17, multi-account plan part 3) — client-safe and pure. lib/ads/pixelMap builds the
// map on the server; the root layout's Pixel snippet runs PIXEL_PICK_JS (the same rule as pickPixel below, written
// out as plain script because it runs before React) and loads only the Pixel it returns.
//
// The rule: the first ad this browser came from (`jf_ft`) decides — its Meta campaign's Pixel, else its landing
// word's; with no first ad yet, this page's own link (`jf_c`, then `?tool=` / `?industry=` / `?trade=`); anything
// unknown → the default (the Deck account's, the Pixel the site always loaded).
import type { PixelMap } from "@/lib/ads/pixelMap";

const DIGITS = /^\d{3,30}$/;

/** The Pixel is on the page: the live site (VERCEL_ENV=production), or a local stand that asks for it
 *  (META_PIXEL_STAND=1, never a production build). The layout and the events' due rules read the same answer. */
export function pixelLive(): boolean {
  return process.env.VERCEL_ENV === "production" || (process.env.NODE_ENV !== "production" && process.env.META_PIXEL_STAND === "1");
}

/** The Pixel for a browser. `ftCookie` = the raw `jf_ft` value (URI-encoded JSON); `search` = location.search. */
export function pickPixel(map: PixelMap, ftCookie: string | null | undefined, search: string): string {
  let ft: { ids?: { campaign?: unknown }; word?: unknown } | null = null;
  try {
    ft = ftCookie ? JSON.parse(decodeURIComponent(ftCookie)) : null;
  } catch {
    ft = null;
  }
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(search);
  } catch {
    q = new URLSearchParams();
  }
  const campaign = ft ? ft.ids?.campaign : q.get("jf_c");
  const word = ft ? ft.word : q.get("tool") || q.get("industry") || q.get("trade");
  if (typeof campaign === "string" && DIGITS.test(campaign) && map.c[campaign]) return map.c[campaign];
  if (typeof word === "string" && map.w[word.toLowerCase()]) return map.w[word.toLowerCase()];
  return map.d;
}

/** The same rule as a plain script expression body: `M` = the map. Returns the Pixel id. Kept in step with pickPixel
 *  by qa/tests/logic/pixel-pick.check.ts, which runs both on the same cases. */
export const PIXEL_PICK_JS = `
var px=M.d;try{var ft=null,m=document.cookie.match(/(?:^|; )jf_ft=([^;]*)/);
if(m){try{ft=JSON.parse(decodeURIComponent(m[1]));}catch(e){ft=null;}}
var q=new URLSearchParams(location.search);
var c=ft?(ft.ids&&ft.ids.campaign):q.get('jf_c');
var w=ft?ft.word:(q.get('tool')||q.get('industry')||q.get('trade'));
if(typeof c==='string'&&/^\\d{3,30}$/.test(c)&&M.c[c]){px=M.c[c];}
else if(typeof w==='string'&&M.w[w.toLowerCase()]){px=M.w[w.toLowerCase()];}
}catch(e){px=M.d;}
`;

/** The layout's Pixel snippet: Meta's own loader, word for word, then ONE init with the picked Pixel and the
 *  PageView — the two lines the site has always run, with the id picked instead of written in.
 *
 *  The map comes from api/pixel-map (cached a minute at the edge) — the layout stays static where it was. A browser
 *  with no first ad and no ad on its link needs no map: it gets the default at once, as before. If the map does not
 *  come within 3 s, the default. `fallback` = the Pixel the site has always loaded. */
export function pixelSnippet(fallback: string): string {
  const d = /^\d{10,20}$/.test(fallback) ? fallback : "";
  return `
(function(){var done=false,D={d:'${d}',w:{},c:{}};
function go(M){if(done)return;done=true;if(!M||typeof M.d!=='string'||!M.w||!M.c)M=D;${PIXEL_PICK_JS}
if(!px)px=D.d;window.__jfPixel=px;
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', px);
fbq('track', 'PageView');}
try{var need=/(?:^|; )jf_ft=/.test(document.cookie)||/[?&](jf_c|tool|industry|trade)=/.test(location.search);
if(!need||typeof fetch!=='function'){go(D);return;}
setTimeout(function(){go(D);},3000);
fetch('/api/pixel-map',{credentials:'omit'}).then(function(r){return r.ok?r.json():D;}).then(go,function(){go(D);});
}catch(e){go(D);}})();
`;
}
