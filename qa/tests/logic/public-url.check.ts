// EVERY LINK WE SEND NAMES https://www.jobflex.app (2026-11-22, lib/publicUrl). Vercel runs a cron on the
// deployment's own *.vercel.app address; the base address was read off the request, so letters sent from crons
// carried that host and met the reader with Vercel's sign-in. Here: an environment like production (VERCEL=1,
// VERCEL_ENV=production, VERCEL_URL and the request's host both a deployment's), then
//   1. the base address itself, with NEXT_PUBLIC_APP_URL set right, set wrong and not set;
//   2. every letter in lib/email/fixtures and the lead-setup letter, rendered, every link in html and text;
//   3. the unsubscribe links and List-Unsubscribe headers; 4. the texts; 5. the old letters' redirect;
//   6. the source: no file builds a link from a request's host, VERCEL_URL or an env value past lib/publicUrl.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/public-url.check.ts
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";

const DEPLOY = "jobflex-v3-abc123def-someone-elses.vercel.app";
const SITE = "https://www.jobflex.app";
Object.assign(process.env, {
  VERCEL: "1", VERCEL_ENV: "production", VERCEL_URL: DEPLOY, VERCEL_PROJECT_PRODUCTION_URL: DEPLOY,
  NEXT_PUBLIC_APP_URL: "https://jobflex.app", JOBFLEX_POSTAL_ADDRESS: "1 Main St, Springfield",
  NEXTAUTH_SECRET: "check-secret", AUTH_SECRET: "check-secret",
});
delete process.env.NEXT_PUBLIC_SITE_URL;

