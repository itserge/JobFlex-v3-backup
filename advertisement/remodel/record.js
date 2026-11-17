// The camera for the Remodeler's landing demo videos: walks the real Remodeler workspace (Projects → Remodeler,
// JobFlex Remodel) on the stand (a production build, own port, own copy of dev.db) and records it.
//   node record.js 16x9   → rec/16x9/<seg>/NNNNN.jpg + rec/16x9/tape.json
//   node record.js 4x5    → rec/4x5/…   (the handheld layout: 390×488 CSS px, touch, at 1080 px wide)
// Nothing is drawn on the page: every frame is a CDP screenshot of the app as it answers. The pointer, the taps,
// the captions and the end card are the film's (film-demo.html), placed from what this script logs (tape.json).
// The camera itself (class Cam) is the HVAC / roof / fence demos' one to one.
//
// The clock: T runs with the wall clock while the page is live (typing, the answers — real pace, nothing sped up);
// a scroll is stepped frame by frame; a page load is cut out (the next frame cross-fades in), and so is the one
// stretch of typing nobody needs to watch: the proposal's lines after the first (typed off camera, then a cut).
//
// The walk, in the order it is played: the workspace and a new remodel → the kitchen template → the cabinets'
// allowance and the client's pick → the proposal → the client accepts → the change order for the overage → the
// client approves it → the project's contract and payments. One take, one database: each step writes what the
// next one reads.
const { chromium } = require("playwright-core");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const FMT = process.argv[2] === "4x5" ? "4x5" : "16x9";
const PHONE = FMT === "4x5";
const ROOT = path.resolve(__dirname, "../..");
const STAND = path.join(ROOT, process.env.STAND || ".cache/remodel-rec");
const DB = path.join(STAND, process.env.DBNAME || "rec.db");
const BASE = process.env.BASE || "http://localhost:4137";
const REC = path.join(__dirname, "rec", FMT);
// the homeowner (stand/make-db.py) and what the take types
const CLIENT_ID = "remodelrec_client";
const CLIENT_NAME = "Laura Bennett";
const PROJECT = "Bennett kitchen remodel";
const BUDGET = "34800"; // the cost budget: what the work should cost the shop
const PHONE_SCOPE = "Kitchen: cabinets, quartz, tile";
const ALLOWANCE = "12000"; // the cabinets' allowance
const PICK = "Shaker maple, white";
const PICK_VENDOR = "Cascade Cabinet Supply";
const PICK_PRICE = "13450";
// the proposal's lines: [description, material, labor] — typed off camera (the film cuts to the priced list)
const LINES = [
  ["Demolition, haul-away and dust walls", 600, 3200],
  ["Cabinets: Shaker, allowance", 12000, 0],
  ["Quartz countertops and undermount sink", 3420, 1000],
  ["Tile backsplash and LVP floor", 2950, 3400],
  ["Plumbing, electrical and lighting", 2300, 5600],
  ["Install, trim, paint and cleanup", 1400, 8200],
];
const CO_TITLE = "Cabinet upgrade";
const CO_ITEM = "Shaker maple";
const CO_PRICE = "1450"; // the pick over the allowance: 13,450 − 12,000

