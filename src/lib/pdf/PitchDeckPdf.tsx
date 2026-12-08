// THE PITCH DECK AS A PDF (owner, 2026-11-18: "pull out the pitch deck from the investors link, in a separate PDF
// file, presented with the blurb on the top, updated with all we have already in JobFlex — that we would send it to
// anyone we want"). One 16:9 page per slide, built like the other PDFs here (InvestorPdf, ProposalPdf).
//
// WHAT IS ON IT. The owner's blurb first, word for word. Then the investor link's deck, slide for slide
// (components/v3/investor-deck/pitch-deck) — the same sentences, the same outside facts with their sources
// (pitch-facts), the same live figures (lib/investors, the readers' copy) and the landing page's comparison — with
// what JobFlex has gained since that deck was written: projects for builders and remodelers, the office that follows
// up, the newer estimators, and the prices a new shop sees today. The link's three calculators are sliders; paper has
// none, so each is shown at the example it opens on, and says it is an example. The founders are on this PDF
// (owner, 2026-11-18) — never on the link.
//
// WITHOUT FIGURES. `figures: false` leaves out every page that carries a live number, and the cover's counts: a copy
// for people who have not been let through the link's door.
//
// The built-in typefaces only (Helvetica, Courier): nothing to load, nothing that can fail on the server. They lack a
// few signs the live sentences use — lib/pitchDeckPdfShared pdfSafe says those in letters.
import * as React from "react";
import { Circle, Document, Font, Image, Line, Link, Page, Path, Rect, Svg, Text, View } from "@react-pdf/renderer";
import type { PitchData } from "@/components/v3/investor-deck/pitch-deck";
import { countedAds, customersWords } from "@/lib/investorModel";
import { ALL_TRADE_SHOPS, FINANCING, HOURS_FACT, LEAD_PRICES, LEADER, MARKET_FACTS, type PitchSource } from "@/components/v3/investor-deck/pitch-facts";
import { aheadAt, bigDollars, dayOfYear, recurringAhead, recurringStory } from "@/lib/investorRecurring";
import { COMPARE_ROWS_PER_PAGE, FIGURE_PAGES, PITCH_BLURB, pdfSafe, pitchPages, referencePlan, type PitchPageId, type PitchPerson, type PitchPricing } from "@/lib/pitchDeckPdfShared";

// Words are never broken with a hyphen at a line's end (the library's habit): a deck reads in whole words.
Font.registerHyphenationCallback((word) => [word]);

export type PitchPdfImage = { data: Buffer; format: "jpg" } | null;

export interface PitchPdfData {
  /** The investor link's own deck data: the figures as its readers see them, the comparison, the owner's words. */
  deck: PitchData;
  figures: boolean;
  pricing: PitchPricing;
  team: PitchPerson[];
  /** The screens, by name (public/investors/deck-pdf/<name>.jpg); a missing one leaves an empty frame. */
  images: Record<string, PitchPdfImage>;
  /** A test copy: the pages with figures are marked, so nobody takes its numbers for JobFlex's. */
  sample?: boolean;
}

// ── the sheet ────────────────────────────────────────────────────────────────

const W = 880;
const H = 495;
const PAD_X = 38;
const INNER = W - PAD_X * 2;

type Tone = "paper" | "blue" | "ink";
const THEME: Record<Tone, { bg: string; ink: string; soft: string; muted: string; hair: string; accent: string; card: string; grid: string | null }> = {
  paper: { bg: "#ffffff", ink: "#0a0a0a", soft: "#2a2a2a", muted: "#5a5a5a", hair: "#d9d6cf", accent: "#1854a0", card: "#f2f0eb", grid: null },
  blue: { bg: "#1854a0", ink: "#ffffff", soft: "#e4ecf7", muted: "#b9cbe5", hair: "#5d86bd", accent: "#ffffff", card: "#2a62a9", grid: "#3f72b4" },
  ink: { bg: "#0d1117", ink: "#ffffff", soft: "#dfe3ea", muted: "#a3acb9", hair: "#3a4250", accent: "#8db5ef", card: "#171d27", grid: "#1a212c" },
};
const GOOD = "#2c6335";
const PAID = "#96691a";

const BOLD = "Helvetica-Bold";
const MONO = "Courier";
const MONO_BOLD = "Courier-Bold";

