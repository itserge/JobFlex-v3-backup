// The ad library (lib/adLibrary, 2026-11-17): the catalog of films, which product a film sells, a file's size, the
// landing link and the tracking words, which film a Meta ad shows, what a new ad copies from the ad already in the ad
// set, the creative Meta is sent, and what to run next.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/ad-library.check.ts
import { AD_CATALOG } from "../../../src/lib/adLibrary/catalog";
import {
  META_URL_TAGS, adNameFor, buildCreative, checkWords, cleanLink, deliveryWords, guessProduct, isLive, landingFor, linkWord, matchLibraryAd, normName, sizeOf, suggestionsFor, templateOf,
  titleFromFileName, videoIdsOf, withTrackingTags, zeroResults, type LibraryAd, type MetaAdRow,
} from "../../../src/lib/adLibrary/shared";
import { DEFAULT_PRODUCTS } from "../../../src/lib/ads/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const products = DEFAULT_PRODUCTS.map((p) => ({ key: p.key, name: p.name, landingKeys: [...p.landingKeys] }));

// ── the catalog ──
const ids = AD_CATALOG.map((a) => a.id);
check("48 films in the catalog", AD_CATALOG.length === 48, AD_CATALOG.length);
check("ids are unique and fit a store folder", new Set(ids).size === ids.length && ids.every((id) => /^[a-z0-9-]{3,40}$/.test(id)));
check("every film has both sizes, a length, a date, a story and its words", AD_CATALOG.every((a) => a.sizes.includes("9x16") && a.sizes.includes("4x5") && a.seconds > 20 && a.seconds < 60 && /^2026-1[01]-\d\d$/.test(a.madeOn) && a.story.length > 20 && !checkWords(a.words)));
check("every headline fits Meta's 40 characters", AD_CATALOG.every((a) => a.words.headline.length <= 40), AD_CATALOG.filter((a) => a.words.headline.length > 40).map((a) => a.id));
check("every product is one of the six (or none)", AD_CATALOG.every((a) => a.product === null || products.some((p) => p.key === a.product)));
check("each replaced cut is in the catalog and older", AD_CATALOG.filter((a) => a.replaces).every((a) => { const old = AD_CATALOG.find((x) => x.id === a.replaces); return !!old && old.madeOn <= a.madeOn; }));
check("three replacements: deck v1, HVAC sized right v1, fence draw-it", AD_CATALOG.filter((a) => a.replaces).map((a) => a.replaces).sort().join() === "deck-built,fence-draw-see-sold,hvac-sized-right");
check("the roof presenter film is marked AI presenter", AD_CATALOG.find((a) => a.id === "roof-address")?.aiPresenter === true);
check("the homeowner film opens the homeowner page with Learn more", (() => { const h = AD_CATALOG.find((a) => a.id === "homeowner-portal"); return h?.audience === "homeowners" && h.page === "/homeowner" && h.cta === "LEARN_MORE"; })());
check("by product: deck 10, fence 6, roof 7, HVAC 6, remodeler 8, whole JobFlex 11", ["deck", "fence", "roof", "hvac", "remodeler"].map((k) => AD_CATALOG.filter((a) => a.product === k).length).join() === "10,6,7,6,8" && AD_CATALOG.filter((a) => !a.product).length === 11);

// ── which product, which size ──
check("product from a title", guessProduct("Deck Studio - The big gazebo", products) === "deck" && guessProduct("Fence Studio - On a real hillside", products) === "fence" && guessProduct("Roofing - Let's check", products) === "roof" && guessProduct("HVAC - Signed in the driveway", products) === "hvac" && guessProduct("Remodelers - Know your margin", products) === "remodeler");
check("product from a file name", guessProduct("jobflex-hvac-30-close-1-repair-or-replace-916.mp4", products) === "hvac" && guessProduct("lawn-care-spring-916.mp4", products) === "landscaping");
check("no product for the whole of JobFlex", guessProduct("AI desk - The call", products) === null && guessProduct("JobFlex - Your whole office, one app", products) === null);
check("a product that is not set up is not guessed", guessProduct("Deck Studio - x", products.filter((p) => p.key !== "deck")) === null);
check("sizes from pixels", sizeOf(1080, 1920) === "9x16" && sizeOf(1080, 1350) === "4x5" && sizeOf(1080, 1080) === "1x1" && sizeOf(1920, 1080) === "16x9" && sizeOf(2160, 3840) === "9x16" && sizeOf(704, 1280) === "9x16");
check("a shape no placement takes", sizeOf(1000, 3000) === null && sizeOf(0, 100) === null);
check("a title from a file name", titleFromFileName("Deck Studio - Every deck (Reels 9x16).mp4") === "Deck Studio Every deck" && titleFromFileName("jobflex-hvac-30-close-2-signed-in-the-driveway-916.mp4") === "Jobflex hvac 30 close 2 signed in the driveway");

