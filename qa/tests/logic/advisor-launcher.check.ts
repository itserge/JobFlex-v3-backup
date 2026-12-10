// The Business Advisor, stage 12 part 1 (owner's prompt, 2026-11-23: "two entry points, one advisor" — a floating
// launcher with Talk / Type / Open Full Advisor, the same conversation as the full page; FLOAT-02, 03, 04, 05, 06,
// 07, and FLOAT-08's honest half: it says it reads no page yet). lib/advisor/launcher is pure; the component and the
// layout are read as text.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-launcher.check.ts

import fs from "node:fs";
import path from "node:path";
import { ADVISOR_TABS, FULL_ADVISOR_HREF, LAUNCHER_GAP, LAUNCHER_REST_DESK, LAUNCHER_REST_PHONE, NO_PAGE_CONTEXT, cleanTab, cornerBottom, dayOf, draftKey, hideKey, keyboardUp, standAside, type Box } from "../../../src/lib/advisor/launcher";
import { ADVISOR_HREF, ADVISOR_NOT_YET, ADVISOR_STAGE, ADVISOR_TODAY } from "../../../src/lib/advisor/gate";

let n = 0;
const failed: string[] = [];
function ok(cond: unknown, what: string) {
  n++;
  if (cond) console.log(`  ✓ ${what}`);
  else {
    failed.push(what);
    console.log(`  ✗ ${what}`);
  }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const code = (rel: string) => read(rel).replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, "").replace(/^\s*\/\/.*$/gm, "");
const box = (left: number, top: number, w: number, h: number): Box => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });

