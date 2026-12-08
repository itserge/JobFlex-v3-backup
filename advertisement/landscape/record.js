// The camera for the landscaping landing's demo videos: walks the real Lawn & landscape estimator
// (/dashboard/lawn-estimator) on the stand (a production build, own port, own copy of dev.db) and records it.
//   node record.js 16x9   → rec/16x9/<seg>/NNNNN.jpg + rec/16x9/tape.json
//   node record.js 4x5    → rec/4x5/…   (the handheld layout: 390×650 CSS px, touch, at 810×1350 px — see VH)
// The fence demo's camera (advertisement/fence/record.js), one to one: nothing is drawn on the page, every frame is a
// CDP screenshot of the app as it answers; the pointer, the finger, the captions and the end card are the film's
// (film-demo.html), placed from what this script logs (tape.json). The film clock runs with the wall clock while the
// page is live (typing, the read, the pencil — real pace); a scroll is stepped frame by frame; a page load and a wait
// past a second or so are cut (the next frame cross-fades in).
//
// The yard: the estimator draws on the USDA aerial photo it measured (the stand's build has no map key, so no map
// load is billed). The areas are traced on that photo: their corners are given in the photo's own pixels (AREAS),
// turned into screen pixels through where the page has put the photo — a person traces what they see.
const { chromium } = require("playwright-core");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const FMT = process.argv[2] === "4x5" ? "4x5" : "16x9";
const PHONE = FMT === "4x5";
const ROOT = path.resolve(__dirname, "../..");
const STAND = path.join(ROOT, process.env.STAND || ".cache/lawn-rec");
const DB = path.join(STAND, process.env.DBNAME || "rec.db");
const BASE = process.env.BASE || "http://localhost:4111";
const REC = path.join(__dirname, "rec", FMT);
// a real house on a real lot (Wake County's parcel, stand/parcels.json); the town comes from the address as typed
const TYPED = "7211 Sunset View Ct, Willow Spring, NC";
const CLIENT_ID = "lawnrec_client"; // stand/make-db.py
const CLIENT_NAME = "Emily Carter";
// The areas, in the photo's pixels (the read's grid: 293 × 348 px at 0.30 m — 2025-07 NAIP over this lot).
const AREAS = {
  // the lawn, front and back round the house, inside the lot line and short of the woods at the back
  lawn: [[72, 104], [96, 92], [122, 96], [140, 122], [158, 152], [178, 172], [200, 190], [218, 214], [234, 246], [222, 258], [196, 276], [166, 290], [136, 297], [104, 298], [78, 296], [54, 291], [56, 262], [60, 226], [63, 190], [66, 150], [69, 124]],
  // the bed along the front of the house, from the walk to the corner shrubs
  bed: [[122, 278], [140, 264], [158, 248], [176, 236], [186, 242], [170, 256], [152, 270], [132, 286]],
  // the wooded point at the back of the lot: brush and small trees to clear
  clear: [[80, 50], [103, 50], [116, 70], [126, 88], [112, 96], [94, 90], [76, 100], [78, 74]],
};
// the one-time job: the estimator ticks what was drawn (mowing, mulch, clearing); the contractor adds these
const ADD = (process.env.ADD || "aerate").split(",");