// ── the link and the tracking ──
check("each product's landing", landingFor({ product: "deck" }, products) === "https://www.jobflex.app/?industry=decking" && landingFor({ product: "hvac" }, products) === "https://www.jobflex.app/?industry=hvac" && landingFor({ product: "remodeler" }, products) === "https://www.jobflex.app/?industry=kitchen-bath&tool=remodeler");
check("the homeowner page, the home page, an admin's product", landingFor({ product: null, page: "/homeowner" }, products) === "https://www.jobflex.app/homeowner" && landingFor({ product: null }, products) === "https://www.jobflex.app/" && landingFor({ product: "siding" }, [...products, { key: "siding", name: "Siding", landingKeys: ["siding"] }]) === "https://www.jobflex.app/?industry=siding");
check("tracking: none before → Meta's preset", withTrackingTags(null) === META_URL_TAGS && withTrackingTags("") === META_URL_TAGS);
check("tracking: the ad set's own kept, JobFlex's ids added", withTrackingTags("utm_source=facebook&utm_campaign=deck-fall") === "utm_source=facebook&utm_campaign=deck-fall&utm_medium=paid&utm_content={{ad.name}}&jf_c={{campaign.id}}&jf_as={{adset.id}}&jf_ad={{ad.id}}");
check("tracking: complete tags stay as they are", withTrackingTags(META_URL_TAGS) === META_URL_TAGS);
check("a link loses its tracking words, keeps its trade and tool", cleanLink("https://www.jobflex.app/?industry=hvac&utm_source=fb&fbclid=x&jf_ad=1&tool=hvac") === "https://www.jobflex.app/?industry=hvac&tool=hvac");
check("not a web address = none", cleanLink("javascript:alert(1)") === null && cleanLink("hello") === null && cleanLink("") === null);
check("a link's product word", linkWord("https://www.jobflex.app/?industry=decking&utm_source=x") === "decking" && linkWord("https://www.jobflex.app/?tool=remodeler") === "remodeler" && linkWord("https://www.jobflex.app/hvac") === "hvac" && linkWord("https://www.jobflex.app/") === null);

// ── which film a Meta ad shows ──
const keys = AD_CATALOG.map((a) => ({ id: a.id, title: a.title, aliases: a.aliases }));
check("names compared without sizes and files", normName("Deck Studio - Every deck (Reels 9x16).mp4") === normName("deck studio — every deck"));
check("a video uploaded in Ads Manager under its file name", matchLibraryAd(["Deck Studio - Every deck (Feed 4x5).mp4"], keys) === "deck-every");
check("v2 is never taken for the first cut, and the first cut is itself", matchLibraryAd(["Deck Studio - Built before you build it v2 (Reels 9x16)"], keys) === "deck-built-v2" && matchLibraryAd(["Deck Studio - Built before you build it (Reels 9x16)"], keys) === "deck-built");
check("the man's-voice cut apart from the woman's", matchLibraryAd(["Remodelers - Run the whole remodel, man's voice (Feed 4x5).mp4"], keys) === "remodel-whole-man" && matchLibraryAd(["Remodelers - Run the whole remodel (Feed 4x5).mp4"], keys) === "remodel-whole");
check("an older film by its first file name", matchLibraryAd(["jobflex-fence-30-1-every-style-priced-916-woman.mp4"], keys) === "fence-styles-woman" && matchLibraryAd(["jobflex-hvac-30-dark-2-sized-right-v2-45.mp4"], keys) === "hvac-sized-right-v2" && matchLibraryAd(["jobflex-hvac-30-dark-2-sized-right-45.mp4"], keys) === "hvac-sized-right");
check("by the ad's name when the video says nothing", matchLibraryAd([null, "HVAC - Signed in the driveway · JobFlex 1a2b3"], keys) === "hvac-driveway");
check("an ad renamed by hand, most words kept", matchLibraryAd(["Roofing let's check"], keys) === "roof-lets-check");
check("nothing for an ad that is not a library film", matchLibraryAd(["Spring promo 2025", "IMG_2231.MOV"], keys) === null && matchLibraryAd([], keys) === null);