const n = (v: number) => v.toLocaleString("en-US");
const dollars = (cents: number) => "$" + Math.round(cents / 100).toLocaleString("en-US");
const money = (cents: number | null) => (cents === null ? "—" : dollars(cents));
const price = (cents: number) => (cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`);
const compact = (cents: number) => {
  const d = cents / 100;
  if (d >= 1e9) return `$${(d / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
  if (d >= 1e6) return `$${(d / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  if (d >= 1e4) return `$${Math.round(d / 1e3)}K`;
  return `$${n(Math.round(d))}`;
};
/** "$1.2M", "$48k", "$650", "-$340": a chart's axis and line ends. */
const axisMoney = (cents: number) => {
  const d = Math.abs(cents) / 100;
  const unit = (v: number, suffix: string) => `$${v >= 10 || Number.isInteger(v) ? Math.round(v) : v.toFixed(1)}${suffix}`;
  const text = d >= 1e6 ? unit(d / 1e6, "M") : d >= 1e3 ? unit(d / 1e3, "k") : `$${Math.round(d)}`;
  return cents < 0 ? `-${text}` : text;
};
const niceStep = (v: number) => {
  if (v <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
};
const longDate = (iso: string) => new Date(iso + (iso.length === 10 ? "T12:00:00" : "")).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// The helpers below are drawn on paper sheets only; the two coloured sheets (the cover and the ask in blue, the example
// shop in ink) set their own colours. No React context: a route handler runs React's server build, which has none.

function GridLines({ color }: { color: string }) {
  const step = 32;
  const xs = Array.from({ length: Math.floor(W / step) }, (_, i) => (i + 1) * step);
  const ys = Array.from({ length: Math.floor(H / step) }, (_, i) => (i + 1) * step);
  return (
    <Svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
      {xs.map((x) => <Line key={`x${x}`} x1={x} x2={x} y1={0} y2={H} stroke={color} strokeWidth={0.6} />)}
      {ys.map((y) => <Line key={`y${y}`} x1={0} x2={W} y1={y} y2={y} stroke={color} strokeWidth={0.6} />)}
    </Svg>
  );
}

function Sheet({ tone = "paper", kicker, index, total, foot, sample, children }: { tone?: Tone; kicker: string; index: number; total: number; foot: string; sample?: boolean; children: React.ReactNode }) {
  const c = THEME[tone];
  return (
    <>
      {/* The page has no padding of its own: the grid is as tall as the page, and a thing taller than what a page's
          padding leaves is pushed onto a page by itself. One box of the page's size holds everything, unbroken. */}
      <Page size={[W, H]} style={{ backgroundColor: c.bg, color: c.ink, fontFamily: "Helvetica", fontSize: 10 }}>
        {c.grid ? <GridLines color={c.grid} /> : null}
        <View wrap={false} style={{ width: W, height: H, paddingTop: 24, paddingHorizontal: PAD_X, paddingBottom: 30 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1.2, borderBottomColor: tone === "paper" ? c.ink : c.hair, paddingBottom: 7 }}>
            <Text style={{ fontFamily: MONO_BOLD, fontSize: 8, letterSpacing: 1.3, textTransform: "uppercase", color: c.accent }}>{kicker}</Text>
            <Text style={{ fontFamily: MONO, fontSize: 8, color: c.muted }}>{index} / {total}</Text>
          </View>
          <View style={{ flexGrow: 1, justifyContent: "center", paddingTop: 10 }}>{children}</View>
        </View>
        <View style={{ position: "absolute", left: PAD_X, right: PAD_X, bottom: 11, flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ fontFamily: MONO, fontSize: 6.8, letterSpacing: 0.6, color: c.muted }}>JOBFLEX · JOBFLEX.APP</Text>
          <Text style={{ fontFamily: MONO, fontSize: 6.8, letterSpacing: 0.4, color: c.muted }}>{foot}</Text>
        </View>
        {sample ? (
          <Text style={{ position: "absolute", left: 0, right: 0, top: 214, textAlign: "center", fontFamily: BOLD, fontSize: 54, letterSpacing: 4, color: "#c0392b", opacity: 0.16, transform: "rotate(-14deg)" }}>SAMPLE NUMBERS</Text>
        ) : null}
      </Page>
    </>
  );
}

function Title({ children, size = 22, width }: { children: React.ReactNode; size?: number; width?: number }) {
  return <Text style={{ fontFamily: BOLD, fontSize: size, letterSpacing: -0.45, lineHeight: 1.12, marginBottom: 12, maxWidth: width ?? 760 }}>{children}</Text>;
}

function Points({ items, size = 10.5, gap = 8 }: { items: Array<[string, string]>; size?: number; gap?: number }) {
  const c = THEME.paper;
  return (
    <View style={{ gap }}>
      {items.map(([lead, text]) => (
        <View key={lead} style={{ flexDirection: "row", gap: 9 }}>
          <View style={{ width: 5, height: 5, marginTop: size * 0.42, backgroundColor: c.accent }} />
          <Text style={{ flex: 1, fontSize: size, lineHeight: 1.42, color: c.soft }}><Text style={{ fontFamily: BOLD, color: c.ink }}>{lead} </Text>{text}</Text>
        </View>
      ))}
    </View>
  );
}

/** A screen in a frame, cut from its top. `wide`: the newer screens, filmed wider (1120 × 620) than the tour's (1120 × 700). */
function Shot({ img, w, h, phone = false, wide = false }: { img: PitchPdfImage | undefined; w: number; h: number; phone?: boolean; wide?: boolean }) {
  const c = THEME.paper;
  const ratio = phone ? 2 : wide ? 620 / 1120 : 0.625;
  return (
    <View style={{ width: w, height: h, borderWidth: phone ? 3 : 1.2, borderColor: c.ink, borderRadius: phone ? 12 : 0, overflow: "hidden", backgroundColor: c.card }}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf Image has no alt prop */}
      {img ? <Image src={img} style={{ width: w - (phone ? 6 : 2.4), height: (w - (phone ? 6 : 2.4)) * ratio }} /> : null}
    </View>
  );
}

function Sources({ list }: { list: PitchSource[] }) {
  const c = THEME.paper;
  const seen = list.filter((x, i) => list.findIndex((y) => y.url === x.url) === i);
  return (
    <Text style={{ fontSize: 6.6, lineHeight: 1.4, color: c.muted, marginTop: 8 }}>
      Sources: {seen.map((x, i) => (
        <React.Fragment key={x.url}>{i ? " · " : ""}<Link src={x.url} style={{ color: c.muted, textDecoration: "underline" }}>{x.label}</Link></React.Fragment>
      ))}
    </Text>
  );
}

function Kpis({ items }: { items: Array<[string, string]> }) {
  const c = THEME.paper;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", borderTopWidth: 1.5, borderLeftWidth: 1.5, borderColor: c.ink }}>
      {items.map(([value, label]) => (
        <View key={label} style={{ width: "33.333%", minHeight: 112, padding: 14, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: c.ink, justifyContent: "center" }}>
          <Text style={{ fontFamily: BOLD, fontSize: 30, letterSpacing: -0.8, marginBottom: 5 }}>{value}</Text>
          <Text style={{ fontSize: 9, lineHeight: 1.4, color: c.muted }}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  const c = THEME.paper;
  return <Text style={{ fontSize: 8.6, lineHeight: 1.45, color: c.muted, marginTop: 10 }}>{children}</Text>;
}

/** Three numbered steps, each a boxed row: who, what, how. */
function Steps({ items }: { items: Array<[string, string, string]> }) {
  const c = THEME.paper;
  return (
    <View style={{ gap: 6 }}>
      {items.map(([who, what, how]) => (
        <View key={who} style={{ flexDirection: "row", gap: 10, borderWidth: 1.2, borderColor: c.ink, padding: 8 }}>
          <Text style={{ width: 62, fontFamily: MONO_BOLD, fontSize: 7.4, letterSpacing: 0.8, textTransform: "uppercase", color: c.accent, marginTop: 2 }}>{who}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: BOLD, fontSize: 10.2, marginBottom: 2 }}>{what}</Text>
            <Text style={{ fontSize: 8.4, lineHeight: 1.4, color: c.soft }}>{how}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function Ready({ head, items }: { head: string; items: string[] }) {
  const c = THEME.paper;
  return (
    <View style={{ borderLeftWidth: 3, borderLeftColor: GOOD, backgroundColor: c.card, padding: 9, flexDirection: "row", gap: 14, alignItems: "center" }}>
      <Text style={{ width: 150, fontFamily: BOLD, fontSize: 9.6, color: GOOD }}>{head}</Text>
      <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 3 }}>
        {items.map((x) => <Text key={x} style={{ fontSize: 8.2, color: c.soft }}>·  {x}</Text>)}
      </View>
    </View>
  );
}

/** An example worked on paper: the link's slider, stopped where it opens. */
function Example({ lines, sum, note }: { lines: Array<[string, string]>; sum: string; note: string }) {
  const c = THEME.paper;
  return (
    <View style={{ borderWidth: 1.2, borderColor: c.ink, padding: 10, gap: 4 }}>
      <Text style={{ fontFamily: MONO_BOLD, fontSize: 7, letterSpacing: 1, textTransform: "uppercase", color: c.muted }}>An example</Text>
      {lines.map(([l, v]) => (
        <View key={l} style={{ flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 0.6, borderBottomColor: c.hair, paddingBottom: 3 }}>
          <Text style={{ fontSize: 8.8, color: c.soft }}>{l}</Text>
          <Text style={{ fontFamily: BOLD, fontSize: 8.8 }}>{v}</Text>
        </View>
      ))}
      <Text style={{ fontFamily: BOLD, fontSize: 12.5, marginTop: 3 }}>{sum}</Text>
      <Text style={{ fontSize: 7.4, lineHeight: 1.4, color: c.muted }}>{note}</Text>
    </View>
  );
}

function Tick({ color }: { color: string }) {
  return (
    <Svg width={9} height={9} viewBox="0 0 12 12">
      <Path d="M2 6.6 L5 9.6 L10.2 2.6" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  );
}

// ── the two charts, drawn for paper ──────────────────────────────────────────

const CH_W = 600;
const CH_H = 262;
const CH = { l: 44, r: 78, t: 14, b: 22 };

function ChartFrame({ ticks, lo, hi, xLabels, count, todayK, children, ends }: {
  ticks: number[]; lo: number; hi: number; xLabels: Array<{ k: number; text: string }>; count: number; todayK: number;
  children: (x: (k: number) => number, y: (v: number) => number) => React.ReactNode;
  ends: Array<{ y: number; text: string; sub?: string; color: string }>;
}) {
  const c = THEME.paper;
  const plotW = CH_W - CH.l - CH.r;
  const plotH = CH_H - CH.t - CH.b;
  const x = (k: number) => CH.l + (k * plotW) / Math.max(1, count - 1);
  const y = (v: number) => CH.t + plotH - ((Math.max(lo, Math.min(v, hi)) - lo) / (hi - lo || 1)) * plotH;
  return (
    <View style={{ width: CH_W, height: CH_H, borderWidth: 1.2, borderColor: c.ink, backgroundColor: "#ffffff" }}>
      <Svg width={CH_W} height={CH_H} style={{ position: "absolute", left: 0, top: 0 }}>
        {ticks.map((v) => <Line key={v} x1={CH.l} x2={CH_W - CH.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? "#0a0a0a" : "#e3e0d9"} strokeWidth={v === 0 ? 0.9 : 0.6} />)}
        {todayK < count - 1 ? <Rect x={x(todayK)} y={CH.t} width={x(count - 1) - x(todayK)} height={plotH} fill="#f2f0eb" opacity={0.55} /> : null}
        <Line x1={x(todayK)} x2={x(todayK)} y1={CH.t} y2={CH.t + plotH} stroke="#0a0a0a" strokeWidth={0.7} strokeDasharray="2 2" />
        {children(x, y)}
      </Svg>
      {ticks.map((v) => <Text key={v} style={{ position: "absolute", left: 0, width: CH.l - 5, top: y(v) - 4, textAlign: "right", fontFamily: MONO, fontSize: 6.6, color: "#5a5a5a" }}>{axisMoney(v)}</Text>)}
      {xLabels.map(({ k, text }) => <Text key={k} style={{ position: "absolute", left: x(k) - 30, width: 60, top: CH_H - CH.b + 6, textAlign: "center", fontFamily: MONO, fontSize: 6.6, color: "#5a5a5a" }}>{text}</Text>)}
      <Text style={{ position: "absolute", left: x(todayK) + 4, top: CH.t + 1, fontFamily: MONO_BOLD, fontSize: 6.8, color: "#0a0a0a" }}>today</Text>
      {ends.map((e) => (
        <View key={e.text} style={{ position: "absolute", left: CH_W - CH.r + 5, top: e.y - 5, width: CH.r - 8 }}>
          <Text style={{ fontFamily: BOLD, fontSize: 8, color: e.color }}>{e.text}</Text>
          {e.sub ? <Text style={{ fontFamily: MONO, fontSize: 6.4, color: "#5a5a5a" }}>{e.sub}</Text> : null}
        </View>
      ))}
    </View>
  );
}

function Legend({ items, note }: { items: Array<{ color: string; text: string; dash?: boolean; box?: boolean }>; note: string }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 2, marginTop: 5, width: CH_W }}>
      {items.map((i) => (
        <View key={i.text} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View style={i.box ? { width: 9, height: 7, backgroundColor: i.color, opacity: 0.35 } : { width: 12, height: 0, borderTopWidth: 1.8, borderTopColor: i.color, borderTopStyle: i.dash ? "dashed" : "solid" }} />
          <Text style={{ fontSize: 6.8, color: "#2a2a2a" }}>{i.text}</Text>
        </View>
      ))}
      <Text style={{ fontSize: 6.8, color: "#5a5a5a" }}>{note}</Text>
    </View>
  );
}

function Readings({ items }: { items: Array<{ head: string; big: string; unit: string; rows: string[] }> }) {
  const c = THEME.paper;
  return (
    <View style={{ flex: 1, gap: 5 }}>
      {items.map((r) => (
        <View key={r.head} style={{ borderWidth: 1.2, borderColor: c.ink, paddingVertical: 6, paddingHorizontal: 9 }}>
          <Text style={{ fontFamily: MONO_BOLD, fontSize: 6.6, letterSpacing: 0.8, textTransform: "uppercase", color: c.muted, marginBottom: 2 }}>{r.head}</Text>
          <Text style={{ fontFamily: BOLD, fontSize: 16, letterSpacing: -0.3 }}>{r.big} <Text style={{ fontFamily: "Helvetica", fontSize: 8.4, color: c.muted }}>{r.unit}</Text></Text>
          {r.rows.map((x) => <Text key={x} style={{ fontSize: 7.2, lineHeight: 1.35, color: c.muted }}>{pdfSafe(x)}</Text>)}
        </View>
      ))}
    </View>
  );
}

const pathOf = (pts: Array<[number, number]>) => pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join("");

function RecurringPage({ rec }: { rec: NonNullable<PitchData["recurring"]> }) {
  const ahead = recurringAhead(rec);
  const story = recurringStory(rec, ahead);
  const past = rec.history.filter((h) => h.date < rec.today).map((h) => ({ date: h.date, mrr: h.mrrCents, low: h.mrrCents, high: h.mrrCents }));
  const pts = [...past, ...ahead.points.map((p) => ({ date: p.date, mrr: p.mrrCents, low: p.lowCents, high: p.highCents }))];
  const count = pts.length;
  const todayK = Math.max(0, pts.findIndex((p) => p.date === rec.today));
  const end = pts[count - 1];
  const endAhead = aheadAt(ahead, ahead.points.length - 1);
  const top = Math.max(100_00, ...pts.map((p) => p.high));
  const step = niceStep(top / 4);
  const hi = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: Math.round(hi / step) + 1 }, (_, i) => i * step);
  const xLabels = Array.from(new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (count - 1))))).map((k) => ({ k, text: shortDate(pts[k].date) }));
  const marks = ahead.milestones.map((m) => ({ m, k: m.date ? pts.findIndex((p) => p.date === m.date) : -1 })).filter((v) => v.k >= 0);
  const arpa = rec.customers > 0 ? Math.round(rec.mrrCents / rec.customers) : 0;
  const plotH = CH_H - CH.t - CH.b;
  const yOf = (v: number) => CH.t + plotH - (Math.min(v, hi) / hi) * plotH;
  return (
    <View>
      <Title>What JobFlex bills — and where today&apos;s pace takes it</Title>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View>
          <ChartFrame ticks={ticks} lo={0} hi={hi} xLabels={xLabels} count={count} todayK={todayK}
            ends={[{ y: yOf(end.mrr), text: `${axisMoney(end.mrr)}/mo`, sub: `${bigDollars(end.mrr * 12)} ARR`, color: "#1854a0" }]}>
            {(x, y) => (
              <>
                {todayK < count - 1 ? <Path d={`${pathOf(pts.slice(todayK).map((p, i) => [x(todayK + i), y(p.high)]))}${pts.slice(todayK).reverse().map((p, i) => `L${x(count - 1 - i).toFixed(1)},${y(p.low).toFixed(1)}`).join("")}Z`} fill="#1854a0" opacity={0.14} /> : null}
                {todayK > 0 ? <Path d={pathOf(pts.slice(0, todayK + 1).map((p, i) => [x(i), y(p.mrr)]))} stroke="#1854a0" strokeWidth={2} fill="none" /> : null}
                {todayK < count - 1 ? <Path d={pathOf(pts.slice(todayK).map((p, i) => [x(todayK + i), y(p.mrr)]))} stroke="#1854a0" strokeWidth={1.6} strokeDasharray="5 3" fill="none" /> : null}
                <Circle cx={x(todayK)} cy={y(pts[todayK].mrr)} r={3} fill="#1854a0" />
                {marks.map(({ m, k }) => <Circle key={m.arrCents} cx={x(k)} cy={y(m.arrCents / 12)} r={3.4} fill="#ffffff" stroke="#0a0a0a" strokeWidth={1.4} />)}
              </>
            )}
          </ChartFrame>
          <Legend
            items={[{ color: "#1854a0", text: `MRR — what Stripe bills a month${rec.basis === "record" ? " (the record: list prices)" : ""}` }, { color: "#1854a0", text: "Likely range", box: true }, ...(marks.length ? [{ color: "#0a0a0a", text: `ARR milestones: ${marks.map(({ m }) => `${bigDollars(m.arrCents)} ${m.date ? dayOfYear(m.date, rec.today) : ""}`.trim()).join(" · ")}` }] : [])]}
            note={`Solid: counted. Dashed and shaded: ahead at today's pace${ahead.churn > 0 ? `, ${Math.round(ahead.churn * 100)}% a month churn taken off` : ", no churn measured yet"}.`}
          />
        </View>
        <Readings
          items={[
            { head: "MRR · today", big: dollars(rec.mrrCents), unit: "a month", rows: [`${rec.customers} paying · ${dollars(arpa)} each`, rec.basis === "stripe" ? "what Stripe bills, after discounts" : "Stripe not read · list prices"] },
            { head: "ARR · today", big: dollars(rec.mrrCents * 12), unit: "a year", rows: ["MRR × 12"] },
            { head: `In 12 months · ${shortDate(endAhead.date)}`, big: ahead.share === null ? "—" : bigDollars(endAhead.mrrCents * 12), unit: "ARR", rows: [ahead.share === null ? "no measured rate yet" : `${dollars(endAhead.mrrCents)} a month · likely ${bigDollars(endAhead.lowCents * 12)}–${bigDollars(endAhead.highCents * 12)}`] },
            { head: "Each $1 of ads", big: ahead.arrPerAdDollar === null ? "—" : `$${ahead.arrPerAdDollar}`, unit: "of ARR", rows: [ahead.share === null ? "once a trial has ended" : `${Math.round(ahead.share * 100)}% converting · ${dollars(rec.newCustomerCents)}/mo each`] },
          ]}
        />
      </View>
      <Note>{pdfSafe([story.now, story.yearlyBrief, story.ahead].filter(Boolean).join(" "))}</Note>
    </View>
  );
}

function CustomerCostPage({ data }: { data: PitchData }) {
  const u = data.unit;
  const cost = u.cost;
  const pts = cost.points;
  const count = pts.length;
  if (count < 2) {
    return (
      <View>
        <Title>What a customer costs — and where today&apos;s pace takes it</Title>
        <Note>{pdfSafe([u.costWords.now, u.costWords.paidBack].filter(Boolean).join(" "))}</Note>
      </View>
    );
  }
  const todayK = Math.max(0, pts.findIndex((p) => p.date === u.today));
  const now = pts[todayK];
  const end = pts[count - 1];
  const vals = pts.flatMap((p) => [p.grossCents, p.netCents]).filter((v): v is number => v !== null);
  if (cost.pace.costCents !== null) vals.push(cost.pace.costCents);
  const hiRaw = Math.max(100, ...vals);
  const loRaw = Math.min(0, ...vals);
  const step = niceStep((hiRaw - loRaw) / 4);
  const lo = Math.floor(loRaw / step) * step;
  const hi = Math.ceil(hiRaw / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  const xLabels = Array.from(new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (count - 1))))).map((k) => ({ k, text: shortDate(pts[k].date) }));
  /** One series from `from` to `to`, the pen lifted where a day has no value. */
  const series = (pick: (k: number) => number | null, from: number, to: number, x: (k: number) => number, y: (v: number) => number) => {
    let d = "";
    let pen = false;
    for (let k = from; k <= to; k++) {
      const v = pick(k);
      if (v === null) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  const gross = (k: number) => pts[k].grossCents;
  const net = (k: number) => pts[k].netCents;
  const plotH = CH_H - CH.t - CH.b;
  const yOf = (v: number) => CH.t + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const ends: Array<{ y: number; text: string; color: string }> = [];
  if (end.grossCents !== null) ends.push({ y: yOf(end.grossCents), text: `${axisMoney(end.grossCents)} to win`, color: "#0a0a0a" });
  if (end.netCents !== null) {
    let ny = yOf(end.netCents);
    if (ends[0] && Math.abs(ny - ends[0].y) < 11) ny = ends[0].y + (ny >= ends[0].y ? 11 : -11);
    ends.push({ y: ny, text: end.netCents <= 0 ? "paid back" : `${axisMoney(end.netCents)} after`, color: "#1854a0" });
  }
  const pace = cost.pace;
  return (
    <View>
      <Title>What a customer costs — and where today&apos;s pace takes it</Title>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View>
          <ChartFrame ticks={ticks} lo={lo} hi={hi} xLabels={xLabels} count={count} todayK={todayK} ends={ends}>
            {(x, y) => (
              <>
                {pace.costCents !== null ? <Line x1={CH.l} x2={CH_W - CH.r} y1={y(pace.costCents)} y2={y(pace.costCents)} stroke="#96691a" strokeWidth={0.9} strokeDasharray="1.5 2.5" /> : null}
                <Path d={series(gross, 0, todayK, x, y)} stroke="#0a0a0a" strokeWidth={1.8} fill="none" />
                {todayK < count - 1 ? <Path d={series(gross, todayK, count - 1, x, y)} stroke="#0a0a0a" strokeWidth={1.4} strokeDasharray="5 3" fill="none" /> : null}
                <Path d={series(net, 0, todayK, x, y)} stroke="#1854a0" strokeWidth={1.8} fill="none" />
                {todayK < count - 1 ? <Path d={series(net, todayK, count - 1, x, y)} stroke="#1854a0" strokeWidth={1.4} strokeDasharray="5 3" fill="none" /> : null}
              </>
            )}
          </ChartFrame>
          <Legend
            items={[{ color: "#0a0a0a", text: `To win a customer: the ads${pts.some((p) => p.offsetCents > 0) ? " after one-time sales" : ""} ÷ the customers they became` }, { color: "#1854a0", text: "After paying: what a customer still costs once their payments are taken off" }, ...(pace.costCents !== null ? [{ color: "#96691a", text: "A new customer at today's pace", dash: true }] : [])]}
            note={`${cost.paidIs === "collected" ? "To today: the money Stripe collected from them, refunds out. " : ""}Dashed: ahead, at today's pace${data.traction.ratePct !== null ? ` and ${data.traction.ratePct}% converting` : ""}${cost.paidIs === "collected" ? ", at plan prices" : ". List prices"}; no churn modelled.`}
          />
        </View>
        <Readings
          items={[
            { head: `Today · ${shortDate(now.date)} · counted`, big: now.grossCents === null ? "—" : dollars(now.grossCents), unit: "to win", rows: [now.netCents === null ? "no customer yet" : now.netCents <= 0 ? "paid back by their payments" : `${dollars(now.netCents)} after what they paid`] },
            { head: "At today's pace", big: pace.costCents === null ? "—" : dollars(pace.costCents), unit: "a new customer", rows: [pace.paybackMonths === null ? "once a trial has ended" : `back in ${Math.round(pace.paybackMonths * 10) / 10} months at ${dollars(pace.monthlyCents)} a month`] },
            { head: `In ${cost.aheadDays} days · ${shortDate(end.date)}`, big: end.grossCents === null ? "—" : dollars(end.grossCents), unit: "to win", rows: [end.netCents === null ? "—" : end.netCents <= 0 ? "paid back by then" : `${dollars(end.netCents)} after what they paid`] },
            { head: "Paid back by their customers", big: cost.paidBack.date ? shortDate(cost.paidBack.date) : "—", unit: "", rows: [cost.paidBack.date ? `in ${cost.paidBack.daysFromToday ?? 0} days at today's pace` : `not within ${cost.paidBack.searchedDays} days at today's pace`] },
          ]}
        />
      </View>
      <Note>{pdfSafe([u.costWords.now, u.costWords.paidBack].filter(Boolean).join(" "))}</Note>
    </View>
  );
}

// ── the words that do not come from the figures ──────────────────────────────

// The example shop, the example lead month and the example financing month: where the link's sliders open.
const SHOP = { estimates: 5, perEstimate: 1.5, office: 4, hourly: 75 };
const LEADS = { perMonth: 100, priceDollars: 50 };
const FIN = { jobs: 40, avgDollars: 15_000, sharePct: 2.5 };

const BEFORE_AFTER: Array<[string, string, string]> = [
  ["Roof estimate", "Drive out, climb, measure, write it up at night", "From the address at the desk — area, squares, pitch and facets measured from the air"],
  ["Fence estimate", "Walk the line with a wheel, sketch the gates", "Drawn on the satellite map, priced by the foot, shown in 3D on the lot's slope"],
  ["HVAC sizing", "A rule of thumb per square foot", "A Manual J-style load from the house's details, the unit sized to it, three options"],
  ["Deck design", "Drawings, lumber list and permit sheets by hand", "3D design, the state's rules, the lumber list and a permit set from one drawing"],
  ["A remodel or a new home", "A spreadsheet for the budget, texts to chase the subs", "One project page: stages, budget, selections, subs' quotes, draws and the client's page"],
  ["The phone", "Rings while the crew is on a roof", "The AI desk answers, asks what the trade needs and books the visit"],
  ["Follow-up", "Leads go cold when the week gets busy", "One Inbox for texts and email; AI reads each message, drafts the reply and follows up"],
  ["The proposal", "A PDF by email — opened? nobody knows", "A link the client reads, signs and pays on a phone — and you see when it is opened"],
  ["Getting paid", "Paper invoices and reminder calls", "A payment schedule on every job: card or bank, reminders, mark paid"],
  ["The office", "Five apps that don't talk", "CRM, calendar, crews, financials and reviews on one record"],
];

const FLOW: Array<[string, string, string]> = [
  ["ai-desk", "Call", "The AI desk answers, asks what the trade needs and books the visit."],
  ["roof-estimator", "Estimate", "Roof, fence, HVAC, deck, lawn and remodel estimates from an address, a map, a video, a sentence or a plan set."],
  ["client-proposal", "Sell", "A proposal link the client reads, signs and pays on a phone; change orders in writing."],
  ["calendar", "Schedule", "The calendar, online booking, dispatch by crew, and a crew page with no login."],
  ["financials", "Get paid", "A payment schedule on every job, invoices by card or bank, revenue against expenses."],
  ["reviews", "Grow", "Reviews after the job, a CRM that follows up — and, once the homeowner portal opens, requests that arrive as leads."],
];

const ESTIMATORS: Array<[string, string, string]> = [
  ["roof-estimator", "Roof", "From an address: area, squares, pitch and facets, measured from the air."],
  ["fence-studio", "Fence", "Drawn on the satellite map, shown in 3D on the lot's own slope, with the crew's pick list."],
  ["hvac-design", "HVAC", "A Manual J-style load, the unit sized to it, Good / Better / Best — and a screen to show the homeowner."],
  ["deck-roof-3d", "Deck Studio", "3D design in any shape, the state's rules, a permit set and the lumber list."],
  ["smart-proposal", "Smart Proposal", "A sentence or a few photos in, priced lines out — any trade."],
  ["blueprint", "Blueprint", "A plan set in; measured and priced from the sheets."],
];

function Pages({ data }: { data: PitchPdfData }) {
  const d = data.deck;
  const t = d.traction;
  const u = d.unit;
  const img = data.images;
  const plan = referencePlan(data.pricing);
  const tools = data.pricing.model === "tools";
  const ids = pitchPages({ figures: data.figures, recurring: !!d.recurring, compareRows: d.compare.rows.length, roadmap: d.words.roadmap.length, team: data.team.length });
  const read = new Date(t.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles" });
  const foot = data.figures ? `PITCH DECK · FIGURES READ ${read.toUpperCase()} PT` : "PITCH DECK";

  /** One page. `at`: its place among the pages — a comparison that runs over two pages knows which part it is. */
  const body = (id: PitchPageId, at: number): { kicker: string; tone?: Tone; body: React.ReactNode } => {
    switch (id) {
      case "blurb":
        return {
          kicker: "JobFlex · pitch deck", tone: "blue",
          body: (
            <View style={{ gap: 13 }}>
              <Text style={{ fontFamily: BOLD, fontSize: 31, letterSpacing: -0.9, lineHeight: 1.04, textTransform: "uppercase", maxWidth: 780 }}>{PITCH_BLURB.title}</Text>
              <Text style={{ fontSize: 14.5, lineHeight: 1.42, color: THEME.blue.soft, maxWidth: 760 }}>{PITCH_BLURB.lede}</Text>
              <View style={{ flexDirection: "row", gap: 18 }}>
                {PITCH_BLURB.paragraphs.map((p) => (
                  <Text key={p} style={{ flex: 1, fontSize: 10.2, lineHeight: 1.5, color: THEME.blue.soft, borderTopWidth: 1, borderTopColor: THEME.blue.hair, paddingTop: 8 }}>{p}</Text>
                ))}
              </View>
              <View style={{ borderLeftWidth: 3, borderLeftColor: "#ffffff", backgroundColor: THEME.blue.card, paddingVertical: 9, paddingHorizontal: 13 }}>
                <Text style={{ fontFamily: BOLD, fontSize: 12.2, lineHeight: 1.4 }}>{PITCH_BLURB.close}</Text>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                {(data.figures
                  ? [[`Day ${n(d.launch.day)}`, "since launch"], [n(t.paying), `paying · ${dollars(t.payingMrrCents)}/mo`], ["8", "estimating tools, one app"]]
                  : [["8", "estimating tools, one app"], ["1", "record from the first call to the last payment"]]
                ).map(([b, rest]) => (
                  <View key={rest} style={{ flexDirection: "row", alignItems: "baseline", gap: 5, borderWidth: 1.1, borderColor: "#a9c1e2", paddingVertical: 6, paddingHorizontal: 10 }}>
                    <Text style={{ fontFamily: BOLD, fontSize: 12.5 }}>{b}</Text>
                    <Text style={{ fontSize: 9.6, color: THEME.blue.soft }}>{rest}</Text>
                  </View>
                ))}
                <Link src="https://jobflex.app" style={{ fontFamily: MONO_BOLD, fontSize: 9, letterSpacing: 1.2, color: "#ffffff", marginLeft: 6 }}>JOBFLEX.APP</Link>
              </View>
              <Text style={{ fontFamily: MONO, fontSize: 7.6, color: THEME.blue.muted }}>launched {longDate(d.launch.date)}{data.figures ? ` · figures read ${read} PT` : ""}</Text>
            </View>
          ),
        };

      case "problem":
        return {
          kicker: "The problem",
          body: (
            <View style={{ flexDirection: "row", gap: 28 }}>
              <View style={{ flex: 1.55 }}>
                <Title size={25} width={470}>A trade business is five jobs — and the owner does all of them</Title>
                <Points size={12.6} gap={13} items={[
                  ["Estimates cost the evening.", "A drive to every property, a ladder, a tape, then the take-off by hand."],
                  ["The phone rings on the roof.", "A call nobody answers is a job someone else may get."],
                  ["Quotes go out blind.", "A PDF in an email, and no idea whether it was opened."],
                  ["Five apps that don't talk.", "The schedule, the crew, the invoices and the reviews each live somewhere else."],
                ]} />
              </View>
              <View style={{ flex: 1, justifyContent: "center", gap: 10 }}>
                {[HOURS_FACT, MARKET_FACTS[3]].map((f) => (
                  <View key={f.figure} style={{ borderWidth: 1.5, borderColor: "#0a0a0a", padding: 14 }}>
                    <Text style={{ fontFamily: BOLD, fontSize: 42, letterSpacing: -1.2, color: "#1854a0", marginBottom: 3 }}>{f.figure}</Text>
                    <Text style={{ fontSize: 10.6, lineHeight: 1.42, color: "#2a2a2a" }}>{f.line}</Text>
                  </View>
                ))}
                <Sources list={[HOURS_FACT.source, MARKET_FACTS[3].source]} />
              </View>
            </View>
          ),
        };

      case "value":
        return {
          kicker: "The value · time given back",
          body: (
            <View>
              <Title size={19}>Hours back every week — and the jobs that used to slip away</Title>
              <View style={{ borderWidth: 1.2, borderColor: "#0a0a0a" }}>
                <View style={{ flexDirection: "row", backgroundColor: "#0a0a0a" }}>
                  {[["The work", "17%", "#0a0a0a"], ["Without JobFlex", "34%", "#0a0a0a"], ["With JobFlex", "49%", "#1854a0"]].map(([h, w, bg]) => (
                    <Text key={h} style={{ width: w, backgroundColor: bg, color: "#ffffff", fontFamily: MONO_BOLD, fontSize: 7.4, letterSpacing: 1, textTransform: "uppercase", paddingVertical: 6, paddingHorizontal: 9 }}>{h}</Text>
                  ))}
                </View>
                {BEFORE_AFTER.map(([w, a, b], i) => (
                  <View key={w} style={{ flexDirection: "row", borderTopWidth: i ? 0.6 : 0, borderTopColor: "#d9d6cf", backgroundColor: i % 2 ? "#f7f5f1" : "#ffffff" }}>
                    <Text style={{ width: "17%", fontFamily: BOLD, fontSize: 8.8, paddingVertical: 6.2, paddingHorizontal: 9 }}>{w}</Text>
                    <Text style={{ width: "34%", fontSize: 8.6, lineHeight: 1.35, color: "#5a5a5a", paddingVertical: 6.2, paddingHorizontal: 9 }}>{a}</Text>
                    <Text style={{ width: "49%", fontSize: 8.6, lineHeight: 1.35, color: "#0a0a0a", paddingVertical: 6.2, paddingHorizontal: 9 }}>{b}</Text>
                  </View>
                ))}
              </View>
            </View>
          ),
        };

      case "calculator": {
        const weekly = SHOP.estimates * SHOP.perEstimate + SHOP.office;
        const monthHours = Math.round((weekly * 52) / 12);
        const worthCents = monthHours * SHOP.hourly * 100;
        const times = plan ? worthCents / plan.cents : null;
        const c = THEME.ink;
        return {
          kicker: "The value · one shop, an example", tone: "ink",
          body: (
            <View style={{ flexDirection: "row", gap: 30, alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Title size={25} width={380}>What it is worth to one shop</Title>
                {[["Estimates a week", String(SHOP.estimates)], ["Hours each one saves (drive, measure, write-up)", `${SHOP.perEstimate} h`], ["Office hours saved a week (calls, scheduling, invoices)", `${SHOP.office} h`], ["What the owner's hour is worth", `$${SHOP.hourly}`]].map(([l, v]) => (
                  <View key={l} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", borderBottomWidth: 0.8, borderBottomColor: c.hair, paddingVertical: 10 }}>
                    <Text style={{ fontSize: 11.6, color: c.soft }}>{l}</Text>
                    <Text style={{ fontFamily: BOLD, fontSize: 14.5, color: c.accent }}>{v}</Text>
                  </View>
                ))}
                <Text style={{ fontSize: 8.4, lineHeight: 1.45, color: c.muted, marginTop: 12 }}>An example shop: on the investor link every figure is a dial to move, and none is a measurement of JobFlex customers. Not counted here: calls the AI desk answers after hours, proposals signed on the spot, homeowner leads.</Text>
              </View>
              <View style={{ flex: 1, gap: 10 }}>
                {[[`${n(monthHours)} h`, "back a month"], [dollars(worthCents), "of the owner's time, every month"], ...(times !== null && plan ? [[`${times >= 10 ? Math.round(times) : times.toFixed(1)}×`, `what the ${plan.name} plan costs (${price(plan.cents)}/mo)`]] : [])].map(([b, l]) => (
                  <View key={l} style={{ borderWidth: 1.2, borderColor: c.hair, backgroundColor: c.card, paddingVertical: 15, paddingHorizontal: 16, flexDirection: "row", alignItems: "baseline", gap: 12 }}>
                    <Text style={{ fontFamily: BOLD, fontSize: 38, letterSpacing: -1.1, color: c.accent, minWidth: 140 }}>{b}</Text>
                    <Text style={{ flex: 1, fontSize: 10.4, lineHeight: 1.4, color: c.soft }}>{l}</Text>
                  </View>
                ))}
              </View>
            </View>
          ),
        };
      }

      case "product": {
        const cw = (INNER - 2 * 14) / 3;
        return {
          kicker: "The product",
          body: (
            <View>
              <Title size={19}>One app, the whole life of a job</Title>
              <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 9 }}>
                {FLOW.map(([slug, h, p], i) => (
                  <View key={slug} style={{ width: cw }}>
                    <Shot img={img[slug]} w={cw} h={126} />
                    <View style={{ flexDirection: "row", gap: 7, marginTop: 5 }}>
                      <Text style={{ fontFamily: MONO_BOLD, fontSize: 8.4, color: "#1854a0", marginTop: 1.5 }}>{String(i + 1).padStart(2, "0")}</Text>
                      <Text style={{ flex: 1, fontSize: 8.3, lineHeight: 1.36, color: "#2a2a2a" }}><Text style={{ fontFamily: BOLD, fontSize: 9.6, color: "#0a0a0a" }}>{h}  </Text>{p}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ),
        };
      }

      case "estimators": {
        const cw = (INNER - 2 * 14) / 3;
        return {
          kicker: "The product · estimating",
          body: (
            <View>
              <Title size={19}>Estimates from the office, not the driveway</Title>
              <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 8 }}>
                {ESTIMATORS.map(([slug, h, p]) => (
                  <View key={slug} style={{ width: cw }}>
                    <Shot img={img[slug]} w={cw} h={112} />
                    <Text style={{ fontSize: 8.3, lineHeight: 1.36, color: "#2a2a2a", marginTop: 5 }}><Text style={{ fontFamily: BOLD, fontSize: 9.6, color: "#0a0a0a" }}>{h}  </Text>{p}</Text>
                  </View>
                ))}
              </View>
              <View style={{ flexDirection: "row", gap: 14, marginTop: 9, borderTopWidth: 1, borderTopColor: "#0a0a0a", paddingTop: 7 }}>
                <Text style={{ flex: 1, fontSize: 8.3, lineHeight: 1.36, color: "#2a2a2a" }}><Text style={{ fontFamily: BOLD, fontSize: 9.6, color: "#0a0a0a" }}>Video estimator  </Text>Walk the job on video, get the estimate.</Text>
                <Text style={{ flex: 1, fontSize: 8.3, lineHeight: 1.36, color: "#2a2a2a" }}><Text style={{ fontFamily: BOLD, fontSize: 9.6, color: "#0a0a0a" }}>Yard and Lawn Works  </Text>The yard measured from the air and drawn on the map; one-time jobs and regular visits priced, with the clients and the weekly schedule.</Text>
              </View>
            </View>
          ),
        };
      }

      case "projects":
        return {
          kicker: "The product · builders and remodelers",
          body: (
            <View style={{ flexDirection: "row", gap: 22 }}>
              <View style={{ flex: 1 }}>
                <Title size={20} width={420}>A whole remodel or a new home, run from one page</Title>
                <Points size={9.8} gap={8} items={[
                  ["Two workspaces.", "Home Builder for new construction — phases, the lot, draws, a lender's page. Remodeler for remodels — stages, selections, buying, the client's page."],
                  ["The morning read.", "What is at risk, what to do now, and who waits on whom — client, subs, inspections."],
                  ["The budget.", "Pasted or uploaded from any spreadsheet, laid over the phases, with the margin at today's pace."],
                  ["Subcontractors.", "A request for quotes each sub answers on a link; the quotes compared side by side, awarded, and the contract kept with the job."],
                  ["On a timeline.", "Stages, deliveries, inspections and payments on one Gantt view, with change orders in writing."],
                ]} />
              </View>
              <View style={{ gap: 9 }}>
                <Shot img={img["projects-overview"]} w={372} h={206} wide />
                <Shot img={img["subs-quotes"]} w={372} h={206} wide />
              </View>
            </View>
          ),
        };

      case "office":
        return {
          kicker: "The product · the office that follows up",
          body: (
            <View style={{ flexDirection: "row", gap: 22 }}>
              <View style={{ flex: 1 }}>
                <Title size={20} width={420}>Every call answered, every lead followed up</Title>
                <Points size={9.8} gap={7.5} items={[
                  ["Smart CRM.", "One Inbox for every conversation, by text and by email. AI reads each message, drafts the reply and follows up; the pipeline moves on what happens."],
                  ["Text messaging.", "Texts to clients and leads from the company's own number."],
                  ["AI desk.", "Answers calls, books visits, takes messages — around the clock."],
                  ["SmartBook and online booking.", "A new lead is offered a visit time and books it."],
                  ["Service plans.", "HVAC maintenance memberships a client accepts on a phone, in plain terms, with renewal."],
                  ["Moving in.", "Clients and history brought over from Housecall Pro, Jobber, ServiceTitan and others."],
                  ["Tutorials inside the app.", "A film for each tool, where the contractor works."],
                ]} />
              </View>
              <View style={{ gap: 9 }}>
                <Shot img={img["inbox-ai"]} w={372} h={206} wide />
                <Shot img={img["pipeline"]} w={372} h={206} wide />
              </View>
            </View>
          ),
        };

      case "homeowners":
        return {
          kicker: "The second engine · built, not open yet",
          body: (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", gap: 20 }}>
                <View style={{ flex: 1 }}>
                  <Title size={20} width={420}>Homeowners post projects free. Contractors pay for the lead.</Title>
                  <Steps items={[
                    ["Homeowner", "Describes the project — free", "Photos, address, a few words. No account; the email link is their own home page with every project, proposal and contractor."],
                    ["JobFlex", "Reads it and picks one shop", "The AI names the trade and the scope; the request goes to one contractor at a time — never to a crowd."],
                    ["Contractor", "Pays on Accept, then sees the contacts", "The offer shows the trade, the town and the scope. Accept on a priced lead charges the card on file; then the contacts open and the lead lands in the CRM."],
                  ]} />
                </View>
                <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-end" }}>
                  <Shot img={img["homeowner-portal"]} w={250} h={156} />
                  <Shot img={img["home-dashboard"]} w={104} h={208} phone />
                </View>
              </View>
              <Ready head="Built — not open to homeowners yet" items={["The free portal and the homeowner's own page", "The AI reads the trade and the scope", "One shop at a time", "Charged to the card on Accept", "The lead lands in the CRM"]} />
            </View>
          ),
        };

      case "model": {
        const leadCents = LEADS.perMonth * LEADS.priceDollars * 100;
        const head = (num: string, name: string, text: string) => (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Text style={{ width: 16, height: 16, backgroundColor: "#0a0a0a", color: "#ffffff", fontFamily: BOLD, fontSize: 9, textAlign: "center", paddingTop: 3.2 }}>{num}</Text>
            <Text style={{ flex: 1, fontSize: 8.7, lineHeight: 1.4, color: "#2a2a2a" }}><Text style={{ fontFamily: BOLD, fontSize: 10.4, color: "#0a0a0a" }}>{name}  </Text>{text}</Text>
          </View>
        );
        return {
          kicker: "Business model",
          body: (
            <View>
            <Title size={19}>Four ways JobFlex earns</Title>
            <View style={{ flexDirection: "row", gap: 22 }}>
              <View style={{ flex: 1.08, gap: 8 }}>
                {head("1", "Subscriptions", tools
                  ? `A flat monthly plan by the size of the shop${data.pricing.trialDays ? `, with a ${data.pricing.trialDays}-day free trial` : ""} — and the tools a shop needs, sold one by one on top.`
                  : `A flat monthly plan, no per-seat fees${data.pricing.trialDays ? `; a ${data.pricing.trialDays}-day free trial` : ""}.`)}
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {data.pricing.sizes.map((p) => (
                    <View key={p.name} style={{ flex: 1, borderWidth: p.highlight ? 1.8 : 1.1, borderColor: p.highlight ? "#1854a0" : "#0a0a0a", padding: 7 }}>
                      <Text style={{ fontFamily: MONO_BOLD, fontSize: 6.8, letterSpacing: 0.8, textTransform: "uppercase", color: p.highlight ? "#1854a0" : "#5a5a5a" }}>{p.name}</Text>
                      <Text style={{ fontFamily: BOLD, fontSize: 16, letterSpacing: -0.4, marginTop: 2 }}>{price(p.cents)}<Text style={{ fontFamily: "Helvetica", fontSize: 7.4, color: "#5a5a5a" }}>/mo</Text></Text>
                      {p.note ? <Text style={{ fontSize: 6.9, lineHeight: 1.35, color: "#5a5a5a", marginTop: 2 }}>{p.note}</Text> : null}
                    </View>
                  ))}
                </View>
                {data.pricing.tools.length ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 5, rowGap: 4 }}>
                    {data.pricing.tools.map((x) => (
                      <Text key={x.label} style={{ fontSize: 7.5, borderWidth: 0.8, borderColor: "#b9b5ac", backgroundColor: x.kind === "office" ? "#eef3fa" : "#f7f5f1", paddingVertical: 2.6, paddingHorizontal: 5.5 }}>{x.label} <Text style={{ fontFamily: BOLD }}>{price(x.cents)}</Text></Text>
                    ))}
                  </View>
                ) : null}
                {head("2", "AI desk minutes", `Plans include minutes; more come in packs of ${n(d.deskPack.minutes)} for ${price(d.deskPack.cents)}.`)}
                {head("3", "Financing share", `Clients pay for the whole project over time through a lending partner; JobFlex earns a share of every financed job — ${FINANCING.shareLowPct}–${FINANCING.shareHighPct}%, our target for the partnership. Built; next page.`)}
              </View>
              <View style={{ flex: 1, gap: 7 }}>
                {head("4", "Paid homeowner leads", `Built: a lead is charged to the shop's card on Accept, at the price JobFlex sets for it (${dollars(d.leadPrice.minCents)}–${dollars(d.leadPrice.maxCents)}). Not open to homeowners yet.`)}
                <View style={{ borderWidth: 1.1, borderColor: "#0a0a0a" }}>
                  {[...LEAD_PRICES.map((x) => [x.name, x.price, x.how, false] as const), ["JobFlex", "Set by JobFlex per lead", "one shop at a time, scoped by AI, free for the homeowner", true] as const].map(([name, pr, how, us], i) => (
                    <View key={name} style={{ flexDirection: "row", borderTopWidth: i ? 0.6 : 0, borderTopColor: "#d9d6cf", backgroundColor: us ? "#eef3fa" : "#ffffff", paddingVertical: 4.6, paddingHorizontal: 8 }}>
                      <Text style={{ width: 104, fontFamily: BOLD, fontSize: 8.4, color: us ? "#1854a0" : "#0a0a0a" }}>{name}</Text>
                      <Text style={{ flex: 1, fontSize: 7.8, lineHeight: 1.35, color: "#2a2a2a" }}><Text style={{ fontFamily: BOLD }}>{pr}  </Text>{how}</Text>
                    </View>
                  ))}
                </View>
                <Example
                  lines={[["Leads accepted a month", n(LEADS.perMonth)], ["Price per lead", `$${LEADS.priceDollars}`]]}
                  sum={`${dollars(leadCents)} a month · ${compact(leadCents * 12)} a year`}
                  note="An example, not a forecast — on the investor link both figures are dials to move."
                />
                <Sources list={LEAD_PRICES.map((x) => x.source)} />
              </View>
            </View>
            </View>
          ),
        };
      }

      case "financing": {
        const finCents = FIN.jobs * FIN.avgDollars * 100 * (FIN.sharePct / 100);
        const roof = 2_000_000;
        return {
          kicker: "Business model · financing — built, launching with a lending partner",
          body: (
            <View style={{ gap: 9 }}>
              <View style={{ flexDirection: "row", gap: 20 }}>
                <View style={{ flex: 1.5 }}>
                  <Title size={19} width={470}>Clients pay over time. Contractors are paid in full. JobFlex earns a share.</Title>
                  <Steps items={[
                    ["Contractor", "Approved once, inside JobFlex", "In Settings, under Integrations / Payments, Financing: the application arrives filled in with what JobFlex knows; the lender approves the business once."],
                    ["Client", "“Pay over time” on the proposal", `On their phone, the amount filled in; checking the rate doesn't touch their credit score. Jobs from ${dollars(FINANCING.jobMinCents)} to ${dollars(FINANCING.jobMaxCents)}.`],
                    ["JobFlex", "Paid on every financed job", `The contractor is paid in full 1–3 business days after the job; the lender carries the loan — JobFlex never lends. The lender pays its software partners a share: our target is ${FINANCING.shareLowPct}–${FINANCING.shareHighPct}% of each financed job.`],
                  ]} />
                </View>
                <View style={{ flex: 1, justifyContent: "flex-end" }}>
                  <Example
                    lines={[["Financed jobs a month", n(FIN.jobs)], ["Average financed job", `$${n(FIN.avgDollars)}`], ["JobFlex share", `${FIN.sharePct}%`], [`One ${dollars(roof)} roof, financed`, `${dollars((roof * FINANCING.shareLowPct) / 100)}–${dollars((roof * FINANCING.shareHighPct) / 100)} to JobFlex`]]}
                    sum={`${dollars(finCents)} a month · ${compact(finCents * 12)} a year`}
                    note="An example, not a forecast."
                  />
                </View>
              </View>
              <Ready head="Built — switched on with the partner agreement" items={["Apply and get approved in Settings", "A switch on every proposal", "Pay over time on the client's page", "Payouts land as payments", "The AI desk says “yes, we finance”", "Built for Wisetack, the lender in Jobber and Housecall Pro — agreement not signed yet; the share is our target"]} />
              <Sources list={FINANCING.sources} />
            </View>
          ),
        };
      }

      case "market": {
        const onePct = Math.round(ALL_TRADE_SHOPS * 0.01);
        return {
          kicker: "The market",
          body: (
            <View>
              <Title>Millions of small shops — and the leader serves the top</Title>
              <View style={{ flexDirection: "row", borderWidth: 1.5, borderColor: "#0a0a0a" }}>
                {MARKET_FACTS.map((f, i) => (
                  <View key={f.figure} style={{ flex: 1, padding: 13, borderLeftWidth: i ? 1.5 : 0, borderLeftColor: "#0a0a0a" }}>
                    <Text style={{ fontFamily: BOLD, fontSize: 30, letterSpacing: -0.9, color: "#1854a0", marginBottom: 4 }}>{pdfSafe(f.figure)}</Text>
                    <Text style={{ fontSize: 9, lineHeight: 1.42, color: "#2a2a2a" }}>{f.line}{f.math ? ` (${f.math})` : ""}</Text>
                  </View>
                ))}
              </View>
              <View style={{ backgroundColor: "#f2f0eb", padding: 13, marginTop: 10, gap: 6 }}>
                <Text style={{ fontSize: 10.4, lineHeight: 1.45, color: "#2a2a2a" }}><Text style={{ fontFamily: BOLD, color: "#0a0a0a" }}>{LEADER.name}</Text>, the category&apos;s public leader, took in {compact(LEADER.revenueCents)} from {n(LEADER.customers)} customers in fiscal 2025 — about {compact(LEADER.revenueCents / LEADER.customers)} a customer a year. Contractors pay for software; the big shops already have it. The small ones are the open field.</Text>
                {plan ? <Text style={{ fontSize: 9.4, lineHeight: 1.45, color: "#5a5a5a" }}>For scale: 1% of {n(ALL_TRADE_SHOPS)} shops is {n(onePct)}; on the {plan.name} plan at {price(plan.cents)}/mo that is <Text style={{ fontFamily: BOLD, color: "#0a0a0a" }}>{compact(onePct * plan.cents * 12)} a year</Text> — arithmetic, not a forecast.</Text> : null}
              </View>
              <Sources list={[...MARKET_FACTS.map((f) => f.source), LEADER.source]} />
            </View>
          ),
        };
      }

      case "why-now":
        return {
          kicker: "Why now",
          body: (
            <View>
              <Title size={25}>Why this can be built now</Title>
              <Points size={12.6} gap={14} items={[
                ["AI can read the job.", "A plan set, a photo, a video, a sentence, a phone call, an address seen from the air — the estimating that meant a drive and an evening now starts at the desk."],
                ["The leader serves the top.", `${n(LEADER.customers)} customers at about ${compact(LEADER.revenueCents / LEADER.customers)} a year each; the ${MARKET_FACTS[1].figure} one-person shops need the same tools at a small shop's price.`],
                ["Leads elsewhere are shared.", "On the big marketplaces the same request goes to several pros at once; JobFlex offers each one to one shop at a time."],
                ["The client already lives on a phone.", "Proposals signed and paid there, the deck changed by talking to it, the homeowner's own page for every project."],
              ]} />
              <Sources list={[LEADER.source, LEAD_PRICES[0].source]} />
            </View>
          ),
        };

      case "traction":
        return {
          kicker: `Traction · read ${read} PT`,
          body: (
            <View>
              <Title>Where it stands today</Title>
              <Kpis items={[
                [`Day ${n(d.launch.day)}`, `since JobFlex launched · ${longDate(d.launch.date)}`],
                [n(t.signups), `signed up with a card since ${longDate(t.since)}`],
                [n(t.paying), `paying · ${dollars(t.payingMrrCents)} ${d.recurring ? "MRR" : "a month"}`],
                [t.ratePct === null ? "—" : `${t.ratePct}%`, t.ratePct === null ? "trial to paid · no trial has ended yet" : `trial to paid · ${t.ratePaid} of ${t.rateEnded} ended trials${t.rateLowPct !== null && t.rateHighPct !== null ? ` · 90% range ${t.rateLowPct}–${t.rateHighPct}%` : ""}`],
                [n(t.trialsNow), "on trial now"],
                [t.collected.read ? dollars(t.collected.cents) : "—", t.collected.read ? `collected so far · Stripe, ${t.collected.invoices} ${t.collected.invoices === 1 ? "payment" : "payments"}` : "collected · Stripe not read"],
              ]} />
              <Note>The same figures as the investor link&apos;s Figures page, as they were read on {read} PT. The link shows them live.</Note>
            </View>
          ),
        };

      case "recurring":
        return { kicker: "Traction · recurring revenue, MRR and ARR", body: d.recurring ? <RecurringPage rec={d.recurring} /> : null };

      case "unit":
        return {
          kicker: "Unit economics · measured, not modeled",
          body: (
            <View>
              <Title>What a customer costs, and how fast it comes back</Title>
              <Kpis items={[
                [money(u.costPerPayingCents), u.matured.through === null ? "ad spend per customer · once the first trials are over" : u.matured.won + (u.matured.left ?? 0) > 0 ? `ad spend per customer · ${countedAds(u.matured.spendCents, u.matured.offsetCents)} ÷ ${customersWords(u.matured.won, u.matured.left ?? 0)} · the ads up to ${longDate(u.matured.through)}, whose trials are over` : "ad spend per customer · none yet from the trials that are over"],
                [u.paybackMonths === null ? "—" : `${Math.round(u.paybackMonths * 10) / 10} mo`, u.matured.wonMrrCents > 0 ? ((u.matured.left ?? 0) > 0 ? `to earn the spend back · at the ${dollars(u.matured.wonMrrCents)} a month the ones paying today bring` : `to earn the spend back · at those customers' ${dollars(u.matured.wonMrrCents)} a month`) : "to earn the spend back · once a customer pays"],
                [dollars(u.arrCents), d.recurring ? "ARR · what Stripe bills, × 12" : "a year, at today's paying customers"],
                [money(u.costPerSignupCents), "ad spend per sign-up with a card"],
                [u.expectedPayers === null ? "—" : `about ${n(Math.round(u.expectedPayers))}`, u.expectedPayers === null ? "of the running trials will pay · once a trial has ended" : `of the running trials will pay at the measured rate${u.expectedMrrCents ? ` · +${dollars(u.expectedMrrCents)}/mo` : ""}`],
                [dollars(u.spendCents), `spent on ads since ${longDate(t.since)}`],
              ]} />
              <Note>Read from the ad accounts, Stripe and the sign-ups. The investor link&apos;s Figures page shows the month-by-month curve.</Note>
            </View>
          ),
        };

      case "customer-cost":
        return { kicker: "Unit economics · what a customer costs, from the first day", body: <CustomerCostPage data={d} /> };

      case "judge":
        return {
          kicker: "If we were the investor",
          body: (
            <View>
              <Title>How we would judge JobFlex — the four questions</Title>
              <View style={{ borderTopWidth: 1.5, borderTopColor: "#0a0a0a" }}>
                {([
                  ["Do trials turn into customers?", t.ratePct === null ? "No trial has ended yet" : `${t.ratePct}% — ${t.ratePaid} of ${t.rateEnded} ended trials`, t.rateLowPct !== null && t.rateHighPct !== null ? `The 90% range is ${t.rateLowPct}–${t.rateHighPct}%; it narrows with every trial that ends.` : "Measured as each trial ends."],
                  ["Does the ad money come back?", u.paybackMonths === null ? "Not yet measured" : `${money(u.costPerPayingCents)} a customer, back in ${Math.round(u.paybackMonths * 10) / 10} months`, `Spend${u.matured.offsetCents > 0 ? ", less what one-time sales left," : ""} ÷ the customers the ads won, the ones that have stopped paying since among them — counted on the signups whose trial is over — then months of the paying ones' plans to repay it.`],
                  ["Is the second engine ready?", "Built — not open yet", "The homeowner portal, the routing to one shop and the charge on Accept all work today; it is not open to homeowners yet."],
                  ["Does a shop earn JobFlex more than its plan?", tools ? "Tools, people and two more lines" : "Two more lines, built", `${tools ? `${data.pricing.tools.length} tools sold one by one, people beyond the plan's count, ` : ""}AI desk minute packs (${price(d.deskPack.cents)} for ${n(d.deskPack.minutes)}), and homeowner leads charged on Accept once the portal opens.`],
                ] as Array<[string, string, string]>).map(([q, a, why]) => (
                  <View key={q} style={{ flexDirection: "row", gap: 16, borderBottomWidth: 1, borderBottomColor: "#d9d6cf", paddingVertical: 13, alignItems: "center" }}>
                    <Text style={{ width: 232, fontFamily: BOLD, fontSize: 11.8, lineHeight: 1.3 }}>{q}</Text>
                    <Text style={{ width: 232, fontFamily: BOLD, fontSize: 13.5, lineHeight: 1.25, color: "#1854a0" }}>{a}</Text>
                    <Text style={{ flex: 1, fontSize: 9.2, lineHeight: 1.45, color: "#5a5a5a" }}>{why}</Text>
                  </View>
                ))}
              </View>
              <Note>The trials and the ad payback are as they were read on {read} PT.</Note>
            </View>
          ),
        };

      case "competition": {
        const part = ids.slice(0, at).filter((x) => x === "competition").length;
        const rows = d.compare.rows.slice(part * COMPARE_ROWS_PER_PAGE, (part + 1) * COMPARE_ROWS_PER_PAGE);
        const more = part > 0;
        const cell = (c: { status: string; label?: string; caveat?: string } | undefined): { text: string | null; color: string } => {
          if (!c || c.status === "no") return { text: "—", color: "#b9b5ac" };
          if (c.status === "yes") return { text: null, color: "#0a0a0a" };
          if (c.status === "paid") return { text: c.label ? `Paid · ${c.label}` : "Paid", color: PAID };
          if (c.status === "soon") return { text: "Soon", color: PAID };
          return { text: (c.caveat && d.compare.caveats[c.caveat]) || "Partly", color: PAID };
        };
        const colW = `${(100 - 30) / (d.compare.competitors.length + 1)}%`;
        return {
          kicker: more ? "Competition · continued" : "Competition",
          body: (
            <View>
              <Title size={18}>Where JobFlex is different</Title>
              <View style={{ borderWidth: 1.2, borderColor: "#0a0a0a" }}>
                <View style={{ flexDirection: "row", backgroundColor: "#0a0a0a" }}>
                  <Text style={{ width: "30%", color: "#ffffff", fontFamily: MONO_BOLD, fontSize: 7.2, letterSpacing: 0.9, textTransform: "uppercase", paddingVertical: 5.5, paddingHorizontal: 8 }}>Built in</Text>
                  <Text style={{ width: colW, backgroundColor: "#1854a0", color: "#ffffff", fontFamily: MONO_BOLD, fontSize: 7.2, letterSpacing: 0.9, textTransform: "uppercase", textAlign: "center", paddingVertical: 5.5 }}>JobFlex</Text>
                  {d.compare.competitors.map((c) => <Text key={c.id} style={{ width: colW, color: "#ffffff", fontFamily: MONO_BOLD, fontSize: 7.2, letterSpacing: 0.9, textTransform: "uppercase", textAlign: "center", paddingVertical: 5.5 }}>{c.name}</Text>)}
                </View>
                {rows.map((r, i) => (
                  <View key={r.id} style={{ flexDirection: "row", alignItems: "center", borderTopWidth: i ? 0.6 : 0, borderTopColor: "#d9d6cf", minHeight: 19.5 }}>
                    <Text style={{ width: "30%", fontFamily: BOLD, fontSize: 8.1, paddingHorizontal: 8, paddingVertical: 3 }}>{r.label}</Text>
                    <View style={{ width: colW, alignSelf: "stretch", alignItems: "center", justifyContent: "center", backgroundColor: "#eef3fa" }}><Tick color="#1854a0" /></View>
                    {d.compare.competitors.map((c) => {
                      const w = cell(r.them[c.id]);
                      return <View key={c.id} style={{ width: colW, alignItems: "center", justifyContent: "center" }}>{w.text === null ? <Tick color={w.color} /> : <Text style={{ fontSize: 7.4, color: w.color, fontFamily: w.color === PAID ? BOLD : "Helvetica", textAlign: "center" }}>{w.text}</Text>}</View>;
                    })}
                  </View>
                ))}
              </View>
              <Note>Each competitor cell was checked against the vendor&apos;s own pricing, features and help pages (Sept–Oct 2026), judged on their cheapest paid plan.</Note>
            </View>
          ),
        };
      }

      case "go-to-market":
        return {
          kicker: "Go to market",
          body: (
            <View style={{ flexDirection: "row", gap: 24, alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Title width={460}>How contractors find JobFlex</Title>
                <Points size={10.2} gap={9} items={[
                  ["Trade-by-trade video ads.", "Roof, fence, HVAC, deck and remodel films on Facebook and Instagram, each landing on its own trade's page."],
                  ...(tools ? [["Start with one tool.", "A new shop begins with the tool its ad showed and adds the rest when it needs them, each with a free try."] as [string, string]] : []),
                  ["Easy to switch.", "Clients and history are brought over from Housecall Pro, Jobber, ServiceTitan and others."],
                  ["Homeowner demand.", "The homeowner portal is built — requests become leads for contractors on JobFlex. It is not open to homeowners yet."],
                  ["Outbound by the AI desk itself.", "It calls contractors' business lines to introduce JobFlex; a mobile number gets an email asking first."],
                  ["Try before paying.", "A free trial on every plan; trial to paid is measured as it happens."],
                ]} />
              </View>
              <Shot img={img["lead-offer"]} w={372} h={232} />
            </View>
          ),
        };

      case "roadmap":
        return {
          kicker: "What's next",
          body: (
            <View>
              <Title>What&apos;s next</Title>
              <View style={{ gap: 8 }}>
                {d.words.roadmap.slice(0, 9).map((l, i) => (
                  <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "baseline", borderBottomWidth: 0.8, borderBottomColor: "#d9d6cf", paddingBottom: 7 }}>
                    <Text style={{ fontFamily: MONO_BOLD, fontSize: 10, color: "#1854a0" }}>{String(i + 1).padStart(2, "0")}</Text>
                    <Text style={{ flex: 1, fontSize: 12, lineHeight: 1.4 }}>{pdfSafe(l)}</Text>
                  </View>
                ))}
              </View>
            </View>
          ),
        };

      case "team":
        return {
          kicker: "The team",
          body: (
            <View>
              <Title>The founders</Title>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
                {data.team.map((p) => (
                  <View key={p.name} style={{ width: data.team.length > 2 ? (INNER - 28) / 3 : (INNER - 14) / 2, borderWidth: 1.5, borderColor: "#0a0a0a", padding: 20, minHeight: data.team.length > 3 ? 110 : 150, justifyContent: "center" }}>
                    <Text style={{ fontFamily: BOLD, fontSize: data.team.length > 2 ? 19 : 26, letterSpacing: -0.6, marginBottom: 8 }}>{pdfSafe(p.name)}</Text>
                    {p.role ? <Text style={{ fontFamily: MONO_BOLD, fontSize: 10, letterSpacing: 1.2, textTransform: "uppercase", color: "#1854a0" }}>{pdfSafe(p.role)}</Text> : null}
                    {p.line ? <Text style={{ fontSize: 10, lineHeight: 1.45, color: "#2a2a2a", marginTop: 8 }}>{pdfSafe(p.line)}</Text> : null}
                  </View>
                ))}
              </View>
              <Note>The company structure and the cap table are shared with shortlisted investors.</Note>
            </View>
          ),
        };

      case "ask": {
        const c = THEME.blue;
        const ask = d.words.ask;
        return {
          kicker: "The ask", tone: "blue",
          body: (
            <View style={{ gap: 12 }}>
              <Text style={{ fontFamily: BOLD, fontSize: 30, letterSpacing: -0.9, lineHeight: 1.05, textTransform: "uppercase", maxWidth: 820 }}>{pdfSafe(ask[0] ?? "We're raising")}</Text>
              {ask.length > 1 ? (
                <View style={{ gap: 5.5 }}>
                  {ask.slice(1, 7).map((l, i) => (
                    <View key={i} style={{ flexDirection: "row", gap: 9 }}>
                      <View style={{ width: 5, height: 5, marginTop: 4.4, backgroundColor: "#ffffff" }} />
                      <Text style={{ flex: 1, fontSize: 10.6, lineHeight: 1.4, color: c.soft }}>{pdfSafe(l)}</Text>
                    </View>
                  ))}
                </View>
              ) : <Text style={{ fontSize: 13, color: c.soft }}>Offers and first conversations are welcome.</Text>}
              <View style={{ flexDirection: "row", gap: 8 }}>
                {[
                  ["1", "Indicative offer", "Your terms in a few minutes, on the investor link."],
                  ["2", "Founders' review", "Every offer is read by the founders; we reply by email."],
                  ["3", "Diligence", "Shortlisted investors receive the company structure and the cap table — and a call with the founders."],
                ].map(([num, h, p]) => (
                  <View key={num} style={{ flex: 1, borderWidth: 1.1, borderColor: "#a9c1e2", backgroundColor: c.card, padding: 9, flexDirection: "row", gap: 8 }}>
                    <Text style={{ fontFamily: MONO_BOLD, fontSize: 11 }}>{num}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: BOLD, fontSize: 10.4, marginBottom: 2 }}>{h}</Text>
                      <Text style={{ fontSize: 8.4, lineHeight: 1.4, color: c.soft }}>{p}</Text>
                    </View>
                  </View>
                ))}
              </View>
              <Text style={{ fontSize: 9.6, lineHeight: 1.45, color: c.soft }}>
                <Link src="https://jobflex.app" style={{ fontFamily: BOLD, color: "#ffffff" }}>jobflex.app</Link>  ·  The live figures and a tour of the platform&apos;s real screens are on the investor link — ask {data.team.length ? "the founders" : "us"} for it.
              </Text>
            </View>
          ),
        };
      }
    }
  };

  return (
    <>
      {ids.map((id, i) => {
        const p = body(id, i);
        return (
          <Sheet key={`${id}-${i}`} tone={p.tone} kicker={p.kicker} index={i + 1} total={ids.length} foot={foot} sample={data.sample && (FIGURE_PAGES.has(id) || (id === "blurb" && data.figures))}>
            {p.body}
          </Sheet>
        );
      })}
    </>
  );
}

export function PitchDeckPdfDocument({ data }: { data: PitchPdfData }) {
  return (
    <Document title="JobFlex · Pitch deck" author="JobFlex" subject="JobFlex — AI-powered estimating and business management for contractors">
      <Pages data={data} />
    </Document>
  );
}