// A cron's request: next/headers answers the deployment's host.
type Load = (id: string, ...rest: unknown[]) => unknown;
const mod = Module as unknown as { _load: Load };
const realLoad = mod._load;
mod._load = function (this: unknown, id: string, ...rest: unknown[]) {
  if (id === "next/headers") return { headers: async () => new Headers({ host: DEPLOY, "x-forwarded-host": DEPLOY, "x-forwarded-proto": "https" }) };
  if (id === "server-only") return {};
  return realLoad.call(this, id, ...rest);
} as Load;

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const EXTERNAL = /^https:\/\/(fonts\.(googleapis|gstatic)\.com|maps\.google\.com|www\.google\.com\/maps|www\.w3\.org|dashboard\.stripe\.com)/;
const linksIn = (s: string) => (s.replace(/&amp;/g, "&").match(/https?:\/\/[^\s"'<>)]+/g) ?? []).filter((u) => !EXTERNAL.test(u));
const strays = (s: string) => linksIn(s).filter((u) => u !== SITE && !u.startsWith(`${SITE}/`));

async function main() {
  const { appBaseUrl } = await import("../../../src/lib/appUrl");
  const base = await appBaseUrl();
  check("the base address in a cron is the site's", base === SITE, base);
  for (const [label, value] of [["not set", undefined], ["a deployment's", `https://${DEPLOY}`], ["localhost", "http://localhost:3000"], ["not an address", "oops"], ["www", SITE]] as const) {
    const was = process.env.NEXT_PUBLIC_APP_URL;
    if (value === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = value;
    const got = await appBaseUrl();
    check(`NEXT_PUBLIC_APP_URL ${label}: still the site's`, got === SITE, got);
    process.env.NEXT_PUBLIC_APP_URL = was;
  }

  // Every letter, its absolute links put on the base the app would give it.
  const { FIXTURES } = await import("../../../src/lib/email/fixtures");
  const { renderEmail } = await import("../../../src/lib/email/renderEmail");
  const onBase = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(/https?:\/\/(example\.com|(?:www\.|app\.)?jobflex\.app|localhost:\d+)/g, base);
    if (Array.isArray(v)) return v.map(onBase);
    if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, onBase(x)]));
    return v;
  };
  let links = 0;
  for (const f of FIXTURES) {
    const r = renderEmail(onBase(f.doc) as typeof f.doc);
    links += linksIn(r.html).length;
    check(`letter ${f.id}`, strays(r.html).length === 0 && strays(r.text).length === 0, [...new Set([...strays(r.html), ...strays(r.text)])].slice(0, 3));
  }
  check("the letters have links to check", links > 40, links);

  const { buildLeadSetupReminder } = await import("../../../src/lib/email/build/leadSetup");
  const { companyOptOut, jobflexOptOut } = await import("../../../src/lib/email/optOutFooter");
  const lead = renderEmail(buildLeadSetupReminder({ name: "Ann", business: "Ann Fence", needsAddress: true, needsTrades: true, needsName: false, href: `${base}/dashboard/company`, nth: 1 }));
  check("letter lead-setup reminder: its button", lead.html.includes(`${SITE}/dashboard/company`) && strays(lead.html + lead.text).length === 0, strays(lead.html)[0] ?? "");
  for (const [n, foot] of [["jobflex", jobflexOptOut(base, "org1", "a@b.co", "why")], ["company", companyOptOut(base, { id: "org1", name: "Ann" }, "a@b.co")]] as const)
    check(`unsubscribe, ${n}: link and List-Unsubscribe`, foot.url.startsWith(`${SITE}/`) && strays(Object.values(foot.headers ?? {}).join(" ")).length === 0, foot.url.slice(0, 60));

  const sms = await import("../../../src/lib/sms/format");
  const slot = { title: "Fence", startsAt: new Date("2026-11-23T15:00:00Z"), endsAt: new Date("2026-11-23T20:00:00Z"), address: "1 Main St" } as never;
  const tz = "America/New_York";
  for (const [n, t] of [
    ["crew assigned", sms.crewAssignedText("Ann", slot, `${base}/w/t`, tz)],
    ["crew moved", sms.crewMovedText("Ann", slot, `${base}/w/t`, tz)],
    ["crew canceled", sms.crewCancelledText("Ann", slot, tz)],
    ["crew digest", sms.crewDigestText("Ann", "today", [slot], `${base}/w/t`, tz)],
    ["held", sms.heldDigestText("Ann", ["a"])],
    ["roundup", sms.jobflexRoundupText([`Lead ${base}/dashboard/leads`])],
    ["welcome", sms.welcomeText("Ann")],
    ["code", sms.verifyText("123456")],
    ["help", sms.helpText()],
    ["leads on", sms.leadTextsOnText("Ann")],
    ["company help", sms.companyHelpText("Ann", "+15555550100")],
    ["test", sms.testText("Ann")],
  ] as const)
    check(`text ${n}`, strays(t).length === 0 && !t.includes("vercel.app"), strays(t));

  const { SITE_URL } = await import("../../../src/lib/siteUrl");
  check("sitemap, robots and canonicals", SITE_URL === SITE, SITE_URL);

  // The links already sent.
  const { deploymentHostRedirect: to, publicOrigin } = await import("../../../src/lib/publicUrl");
  const prod = { VERCEL: "1", VERCEL_ENV: "production" };
  const page = { host: DEPLOY, pathname: "/dashboard/company", search: "?a=1&b=x%20y", method: "GET" };
  check("an old link goes to the same page, query kept", to(page, prod) === `${SITE}/dashboard/company?a=1&b=x%20y`, to(page, prod));
  check("a preview stays", to(page, { VERCEL: "1", VERCEL_ENV: "preview" }) === null);
  check("the site's own host stays", to({ ...page, host: "www.jobflex.app" }, prod) === null && to({ ...page, host: "deck.jobflex.app" }, prod) === null);
  check("a look-alike host stays", to({ ...page, host: "vercel.app.evil.com" }, prod) === null);
  check("a cron is never redirected", to({ ...page, pathname: "/api/cron/trials" }, prod) === null);
  check("an API link is; a webhook's POST is not", !!to({ ...page, pathname: "/api/unsubscribe" }, prod) && to({ ...page, pathname: "/api/unsubscribe", method: "POST" }, prod) === null);
  check("a preview with no request names itself", publicOrigin(null, { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_URL: "p.vercel.app", NEXT_PUBLIC_APP_URL: SITE }) === "https://p.vercel.app");
  check("localhost keeps its own host", publicOrigin("http://localhost:3001", {}) === "http://localhost:3001");

  // The source.
  const root = path.resolve(__dirname, "../../../src");
  const OK = new Set(["lib/publicUrl.ts", "lib/appUrl.ts"]);
  // Same-origin gates and analytics, not links: they compare a host, they never print one.
  const HOST_OK = new Set(["app/api/assistant/turn/route.ts", "lib/ads/capi.ts"]);
  const ENV_OK = new Set(["lib/aiDesk/calls.ts", "lib/adLibrary/server.ts", "app/api/promo/visit/route.ts", "lib/support/handbook.ts"]);
  const found: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        walk(p);
        continue;
      }
      if (!/\.tsx?$/.test(e.name)) continue;
      const rel = path.relative(root, p).replace(/\\/g, "/");
      if (OK.has(rel)) continue;
      const src = fs.readFileSync(p, "utf8").split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).join("\n");
      if (/\bVERCEL_(URL|PROJECT_PRODUCTION_URL|BRANCH_URL)\b/.test(src)) found.push(`${rel}: VERCEL_URL`);
      if (/x-forwarded-host/.test(src) && !HOST_OK.has(rel)) found.push(`${rel}: x-forwarded-host`);
      if (/(origin|baseUrl)\s*[:=]\s*new URL\(req(uest)?\.url\)\.origin|,\s*new URL\(req(uest)?\.url\)\.origin\s*\)/.test(src)) found.push(`${rel}: request origin`);
      if (/process\.env\.NEXT_PUBLIC_APP_URL/.test(src) && !ENV_OK.has(rel)) found.push(`${rel}: NEXT_PUBLIC_APP_URL`);
    }
  };
  walk(root);
  check("no file builds a link past lib/publicUrl", found.length === 0, found.join("; "));
  const mw = fs.readFileSync(path.join(root, "middleware.ts"), "utf8");
  check("the middleware asks deploymentHostRedirect and sees the whole *.vercel.app host", /deploymentHostRedirect\(\{/.test(mw) && /type: "host", value: "\(\?<deployment>/.test(mw));
}

main().then(
  () => {
    console.log(bad ? `\n${bad} failed` : "\nall ok");
    process.exit(bad ? 1 : 0);
  },
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