// ── what a new ad copies ──
const videoCreative = {
  object_story_spec: { page_id: "111222333", instagram_user_id: "444555666", video_data: { video_id: "9001", message: "Old words", title: "Old headline", call_to_action: { type: "SIGN_UP", value: { link: "https://www.jobflex.app/?industry=decking" } } } },
  url_tags: "utm_source={{site_source_name}}",
};
const t1 = templateOf(videoCreative);
check("a video ad: Page, Instagram, link, button, tags, words", t1.pageId === "111222333" && t1.igUserId === "444555666" && t1.link === "https://www.jobflex.app/?industry=decking" && t1.cta === "SIGN_UP" && t1.urlTags === "utm_source={{site_source_name}}" && t1.words?.headline === "Old headline" && t1.leadFormId === null);
const t2 = templateOf({ effective_object_story_id: "777888999_123", object_story_spec: { link_data: { link: "https://www.jobflex.app/", message: "Hi", name: "Try it", call_to_action: { type: "LEARN_MORE" } } } });
check("an image ad: the Page from its post, link and button", t2.pageId === "777888999" && t2.link === "https://www.jobflex.app/" && t2.cta === "LEARN_MORE" && t2.words?.primary === "Hi");
const t3 = templateOf({ object_story_spec: { page_id: "1234", instagram_actor_id: "5678" }, asset_feed_spec: { link_urls: [{ website_url: "https://www.jobflex.app/?industry=roofing" }], call_to_action_types: ["GET_QUOTE"], bodies: [{ text: "B" }], titles: [{ text: "T" }], videos: [{ video_id: "1" }, { video_id: "2" }] } });
check("a two-size ad: link, button, words, the older Instagram field", t3.pageId === "1234" && t3.igUserId === "5678" && t3.link === "https://www.jobflex.app/?industry=roofing" && t3.cta === "GET_QUOTE" && t3.words?.headline === "T");
const t4 = templateOf({ object_story_spec: { page_id: "1234", video_data: { video_id: "1", call_to_action: { type: "SIGN_UP", value: { lead_gen_form_id: "55555" } } } } });
check("an instant-form ad: its form is copied", t4.leadFormId === "55555" && t4.link === null);
check("nothing usable from nothing", (() => { const t = templateOf(null); return t.pageId === null && t.link === null && t.words === null; })());
check("video ids of a creative", videoIdsOf(videoCreative).join() === "9001" && videoIdsOf({ asset_feed_spec: { videos: [{ video_id: "1001" }, { video_id: "1002" }] } }).join() === "1001,1002" && videoIdsOf({ video_id: 77 }).length === 0);

// ── the creative ──
const base = { name: "Ad", pageId: "1234", igUserId: "5678", words: { primary: " Text ", headline: "Head" }, link: "https://www.jobflex.app/?industry=decking", cta: "SIGN_UP", urlTags: META_URL_TAGS };
const two = buildCreative({ ...base, videos: { "9x16": { videoId: "11", thumbUrl: "https://t/9.jpg" }, "4x5": { videoId: "22", thumbUrl: "https://t/4.jpg" } }, allowPlacements: true });
const spec = JSON.parse(two.form.asset_feed_spec ?? "{}");
check("both sizes: one ad, 9:16 in Reels and Stories, 4:5 everywhere else", two.mode === "placements" && spec.videos.length === 2 && spec.asset_customization_rules[0].video_label.name === "jf_vertical" && spec.asset_customization_rules[0].customization_spec.instagram_positions.includes("reels") && spec.asset_customization_rules[1].video_label.name === "jf_feed" && spec.videos.find((v: { adlabels: Array<{ name: string }> }) => v.adlabels[0].name === "jf_vertical").video_id === "11");
check("both sizes: words, link, button, format, the Page and Instagram", spec.bodies[0].text === "Text" && spec.titles[0].text === "Head" && spec.link_urls[0].website_url === base.link && spec.call_to_action_types[0] === "SIGN_UP" && spec.ad_formats[0] === "SINGLE_VIDEO" && spec.optimization_type === "PLACEMENT" && JSON.parse(two.form.object_story_spec).instagram_user_id === "5678" && two.form.url_tags === META_URL_TAGS);
const oneOnly = buildCreative({ ...base, videos: { "9x16": { videoId: "11", thumbUrl: null }, "4x5": { videoId: "22", thumbUrl: "https://t/4.jpg" } }, allowPlacements: false });
const vd = JSON.parse(oneOnly.form.object_story_spec).video_data;
check("refused once → one film, the 4:5", oneOnly.mode === "single" && oneOnly.size === "4x5" && vd.video_id === "22" && vd.image_url === "https://t/4.jpg" && vd.message === "Text" && vd.title === "Head" && vd.call_to_action.value.link === base.link && !oneOnly.form.asset_feed_spec);
const lead = buildCreative({ ...base, leadFormId: "55555", videos: { "9x16": { videoId: "11", thumbUrl: null }, "4x5": { videoId: "22", thumbUrl: null } }, allowPlacements: true });
check("an instant form → one film carrying the form", lead.mode === "single" && JSON.parse(lead.form.object_story_spec).video_data.call_to_action.value.lead_gen_form_id === "55555");
check("only a 9:16 → that one", buildCreative({ ...base, videos: { "9x16": { videoId: "11", thumbUrl: null } }, allowPlacements: true }).size === "9x16");
check("no video → refused", (() => { try { buildCreative({ ...base, videos: {}, allowPlacements: true }); return false; } catch { return true; } })());
check("the ad's name carries the run", adNameFor("Roofing - Let's check", "abcdef0123456789") === "Roofing - Let's check · JobFlex 56789");
check("words checked", checkWords({ primary: "", headline: "x" }) !== null && checkWords({ primary: "x", headline: "" }) !== null && checkWords({ primary: "x", headline: "y" }) === null);
check("Meta's states in words", deliveryWords("ACTIVE") === "Running" && deliveryWords("PENDING_REVIEW") === "In Meta's review" && deliveryWords("ADSET_PAUSED") === "Its ad set is paused" && isLive("IN_PROCESS") && !isLive("PAUSED"));