function main() {
  // ── where it stands: above whatever is in the corner ─────────────────────────
  {
    eq(cornerBottom([], 1440, 900, LAUNCHER_REST_DESK), 22, "nothing in the corner: at rest, 22px up on a desk");
    const help = box(1440 - 22 - 48, 900 - 22 - 48, 48, 48); // Help's plate at right 22, bottom 22
    eq(cornerBottom([help], 1440, 900, LAUNCHER_REST_DESK), 22 + 48 + LAUNCHER_GAP, "Help's plate in the corner: the Advisor stands 12px above it");
    const helpOnBar = box(1440 - 22 - 48, 900 - 96 - 48, 48, 48); // a Save bar lifted Help
    eq(cornerBottom([helpOnBar], 1440, 900, LAUNCHER_REST_DESK), 96 + 48 + LAUNCHER_GAP, "a bar lifted Help: the Advisor goes up with it");
    const phoneHelp = box(390 - 18 - 46, 844 - 84 - 46, 46, 46);
    const dial = box(390 - 16 - 54, 844 - 84 - 54, 54, 54);
    eq(cornerBottom([phoneHelp, dial], 390, 844, LAUNCHER_REST_PHONE), 84 + 54 + LAUNCHER_GAP, "phone: above the higher of Help and the Operator's dial");
    eq(cornerBottom([box(20, 800, 48, 48)], 1440, 900, LAUNCHER_REST_DESK), 22, "a button in the other corner is not in its way");
    eq(cornerBottom([box(1380, 100, 48, 48)], 1440, 900, LAUNCHER_REST_DESK), 22, "nor one high up the right edge");
    eq(cornerBottom([{ ...help, width: 0, height: 0 }], 1440, 900, LAUNCHER_REST_DESK), 22, "nor one that is not drawn");
    eq(cornerBottom([], 390, 844, LAUNCHER_REST_PHONE), 84, "phone, nothing measured: above the tab bar");
  }

  // ── when it stands aside ─────────────────────────────────────────────────────
  {
    const base = { path: "/dashboard/jobs", keyboard: false, modal: false, panel: false, hiddenToday: false };
    eq(standAside(base), null, "an ordinary page: it stands");
    eq(standAside({ ...base, path: ADVISOR_HREF }), "own-page", "not on the Advisor's own page");
    eq(standAside({ ...base, path: `${ADVISOR_HREF}/x` }), "own-page", "…nor under it");
    eq(standAside({ ...base, path: "/dashboard/advisory-notes" }), null, "a page that only starts with the same letters is not the Advisor's");
    eq(standAside({ ...base, hiddenToday: true }), "hidden", "hidden for today");
    eq(standAside({ ...base, keyboard: true }), "keyboard", "FLOAT-05: a phone's keyboard is up");
    eq(standAside({ ...base, modal: true }), "modal", "FLOAT-05: a pop-up is open");
    eq(standAside({ ...base, panel: true }), "panel", "FLOAT-04: SmartHelp's or the Operator's panel is open");
    ok(keyboardUp(500, 844) && !keyboardUp(800, 844) && !keyboardUp(null, 844), "the keyboard is up when the visible page is under three quarters of the window");
  }

  // ── what it keeps, and where it sends ────────────────────────────────────────
  {
    eq(dayOf(new Date(2026, 10, 24, 23, 59)), "2026-11-24", "the day on the person's own clock");
    eq(hideKey("2026-11-24"), "jf-advisor-hidden:2026-11-24", "hidden for one day only: the key carries the day");
    eq(draftKey("org1:user1"), "jf-advisor-draft:org1:user1", "what was typed is kept per company and person");
    eq([...ADVISOR_TABS], ["today", "talk", "business", "plan", "health", "growth"], "the full page's tabs: the four of the preview, the health report, and growth");
    ok(cleanTab("talk") === "talk" && cleanTab("admin") === null && cleanTab(undefined) === null, "only those four open from a link");
    eq(FULL_ADVISOR_HREF, "/dashboard/advisor?tab=talk#advisor-ask", "Open full Advisor lands on Talk, at the same conversation");
    ok(/can't read this page yet/.test(NO_PAGE_CONTEXT) && /general question/.test(NO_PAGE_CONTEXT), "FLOAT-08: it says it reads no page yet");
  }

  // ── the layout: only for a person the server let in ──────────────────────────
  {
    const layout = code("src/app/dashboard/layout.tsx");
    ok(/advisorButton = advisorOpen && !isLimitedRole\(ctx\.role\);/.test(layout), "FLOAT-06: the button is for a tester the lock lets in (canUseAdvisor), and not for a limited seat");
    ok(/\{advisorButton && organizationId && userId \? <AdvisorLauncher key=\{`\$\{organizationId\}:\$\{userId\}`\} scope=\{`\$\{organizationId\}:\$\{userId\}`\} \/> : null\}/.test(layout), "FLOAT-07: keyed by company and person, so a switch starts it fresh");
    ok(layout.indexOf("<AdvisorLauncher") < layout.indexOf("<ResponsiveDashboardShell"), "outside the shell, so a phone's handheld pages carry it too");
  }

  // ── the button and its panel ─────────────────────────────────────────────────
  {
    const c = code("src/components/v3/advisor/advisor-launcher.tsx");
    ok(/const res = await askAdvisor\(words, spoken \? "voice" : "text", page && usePage \? page : null\);/.test(c) && !/getOpenAI|fetch\(/.test(c), "the question goes to the same action as the full page — the same thread, checks and daily limit; no model of its own");
    ok(/href=\{FULL_ADVISOR_HREF\} target="_blank" rel="noopener" data-advisor-sheet-full/.test(c), "FLOAT-02: Open full Advisor opens a new tab, so the page underneath keeps what is not saved");
    ok(/if \(m\.state === "recording" \|\| m\.state === "asking"\) m\.cancel\(\);/.test(c) && /if \(!open && \(mic\.state === "recording" \|\| mic\.state === "asking"\)\) mic\.cancel\(\);/.test(c), "FLOAT-03: closing the panel stops a recording; no microphone stays on behind it");
    ok(/useAdvisorMic\([\s\S]*?"The Business Advisor \(floating button\)"\)/.test(c), "FLOAT-04: the shared microphone, announced under its own name — it never runs at the same time as the Operator's");
    ok(/write\(draftKey\(scope\), words\.trim\(\) \? words : null\);/.test(c) && /setWords\(read\(draftKey\(scope\)\) \?\? ""\)/.test(c), "FLOAT-03: what was typed is kept for reopening, and dropped once asked");
    ok(/if \(path !== lastPath\) \{\s*setLastPath\(path\);\s*setOpen\(false\);/.test(c), "a page change closes the panel");
    ok(/const CORNER = "\.jfsup-fab, \.jf-opfab";/.test(c) && /cornerBottom\(boxes, window\.innerWidth, window\.innerHeight/.test(c), "it measures Help's plate and the Operator's dial, and stands above them");
    ok(/const PANELS = "html\[data-smarthelp-open\], html\[data-assistant-open\], html\[data-operator-open\]";/.test(c), "it steps aside for SmartHelp's and the Operator's panels (the old one and the one that floats on the left)");
    ok(/data-advisor-context="none"/.test(c) && /\{NO_PAGE_CONTEXT\}/.test(c), "the panel says it reads no page");
    ok(/data-advisor-launcher-hide/.test(c) && /\{HIDDEN_TODAY\}/.test(c) && /data-advisor-launcher-unhide/.test(c), "hide for today, said, and undone with one tap");
    ok(/if \(e\.key === "Escape"\) close\(\);/.test(c) && /aria-expanded=\{open\}/.test(c) && /role="dialog"/.test(c), "Escape closes it; the button says whether it is open; the panel is a labelled dialog");
    ok(!/window\.open\(|location\.(assign|replace|reload)\(|location(\.href)?\s*=[^=]/.test(c), "it never moves the page under it (it only reads the address, to know which page it is on)");
    ok(/const close = useCallback\([\s\S]*?\}, \[\]\);/.test(c) && /\}, \[open, close\]\);/.test(c), "close stays the same function, so only opening the panel moves the focus (typing or Talk never pulls it back)");
    const css = read("src/components/v3/advisor/advisor-launcher.module.css");
    ok(/bottom: calc\(var\(--advisor-bottom, 22px\) \+ env\(safe-area-inset-bottom, 0px\)\);/.test(css) && /z-index: 58;/.test(css), "safe-area aware, under Help's own layer (60)");
    ok(/min-height: 46px;/.test(css) && /\.btn \{[^}]*min-height: 44px;/.test(css) && /\.quiet \{[^}]*min-height: 44px;/.test(css), "every tap target at least 44px");
  }

  // ── the full page opens on the tab asked for ─────────────────────────────────
  {
    const page = code("src/app/dashboard/advisor/page.tsx");
    ok(/tab=\{cleanTab\(Array\.isArray\(tab\) \? tab\[0\] : tab\)\}/.test(page), "?tab= is read and cleaned on the server");
    ok(/useState<Tab>\(openOn \?\? \(returning \? "today" : "talk"\)\)/.test(code("src/components/v3/advisor/advisor-page.tsx")), "…and the page opens on it, else Today or Talk as before");
  }

  ok(ADVISOR_STAGE.now >= 12 && ADVISOR_STAGE.of === 25, "stage 12 or later, of 25");
  ok(ADVISOR_TODAY.some((l) => /“Advisor” button/.test(l) && /same conversation/.test(l) && /hidden for today/.test(l)), "what works today says: the floating button, the same conversation, hide for today");
  ok(ADVISOR_NOT_YET.some((l) => /reads only a job or a proposal/.test(l)), "what is not there yet: pages other than a job or a proposal");

  console.log(failed.length ? `advisor-launcher: ${failed.length} of ${n} FAILED` : `advisor-launcher: ${n} checks ok`);
  if (failed.length) process.exit(1);
}

main();