const VW = PHONE ? 390 : 1920, VH = PHONE ? 488 : 1080;
const DSF = PHONE ? 1080 / 390 : 1;
const FPS = 30, FRAME_MS = 1000 / FPS;
const UA_PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
// set dressing, in the browser only: the desktop film hides the sidebar so the page takes the frame; the floating
// help button, the tutorials button in the top bar (an advert inside the advert) and any dev chrome go in both
const CSS = [
  ".jfsup-fab{display:none!important}nextjs-portal{display:none!important}[data-trial-watermark]{display:none!important}",
  "[data-tut-cta]{display:none!important}",
  "[class*='filing-chip-module'][class*='__chip']{display:none!important}",
  PHONE ? "" : "aside.sb{display:none!important}.layout{grid-template-columns:minmax(0,1fr)!important}",
].join("");
const T_OUT = 180000;
// the desktop caption plate takes the bottom of the frame, x 300–1380, from here down (film-demo.html)
const SAFE_Y = 900;
// the phone's caption plate, at the bottom, starts here (CSS px of 488: film-demo.html, 1350 − 16 − 232 film px)
const PLATE_TOP = Math.floor((1350 - 16 - 232) / (1080 / 390));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const io = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// ── the camera ────────────────────────────────────────────────────────────
class Cam {
  constructor(name) {
    this.name = name; this.T = 0; this.n = 0; this.last = null; this.pendingFade = 0;
    this.shots = []; this.moves = []; this.clicks = []; this.taps = []; this.swipes = []; this.marks = []; this.plate = []; this.pos = null;
    this.dir = path.join(REC, name);
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
  }
  async attach(page) { this.page = page; this.cdp = await page.context().newCDPSession(page); this.last = null; }
  async grab() {
    // JPEG at q92: the satellite makes a 1080p PNG 2 MB and too slow to grab at a person's pace
    const o = { format: "jpeg", quality: 92, optimizeForSpeed: true };
    // a plain CDP capture comes back in CSS px; the phone's device pixels need a clip at its scale
    // (the clip is in page coordinates: from where the visual viewport sits)
    if (DSF !== 1) { const v = (await this.cdp.send("Page.getLayoutMetrics")).cssVisualViewport; o.clip = { x: v.pageX, y: v.pageY, width: VW, height: VH, scale: DSF }; }
    const r = await this.cdp.send("Page.captureScreenshot", o);
    return Buffer.from(r.data, "base64");
  }
  /** One frame at T, unless the page looks exactly as the last one did. */
  async snap(force = false) {
    const buf = await this.grab();
    if (!force && !this.pendingFade && this.last && buf.equals(this.last)) return false;
    const f = `${String(this.n++).padStart(5, "0")}.jpg`;
    fs.writeFileSync(path.join(this.dir, f), buf);
    const s = { f, t: +this.T.toFixed(4) };
    if (this.pendingFade) { s.fade = this.pendingFade; this.pendingFade = 0; }
    this.shots.push(s); this.last = buf;
    return true;
  }
  /** Film the page live for `ms` of wall time (or until `until` says so), T running with the clock.
   *  `each(T)` runs before every frame (the pointer that drags the real mouse along). */
  async live(ms, until, each) {
    const w0 = Date.now(), T0 = this.T;
    for (;;) {
      const el = Date.now() - w0;
      this.T = T0 + el / 1000;
      if (each) await each(this.T);
      await this.snap();
      if (el >= ms) break;
      if (until && (await until().catch(() => false))) break;
      const next = (Math.floor((Date.now() - w0) / FRAME_MS) + 1) * FRAME_MS;
      await sleep(Math.max(0, next - (Date.now() - w0)));
    }
    this.T = T0 + (Date.now() - w0) / 1000;
  }
  /** The next frame cross-fades in (a cut: what happened off camera is not in the film). */
  cut(fade = 0.35) { this.pendingFade = fade; }
  mark(id) { this.marks.push({ id, t: +this.T.toFixed(3) }); console.log(`[${this.name}] ${id} @ ${this.T.toFixed(2)}s`); }
  /** The caption plate's place: bottom (default) or top. */
  platePos(pos) { this.plate.push({ t: +this.T.toFixed(3), pos }); }