// ── what to run next ──
const meta = (o: Partial<MetaAdRow>): MetaAdRow => ({ id: "1", name: "", accountId: "a", accountName: "A", adsetId: "s", adsetName: "S", campaignName: "C", status: "ACTIVE", effective: "ACTIVE", createdAt: null, spendCents: 0, impressions: 0, clicks: 0, signups: 0, paying: 0, runId: null, ...o });
const lib = (o: Partial<LibraryAd> & { id: string }): LibraryAd => {
  const c = AD_CATALOG.find((a) => a.id === o.id)!;
  return { ...c, source: "made", hidden: false, edited: false, files: {}, link: "", state: "never", stateWords: "", metaAds: [], results: zeroResults(), run: null, replacedBy: null, ...o };
};
const ads: LibraryAd[] = [
  lib({ id: "deck-built", replacedBy: "deck-built-v2", state: "running", metaAds: [meta({ id: "10", runId: "r1" })] }),
  lib({ id: "deck-built-v2" }),
  lib({ id: "hvac-same-day" }),
  lib({ id: "hvac-driveway", state: "paused", metaAds: [meta({ id: "11", status: "PAUSED", effective: "PAUSED" })] }),
  lib({ id: "roof-lets-check", state: "running", metaAds: [meta({ id: "12", spendCents: 30_000, signups: 6 })], results: { spendCents: 30_000, impressions: 9000, clicks: 300, signups: 6, paying: 1 } }),
  lib({ id: "roof-sky", state: "running", metaAds: [meta({ id: "13", spendCents: 25_000 })], results: { spendCents: 25_000, impressions: 8000, clicks: 200, signups: 0, paying: 0 } }),
];
const tips = suggestionsFor(ads, [{ key: "deck", name: "Deck Studio", hasAccount: true }, { key: "hvac", name: "HVAC Estimator", hasAccount: true }, { key: "roof", name: "Roofing Estimator", hasAccount: true }, { key: "fence", name: "Fence Studio", hasAccount: false }]);
check("first: a replaced cut still running → run the new one", tips[0]?.kind === "replace" && tips[0].adId === "deck-built-v2" && tips[0].action === "run" && tips[0].runId === "r1");
check("a product with an account and nothing running → its newest film", tips.some((t) => t.kind === "fill" && t.productKey === "hvac" && t.adId === "hvac-same-day"));
check("no fill for a product without an account, or one already running", !tips.some((t) => t.kind === "fill" && (t.productKey === "fence" || t.productKey === "roof" || t.productKey === "deck")));
check("the cheapest sign-ups named", tips.some((t) => t.kind === "best" && t.adId === "roof-lets-check" && t.text.includes("$50")));
check("spending with no sign-ups named", tips.some((t) => t.kind === "waste" && t.adId === "roof-sky" && t.action === "pause"));
check("four at most", tips.length <= 4);

console.log(bad ? `\n${bad} FAILED` : "\nall good");
process.exit(bad ? 1 : 0);
