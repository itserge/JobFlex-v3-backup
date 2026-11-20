// The platform console's sidebar (owner, 2026-11-20: "lots of button pages … hard to find button because all in one
// color black and white, make smart" — admin-shell/admin-nav): every row has a kind (its colour) and an icon the
// sprite really draws, no two rows of a section look the same, and the colours are told apart.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/admin-nav.check.ts
import fs from "node:fs";
import path from "node:path";
import { ADMIN_HOME, ADMIN_KINDS, ADMIN_KIND_LABEL, ADMIN_NAV_SECTIONS, activeAdminHref, type AdminKind } from "../../../src/components/v3/admin-shell/admin-nav";

let fails = 0;
let n = 0;
function ok(cond: unknown, what: string) {
  n++;
  if (!cond) { fails++; console.error(`  ✗ ${what}`); }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const rows = ADMIN_NAV_SECTIONS.flatMap((s) => s.items.map((it) => ({ ...it, section: s.label })));

// ── every row has a kind, and every kind is worn ─────────────────────────────
{
  const kinds = new Set<string>(ADMIN_KINDS);
  for (const r of rows) ok(kinds.has(r.kind), `${r.label} has a kind the sidebar knows (${r.kind})`);
  for (const k of ADMIN_KINDS) {
    ok(rows.some((r) => r.kind === k), `the kind "${k}" is worn by a row`);
    ok(ADMIN_KIND_LABEL[k]?.trim().length > 2, `the kind "${k}" has words in the key`);
  }
  eq(new Set(Object.values(ADMIN_KIND_LABEL)).size, ADMIN_KINDS.length, "no two kinds read the same in the key");
  eq(new Set(rows.map((r) => r.href)).size, rows.length, "no page is listed twice");
}

// ── every icon is one the sprite draws (two rows once named a symbol it never had, and drew nothing) ──
{
  const sprite = read("src/components/v3/proposals-blueprint/sprite.tsx");
  const drawn = new Set([...sprite.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]));
  ok(drawn.size > 60, `the sprite was read (${drawn.size} symbols)`);
  eq(drawn.size, [...sprite.matchAll(/<symbol id="/g)].length, "no symbol id is declared twice in the sprite");
  for (const r of rows) ok(drawn.has(r.icon), `${r.label}: the sprite draws ${r.icon}`);
}

// ── a row is found by its look: inside a section no two rows share both the icon and the colour ──
{
  for (const s of ADMIN_NAV_SECTIONS) {
    const looks = s.items.map((it) => `${it.icon}/${it.kind}`);
    const twice = looks.filter((l, i) => looks.indexOf(l) !== i);
    eq(twice, [], `${s.label}: every row has a look of its own`);
  }
  // The chart was seven rows' icon; it now means the traffic reads alone.
  eq(rows.filter((r) => r.icon === "i-chart").map((r) => r.href), ["/admin/traffic", "/admin/traffic/products"], "the chart is the two traffic reads' icon");
}

// ── the colour says what the page is ─────────────────────────────────────────
{
  const kindOf = (href: string) => rows.find((r) => r.href === href)?.kind;
  const want: Record<string, AdminKind> = {
    "/admin": "overview", "/admin/advertising": "overview", "/admin/investors": "overview",
    "/admin/revenue": "money", "/admin/subscribers": "money", "/admin/payouts": "money", "/admin/plans": "money", "/admin/roof-reports": "money",
    "/admin/revenue/failed-payments": "lost", "/admin/cancellations": "lost", "/admin/mail/blocked": "lost",
    "/admin/traffic/signups": "growth", "/admin/trials": "growth", "/admin/trial-requests": "growth",
    "/admin/traffic": "traffic", "/admin/advertising/library": "traffic",
    "/admin/users": "users", "/admin/activity": "users",
    "/admin/support": "messages", "/admin/integrations/twilio": "messages",
    "/admin/health": "setup", "/admin/prompts": "setup",
  };
  for (const [href, kind] of Object.entries(want)) eq(kindOf(href), kind, `${href} is ${kind}`);
}

// ── the stylesheet gives every kind its colour, and the colours are told apart ──
{
  const css = read("src/components/v3/admin-shell/admin-shell.module.css");
  const coloured = ADMIN_KINDS.filter((k) => k !== "setup");
  for (const k of coloured) {
    ok(new RegExp(`--kind-${k}:\\s*[^;]+;`).test(css), `--kind-${k} is declared`);
    ok(css.includes(`[data-kind="${k}"] { --kind: var(--kind-${k}); }`), `a ${k} row reads --kind-${k}`);
  }
  ok(/\[data-kind="setup"\] \.tile \{[^}]*background: #fff/.test(css), "a tools-and-setup row keeps a white square");

  // The values, with the two house tokens resolved: OKLab distance between every pair, and a white icon's contrast.
  const TOKENS: Record<string, string> = { "var(--ink)": "#0a0a0a", "var(--blueprint)": "#1854a0" };
  const value = (k: string) => { const raw = (css.match(new RegExp(`--kind-${k}:\\s*([^;]+);`))?.[1] ?? "").trim(); return TOKENS[raw] ?? raw; };
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lab = (h: string) => {
    const [r, g, b] = rgb(h);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const apart = (a: string, b: string) => { const [x, y] = [lab(a), lab(b)]; return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
  const onWhite = (h: string) => { const [r, g, b] = rgb(h); return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05); };
  for (const k of coloured) {
    const v = value(k);
    ok(/^#[0-9a-f]{6}$/i.test(v), `--kind-${k} is a colour this check can measure (${v})`);
    ok(onWhite(v) >= 3, `a white icon reads on ${k} (${onWhite(v).toFixed(2)} : 1, 3 wanted)`);
  }
  for (let i = 0; i < coloured.length; i++) for (let j = i + 1; j < coloured.length; j++) {
    const d = apart(value(coloured[i]), value(coloured[j]));
    ok(d >= 18, `${coloured[i]} and ${coloured[j]} are told apart (ΔE ${d.toFixed(1)}, 18 wanted)`);
  }
}

// ── the sidebar draws the square and the key ─────────────────────────────────
{
  const tsx = read("src/components/v3/admin-shell/admin-sidebar.tsx");
  ok(tsx.includes("data-kind={item.kind}"), "a row carries its kind");
  ok(tsx.includes("className={styles.tile}"), "the icon sits on its square");
  ok(tsx.includes("ADMIN_KINDS.map"), "the key lists every kind");
}

// ── the row a page lights is unchanged by all of it ──────────────────────────
{
  eq(activeAdminHref(ADMIN_HOME), "/admin", "the overview lights for the root alone");
  eq(activeAdminHref("/admin/revenue/failed-payments"), "/admin/revenue/failed-payments", "a page under Revenue lights its own row");
  eq(activeAdminHref("/admin/users/abc"), "/admin/users", "a user's page keeps Users lit");
  eq(activeAdminHref("/admin/traffic/signups"), "/admin/traffic/signups", "Signups & trials, not Traffic");
  eq(activeAdminHref("/somewhere"), null, "a page outside the console lights nothing");
}

console.log(fails ? `admin-nav: ${fails} of ${n} FAILED` : `admin-nav: ${n} checks ok`);
process.exit(fails ? 1 : 0);
