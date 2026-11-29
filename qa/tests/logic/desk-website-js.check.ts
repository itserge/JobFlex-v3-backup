// The AI desk reads a site drawn by JavaScript (2026-11-28, owner on his epoxy company's site: "why it can't take
// info from the web about the company and what they do" — "opened, but there were no words on it to read"). The page
// was an empty <div id="root">; the business sat in the head (title, description, schema.org JSON-LD) and in the site's
// own script file. lib/aiDesk/website: headFacts, appScripts, scriptWords.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/desk-website-js.check.ts
import { appScripts, headFacts, pageWords, scriptWords } from "../../../src/lib/aiDesk/website";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
};

const spa = `<!doctype html><html lang="en"><head>
<title>Garage Floor Coatings in Bellevue, WA | Cedar Coat Floors</title>
<meta name="description" content="Cedar Coat Floors installs flake epoxy &amp; polyaspartic garage floors in Bellevue, WA." data-rh="true" />
<script type="application/ld+json">{"@context":"https://schema.org","@type":"LocalBusiness","name":"Cedar Coat Floors",
"telephone":"+1-425-555-0100","email":"hi@cedarcoat.test",
"address":{"@type":"PostalAddress","streetAddress":"1 Main St","addressLocality":"Bellevue","addressRegion":"WA"},
"openingHoursSpecification":{"@type":"OpeningHoursSpecification","dayOfWeek":["Monday","Tuesday","https://schema.org/Wednesday"],"opens":"08:00","closes":"16:00"},
"areaServed":["Bellevue",{"@type":"City","name":"Kirkland"}],
"hasOfferCatalog":{"@type":"OfferCatalog","itemListElement":[{"@type":"Offer","itemOffered":{"@type":"Service","name":"Flake epoxy floors"}},{"@type":"Offer","itemOffered":{"@type":"Service","name":"Metallic epoxy"}}]},
"priceRange":"$$"}</script>
<script type="module" crossorigin src="/assets/index-Ab12.js"></script>
<script src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>
<script src="/assets/vendor-polyfill.js"></script>
<link rel="stylesheet" href="/assets/index.css"></head><body><div id="root"></div></body></html>`;

check("the empty page has no words — the old 'no words on it' case", pageWords(spa) === "");
const head = headFacts(spa);
check("the head: title and description", head.includes("Page title: Garage Floor Coatings in Bellevue, WA | Cedar Coat Floors") && head.includes("Page description: Cedar Coat Floors installs flake epoxy & polyaspartic garage floors"), head);
check("the head: name, town, hours with all three days", head.includes("Business name: Cedar Coat Floors") && head.includes("Based in: Bellevue, WA") && head.includes("Hours: Monday, Tuesday, Wednesday: 08:00–16:00"), head);
check("the head: towns served from strings and objects", head.includes("Areas served: Bellevue, Kirkland"), head);
check("the head: services from the offer catalogue, and the price range", head.includes("Services: Flake epoxy floors, Metallic epoxy") && head.includes("Price range: $$"), head);
check("the head never carries the phone, email or street", !/425-555|hi@cedarcoat|1 Main St/.test(head), head);
check("a plain site's head: only the title", headFacts("<html><head><title>Ridgeline Roofing</title></head><body><p>We fix roofs.</p></body></html>") === "Page title: Ridgeline Roofing");
check("broken JSON-LD is skipped, not thrown", headFacts('<head><script type="application/ld+json">{oops</script></head>') === "");

const scripts = appScripts(spa, "https://www.cedarcoat.test/");
check("the app's own module script, first; never another site's tag", scripts[0] === "https://www.cedarcoat.test/assets/index-Ab12.js" && !scripts.some((s) => /googletagmanager/.test(s)), JSON.stringify(scripts));
check("a vendor/polyfill file comes after the app bundle", scripts.length === 2 && /vendor-polyfill/.test(scripts[1]), JSON.stringify(scripts));
check("www and the bare domain count as the same site", appScripts('<script src="https://cedarcoat.test/app.js"></script>', "https://www.cedarcoat.test/").length === 1);

const bundle = [
  'function t(e){return e&&e.__esModule?e:{default:e}}var n="Cannot add the same private member more than once";',
  'throw Error("Objects are not valid as a React child (found: "+e+")");',
  'var p="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z";',
  'var c="flex items-center justify-between px-4 py-2 rounded-md bg-primary text-white";',
  'var s="Sidecar: could not `read` from an `assigned` medium. `read` could be used only with `useMedium`.";',
  'var e="Error generating stack: ";',
  'children:"A penetrating primer soaks into the diamond-ground slab and seals it."',
  'children:"Flake Epoxy Flooring"},{children:"Full-broadcast flakes over a 100% solids epoxy base."',
  'title:"We replace every window and door with a lifetime promise."',
  'desc:"Safe for children and pets once the topcoat cures."',
  'q:"A heating element is checked on every visit."',
  'x:`We\'re a family "crew" serving the Eastside since 2012.`',
  'children:"A penetrating primer soaks into the diamond-ground slab and seals it."',
  'url:"https://example.test/some/long/path/here"',
  'k:"Moisture testing \\u2014 calcium chloride or in-slab RH"',
].join("");
const words = scriptWords(bundle);
const lines = words.split("\n");
check("the site's own sentences come out", words.includes("A penetrating primer soaks into the diamond-ground slab and seals it.") && words.includes("Full-broadcast flakes over a 100% solids epoxy base."), words);
check("a three-word service name comes out", lines.includes("Flake Epoxy Flooring"), words);
check("words a contractor uses stay (window, promise, children, element)", lines.some((l) => /every window and door/.test(l)) && lines.some((l) => /children and pets/.test(l)) && lines.some((l) => /heating element/.test(l)), words);
check("a template-literal line with both quotes comes out", lines.some((l) => l.startsWith("We're a family")), words);
check("JSON escapes are read (the em dash)", lines.includes("Moisture testing — calcium chloride or in-slab RH"), words);
check("no library messages, SVG paths, class lists, web addresses or stack noise", !/React child|private member|Sidecar|M18 2h|items-center|https:|generating stack/.test(words), words);
check("each line once", lines.filter((l) => l.startsWith("A penetrating primer")).length === 1);
check("capped", scriptWords(bundle.repeat(1), 60).length <= 60);
check("an empty script says nothing", scriptWords("") === "" && scriptWords("var a=1;") === "");

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