// The phone: 390 wide like the fence and HVAC demos, but 650 tall, not 488 — the estimator's sending bar (the total,
// the client, Save, Make it, Send) stays at the screen's foot and is 245 px tall on a phone: at 488 the yard would have
// 187 px above it, at 650 the whole map card (324 px) is in view. 650 × 2.077 = 1350, the 4:5 frame's height; the
// screen is 810 px wide in it, centred (film-demo.html).
const VW = PHONE ? 390 : 1920, VH = PHONE ? 650 : 1080;
const DSF = PHONE ? 1350 / 650 : 1;
const FPS = 30, FRAME_MS = 1000 / FPS;
const UA_PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
// set dressing, in the browser only: the desktop film hides the sidebar so the page takes the frame; the floating
// help button, dev chrome and the estimator's "Admin preview" tag (the tool is in preview — said in the README) go
const CSS = [
  ".jfsup-fab{display:none!important}nextjs-portal{display:none!important}[data-trial-watermark]{display:none!important}",
  "[class*='filing-chip-module'][class*='__chip']{display:none!important}",
  "[data-lawn-tabs] [class*='adminNote']{display:none!important}",
  PHONE ? "" : "aside.sb{display:none!important}.layout{grid-template-columns:minmax(0,1fr)!important}",
].join("");
const T_OUT = 180000;
// the desktop caption plate takes the bottom of the frame from here down (film-demo.html)
const SAFE_Y = 900;
// the phone's caption plate, at the bottom, starts here (CSS px of 650: film-demo.html, 1350 − 16 − 232 film px)
const PLATE_TOP = Math.floor((1350 - 16 - 232) / DSF);
// the estimator's sending bar stays at the foot of the window: what is under it is not in reach
let FOOT = VH;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const io = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// ── the camera ────────────────────────────────────────────────────────────
class Cam {
  constructor(name) {
    this.name = name; this.T = 0; this.n = 0; this.last = null; this.pendingFade = 0;
    this.shots = []; this.moves = []; this.clicks = []; this.taps = []; this.swipes = []; this.strokes = []; this.marks = []; this.plate = []; this.pos = null;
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
  async moveTo(x, y, dur, quick = false) {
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
    if (!quick) await this.live(90); // the hover lands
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
    if (r.y < (PHONE ? 57 : 74) || r.y + r.height > FOOT - 8) await this.bring(loc, o.top ?? (PHONE ? 140 : 110), 0.6);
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
      this.T += Math.max(dt, (Date.now() - w0) / 1000);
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
      // the dashboard shell scales its content with CSS zoom: a scroll moves the page k px a scroll unit
      const st0 = s.scrollTop, y0 = el.getBoundingClientRect().top;
      s.style.scrollBehavior = "auto"; s.scrollTop = st0 + (st0 + 20 <= max ? 20 : -20);
      const k = Math.abs(y0 - el.getBoundingClientRect().top) / Math.abs(s.scrollTop - st0) || 1;
      s.scrollTop = st0;
      const want = Math.max(0, Math.min(max, s.scrollTop + (el.getBoundingClientRect().top - top) / k));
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
      const st0 = s.scrollTop, y0 = el.getBoundingClientRect().top, max = s.scrollHeight - s.clientHeight;
      s.scrollTop = st0 + (st0 + 20 <= max ? 20 : -20);
      const k = Math.abs(y0 - el.getBoundingClientRect().top) / Math.abs(s.scrollTop - st0) || 1;
      s.scrollTop = st0 + (y0 - top) / k;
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
    return { name: this.name, dir: this.name, dur: +this.T.toFixed(4), shots: this.shots, moves: this.moves, clicks: this.clicks, taps: this.taps, swipes: this.swipes, strokes: this.strokes, marks: this.marks, plate: this.plate };
  }
}


// ── the stand ─────────────────────────────────────────────────────────────
async function context(b, o = {}) {
  const opts = PHONE
    ? { viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, userAgent: UA_PHONE }
    : { viewport: { width: VW, height: VH }, deviceScaleFactor: DSF };
  const ctx = await b.newContext({ ...(o.signedIn === false ? {} : { storageState: path.join(STAND, "state.json") }), ...opts, locale: "en-US", timezoneId: "America/New_York" });
  // nothing leaves the stand for an analytics or ad service
  await ctx.route(/facebook\.(com|net)|posthog|googletagmanager|google-analytics|sentry\.io|doubleclick|clarity\.ms/, (r) => r.abort());
  // the bell counts nothing older than "now" (the shop's notifications are test rows); the estimator in English
  await ctx.addInitScript(() => { try { localStorage.setItem("jf.bell.seenAt", String(Date.now() + 864e5)); localStorage.setItem("jf-lawn-lang", "en"); } catch {} });
  await ctx.addInitScript((css) => {
    const put = () => { if (document.getElementById("film-css")) return; const s = document.createElement("style"); s.id = "film-css"; s.textContent = css; (document.head || document.documentElement).appendChild(s); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", put); else put();
  }, CSS);
  return ctx;
}
async function settle(page, extra = 1200) {
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForTimeout(extra);
}
/** Photo pixels → viewport CSS px, through where the page has put the photo. */
const photoPx = (page, pts) => page.evaluate((pts) => {
  const img = document.querySelector("[data-lawn-draw-map] img");
  const r = img.getBoundingClientRect(), u = new URL(img.src, location.href);
  const w = +u.searchParams.get("w"), h = +u.searchParams.get("h");
  return pts.map(([x, y]) => ({ x: r.left + (x / w) * r.width, y: r.top + (y / h) * r.height }));
}, pts);
const db = (sql, ...args) => execFileSync("python", ["-c", `import sqlite3,sys,json;r=sqlite3.connect(sys.argv[1]).execute(sys.argv[2],json.loads(sys.argv[3])).fetchone();print(r[0] if r else '')`, DB, sql, JSON.stringify(args)]).toString().trim();
const one = (s) => s.replace(/\s+/g, " ").trim();

/** Trace an area with the pencil: down at its first corner, round it, back to the start (the area closes and locks).
 *  A desk: click, then the pointer travels (no button held — the line follows it). A phone: the finger stays down. */
async function trace(cam, page, corners, pxPerS = PHONE ? 260 : 800) {
  // round to the start and a little on along the first side: the line comes back over its start and closes
  const c0 = corners[0], c1 = corners[1];
  const pts = await photoPx(page, [...corners, c0, [c0[0] + (c1[0] - c0[0]) * 0.35, c0[1] + (c1[1] - c0[1]) * 0.35]]);
  const len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  if (!PHONE) {
    await cam.clickAt(pts[0].x, pts[0].y, { dur: 0.55 });
    await cam.live(120);
    for (let i = 1; i < pts.length; i++) await cam.moveTo(pts[i].x, pts[i].y, Math.max(0.12, len(pts[i - 1], pts[i]) / pxPerS), true);
    await cam.live(90);
    return;
  }
  // the finger: a touch that travels, sent through CDP (Playwright's touchscreen only taps)
  const t0 = cam.T;
  const trail = [];
  const send = (type, p) => cam.cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p.x, y: p.y, radiusX: 6, radiusY: 6, force: 1, id: 1 }] : [] });
  await cam.live(200);
  await send("touchStart", pts[0]);
  trail.push({ t: +cam.T.toFixed(4), x: pts[0].x, y: pts[0].y });
  await cam.live(120);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dur = Math.max(0.1, len(a, b) / pxPerS), s0 = cam.T;
    await cam.live(dur * 1000, null, async (T) => {
      const q = Math.min(1, (T - s0) / dur);
      const p = { x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q };
      await send("touchMove", p);
      trail.push({ t: +T.toFixed(4), x: +p.x.toFixed(1), y: +p.y.toFixed(1) });
    });
  }
  await send("touchEnd", null);
  trail.push({ t: +cam.T.toFixed(4), x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
  cam.strokes.push({ t0: +t0.toFixed(4), t1: +cam.T.toFixed(4), pts: trail });
}

const facts = {};
(async () => {
  fs.mkdirSync(REC, { recursive: true });
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [];
  const ctx = await context(b);
  const est = new Cam("est");
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
  await page.goto(`${BASE}/dashboard/lawn-estimator`, { waitUntil: "domcontentloaded", timeout: T_OUT });
  await page.locator("[data-lawn-start]").waitFor({ timeout: T_OUT });
  await settle(page, 2000);
  await est.attach(page);
  await est.snap(true);

  // 01 · the address → the lot from the air
  est.mark("01");
  // a phone's address field and Measure it sit low on the screen: the caption up top while they are used
  if (PHONE) est.platePos("top");
  if (!PHONE) est.at(VW * 0.62, VH * 0.62);
  await est.live(150);
  await est.click(page.locator("[data-lawn-address]"), { dx: 0.3 });
  await est.type(TYPED, 16);
  await est.live(250);
  await est.click(page.locator("[data-lawn-measure]"));
  const r0 = Date.now();
  // the read: its steps tick for a moment, the rest of the wait is cut
  await est.live(700, () => page.locator("[data-lawn-site]").isVisible());
  if (!(await page.locator("[data-lawn-site]").isVisible())) {
    await page.locator("[data-lawn-site]").waitFor({ timeout: T_OUT });
    est.cut(0.4);
  }
  await page.waitForFunction(() => { const i = document.querySelector("[data-lawn-draw-map] img"); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: T_OUT });
  await page.waitForTimeout(500);
  facts.readMs = Date.now() - r0;
  facts.head = one(await page.locator("[data-lawn-site] header").first().innerText());
  console.log("read", facts.readMs, "ms ·", facts.head);
  await est.live(300);
  FOOT = (await page.locator("[data-lawn-cta]").boundingBox()).y;
  // the map up, whole, above the sending bar
  const card = page.locator("[data-lawn-map-card]");
  const MAP_TOP = PHONE ? 56 : 82;
  if (PHONE) {
    // a phone's map card (407 px) is taller than the room above the sending bar (349): the photo a step out (−), so
    // the whole lot sits in the part of the card that is in view
    await est.bring(card, 18, 0.7);
    await est.live(200);
    await est.click(page.locator('[data-lawn-draw-map] button[aria-label="Zoom out"]'));
    await est.live(450);
    await est.bring(card, MAP_TOP, 0.4);
  } else await est.bring(card, MAP_TOP, 0.7);
  await est.live(300);

  // 02 · the grass
  est.mark("02");
  if (PHONE) est.platePos("bottom");
  await trace(est, page, AREAS.lawn);
  await est.live(1000);
  facts.afterLawn = one(await page.locator("[data-lawn-tally]").innerText());
  facts.lawnNote = one(await page.locator("[data-lawn-note]").innerText().catch(() => ""));
  facts.cards = one(await page.locator("[data-lawn-services]").innerText());
  console.log("lawn:", facts.afterLawn, "|", facts.lawnNote);

  // 03 · the beds
  est.mark("03");
  await est.bring(card, MAP_TOP, 0.3);
  await est.click(page.locator('[data-lawn-tool="bed"]'));
  await est.live(200);
  await trace(est, page, AREAS.bed, PHONE ? 200 : 480);
  await est.live(650);
  facts.afterBed = one(await page.locator("[data-lawn-tally]").innerText());

  // 04 · the ground to clear
  est.mark("04");
  await est.bring(card, MAP_TOP, 0.3);
  await est.click(page.locator('[data-lawn-tool="clear"]'));
  await est.live(200);
  await trace(est, page, AREAS.clear, PHONE ? 200 : 480);
  await est.live(650);
  facts.afterClear = one(await page.locator("[data-lawn-tally]").innerText());
  facts.areas = one(await page.locator("[data-lawn-shapes]").innerText());
  console.log("areas:", facts.areas);

  // 05 · the job: both cards carry their price — a one-time job
  est.mark("05");
  facts.once = one(await page.locator('[data-lawn-job-price="once"]').innerText());
  facts.plan = one(await page.locator('[data-lawn-job="plan"]').innerText());
  const onceCard = page.locator('[data-lawn-job="once"]');
  if (!PHONE) { const c = await est.center(page.locator('[data-lawn-job="plan"]'), 0.5, 0.6); await est.moveTo(c.x, c.y, 0.5); await est.live(350); }
  await est.click(onceCard);
  await est.live(600);

  // 06 · the price: what stands on the ground to clear, two more services, one price nudged
  est.mark("06");
  await est.click(page.locator('[data-lawn-clear-level="trees"]'));
  await est.live(450);
  for (const id of ADD) {
    const tick = page.locator(`[data-lawn-service="${id}"] input[type=checkbox]`);
    if (!(await tick.count())) { console.log("no service", id); continue; }
    await est.click(tick);
    await est.live(500);
  }
  // the aeration, priced under the market's range: the shop's own price typed over it, the total following
  const svc = process.env.BUMP || "aerate", own = process.env.OWN || "195";
  facts.bumpBefore = await page.locator(`[data-lawn-service="${svc}"] [data-lawn-price]`).inputValue().catch(() => "");
  await est.click(page.locator(`[data-lawn-service="${svc}"] [data-lawn-price]`));
  await est.live(200);
  await est.type(own, 8);
  await page.keyboard.press("Enter");
  await est.live(900);
  facts.bumpAfter = await page.locator(`[data-lawn-service="${svc}"] [data-lawn-price]`).inputValue().catch(() => "");
  facts.bumpTag = one(await page.locator(`[data-lawn-service="${svc}"]`).innerText());
  facts.total = one(await page.locator("[data-lawn-once-total]").innerText());
  facts.lines = await page.locator('[data-lawn-service][data-lawn-service-on="1"]').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
  console.log("total", facts.total, facts.lines);

  // 07 · the client, and Send — the sending bar is at the foot of the frame: the desk caption goes up
  est.mark("07");
  est.platePos("top");
  await est.click(page.locator("[data-lawn-client]"), { dx: 0.3 });
  await est.type("Emi", 9);
  const opt = page.locator(`[data-lawn-client-option="${CLIENT_ID}"]`);
  await est.live(2500, () => opt.isVisible());
  await est.live(200);
  await est.click(opt);
  await est.live(250);
  await est.click(page.locator("[data-lawn-send]"));
  await est.live(450);
  facts.ask = one(await page.locator("[data-lawn-cta-ask]").innerText().catch(() => ""));
  await est.click(page.locator("[data-lawn-send-yes]"));
  // the proposal is written and sent: a wait past a moment is cut
  await est.live(700, () => page.locator("[data-lawn-made]").isVisible());
  if (!(await page.locator("[data-lawn-made]").isVisible())) { await page.locator("[data-lawn-made]").waitFor({ timeout: T_OUT }); await page.waitForTimeout(150); est.cut(0.3); }
  await est.live(950);
  facts.sent = one(await page.locator("[data-lawn-made]").innerText().catch(() => ""));
  console.log("sent:", facts.sent);
  const href = await page.locator("[data-lawn-made] a").first().getAttribute("href");
  const proposalId = href.split("/").pop();
  const publicId = db("select publicId from Proposal where id=?", proposalId);
  facts.proposal = { id: proposalId, publicId, total: db("select total from Proposal where id=?", proposalId), status: db("select status from Proposal where id=?", proposalId) };

  // 08 · her copy — the client's own link, no contractor session: the work, every line, the total, Accept
  const send = new Cam("send");
  const hctx = await context(b, { signedIn: false });
  const hp = await hctx.newPage();
  hp.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
  await hp.goto(`${BASE}/portal/q/${publicId}`, { waitUntil: "domcontentloaded", timeout: T_OUT });
  await settle(hp, 2500);
  await send.attach(hp);
  await send.snap(true);
  send.mark("08");
  send.platePos("bottom");
  if (!PHONE) send.at(VW * 0.7, VH * 0.62);
  await send.live(PHONE ? 300 : 400);
  const accept = hp.getByRole("button", { name: /Accept/i }).first();
  if (!PHONE) { const a = await send.center(accept); await send.moveTo(a.x, a.y, 0.7); }
  await send.live(1000);
  // down the estimate's lines to the total
  const detail = hp.getByText(/Estimate detail/i).first();
  if (await detail.count()) { await send.bring(detail, PHONE ? 70 : 90, 1.1); await send.live(1300); }
  facts.portal = (await hp.locator("body").innerText()).split("\n").filter(Boolean).slice(0, 60);

  const tape = { fmt: FMT, vw: VW, vh: VH, dsf: DSF, fps: FPS, order: ["est", "send"], segs: { est: est.json(), send: send.json() }, facts };
  fs.writeFileSync(path.join(REC, "tape.json"), JSON.stringify(tape, null, 1));
  fs.writeFileSync(path.join(REC, "tape.js"), `window.TAPE = ${JSON.stringify(tape)};\n`);
  console.log("segments:", Object.entries(tape.segs).map(([k, s]) => `${k} ${s.dur.toFixed(2)}s/${s.shots.length} frames`).join(" · "));
  await b.close();
  if (errors.length) console.log("PAGE ERRORS:", errors.slice(0, 5).join(" | "));
})().catch((e) => { console.error("RECORD ERROR", e.message.split("\n")[0]); process.exit(1); });
