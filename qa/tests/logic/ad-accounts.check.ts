// Advertising accounts (lib/ads/shared, 2026-11-16 — multi-account plan part 1): ids, landing words, what Meta's
// errors mean for an account, the Pixel's state and the read window.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/ad-accounts.check.ts
import {
  DEFAULT_PRODUCTS, accountStatusWord, landingWordOf, classifyMetaError, cleanAccountId, cleanColor, cleanPixelId, cleanProductKey, dayMinus, parseLandingKeys, pixelStateFrom, productForLandingKey, syncWindowDays,
} from "../../../src/lib/ads/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

check("ad account id: act_ and spaces dropped", cleanAccountId(" act_123456789 ") === "123456789" && cleanAccountId("ACT_98765") === "98765");
check("ad account id: words or short numbers refused", cleanAccountId("hvac") === null && cleanAccountId("123") === null && cleanAccountId(42) === null);
check("pixel id: empty = none, digits = kept, else invalid", cleanPixelId("") === null && cleanPixelId(null) === null && cleanPixelId("1086396204114658") === "1086396204114658" && cleanPixelId("abc") === undefined);
check("product key: lower case, spaces to hyphens", cleanProductKey("Siding Estimator") === "siding-estimator" && cleanProductKey("x") === null && cleanProductKey("-bad") === null);
check("colour: #RRGGBB only", cleanColor("#2d6cdf") === "#2D6CDF" && cleanColor("blue") === null);
check("landing words: trimmed, lower case, deduped", JSON.stringify(parseLandingKeys(" HVAC, heating ,hvac,, bad word ")) === JSON.stringify(["hvac", "heating"]));

const products = DEFAULT_PRODUCTS.map((p) => ({ ...p }));
check("six products, Deck first (Traffic 1) … Landscaping fifth, Remodeler sixth", products.map((p) => p.key).join() === "deck,hvac,fence,roof,landscaping,remodeler");
check("the Remodeler ad link and the remodel hero find Remodeler", productForLandingKey(products, "remodeler")?.key === "remodeler" && productForLandingKey(products, "kitchen-bath")?.key === "remodeler" && productForLandingKey(products, "remodel")?.key === "remodeler");
check("a trade as the signup keeps it → a landing word", landingWordOf("Kitchen & Bath") === "kitchen-bath" && landingWordOf("HVAC") === "hvac" && landingWordOf("Roofing") === "roofing" && landingWordOf("") === null && landingWordOf(null) === null);
check("the landing's own words find the product", productForLandingKey(products, "roofing")?.key === "roof" && productForLandingKey(products, "decking")?.key === "deck" && productForLandingKey(products, "HVAC")?.key === "hvac" && productForLandingKey(products, "fencing")?.key === "fence");
check("an unknown or empty word finds none", productForLandingKey(products, "plumbing") === null && productForLandingKey(products, "") === null && productForLandingKey(products, null) === null);
check("an archived product is not found", productForLandingKey([{ key: "hvac", landingKeys: ["hvac"], archived: true }], "hvac") === null);

check("Meta 190 / expired session = reconnect", classifyMetaError(190, null, 400) === "RECONNECT" && classifyMetaError(102, 463, 400) === "RECONNECT");
check("Meta 17 / 4 / 80004 = asked to wait", classifyMetaError(17, null, 400) === "RATE_LIMITED" && classifyMetaError(4, null, 400) === "RATE_LIMITED" && classifyMetaError(80004, null, 400) === "RATE_LIMITED");
check("Meta 10 / 200 / 403 = no access", classifyMetaError(10, null, 400) === "NO_ACCESS" && classifyMetaError(200, null, 403) === "NO_ACCESS" && classifyMetaError(null, null, 403) === "NO_ACCESS");
check("anything else = error", classifyMetaError(100, null, 400) === "ERROR" && classifyMetaError(null, null, 500) === "ERROR");
check("account status: active says nothing, disabled says so", accountStatusWord(1) === null && /disabled/.test(accountStatusWord(2) ?? "") && /closed/.test(accountStatusWord(101) ?? ""));

const now = new Date("2026-11-16T12:00:00Z");
check("Pixel: event in the last 2 days = receiving", pixelStateFrom(new Date("2026-11-15T13:00:00Z"), now) === "ACTIVE");
check("Pixel: older = quiet, none = set but no events", pixelStateFrom(new Date("2026-11-10T12:00:00Z"), now) === "QUIET" && pixelStateFrom(null, now) === "CONFIGURED");
check("read window: first read 90 days, later 14, asked = asked (1–400)", syncWindowDays(null) === 90 && syncWindowDays(new Date()) === 14 && syncWindowDays(null, 30) === 30 && syncWindowDays(null, 9999) === 400);
check("dayMinus: across a month", dayMinus("2026-11-02", 3) === "2026-10-30" && dayMinus("2026-11-16", 0) === "2026-11-16");

console.log(bad ? `\n${bad} FAILED` : "\nall good");
process.exit(bad ? 1 : 0);