  // where a locator is, in CSS px
  async center(loc, dx = 0.5, dy = 0.5) {
    const r = await loc.first().boundingBox();
    if (!r) throw new Error(`${this.name}: no box for ${loc}`);
    return { x: r.x + r.width * dx, y: r.y + r.height * dy, r };
  }
  // ── the pointer (desktop) ──
  at(x, y) { this.pos = { x, y }; this.moves.push({ t0: this.T, t1: this.T, x0: x, y0: y, x1: x, y1: y }); }
  /** The pointer travels; the real mouse goes with it frame by frame, so hovers and the
   *  map's rubber band follow it the way they follow a hand. */
  async moveTo(x, y, dur) {
    const p = this.pos ?? { x: VW * 0.8, y: VH * 0.75 };
    const d = Math.hypot(x - p.x, y - p.y);
    dur = dur ?? Math.min(0.75, 0.3 + d / 2600);
    const t0 = this.T;
    this.moves.push({ t0: +t0.toFixed(4), t1: +(t0 + dur).toFixed(4), x0: p.x, y0: p.y, x1: x, y1: y });
    this.pos = { x, y };
    await this.live(dur * 1000, null, async (T) => {
      const q = io(Math.min(1, (T - t0) / dur));
      await this.page.mouse.move(p.x + (x - p.x) * q, p.y + (y - p.y) * q);
    });
    await this.page.mouse.move(x, y);
    await this.live(90); // the hover lands
  }
  async clickAt(x, y, o = {}) {
    if (PHONE) return this.tap(x, y);
    await this.moveTo(x, y, o.dur);
    this.clicks.push({ t: +this.T.toFixed(4), x, y });
    if (o.double) {
      await this.page.mouse.dblclick(x, y, { delay: 40 });
      this.clicks.push({ t: +(this.T + 0.12).toFixed(4), x, y });
      await this.live(120);
      return;
    }
    await this.page.mouse.down();
    await this.live(70);
    await this.page.mouse.up();
  }
  async click(loc, o = {}) {
    // off screen: the page scrolls to it first, as a person would
    const r = await loc.first().boundingBox();
    if (!r) throw new Error(`${this.name}: no box for ${loc}`);
    if (r.y < (PHONE ? 64 : 74) || r.y + r.height > VH) await this.bring(loc, o.top ?? (PHONE ? 140 : 110), 0.6);
    const c = await this.center(loc, o.dx, o.dy);
    return this.clickAt(c.x, c.y, o);
  }
  // ── the finger (handheld) ──
  async tap(x, y) {
    // the finger comes down where it will tap: 0.25 s of approach, then the touch
    this.taps.push({ t: +(this.T + 0.25).toFixed(4), x, y });
    await this.live(250);
    await this.page.touchscreen.tap(x, y);
  }
  // ── typing, at a person's pace ──
  async type(text, cps = 12) {
    let k = 0;
    for (const ch of text) {
      const w0 = Date.now();
      await this.page.keyboard.type(ch);
      // a little unevenness, the same every run
      const dt = (1 / cps) * (0.75 + 0.5 * ((Math.sin(++k * 12.9898) * 43758.5453) % 1 + 1) % 1);
      await this.snap();
      const left = dt * 1000 - (Date.now() - w0);
      if (left > 0) await sleep(left);
      // the film clock runs at the typist's pace: a frame grab slower than a keystroke does not slow the hand
      this.T += dt;
    }
    await this.snap();
  }
  // ── scrolling, frame by frame ──
  /** Scroll the element's page scroller so that its top sits at `top` (CSS px from the viewport top). */
  async bring(loc, top, dur = 0.7) {
    const plan = await loc.first().evaluate((el, top) => {
      let s = el.parentElement;
      // the page's own scroller, not a strip that scrolls sideways or the ticket's own list
      while (s && !(s.scrollHeight > s.clientHeight + 4 && s.clientHeight > innerHeight * 0.75 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
      if (!s) s = document.scrollingElement;
      document.querySelectorAll("[data-film-scroller]").forEach((e) => e.removeAttribute("data-film-scroller"));
      s.setAttribute("data-film-scroller", "1");
      const max = s.scrollHeight - s.clientHeight;
      const want = Math.max(0, Math.min(max, s.scrollTop + el.getBoundingClientRect().top - top));
      return { from: s.scrollTop, want };
    }, top);
    await this.scrollFrames(plan.from, plan.want, dur);
    return plan;
  }
  /** Scroll one element's own scroller (the desktop ticket) to y. */
  async scrollIn(sel, y, dur = 0.8) {
    const plan = await this.page.evaluate(({ sel, y }) => {
      const s = document.querySelector(sel);
      document.querySelectorAll("[data-film-scroller]").forEach((e) => e.removeAttribute("data-film-scroller"));
      s.setAttribute("data-film-scroller", "1");
      return { from: s.scrollTop, want: Math.max(0, Math.min(s.scrollHeight - s.clientHeight, y === "end" ? 1e9 : y)) };
    }, { sel, y });
    await this.scrollFrames(plan.from, plan.want, dur);
  }
  /** Off camera: put the element's top at `top` with no frames (before a segment's first frame). */
  async jump(loc, top) {
    await loc.first().evaluate((el, top) => {
      let s = el.parentElement;
      while (s && !(s.scrollHeight > s.clientHeight + 4 && s.clientHeight > innerHeight * 0.75 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
      if (!s) s = document.scrollingElement;
      s.style.scrollBehavior = "auto";
      s.scrollTop += el.getBoundingClientRect().top - top;
    }, top);
    await this.page.waitForTimeout(300);
  }
  async jumpTop() {
    await this.page.evaluate(() => { for (const s of [...document.querySelectorAll("*"), document.scrollingElement]) if (s && s.scrollTop) { s.style.scrollBehavior = "auto"; s.scrollTop = 0; } });
    await this.page.waitForTimeout(300);
  }
  /** Scroll the page's own scroller to y. */
  async scrollPage(y, dur = 0.7) {
    const plan = await this.page.evaluate((y) => {
      const all = [...document.querySelectorAll("*")].filter((s) => s.scrollHeight > s.clientHeight + 4 && s.clientHeight > innerHeight * 0.75 && /(auto|scroll)/.test(getComputedStyle(s).overflowY));
      const s = all.sort((a, b) => b.clientHeight - a.clientHeight)[0] || document.scrollingElement;
      document.querySelectorAll("[data-film-scroller]").forEach((e) => e.removeAttribute("data-film-scroller"));
      s.setAttribute("data-film-scroller", "1");
      return { from: s.scrollTop, want: Math.max(0, Math.min(s.scrollHeight - s.clientHeight, y === "end" ? 1e9 : y)) };
    }, y);
    await this.scrollFrames(plan.from, plan.want, dur);
  }
  async scrollFrames(from, want, dur) {
    if (Math.abs(want - from) < 2) return;
    const N = Math.max(2, Math.round(dur * FPS));
    if (PHONE) {
      // the finger that scrolls: it drags the page, so it travels the other way
      const span = Math.max(-240, Math.min(240, from - want));
      const x = VW * 0.62, y0 = VH * 0.55 - span / 2;
      this.swipes.push({ t0: +this.T.toFixed(4), t1: +(this.T + dur).toFixed(4), x, y0, y1: y0 + span });
    }
    for (let k = 1; k <= N; k++) {
      const y = from + (want - from) * io(k / N);
      await this.page.evaluate((y) => { const s = document.querySelector("[data-film-scroller]") || document.scrollingElement; s.style.scrollBehavior = "auto"; s.scrollTop = y; }, y);
      this.T += 1 / FPS;
      await this.snap();
    }
  }
  json() {
    return { name: this.name, dir: this.name, dur: +this.T.toFixed(4), shots: this.shots, moves: this.moves, clicks: this.clicks, taps: this.taps, swipes: this.swipes, marks: this.marks, plate: this.plate };
  }
}


// ── the stand ─────────────────────────────────────────────────────────────
async function context(b, o = {}) {
  const opts = PHONE
    ? { viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, userAgent: UA_PHONE }
    : { viewport: { width: VW, height: VH }, deviceScaleFactor: DSF };
  const ctx = await b.newContext({ ...(o.signedIn === false ? {} : { storageState: path.join(STAND, "state.json") }), ...opts, locale: "en-US", timezoneId: "America/Detroit" });
  // the bell counts nothing older than "now" (what the take itself writes would ring it)
  await ctx.addInitScript(() => { try { localStorage.setItem("jf.bell.seenAt", String(Date.now() + 864e5)); } catch {} });
  await ctx.addInitScript((css) => {
    const put = () => { if (document.getElementById("film-css")) return; const s = document.createElement("style"); s.id = "film-css"; s.textContent = css; (document.head || document.documentElement).appendChild(s); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", put); else put();
  }, CSS);
  return ctx;
}
async function settle(page, extra = 1200) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForTimeout(extra);
}
const db = (sql, ...args) => execFileSync("python", ["-c", `import sqlite3,sys,json;r=sqlite3.connect(sys.argv[1]).execute(sys.argv[2],json.loads(sys.argv[3])).fetchone();print(r[0] if r else '')`, DB, sql, JSON.stringify(args)]).toString().trim();
const one = (s) => s.replace(/\s+/g, " ").trim();

/** Inside a sheet: its own body scrolls (a phone's sheet is shorter than its form), frame by frame, so the field
 *  comes into view the way a thumb would bring it — the page behind the sheet does not move. */
async function reveal(cam, loc, pad = 14) {
  const plan = await loc.first().evaluate((el, pad) => {
    let s = el.parentElement;
    while (s && !(s.scrollHeight > s.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    if (!s || s.clientHeight > innerHeight * 0.75) return null; // the page's own scroller: Cam.click brings it
    const r = el.getBoundingClientRect(), sr = s.getBoundingClientRect();
    if (r.top >= sr.top + pad && r.bottom <= sr.bottom - pad) return null;
    document.querySelectorAll("[data-film-scroller]").forEach((e) => e.removeAttribute("data-film-scroller"));
    s.setAttribute("data-film-scroller", "1");
    const want = Math.max(0, Math.min(s.scrollHeight - s.clientHeight, s.scrollTop + r.top - sr.top - pad));
    return { from: s.scrollTop, want };
  }, pad);
  if (plan) { await cam.scrollFrames(plan.from, plan.want, 0.45); await cam.live(80); }
}
/** A native <select>: the pointer (or the finger) goes to it and presses, the option is chosen. The open list a
 *  browser draws for a select is outside the page and never in a screenshot — the field changes in place. */
async function choose(cam, loc, value) {
  await reveal(cam, loc);
  const c = await cam.center(loc, 0.3);
  if (PHONE) { cam.taps.push({ t: +(cam.T + 0.25).toFixed(4), x: c.x, y: c.y }); await cam.live(250); }
  else { await cam.moveTo(c.x, c.y); cam.clicks.push({ t: +cam.T.toFixed(4), x: c.x, y: c.y }); await cam.live(120); }
  await loc.first().selectOption(value);
  await cam.live(250);
}
/** Into a field: click it, clear what is there, type. */
async function typeIn(cam, loc, text, cps = 16, o = {}) {
  await reveal(cam, loc);
  await cam.click(loc, o);
  await cam.page.keyboard.press("Control+A");
  await cam.page.keyboard.press("Delete");
  await cam.type(text, cps);
}
/** A page change, off camera: `go` starts it, the new page settles, the next frame cross-fades in. */
async function cutTo(cam, page, go, done, fade = 0.4) {
  await go();
  await page.waitForURL(done, { timeout: T_OUT });
  await settle(page, 1800);
  await cam.attach(page);
  cam.cut(fade);
}
/** A server answer: filmed live for up to `ms`; past that the wait is cut (the next frame cross-fades in). */
async function answer(cam, until, ms = 900) {
  await cam.live(ms, until);
  if (!(await until().catch(() => false))) {
    const w0 = Date.now();
    while (!(await until().catch(() => false))) { if (Date.now() - w0 > T_OUT) throw new Error("no answer"); await sleep(100); }
    await sleep(250);
    cam.cut(0.3);
  }
}
/** The page's own scroller (desk .main, phone shell) — everything moves inside it. */
async function scrollerTop(page) { await page.evaluate(() => { for (const s of [...document.querySelectorAll("*"), document.scrollingElement]) if (s && s.scrollTop) { s.style.scrollBehavior = "auto"; s.scrollTop = 0; } }); }

const facts = {};
let saveTape = () => {};
(async () => {
  fs.mkdirSync(REC, { recursive: true });
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [];
  const ctx = await context(b);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
  page.on("dialog", (d) => d.accept(CLIENT_NAME));
  const cam = new Cam("walk");
  // the tape is written at the end, and on a failed take too (to look at how far it got)
  saveTape = () => {
    const tape = { fmt: FMT, vw: VW, vh: VH, dsf: DSF, fps: FPS, order: ["walk"], segs: { walk: cam.json() }, facts };
    fs.writeFileSync(path.join(REC, "tape.json"), JSON.stringify(tape, null, 1));
    // the film reads it from a script tag (a file:// page cannot fetch JSON)
    fs.writeFileSync(path.join(REC, "tape.js"), `window.TAPE = ${JSON.stringify(tape)};\n`);
  };

  // ── 01 · the remodel: the Remodeler workspace, a new remodel for the client ──
  await page.goto(`${BASE}/dashboard/projects?space=remodel`, { waitUntil: "domcontentloaded", timeout: T_OUT });
  await page.waitForSelector('[data-space-head="remodel"]', { timeout: T_OUT });
  await settle(page, 1500);
  await cam.attach(page);
  await cam.snap(true);
  cam.mark("01");
  if (!PHONE) cam.at(VW * 0.62, VH * 0.55);
  await cam.live(PHONE ? 500 : 350);
  const newBtn = PHONE ? page.getByRole("button", { name: /New remodel/i }).first() : page.locator("#newProjectBtn");
  await cam.click(newBtn);
  await cam.live(350);
  if (PHONE) {
    // the sheet: the question first, then the name, the client, the budget, Create at its foot
    cam.platePos("top");
    await cam.click(page.locator('[data-occupied-seg] [data-v="yes"]').first());
    await cam.live(300);
    await choose(cam, page.locator("#mpClient"), CLIENT_ID);
    facts.autoName = await page.inputValue("#mpName");
    // the phone's scope field otherwise shows its placeholder (a fence job's): the scope, typed
    await typeIn(cam, page.locator("#mpScope"), PHONE_SCOPE, 24);
    await cam.live(200);
    await cam.click(page.getByRole("button", { name: /Create project/i }).last());
  } else {
    await choose(cam, page.locator("#pjfClient"), CLIENT_ID);
    facts.autoName = await page.inputValue("#pjfName");
    await cam.click(page.locator('#pjfOccupied .fseg-btn[data-v="yes"]'));
    await cam.live(200);
    // Create sits at the dialog's foot, where the caption is: the caption goes up for it
    cam.platePos("top");
    await cam.live(200);
    await cam.click(page.locator("#pjNewOk"));
  }
  const row = () => page.getByText(facts.autoName, { exact: true }).first();
  await answer(cam, () => row().isVisible(), 900);
  cam.platePos("bottom");
  await cam.live(450);
  const pid = db("select id from Project where name=? order by createdAt desc", facts.autoName);
  facts.project = { id: pid, number: db("select number from Project where id=?", pid) };

  // ── 02 · the plan: the kitchen template on the project page ──
  // a click that opens another page: the film stops on the press (the new page comes in with the cut)
  await cam.click(row(), { dx: 0.3 });
  await cutTo(cam, page, async () => {}, new RegExp(`/projects/${pid}`), 0.4);
  const tpl = page.locator('[data-stage-template="kitchen"]').first();
  await tpl.waitFor({ timeout: T_OUT });
  // the page opens on its Stages card (the head and the overview above it are passed over in the cut)
  await cam.jump(tpl, PHONE ? 150 : 260);
  await page.waitForTimeout(1000);
  await cam.jump(tpl, PHONE ? 150 : 260);
  await page.waitForTimeout(600);
  await cam.snap(true);
  cam.mark("02");
  if (!PHONE) cam.at(VW * 0.6, VH * 0.5);
  await cam.live(300);
  await cam.click(tpl);
  await answer(cam, () => page.locator("[data-stage-row]").first().isVisible());
  await cam.live(350);
  // the first stage on site carries the living-in-place tasks (the family stays): open it
  const demo = page.locator("[data-stage-row]").filter({ hasText: /Demolition/ }).first();
  await cam.click(demo.locator("[data-stage-name]").first(), { dx: 0.2 });
  await cam.live(800);
  facts.stages = await page.locator("[data-stage-row]").evaluateAll((els) => els.map((e) => e.querySelector("[data-stage-name]")?.textContent.trim()));
  facts.demoTasks = one(await demo.innerText());

  // ── 03 · picks & allowances: the cabinets' allowance (set off camera: the row's Edit sheet), the client's pick ──
  const cab = page.locator("[data-sel-row]").filter({ hasText: /^\s*Cabinets/ }).first();
  await cab.locator("[data-sel-edit]").click();
  await page.locator("[data-sel-allowance]").fill(ALLOWANCE);
  await page.locator("[data-sel-save]").click();
  await cab.getByText(/allowance \$12,000/i).waitFor({ timeout: T_OUT });
  await cam.jump(cab, PHONE ? 110 : 360);
  await page.waitForTimeout(700);
  cam.cut(0.35);
  await cam.snap(true);
  cam.mark("03");
  await cam.live(300);
  await cam.click(cab.locator("[data-sel-choose]"));
  await cam.live(250);
  await typeIn(cam, page.locator("[data-sel-pick-what]"), PICK, 20);
  await cam.live(150);
  await typeIn(cam, page.locator("[data-sel-pick-price]"), PICK_PRICE, 10);
  await cam.live(250);
  // the phone's sheet keeps Save at its foot, under the caption: the caption goes up for the tap
  if (PHONE) { cam.platePos("top"); await cam.live(200); }
  await cam.click(page.locator("[data-sel-pick-save]"));
  await answer(cam, () => cab.getByText(/over the allowance/i).isVisible());
  if (PHONE) cam.platePos("bottom");
  await cam.live(700);
  facts.pick = one(await cab.innerText());

  // ── 04 · the proposal: from the project, every line priced ──
  cam.mark("04");
  const propBtn = PHONE ? page.getByRole("button", { name: /New proposal in this project/i }).first() : page.locator('section[aria-label="Proposals in this project"]').getByRole("button", { name: /^New proposal$/i }).first();
  await cam.click(propBtn, { top: PHONE ? 120 : 200 });
  await cam.live(400);
  const manual = page.getByText("Manual", { exact: true }).first();
  await cam.click(manual);
  await cutTo(cam, page, async () => {}, /manual-blueprint/, 0.4);
  await page.waitForSelector("#q-title", { timeout: T_OUT });
  await page.locator("#q-title").fill(PROJECT);
  const desc = (i) => page.locator(PHONE ? `input[aria-label="Line ${i + 1} description"]` : 'input[aria-label="Description"]').nth(PHONE ? 0 : i);
  const mat = (i) => page.locator(PHONE ? `input[aria-label="Line ${i + 1} material cost per unit"]` : 'input[aria-label="Material amount for this line"]').nth(PHONE ? 0 : i);
  const lab = (i) => page.locator(PHONE ? `input[aria-label="Line ${i + 1} labor cost per unit"]` : 'input[aria-label="Labor amount for this line"]').nth(PHONE ? 0 : i);
  const split = (i) => page.locator("button").filter({ hasText: /MATERIAL \/ LABOR/i }).nth(i);
  // the lines (typed off camera — the film cuts to the list and the total)
  for (let i = 0; i < LINES.length; i++) {
    if (i > 0) { await page.getByText(/Add a line/i).last().click(); await page.waitForTimeout(200); }
    await desc(i).fill(LINES[i][0]);
    if (PHONE) { await split(i).click(); await page.waitForTimeout(150); }
    await mat(i).fill(String(LINES[i][1]));
    await lab(i).fill(String(LINES[i][2]));
  }
  await page.waitForTimeout(600);
  await cam.jump(desc(PHONE ? LINES.length - 1 : 1), PHONE ? 120 : 160);
  cam.cut(0.35);
  await cam.snap(true);
  if (!PHONE) cam.at(VW * 0.5, VH * 0.55);
  await cam.live(1100);
  facts.total = one(await page.locator("text=/GRAND TOTAL/i").first().locator("xpath=..").innerText().catch(() => ""));
  // Save & send is in the builder's bar at the foot: the phone's caption goes up for it
  if (PHONE) { cam.platePos("top"); await cam.live(200); }
  await cam.click(page.getByRole("button", { name: /Save & send/i }).first());
  // the builder's own answer, "Your proposal is on its way" — then it goes on to the proposals list (not filmed:
  // the client's copy is next)
  await answer(cam, () => page.getByText(/on its way/i).first().isVisible());
  await cam.live(800);
  facts.sent = one(await page.getByText(/was sent to/i).first().innerText().catch(() => ""));
  await page.waitForURL((u) => !u.pathname.includes("manual-blueprint"), { timeout: T_OUT }).catch(() => {});
  const prop = db("select id from Proposal where projectId=? order by createdAt desc", pid);
  facts.proposal = { id: prop, publicId: db("select publicId from Proposal where id=?", prop), status: db("select status from Proposal where id=?", prop), total: db("select total from Proposal where id=?", prop) };

  // ── 05 · the signature: the client's own link, no contractor session ──
  const hctx = await context(b, { signedIn: false });
  const hp = await hctx.newPage();
  hp.on("pageerror", (e) => errors.push("client: " + e.message.split("\n")[0]));
  await hp.goto(`${BASE}/portal/q/${facts.proposal.publicId}`, { waitUntil: "domcontentloaded", timeout: T_OUT });
  await settle(hp, 2500);
  await cam.attach(hp);
  if (PHONE) cam.platePos("bottom");
  cam.cut(0.4);
  await cam.snap(true);
  cam.mark("05");
  if (!PHONE) cam.at(VW * 0.62, VH * 0.6);
  await cam.live(350);
  await typeIn(cam, hp.getByPlaceholder(/Type your name to accept/i).first(), CLIENT_NAME, 16);
  await cam.live(250);
  await cam.click(hp.getByRole("button", { name: /Accept proposal/i }).first());
  await answer(cam, () => hp.getByText(/Accepted/i).first().isVisible());
  await cam.live(600);
  facts.accepted = db("select status from Proposal where id=?", prop);

  // ── 06 · the change order: the pick over the allowance, priced and sent ──
  await page.goto(`${BASE}/dashboard/projects/${pid}`, { waitUntil: "domcontentloaded", timeout: T_OUT });
  await settle(page, 2500);
  const coBtn = PHONE ? page.locator(".mpd-prop-co").first() : page.getByRole("button", { name: /Change orders? for/i }).first();
  await coBtn.waitFor({ timeout: T_OUT });
  await cam.attach(page);
  // the cards above settle as the page finishes (and fade in as they come into view): placed twice
  const at6 = PHONE ? coBtn : page.locator('section[aria-label="Proposals in this project"]').first();
  await cam.jump(at6, PHONE ? 100 : 110);
  await page.waitForTimeout(1200);
  await cam.jump(at6, PHONE ? 100 : 110);
  await page.waitForTimeout(700);
  cam.cut(0.4);
  await cam.snap(true);
  cam.mark("06");
  if (!PHONE) cam.at(VW * 0.66, VH * 0.55);
  await cam.live(350);
  await cam.click(coBtn);
  await cam.live(300);
  const sheet = page.locator("[role=dialog]").filter({ hasText: /change order/i }).last();
  await typeIn(cam, sheet.getByPlaceholder(/Move the kitchen outlet/), CO_TITLE, 26);
  await cam.live(150);
  await typeIn(cam, sheet.getByPlaceholder(/upgraded vanity/), CO_ITEM, 24);
  await cam.live(150);
  await typeIn(cam, sheet.getByLabel("Unit price"), CO_PRICE, 12);
  await cam.live(350);
  facts.coFoot = one(await sheet.innerText()).match(/\$[\d,.]+ \+ \$[\d,.]+ tax.*?THIS CHANGE \+\$[\d,.]+/i)?.[0] ?? "";
  facts.coBecomes = one(await sheet.innerText()).match(/Contract becomes \$[\d,.]+/i)?.[0] ?? "";
  // the sheet's foot (Send for approval) sits where the caption is: the caption goes up
  cam.platePos("top");
  await cam.live(250);
  await cam.click(sheet.getByRole("button", { name: /Send for approval/i }));
  await answer(cam, () => page.getByText(/Copy link|Mark approved/i).first().isVisible());
  await cam.live(400);
  const co = db("select publicToken from ChangeOrder where proposalId=? order by createdAt desc", prop);
  facts.co = { token: co, status: db("select status from ChangeOrder where publicToken=?", co), amount: db("select amount from ChangeOrder where publicToken=?", co), total: db("select total from ChangeOrder where publicToken=?", co) };

  // ── 07 · approved: the client signs the change, the contract follows ──
  await hp.goto(`${BASE}/co/${co}`, { waitUntil: "domcontentloaded", timeout: T_OUT });
  await settle(hp, 2000);
  await cam.attach(hp);
  cam.platePos("bottom");
  cam.cut(0.4);
  const coName = hp.getByPlaceholder(/full name/i).first();
  await cam.jump(PHONE ? hp.getByText(/Original contract/i).first() : hp.locator("body"), PHONE ? 60 : 0);
  await cam.snap(true);
  cam.mark("07");
  if (!PHONE) cam.at(VW * 0.7, VH * 0.6);
  await cam.live(350);
  await typeIn(cam, coName, CLIENT_NAME, 16, PHONE ? { top: 150 } : {});
  await cam.live(150);
  await cam.click(hp.locator("input[type=checkbox]").first());
  await cam.live(250);
  await cam.click(hp.getByRole("button", { name: /Approve/i }).first());
  await answer(cam, () => hp.getByText(/Signed by/i).first().isVisible());
  // a phone: the signature line comes in under the new total — up into view, clear of the caption
  // a phone: the page ends on the signature line, under the caption — the caption goes up for it
  if (PHONE) { await cam.live(250); cam.platePos("top"); await cam.live(1500); }
  else await cam.live(1500);
  facts.coApproved = db("select status from ChangeOrder where publicToken=?", co);
  if (PHONE) {
    // the phone's last scene: the project's Proposals card, the contract with the change in it
    await page.goto(`${BASE}/dashboard/projects/${pid}`, { waitUntil: "domcontentloaded", timeout: T_OUT });
    await settle(page, 2500);
    await cam.attach(page);
    const card7 = page.locator(".mpd-prop-co").first();
    await card7.waitFor({ timeout: T_OUT });
    await cam.jump(card7, 150);
    await page.waitForTimeout(1200);
    await cam.jump(card7, 150);
    await page.waitForTimeout(700);
    cam.platePos("bottom");
    cam.cut(0.4);
    await cam.snap(true);
    await cam.live(2400);
  }
  facts.coCard = one(await hp.locator("body").innerText()).slice(0, 600);
  // what the project now says (read, not filmed): the contract with the change, the payments after it
  await page.goto(`${BASE}/dashboard/projects/${pid}`, { waitUntil: "domcontentloaded", timeout: T_OUT });
  await settle(page, 2500);
  facts.contract = one(await page.locator(PHONE ? "body" : 'section[aria-label="Proposals in this project"]').first().innerText()).match(/Sold.*?was \$[\d,]+/)?.[0] ?? "";
  facts.payments = one(await page.locator("[data-project-payments]").first().innerText());

  saveTape();
  console.log("walk:", cam.T.toFixed(2), "s /", cam.shots.length, "frames");
  console.log(JSON.stringify(facts, null, 1));
  await b.close();
  if (errors.length) console.log("PAGE ERRORS:", errors.slice(0, 5).join(" | "));
})().catch((e) => { try { saveTape(); } catch {} console.error("RECORD ERROR", e.message.split("\n")[0], (e.stack || "").split("\n").find((l) => l.includes("record.js"))); process.exit(1); });
