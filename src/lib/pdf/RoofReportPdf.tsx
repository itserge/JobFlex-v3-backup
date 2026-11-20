// THE ROOF REPORT AS A PDF. First laid out 2026-11-13 round the facet drawing; rebuilt 2026-11-19 with no drawing
// (owner: "professional roof report without diagram, just good polished pic of the roof"), and the same day made the
// premium piece it is now (owner, on the first sample: "better looking luxury report … showing better the materials
// recommended and something else that would replace that we don't have diagram", then "showing like one facet on the
// roof … where the edge, where the valley, where the hip, ridge … we don't show the diagram").
//
// Letter pages. What stands where the diagram stood is all read off THIS roof and none of it can be drawn wrong:
//   1. the cover — the aerial photo edge to edge, the address, the four headline figures, who prepared it;
//   2. the roof at a glance — size, pitch (drawn as its rise over 12), height, how cut-up, condition, which way the
//      roof faces and how steep it is by area (Google's reading of the faces, when one is on file);
//   3. read from this roof — ONE face marked on the photo with its eave, ridge, hips and valleys named
//      (lib/roofReport/showFace: only a face clean enough to show; else the page goes without), and the property view;
//   4. the roof, close up — its four quarters enlarged (from a photo sharp enough; else the page is left out);
//   5. measurements — the roof's lines as bars, the waste table (the contractor's copy), what to check on site;
//   6. three ways to roof it — the 30-year shingle, the Presidential shingle and metal as Good / Better / Best cards,
//      one recommended, with why; the contractor's copy adds what each costs in material on this roof;
//   7. material list and cost (the contractor's copy only) — the recommended roof itemised by where it goes, priced
//      for the state, with the total.
// The homeowner's copy is pages 1–6 without the waste table and with no money in it. The shop's logo and brand colour lead (a quiet brass
// when the shop has set none); "Measured with JobFlex" sits small in the footer. The PDF's built-in faces only: Times
// for the display lines, Helvetica for the rest.
import * as React from "react";
import { Document, Font, Image, Line, Page, Path, Polygon, Rect, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { RoofFamily } from "@/lib/roofPackage/catalog";
import type { ReportMaterialChoice, ReportMaterialOption } from "@/lib/roofReport/materials";
import { REPORT_CROP, WIDE_CROP, scaleBarFt } from "@/lib/roofReport/pictureFrame";
import { photoCredit, squaresWords, type RoofLineKey, type RoofReportData } from "@/lib/roofReport/report";
import type { FaceOnPicture } from "@/lib/roofReport/showFace";

/** Every picture the report prints, as data URLs. Each is absent when it could not be had; the pages follow. */
export interface ReportPdfPictures {
  hero: string | null;
  wide: { src: string; widthFt: number } | null;
  closeUps: Array<{ label: string; src: string }>;
  /** one face marked on its photo: the picture, and where the face's lines fall on it (0..1 across and down) */
  face: (FaceOnPicture & { src: string }) | null;
}

// Words are never broken across lines: an address or a state's name split with a hyphen reads as a mistake.
Font.registerHyphenationCallback((word) => [word]);

const NAVY = "#101c2e";
const INK = "#15181d";
const MUTED = "#5f5c57";
const RULE = "#d9d3c7";
const PAPER = "#f6f3ed";
const ON_NAVY = "#c5cedc";
const BRASS = "#9a7a3c";
const WHITE = "#ffffff";

/** The roof's lines, in the colours a roofer's report uses — the marked face and the measurement bars share them. */
const LINE_COLOR = { EAVE: "#2f7bff", RAKE: "#2fa84a", RIDGE: "#f0392e", HIP: "#f5a800", VALLEY: "#a24bff" } as const;
const LINE_WORDS = { EAVE: "Eave", RAKE: "Rake", RIDGE: "Ridge", HIP: "Hip", VALLEY: "Valley" } as const;
const KEY_KIND: Record<RoofLineKey, keyof typeof LINE_COLOR> = { eave: "EAVE", rake: "RAKE", ridge: "RIDGE", hip: "HIP", valley: "VALLEY" };

const PAGE_W = 612;
const M = 44;
const CW = PAGE_W - 2 * M;
const HERO_H = Math.round(PAGE_W / REPORT_CROP.aspect);

const s = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 52, paddingHorizontal: M, fontFamily: "Helvetica", fontSize: 9.5, color: INK },
  cover: { fontFamily: "Helvetica", fontSize: 9.5, color: INK },
  foot: { position: "absolute", bottom: 22, left: M, right: M, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: MUTED, borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 6 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 20 },
  headLeft: { fontSize: 7.2, letterSpacing: 1.6, textTransform: "uppercase", color: MUTED },
  headRight: { fontSize: 7.2, color: MUTED, textAlign: "right" },
  kicker: { fontSize: 7.4, fontFamily: "Helvetica-Bold", letterSpacing: 2.4, textTransform: "uppercase", marginBottom: 6 },
  title: { fontFamily: "Times-Roman", fontSize: 27, letterSpacing: -0.3, marginBottom: 6 },
  lede: { fontSize: 9.4, color: MUTED, lineHeight: 1.5, marginBottom: 16, maxWidth: 440 },
  label: { fontSize: 6.8, letterSpacing: 1.3, textTransform: "uppercase", color: MUTED },
  card: { backgroundColor: PAPER, paddingVertical: 13, paddingHorizontal: 14, marginBottom: 10 },
  cardTitle: { fontSize: 6.8, fontFamily: "Helvetica-Bold", letterSpacing: 1.6, textTransform: "uppercase", color: MUTED, marginBottom: 8 },
  big: { fontFamily: "Times-Roman", fontSize: 24, letterSpacing: -0.2 },
  kv: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 0.5, borderTopColor: RULE, paddingVertical: 4 },
  kvK: { fontSize: 8.2, color: MUTED },
  kvV: { fontSize: 8.6, fontFamily: "Helvetica-Bold" },
  small: { fontSize: 7.6, color: MUTED, lineHeight: 1.45 },
  cap: { fontSize: 7.4, color: MUTED, marginTop: 5, lineHeight: 1.4 },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: RULE, paddingVertical: 3.6, alignItems: "center" },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: INK, paddingBottom: 4, marginBottom: 1 },
  thText: { fontSize: 6.6, fontFamily: "Helvetica-Bold", letterSpacing: 1, textTransform: "uppercase", color: MUTED },
  num: { textAlign: "right", fontFamily: "Helvetica-Bold" },
  h2: { fontSize: 7.4, fontFamily: "Helvetica-Bold", letterSpacing: 1.8, textTransform: "uppercase", marginTop: 16, marginBottom: 7 },
  li: { fontSize: 8.6, lineHeight: 1.45, marginBottom: 3, color: "#24272c" },
});

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const money2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (share: number) => (share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`);
const qtyWords = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const UNIT_WORDS: Record<string, string> = { square: "sq", "linear ft": "ft", "sq ft": "sq ft", each: "ea", lot: "lot" };
const rateWords = (rate: number) => `${(rate * 100).toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`;

/** A colour mixed toward white: k = 0 the colour itself, 1 white. Solid tints print the same everywhere. */
function tint(hex: string, k: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  return `#${v.map((c) => Math.round(c + (255 - c) * k).toString(16).padStart(2, "0")).join("")}`;
}

const accentOf = (data: RoofReportData) => data.company.accent ?? BRASS;

function Footer({ data }: { data: RoofReportData }) {
  return (
    <View style={s.foot} fixed>
      <Text>{`Roof report ${data.number} · ${data.copy === "homeowner" ? "Homeowner's copy" : "Contractor's copy"} · Measured with JobFlex`}</Text>
      <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  );
}

function Head({ data, kicker, title, lede }: { data: RoofReportData; kicker: string; title: string; lede?: string }) {
  const accent = accentOf(data);
  return (
    <View>
      <View style={s.head}>
        <Text style={s.headLeft}>{`Roof report · ${data.address.line1}`}</Text>
        <Text style={s.headRight}>{data.company.name}</Text>
      </View>
      <View style={{ width: 28, height: 2, backgroundColor: accent, marginBottom: 10 }} />
      <Text style={[s.kicker, { color: accent }]}>{kicker}</Text>
      <Text style={s.title}>{title}</Text>
      {lede ? <Text style={s.lede}>{lede}</Text> : <View style={{ height: 10 }} />}
    </View>
  );
}

/** The north arrow on a photo: a white disc, the needle, an N. */
function NorthArrow({ right = 14, top = 14 }: { right?: number; top?: number }) {
  return (
    <View style={{ position: "absolute", right, top, width: 30, height: 30 }}>
      <Svg width={30} height={30} viewBox="0 0 30 30">
        <Path d="M15 1 A14 14 0 1 1 14.99 1 Z" fill={WHITE} stroke={NAVY} strokeWidth={0.8} />
        <Path d="M15 4.5 L19 16 L15 13.6 L11 16 Z" fill={NAVY} />
      </Svg>
      <Text style={{ position: "absolute", left: 0, top: 17.5, width: 30, textAlign: "center", fontSize: 7, fontFamily: "Helvetica-Bold", color: NAVY }}>N</Text>
    </View>
  );
}

/** The scale bar on a photo: a round number of feet, drawn to the picture's own scale. */
function ScaleBar({ widthFt, picW, left = 14, bottom = 14 }: { widthFt: number; picW: number; left?: number; bottom?: number }) {
  const feet = scaleBarFt(widthFt);
  const w = (feet / widthFt) * picW;
  return (
    <View style={{ position: "absolute", left, bottom, paddingVertical: 4, paddingHorizontal: 7, backgroundColor: WHITE }}>
      <View style={{ width: w, height: 5, borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1.4, borderColor: NAVY }} />
      <Text style={{ fontSize: 6.6, fontFamily: "Helvetica-Bold", marginTop: 2, textAlign: "center", width: w, color: NAVY }}>{`${feet} ft`}</Text>
    </View>
  );
}

/* ── 1. The cover ─────────────────────────────────────────────────────────────────────────────────────────────────── */

function Cover({ data, pictures, contents }: { data: RoofReportData; pictures: ReportPdfPictures; contents: string[] }) {
  const c = data.company;
  const h = data.headline;
  const accent = accentOf(data);
  const contact = [c.phone, c.website].filter(Boolean) as string[];
  const figures: Array<{ label: string; value: string; sub: string }> = [
    { label: "Total roof area", value: whole(h.areaSqft), sub: "square feet, along the slope" },
    { label: "Squares", value: h.squares.toFixed(1), sub: "100 sq ft each, before waste" },
    { label: "Main pitch", value: h.pitch, sub: data.glance.pitch.words ? `${data.glance.pitch.words.toLowerCase()} · rise over 12` : "rise over 12" },
    { label: "Stories", value: h.stories != null ? String(h.stories) : "—", sub: h.stories != null ? "from the eave height" : "not reported" },
  ];
  return (
    <Page size="LETTER" style={s.cover}>
      <View style={{ width: PAGE_W, height: HERO_H, backgroundColor: NAVY, position: "relative" }}>
        {pictures.hero ? (
          // eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf Image has no alt prop
          <Image src={pictures.hero} style={{ width: PAGE_W, height: HERO_H, objectFit: "cover" }} />
        ) : (
          <Text style={{ position: "absolute", left: M, right: M, top: HERO_H / 2 - 14, textAlign: "center", fontSize: 9.5, color: ON_NAVY, lineHeight: 1.5 }}>{"No aerial photo of this address could be had today.\nThe measurements in this report do not depend on it."}</Text>
        )}
        {pictures.hero ? <NorthArrow /> : null}
        {pictures.hero && data.photo.widthFt ? <ScaleBar widthFt={data.photo.widthFt} picW={PAGE_W} /> : null}
      </View>

      <View style={{ backgroundColor: NAVY, paddingHorizontal: M, paddingTop: 20, paddingBottom: 22 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={[s.kicker, { color: tint(accent, 0.45), marginBottom: 0 }]}>{data.copy === "homeowner" ? "Roof report · homeowner's copy" : "Roof report"}</Text>
          <Text style={{ fontSize: 7.4, color: ON_NAVY }}>{`${data.number} · ${data.dateWords}`}</Text>
        </View>
        <Text style={{ fontFamily: "Times-Bold", fontSize: data.address.line1.length > 36 ? 22 : data.address.line1.length > 28 ? 26 : 30, color: WHITE, marginTop: 9, letterSpacing: -0.3 }}>{data.address.line1}</Text>
        {data.address.line2 ? <Text style={{ fontSize: 12, color: ON_NAVY, marginTop: 3 }}>{data.address.line2}</Text> : null}
      </View>

      <View style={{ paddingHorizontal: M, paddingTop: 22 }}>
        <View style={{ flexDirection: "row" }}>
          {figures.map((f, i) => (
            <View key={f.label} style={{ flexGrow: 1, flexBasis: 0, paddingLeft: i ? 14 : 0, borderLeftWidth: i ? 0.5 : 0, borderLeftColor: RULE }}>
              <Text style={s.label}>{f.label}</Text>
              <Text style={{ fontFamily: "Times-Roman", fontSize: 32, marginTop: 4, letterSpacing: -0.4 }}>{f.value}</Text>
              <Text style={{ fontSize: 7.4, color: MUTED, marginTop: 1 }}>{f.sub}</Text>
            </View>
          ))}
        </View>

        <View style={{ flexDirection: "row", marginTop: 22, borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 16 }}>
          <View style={{ flexGrow: 1.15, flexBasis: 0, paddingRight: 20 }}>
            <Text style={[s.label, { marginBottom: 7 }]}>Prepared by</Text>
            {c.logoSrc ? (
              // eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf Image has no alt prop
              <Image src={c.logoSrc} style={{ height: 34, maxWidth: 170, objectFit: "contain", objectPosition: "left", marginBottom: 5 }} />
            ) : null}
            <Text style={{ fontFamily: "Times-Bold", fontSize: 14 }}>{c.name}</Text>
            {contact.map((t) => (
              <Text key={t} style={{ fontSize: 8.6, color: MUTED, marginTop: 2 }}>{t}</Text>
            ))}
            <Text style={[s.small, { marginTop: 9 }]}>
              {data.photo.from === "sample"
                ? "A sample report. This house is drawn and its figures are its own; on your report they are the aerial measurement of your roof."
                : h.areaFrom === "eagleview"
                  ? "Area and pitch are EagleView's aerial measurement of this roof. Confirm on site before ordering."
                  : "Area and pitch are an estimate from Google's aerial 3D data; EagleView had no measurement for this address. Confirm on site."}
            </Text>
          </View>
          <View style={{ flexGrow: 1, flexBasis: 0, paddingLeft: 20, borderLeftWidth: 0.5, borderLeftColor: RULE }}>
            <Text style={[s.label, { marginBottom: 7 }]}>In this report</Text>
            {contents.map((t, i) => (
              <View key={t} style={{ flexDirection: "row", paddingVertical: 2.2, borderBottomWidth: 0.5, borderBottomColor: RULE }}>
                <Text style={{ width: 18, fontSize: 8.4, color: accent, fontFamily: "Helvetica-Bold" }}>{String(i + 2)}</Text>
                <Text style={{ fontSize: 8.6 }}>{t}</Text>
              </View>
            ))}
            {pictures.hero ? <Text style={[s.small, { marginTop: 6 }]}>{`${photoCredit(data.photo.from, data.photo.date)}. North is up.`}</Text> : null}
          </View>
        </View>
      </View>
      <Footer data={data} />
    </Page>
  );
}

/* ── 2. The roof at a glance ──────────────────────────────────────────────────────────────────────────────────────── */

/** A pitch drawn as what it is: so much rise over twelve of run. */
function PitchTriangle({ rise, accent }: { rise: number; accent: string }) {
  const W = 132, H = 74;
  const u = Math.min(8.5, 56 / Math.max(rise, 1));
  const run = 12 * u, up = Math.max(1.5, rise * u);
  const x0 = 12, y0 = H - 14, x1 = x0 + run, y1 = y0 - up;
  return (
    <View style={{ width: W, height: H, position: "relative" }}>
      <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <Polygon points={`${x0},${y0} ${x1},${y0} ${x1},${y1}`} fill={tint(accent, 0.82)} />
        <Line x1={x0} y1={y0} x2={x1} y2={y0} stroke={INK} strokeWidth={0.9} />
        <Line x1={x1} y1={y0} x2={x1} y2={y1} stroke={INK} strokeWidth={0.9} />
        <Line x1={x0} y1={y0} x2={x1} y2={y1} stroke={accent} strokeWidth={2.2} strokeLinecap="round" />
        <Path d={`M${x1 - 7} ${y0} L${x1 - 7} ${y0 - 7} L${x1} ${y0 - 7}`} stroke={INK} strokeWidth={0.7} fill="none" />
      </Svg>
      <Text style={{ position: "absolute", left: x0, top: y0 + 3, width: run, textAlign: "center", fontSize: 7, color: MUTED }}>12</Text>
      <Text style={{ position: "absolute", left: x1 + 4, top: y0 - up / 2 - 4, fontSize: 7, color: MUTED }}>{String(Math.round(rise * 10) / 10)}</Text>
    </View>
  );
}

/** A four-step meter: the steps up to `level` filled. */
function Meter({ level, steps, accent }: { level: number | null; steps: string[]; accent: string }) {
  return (
    <View>
      <View style={{ flexDirection: "row" }}>
        {steps.map((_, i) => (
          <View key={i} style={{ flexGrow: 1, flexBasis: 0, height: 6, marginRight: i < steps.length - 1 ? 3 : 0, backgroundColor: level != null && i < level ? accent : RULE }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", marginTop: 3 }}>
        {steps.map((t, i) => (
          <Text key={t} style={{ flexGrow: 1, flexBasis: 0, fontSize: 6.4, color: level != null && i === level - 1 ? INK : MUTED, fontFamily: level != null && i === level - 1 ? "Helvetica-Bold" : "Helvetica" }}>{t}</Text>
        ))}
      </View>
    </View>
  );
}

/** Which way the roof faces: eight wedges round a compass, each as long as its share of the roof. */
function Compass({ facing, accent }: { facing: NonNullable<RoofReportData["glance"]["facing"]>; accent: string }) {
  const S = 112, c = S / 2, R = 40;
  const max = Math.max(...facing.map((f) => f.share), 0.01);
  const at = (deg: number, r: number) => `${(c + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)},${(c - r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
  return (
    <View style={{ width: S, height: S, position: "relative" }}>
      <Svg width={S} height={S} viewBox={`0 0 ${S} ${S}`}>
        <Path d={`M${c} ${c - R} A${R} ${R} 0 1 1 ${c - 0.01} ${c - R} Z`} fill={WHITE} stroke={RULE} strokeWidth={0.8} />
        <Line x1={c} y1={c - R} x2={c} y2={c + R} stroke={RULE} strokeWidth={0.5} />
        <Line x1={c - R} y1={c} x2={c + R} y2={c} stroke={RULE} strokeWidth={0.5} />
        {facing.map((f, i) => {
          if (f.share < 0.005) return null;
          const r = 6 + (R - 6) * (f.share / max);
          const d = i * 45;
          return <Polygon key={f.dir} points={`${c},${c} ${at(d - 19, r)} ${at(d, r * 1.04)} ${at(d + 19, r)}`} fill={f.share === max ? accent : tint(accent, 0.5)} />;
        })}
      </Svg>
      {(["N", "E", "S", "W"] as const).map((d, i) => {
        const [x, y] = [[c - 5, 1], [S - 9, c - 4], [c - 5, S - 9], [1, c - 4]][i];
        return <Text key={d} style={{ position: "absolute", left: x, top: y, width: 10, textAlign: "center", fontSize: 6.8, fontFamily: "Helvetica-Bold", color: MUTED }}>{d}</Text>;
      })}
    </View>
  );
}

function Glance({ data }: { data: RoofReportData }) {
  const g = data.glance;
  const h = data.headline;
  const accent = accentOf(data);
  const fact = (label: string) => data.facts.find((f) => f.label === label)?.value ?? null;
  const onRoof = [["Chimney", fact("Chimney")], ["Solar panels", fact("Solar panels")], ["Rooftop AC units", fact("Rooftop AC units")], ["Trees over the roof", fact("Trees over the roof")], ["Hidden from above", fact("Roof hidden from above")]].filter((x): x is [string, string] => !!x[1]);
  const topFacing = g.facing ? [...g.facing].sort((a, b) => b.share - a.share).filter((f) => f.share >= 0.05).slice(0, 4) : [];
  const BANDS = [0.78, 0.6, 0.4, 0.2, 0];
  const colW = (CW - 16) / 2;
  return (
    <Page size="LETTER" style={s.page}>
      <Head data={data} kicker="At a glance" title="The roof at a glance" lede="What the roof is, in the figures a crew plans by. Every one is read off this roof." />
      <View style={{ flexDirection: "row" }}>
        <View style={{ width: colW, marginRight: 16 }}>
          <View style={s.card}>
            <Text style={s.cardTitle}>Size</Text>
            <View style={{ flexDirection: "row", alignItems: "flex-end", marginBottom: 8 }}>
              <Text style={s.big}>{whole(h.areaSqft)}</Text>
              <Text style={{ fontSize: 8.4, color: MUTED, marginLeft: 5, marginBottom: 4 }}>{`sq ft of roof · ${h.squares.toFixed(1)} squares`}</Text>
            </View>
            {g.dimensions ? <View style={s.kv}><Text style={s.kvK}>The building, wall to wall</Text><Text style={s.kvV}>{`${g.dimensions.lengthFt} × ${g.dimensions.widthFt} ft`}</Text></View> : null}
            {g.dimensions?.perimeterFt ? <View style={s.kv}><Text style={s.kvK}>The way round it</Text><Text style={s.kvV}>{`${whole(g.dimensions.perimeterFt)} ft`}</Text></View> : null}
            {h.footprintSqft ? <View style={s.kv}><Text style={s.kvK}>Footprint on the ground</Text><Text style={s.kvV}>{`${whole(h.footprintSqft)} sq ft`}</Text></View> : null}
            {h.facets ? <View style={s.kv}><Text style={s.kvK}>Roof faces</Text><Text style={s.kvV}>{String(h.facets)}</Text></View> : null}
          </View>

          <View style={s.card}>
            <Text style={s.cardTitle}>Pitch</Text>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              {g.pitch.rise != null ? <PitchTriangle rise={g.pitch.rise} accent={accent} /> : null}
              <View style={{ flex: 1, paddingLeft: 10 }}>
                <Text style={s.big}>{g.pitch.label}</Text>
                <Text style={{ fontSize: 8.6, fontFamily: "Helvetica-Bold", marginTop: 2 }}>{[g.pitch.words, g.pitch.degrees != null ? `${g.pitch.degrees}°` : null].filter(Boolean).join(" · ")}</Text>
                {g.pitch.note ? <Text style={[s.small, { marginTop: 3 }]}>{g.pitch.note}</Text> : null}
              </View>
            </View>
          </View>

          <View style={s.card}>
            <Text style={s.cardTitle}>Height</Text>
            <View style={{ flexDirection: "row", alignItems: "flex-end", marginBottom: data.eaves.length ? 8 : 0 }}>
              <Text style={s.big}>{h.stories != null ? String(h.stories) : "—"}</Text>
              <Text style={{ fontSize: 8.4, color: MUTED, marginLeft: 5, marginBottom: 4 }}>{`${h.stories === 1 ? "story" : "stories"}${data.eaves.length ? " · eave height by side" : ""}`}</Text>
            </View>
            {data.eaves.length ? (
              <View style={{ flexDirection: "row", borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 5 }}>
                {data.eaves.map((e) => (
                  <View key={e.side} style={{ flexGrow: 1, flexBasis: 0 }}>
                    <Text style={s.label}>{e.side}</Text>
                    <Text style={{ fontSize: 9.4, fontFamily: "Helvetica-Bold", marginTop: 2 }}>{`${e.feet} ft`}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {onRoof.length ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>On and over the roof</Text>
              {onRoof.map(([k, v]) => (
                <View key={k} style={s.kv}><Text style={s.kvK}>{k}</Text><Text style={s.kvV}>{v}</Text></View>
              ))}
            </View>
          ) : null}
          {g.others ? <Text style={[s.small, { marginTop: 2 }]}>{`${g.others.count === 1 ? "One other building" : `${g.others.count} other buildings`} on the lot${g.others.sqft ? ` (about ${whole(g.others.sqft)} sq ft of roof)` : ""} ${g.others.count === 1 ? "is" : "are"} not in this report.`}</Text> : null}
        </View>

        <View style={{ width: colW }}>
          {g.complexity ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>How cut-up it is</Text>
              <Text style={[s.big, { fontSize: 20, marginBottom: 7 }]}>{g.complexity.words}</Text>
              <Meter level={g.complexity.level} steps={["Simple", "Moderate", "Cut-up", "Very cut-up"]} accent={accent} />
              <Text style={[s.small, { marginTop: 7 }]}>{`${g.complexity.why}. ${g.complexity.means}.`}</Text>
            </View>
          ) : null}

          {g.condition || data.roofAgeYears != null || fact("Roofing now") ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>The roof today</Text>
              {g.condition ? <Text style={[s.big, { fontSize: 20, marginBottom: 7 }]}>{g.condition.words}</Text> : null}
              {g.condition?.level ? <View style={{ marginBottom: 7 }}><Meter level={g.condition.level} steps={["Poor", "Fair", "Good", "Excellent"]} accent={accent} /></View> : null}
              {fact("Roofing now") ? <View style={s.kv}><Text style={s.kvK}>Roofing now</Text><Text style={s.kvV}>{fact("Roofing now")}</Text></View> : null}
              {data.roofAgeYears != null ? <View style={s.kv}><Text style={s.kvK}>Roof age</Text><Text style={s.kvV}>{`About ${Math.round(data.roofAgeYears)} years`}</Text></View> : null}
              {g.condition ? <Text style={[s.small, { marginTop: 5 }]}>Condition and age are read from the aerial imagery, not from an inspection.</Text> : null}
            </View>
          ) : null}

          {g.facing ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>Which way the roof faces</Text>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Compass facing={g.facing} accent={accent} />
                <View style={{ flex: 1, paddingLeft: 12 }}>
                  {topFacing.map((f, i) => (
                    <View key={f.dir} style={[s.kv, i === 0 ? { borderTopWidth: 0 } : {}]}><Text style={s.kvK}>{f.words}</Text><Text style={s.kvV}>{pct(f.share)}</Text></View>
                  ))}
                  <Text style={[s.small, { marginTop: 4 }]}>Share of the pitched roof looking each way.</Text>
                </View>
              </View>
            </View>
          ) : null}

          {g.steepness ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>Steepness by area</Text>
              <View style={{ flexDirection: "row", height: 9, marginBottom: 6 }}>
                {g.steepness.map((b, i) => (
                  <View key={b.words} style={{ flexGrow: Math.max(0.02, b.share), flexBasis: 0, backgroundColor: tint(accent, BANDS[Math.min(BANDS.length - 1, BANDS.length - g.steepness!.length + i)]), marginRight: i < g.steepness!.length - 1 ? 1.5 : 0 }} />
                ))}
              </View>
              {g.steepness.map((b, i) => (
                <View key={b.words} style={[s.kv, i === 0 ? { borderTopWidth: 0 } : {}]}><Text style={s.kvK}>{`${b.words} · ${b.range}`}</Text><Text style={s.kvV}>{pct(b.share)}</Text></View>
              ))}
            </View>
          ) : null}
        </View>
      </View>
      <Footer data={data} />
    </Page>
  );
}

/* ── 3. Read from this roof: one face marked, and the property view ───────────────────────────────────────────────── */

/** What each of the roof's lines is — said once, beside the face that shows them. */
const LINE_MEANS: Record<keyof typeof LINE_COLOR, string> = {
  EAVE: "The low edge, where water leaves the roof. The soffit is under it, the gutter on it.",
  RAKE: "The sloped edge at a gable end.",
  RIDGE: "The level line at the top, where two faces meet.",
  HIP: "The sloped line where two faces meet at an outside corner.",
  VALLEY: "The sloped line where two faces meet at an inside corner. Water runs down it.",
};

/**
 * ONE FACE, MARKED on its photo: the face lightly washed, its lines in their colours with a name on each kind, and
 * beside (or, when the picture has the page's width, below) the face's own figures. `wide`: the picture takes the
 * page's width — used when there is no property view to share the page with.
 */
function MarkedFace({ face, accent, wide }: { face: NonNullable<ReportPdfPictures["face"]>; accent: string; wide: boolean }) {
  const W = wide ? CW : 320, H = Math.round(W / 1.6);
  const P = (p: { x: number; y: number }) => ({ x: p.x * W, y: p.y * H });
  const ring = face.ring.map(P);
  const cx = ring.reduce((a, p) => a + p.x, 0) / ring.length, cy = ring.reduce((a, p) => a + p.y, 0) / ring.length;
  const k = W / 320;
  // One label a kind, on its longest line, pushed off the face so it never covers the line it names.
  const kinds = (Object.keys(LINE_COLOR) as Array<keyof typeof LINE_COLOR>).filter((kind) => face.lines.some((l) => l.type === kind));
  const LW = 46;
  const labels = kinds.map((kind) => {
    const l = face.lines.filter((x) => x.type === kind).sort((p, q) => q.lengthFt - p.lengthFt)[0];
    const a = P(l.a), b = P(l.b);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const d = Math.hypot(mx - cx, my - cy) || 1;
    const x = Math.max(4, Math.min(W - LW - 4, mx + ((mx - cx) / d) * (LW / 2 + 6) - LW / 2));
    const y = Math.max(4, Math.min(H - 16, my + ((my - cy) / d) * 14 - 6));
    return { kind, x, y };
  });
  const figures = (
    <View>
      <Text style={[s.kicker, { color: accent }]}>This face</Text>
      <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
        <Text style={s.big}>{whole(face.areaSqft)}</Text>
        <Text style={{ fontSize: 8.4, color: MUTED, marginLeft: 5, marginBottom: 4 }}>sq ft</Text>
      </View>
      <Text style={{ fontSize: 8.8, fontFamily: "Helvetica-Bold", marginTop: 2, marginBottom: 9 }}>{[`${face.pitchLabel} pitch`, face.facing ? `faces ${face.facing}` : null].filter(Boolean).join(" · ")}</Text>
    </View>
  );
  const lengths = kinds.map((kind) => (
    <View key={kind} style={[s.kv, { alignItems: "center" }]}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ width: 12, height: 3.2, backgroundColor: LINE_COLOR[kind], marginRight: 6 }} />
        <Text style={s.kvK}>{`${LINE_WORDS[kind]}${face.lines.filter((l) => l.type === kind).length > 1 ? "s" : ""} on this face`}</Text>
      </View>
      <Text style={s.kvV}>{`${whole(face.feet[kind] ?? 0)} ft`}</Text>
    </View>
  ));
  const note = <Text style={[s.small, { marginTop: 8 }]}>Found in the height data of this roof and set on its photo. Only the lines the reading is sure of are drawn.</Text>;
  const picture = (
    <View style={{ width: W, height: H, position: "relative" }}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf Image has no alt prop */}
      <Image src={face.src} style={{ width: W, height: H, objectFit: "cover" }} />
      <View style={{ position: "absolute", left: 0, top: 0, width: W, height: H }}>
        <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          <Polygon points={ring.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} fill={WHITE} fillOpacity={0.3} />
          {face.lines.map((l, i) => {
            const a = P(l.a), b = P(l.b);
            return <Line key={`w${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={WHITE} strokeWidth={4.6 * Math.min(1.35, k)} strokeLinecap="round" />;
          })}
          {face.lines.map((l, i) => {
            const a = P(l.a), b = P(l.b);
            return <Line key={`c${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={LINE_COLOR[l.type]} strokeWidth={2.6 * Math.min(1.35, k)} strokeLinecap="round" />;
          })}
        </Svg>
      </View>
      {labels.map((l) => (
        <Text key={l.kind} style={{ position: "absolute", left: l.x, top: l.y, width: LW, textAlign: "center", fontSize: 7.2, fontFamily: "Helvetica-Bold", color: WHITE, backgroundColor: LINE_COLOR[l.kind], paddingVertical: 2 }}>{LINE_WORDS[l.kind].toUpperCase()}</Text>
      ))}
    </View>
  );
  return (
    <View>
      {wide ? (
        <View>
          {picture}
          <View style={{ flexDirection: "row", marginTop: 14 }}>
            <View style={{ width: 150 }}>{figures}</View>
            <View style={{ flex: 1, paddingLeft: 18 }}>
              {lengths}
              {note}
            </View>
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: "row" }}>
          {picture}
          <View style={{ flex: 1, paddingLeft: 18 }}>
            {figures}
            {lengths}
            {note}
          </View>
        </View>
      )}
      <View style={{ flexDirection: "row", marginTop: 16, borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 10 }}>
        {(Object.keys(LINE_COLOR) as Array<keyof typeof LINE_COLOR>).map((kind, i) => (
          <View key={kind} style={{ flexGrow: 1, flexBasis: 0, paddingRight: i < 4 ? 10 : 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 3 }}>
              <View style={{ width: 10, height: 3.2, backgroundColor: LINE_COLOR[kind], marginRight: 5 }} />
              <Text style={{ fontSize: 8, fontFamily: "Helvetica-Bold" }}>{LINE_WORDS[kind]}</Text>
            </View>
            <Text style={{ fontSize: 6.9, color: MUTED, lineHeight: 1.4 }}>{LINE_MEANS[kind]}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function ReadPage({ data, pictures }: { data: RoofReportData; pictures: ReportPdfPictures }) {
  const accent = accentOf(data);
  const WIDE_H = Math.round(CW / WIDE_CROP.aspect);
  return (
    <Page size="LETTER" style={s.page}>
      <Head
        data={data}
        kicker="Read from this roof"
        title={pictures.face ? "One face, marked" : "The property"}
        lede={pictures.face ? "This report draws no diagram of the roof. Here is one of its faces as the measurement reads it, so you can see the lines are found on this roof and not assumed." : "The house in its lot: the drive, the street and the yard round it."}
      />
      {pictures.face ? <MarkedFace face={pictures.face} accent={accent} wide={!pictures.wide} /> : null}
      {pictures.wide ? (
        <View style={{ marginTop: pictures.face ? 18 : 0 }} wrap={false}>
          {pictures.face ? <Text style={[s.h2, { marginTop: 0, color: accent }]}>The property</Text> : null}
          <View style={{ width: CW, height: WIDE_H, position: "relative", backgroundColor: PAPER }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf Image has no alt prop */}
            <Image src={pictures.wide.src} style={{ width: CW, height: WIDE_H, objectFit: "cover" }} />
            <NorthArrow right={10} top={10} />
            <ScaleBar widthFt={pictures.wide.widthFt} picW={CW} left={10} bottom={10} />
          </View>
          <Text style={s.cap}>The house in its lot: the drive, the street and the yard round it. Where the dumpster and the delivery truck can stand is plain to see.</Text>
        </View>
      ) : null}
      <Footer data={data} />
    </Page>
  );
}

/* ── 4. The roof, close up ────────────────────────────────────────────────────────────────────────────────────────── */

export function CloseUps({ data, pictures }: { data: RoofReportData; pictures: ReportPdfPictures }) {
  const w = (CW - 12) / 2, h = Math.round(w / REPORT_CROP.aspect);
  return (
    <Page size="LETTER" style={s.page}>
      <Head data={data} kicker="Photo detail" title="The roof, close up" lede="The same aerial photo, quarter by quarter. Look for vents, skylights, patched areas and where one roof meets another. Nothing is drawn on the photos." />
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {pictures.closeUps.map((c, i) => (
          <View key={c.label} style={{ width: w, marginRight: i % 2 === 0 ? 12 : 0, marginBottom: 14 }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf Image has no alt prop */}
            <Image src={c.src} style={{ width: w, height: h, objectFit: "cover" }} />
            <Text style={[s.label, { marginTop: 5 }]}>{c.label}</Text>
          </View>
        ))}
      </View>
      <Text style={s.small}>{`${photoCredit(data.photo.from, data.photo.date)}. North is up in every picture; the quarters overlap a little so nothing falls on a seam.`}</Text>
      <Footer data={data} />
    </Page>
  );
}

/* ── 5. Measurements ──────────────────────────────────────────────────────────────────────────────────────────────── */

function Measurements({ data }: { data: RoofReportData }) {
  const contractor = data.copy === "contractor";
  const accent = accentOf(data);
  const max = Math.max(...data.lines.map((l) => l.feet), 1);
  const BAR = 150;
  return (
    <Page size="LETTER" style={s.page}>
      <Head data={data} kicker="Measurements" title="The roof's lines" lede={`${whole(data.headline.areaSqft)} sq ft of roof (${data.headline.squares.toFixed(1)} squares) at a main pitch of ${data.headline.pitch}.`} />
      {data.lines.length ? (
        <View wrap={false}>
          <View style={s.th}>
            <Text style={[s.thText, { width: 70 }]}>Line</Text>
            <Text style={[s.thText, { width: 38, textAlign: "right" }]}>Count</Text>
            <Text style={[s.thText, { width: BAR + 16, paddingLeft: 14 }]}>Length along the slope</Text>
            <Text style={[s.thText, { width: 62, textAlign: "right" }]}> </Text>
            <Text style={[s.thText, { flex: 1, paddingLeft: 14 }]}>Used for</Text>
          </View>
          {data.lines.map((l) => (
            <View key={l.key} style={[s.tr, { paddingVertical: 6 }]}>
              <Text style={{ width: 70, fontFamily: "Helvetica-Bold", fontSize: 10 }}>{l.words}</Text>
              <Text style={{ width: 38, textAlign: "right", color: MUTED }}>{l.count != null ? String(l.count) : ""}</Text>
              <View style={{ width: BAR + 16, paddingLeft: 14 }}>
                <View style={{ width: Math.max(3, (l.feet / max) * BAR), height: 7, backgroundColor: LINE_COLOR[KEY_KIND[l.key]] }} />
              </View>
              <Text style={[s.num, { width: 62, fontSize: 10 }]}>{`${data.linesEstimated && l.key !== "eave" ? "~ " : ""}${whole(l.feet)} ft`}</Text>
              <Text style={{ flex: 1, paddingLeft: 14, color: MUTED, fontSize: 8.2 }}>{l.use}</Text>
            </View>
          ))}
          <Text style={[s.small, { marginTop: 5 }]}>Eaves come from the building&apos;s outline. Lines marked ~ are estimated from the outline, the roof&apos;s shape and its number of faces, on the generous side; they were not traced one by one.</Text>
        </View>
      ) : null}

      {contractor ? (
        <View wrap={false}>
          <Text style={[s.h2, { color: accent }]}>Waste and squares</Text>
          <View style={s.th}>
            <Text style={[s.thText, { width: "20%" }]}>Waste</Text>
            <Text style={[s.thText, { width: "25%", textAlign: "right" }]}>Area, sq ft</Text>
            <Text style={[s.thText, { width: "25%", textAlign: "right" }]}>Squares to order</Text>
            <Text style={[s.thText, { width: "30%", paddingLeft: 14 }]}> </Text>
          </View>
          {data.waste.map((w) => (
            <View key={w.pct} style={[s.tr, w.suggested ? { backgroundColor: PAPER } : {}]}>
              <Text style={{ width: "20%", paddingLeft: w.suggested ? 6 : 0, fontFamily: w.suggested ? "Helvetica-Bold" : "Helvetica" }}>{`${w.pct}%`}</Text>
              <Text style={{ width: "25%", textAlign: "right" }}>{whole(w.areaSqft)}</Text>
              <Text style={[s.num, { width: "25%" }]}>{squaresWords(w.squares)}</Text>
              <Text style={{ width: "30%", paddingLeft: 14, fontSize: 8, color: accent, fontFamily: "Helvetica-Bold" }}>{w.suggested ? "Suggested for this roof" : ""}</Text>
            </View>
          ))}
          <Text style={[s.small, { marginTop: 5 }]}>Squares are rounded up to a third: three bundles to a square.</Text>
        </View>
      ) : null}

      <View wrap={false}>
        <Text style={[s.h2, { color: accent }]}>Check on site</Text>
        {data.checkOnSite.map((t, i) => (
          <View key={i} style={{ flexDirection: "row", marginBottom: 3 }}>
            <Text style={{ width: 16, fontSize: 8.6, color: accent, fontFamily: "Helvetica-Bold" }}>{String(i + 1)}</Text>
            <Text style={[s.li, { flex: 1, marginBottom: 0 }]}>{t}</Text>
          </View>
        ))}
      </View>

      <View wrap={false}>
        <Text style={[s.h2, { color: accent }]}>How this was measured</Text>
        <Text style={s.small}>{data.howMeasured.join(" ")}</Text>
      </View>
      <Footer data={data} />
    </Page>
  );
}

/* ── 6. Three ways to roof it ─────────────────────────────────────────────────────────────────────────────────────── */

/** A material drawn as it lies on a roof — a pattern, not a product photo. */
function Swatch({ family, w, h }: { family: RoofFamily; w: number; h: number }) {
  const marks: React.ReactNode[] = [];
  let bg = "#4a4d52";
  if (family === "metal") {
    bg = "#73808b";
    for (let x = 14; x < w; x += 19) {
      marks.push(<Line key={`a${x}`} x1={x} y1={0} x2={x} y2={h} stroke="#56626c" strokeWidth={1.6} />);
      marks.push(<Line key={`b${x}`} x1={x + 2} y1={0} x2={x + 2} y2={h} stroke="#93a0ab" strokeWidth={0.8} />);
    }
  } else if (family === "tile") {
    bg = "#b3663e";
    for (let y = 13; y < h + 13; y += 13) {
      let d = "";
      for (let x = (Math.round(y / 13) % 2) * -8; x < w; x += 16) d += `M${x} ${y} Q${x + 8} ${y - 9} ${x + 16} ${y} `;
      marks.push(<Path key={y} d={d} stroke="#8a4a2a" strokeWidth={1.1} fill="none" />);
    }
  } else if (family === "low-slope") {
    bg = "#dfe2e4";
    for (let y = 18; y < h; y += 22) marks.push(<Line key={y} x1={0} y1={y} x2={w} y2={y} stroke="#b9bfc4" strokeWidth={1.2} />);
  } else {
    // asphalt, slate, shake, synthetic: courses of staggered pieces
    const look = family === "shake" ? { bg: "#876a4d", line: "#65503a", lite: "#9b7f61", wide: [15, 22, 12, 19, 25, 14] } : family === "slate" || family === "synthetic" ? { bg: "#525863", line: "#3c414a", lite: "#676e7a", wide: [17] } : { bg: "#4a4d52", line: "#33363a", lite: "#5e6268", wide: [24] };
    bg = look.bg;
    const course = family === "shake" ? 14 : 11;
    for (let r = 0, y = course; y < h + course; y += course, r++) {
      marks.push(<Line key={`l${r}`} x1={0} y1={y} x2={w} y2={y} stroke={look.line} strokeWidth={1.1} />);
      marks.push(<Line key={`h${r}`} x1={0} y1={y - 1.4} x2={w} y2={y - 1.4} stroke={look.lite} strokeWidth={0.7} />);
      let x = r % 2 ? -look.wide[0] / 2 : 0;
      for (let k = r; x < w; k++) {
        x += look.wide[k % look.wide.length];
        marks.push(<Line key={`v${r}-${k}`} x1={x} y1={y - course + 1} x2={x} y2={y - 1} stroke={look.line} strokeWidth={0.8} />);
      }
    }
  }
  return (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <Rect x={0} y={0} width={w} height={h} fill={bg} />
      {marks}
    </Svg>
  );
}

/** The cards' own names for the three the owner asked for ("30 years and presidential and metal"); any other roof keeps its list name. */
const CARD_NAME: Record<string, [string, string]> = {
  architectural: ["30-year shingle", "Architectural"],
  designer: ["Presidential shingle", "Designer"],
  standing_seam: ["Metal roof", "Standing seam"],
};
const cardName = (o: ReportMaterialChoice): [string, string] => CARD_NAME[o.id] ?? [o.label.split(" · ")[0], o.label.split(" · ").slice(1).join(" · ")];
const sentence = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

function Choices({ data }: { data: RoofReportData }) {
  const accent = accentOf(data);
  const priced = new Map<string, ReportMaterialOption>((data.materials?.options ?? []).map((o) => [o.id, o]));
  const options: ReportMaterialChoice[] = data.choices;
  const gap = 12;
  const w = (CW - gap * (options.length - 1)) / Math.max(1, options.length);
  const stateName = data.materials?.stateName ?? null;
  const stateCode = data.state;
  return (
    <Page size="LETTER" style={s.page}>
      <Head
        data={data}
        kicker="Materials"
        title={options.length === 3 ? "Three ways to roof it" : options.length === 2 ? "Two ways to roof it" : "The roof for this house"}
        lede={data.copy === "contractor" ? "The choices worth putting before the owner of this house, with what each costs in material on this roof." : "The choices for this house. Your contractor's proposal has the price of each."}
      />
      <View style={{ flexDirection: "row" }}>
        {options.map((o, i) => {
          const p = priced.get(o.id);
          return (
            <View key={o.id} style={{ width: w, marginRight: i < options.length - 1 ? gap : 0, borderWidth: o.recommended ? 1.5 : 0.75, borderColor: o.recommended ? accent : RULE }}>
              <Swatch family={o.family} w={w - (o.recommended ? 3 : 1.5)} h={66} />
              <View style={{ paddingHorizontal: 11, paddingTop: 10, paddingBottom: 12 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", height: 14 }}>
                  <Text style={[s.label, { fontFamily: "Helvetica-Bold", color: INK }]}>{o.tier}</Text>
                  {o.recommended ? <Text style={{ fontSize: 6.2, fontFamily: "Helvetica-Bold", letterSpacing: 1, color: WHITE, backgroundColor: accent, paddingVertical: 2.4, paddingHorizontal: 5 }}>RECOMMENDED</Text> : null}
                </View>
                <View style={{ height: 36, marginTop: 5 }}>
                  <Text style={{ fontFamily: "Times-Bold", fontSize: 14.5, lineHeight: 1.15 }}>{cardName(o)[0]}</Text>
                  {cardName(o)[1] ? <Text style={[s.label, { marginTop: 2 }]}>{cardName(o)[1]}</Text> : null}
                </View>
                <View style={{ height: 30 }}>
                  <Text style={{ fontSize: 7.8, fontFamily: "Helvetica-Oblique", color: MUTED, lineHeight: 1.35 }}>{sentence(o.why.replace(/^Recommended: /, ""))}</Text>
                </View>
                <View style={{ borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 7, height: 36 }}>
                  <Text style={s.label}>Rated life</Text>
                  <Text style={{ fontSize: 10.5, fontFamily: "Helvetica-Bold", marginTop: 3 }}>{o.life ?? "—"}</Text>
                </View>
                <View style={{ borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 7, height: 92 }}>
                  {o.traits.map((t) => (
                    <View key={t} style={{ flexDirection: "row", marginBottom: 3.5 }}>
                      <View style={{ width: 3, height: 3, backgroundColor: accent, marginTop: 3.2, marginRight: 5 }} />
                      <Text style={{ flex: 1, fontSize: 7.8, lineHeight: 1.35 }}>{t}</Text>
                    </View>
                  ))}
                </View>
                <View style={{ borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 7, height: 40 }}>
                  <Text style={s.label}>{stateCode ? `Most used in ${stateCode}` : "Most used"}</Text>
                  <Text style={{ fontSize: 8.6, fontFamily: "Helvetica-Bold", marginTop: 3 }}>{o.brand ?? "Ask your supplier"}</Text>
                </View>
                {p ? (
                  <View style={{ borderTopWidth: 1, borderTopColor: INK, paddingTop: 8 }}>
                    <Text style={s.label}>{`Material for this roof${data.materials?.taxRate ? ", tax in" : ""}`}</Text>
                    <Text style={{ fontFamily: "Times-Roman", fontSize: 23, marginTop: 3, letterSpacing: -0.3 }}>{money(p.total)}</Text>
                    <Text style={{ fontSize: 7.4, color: MUTED, marginTop: 1 }}>{`${money(p.perSquare)} a square of roof`}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
      {data.materials?.hint ? (
        <View style={[s.card, { marginTop: 14, marginBottom: 0 }]}>
          <Text style={s.cardTitle}>{stateName ? `Good to know in ${stateName}` : "Good to know"}</Text>
          <Text style={{ fontSize: 8.8, lineHeight: 1.45 }}>{data.materials.hint}</Text>
        </View>
      ) : null}
      <Text style={[s.small, { marginTop: 12 }]}>
        {`Rated life is how the trade speaks of each roof. It is not a maker's warranty: that is its own document.${data.copy === "contractor" ? " Each figure is material only, with that roof's own underlayment, caps and waste; labor is not in it." : ""}`}
      </Text>
      <Footer data={data} />
    </Page>
  );
}

/* ── 7. Material list and cost ────────────────────────────────────────────────────────────────────────────────────── */

function MaterialList({ data }: { data: RoofReportData }) {
  const m = data.materials;
  if (!m) return null;
  const accent = accentOf(data);
  const where = m.stateName ?? "the US";
  const SHADES = [0, 0.3, 0.5, 0.65, 0.78, 0.88];
  return (
    <Page size="LETTER" style={s.page}>
      <Head data={data} kicker="Materials and cost" title="Material list and cost" lede={`The recommended roof, itemised by where it goes, at typical prices in ${where}. Labor is not in it.`} />

      <View style={{ flexDirection: "row", backgroundColor: NAVY, marginBottom: 12 }}>
        <View style={{ flexGrow: 1.5, flexBasis: 0, paddingVertical: 11, paddingHorizontal: 16 }}>
          <Text style={[s.label, { color: ON_NAVY }]}>{`Estimated material cost${m.taxRate ? ", tax in" : ""}`}</Text>
          <Text style={{ fontFamily: "Times-Roman", fontSize: 30, color: WHITE, marginTop: 3, letterSpacing: -0.4 }}>{money(m.total)}</Text>
          <Text style={{ fontSize: 7.4, color: ON_NAVY, marginTop: 1 }}>{`${m.system} · ${m.wastePct}% waste in`}</Text>
        </View>
        <View style={{ flexGrow: 1, flexBasis: 0, paddingVertical: 11, paddingHorizontal: 16, borderLeftWidth: 0.5, borderLeftColor: "#33415a" }}>
          <Text style={[s.label, { color: ON_NAVY }]}>A square of roof</Text>
          <Text style={{ fontFamily: "Times-Roman", fontSize: 20, color: WHITE, marginTop: 6 }}>{money(m.perSquare)}</Text>
          <Text style={{ fontSize: 7.4, color: ON_NAVY, marginTop: 1 }}>material, all in</Text>
        </View>
        <View style={{ flexGrow: 1, flexBasis: 0, paddingVertical: 11, paddingHorizontal: 16, borderLeftWidth: 0.5, borderLeftColor: "#33415a" }}>
          <Text style={[s.label, { color: ON_NAVY }]}>Prices for</Text>
          <Text style={{ fontFamily: "Times-Roman", fontSize: 20, color: WHITE, marginTop: 6 }}>{m.stateName ?? "The US"}</Text>
          <Text style={{ fontSize: 7.4, color: ON_NAVY, marginTop: 1 }}>{m.state ? (m.index === 1 ? "at the US average" : `${m.index > 1 ? "+" : "-"}${Math.abs(Math.round((m.index - 1) * 100))}% on the US average`) : "state not known"}</Text>
        </View>
      </View>

      <View style={s.th}>
        <Text style={[s.thText, { width: "40%" }]}>Material</Text>
        <Text style={[s.thText, { width: "14%", textAlign: "right" }]}>Quantity</Text>
        <Text style={[s.thText, { width: "20%", paddingLeft: 10 }]}>Buy</Text>
        <Text style={[s.thText, { width: "12%", textAlign: "right" }]}>Each</Text>
        <Text style={[s.thText, { width: "14%", textAlign: "right" }]}>Total</Text>
      </View>
      {m.groups.map((g) => (
        <View key={g.name} wrap={false}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 5, paddingBottom: 2 }}>
            <Text style={{ fontSize: 6.8, fontFamily: "Helvetica-Bold", letterSpacing: 1.4, textTransform: "uppercase", color: accent }}>{g.name}</Text>
            <Text style={{ fontSize: 7.4, color: MUTED }}>{money(g.subtotal)}</Text>
          </View>
          {g.rows.map((r, i) => (
            <View key={i} style={[s.tr, { paddingVertical: 2.2 }]}>
              <Text style={{ width: "40%", fontSize: 8.6 }}>{r.item}</Text>
              <Text style={{ width: "14%", textAlign: "right", fontSize: 8.6 }}>{`${r.estimated ? "~ " : ""}${qtyWords(r.qty)} ${UNIT_WORDS[r.unit] ?? r.unit}`}</Text>
              <Text style={{ width: "20%", paddingLeft: 10, fontSize: 7.8, color: MUTED }}>{r.pack ?? ""}</Text>
              <Text style={{ width: "12%", textAlign: "right", fontSize: 8.6, color: MUTED }}>{money2(r.each)}</Text>
              <Text style={[s.num, { width: "14%", fontSize: 8.6 }]}>{money(r.total)}</Text>
            </View>
          ))}
        </View>
      ))}
      <View wrap={false} style={{ marginTop: 4 }}>
        <View style={{ flexDirection: "row", paddingVertical: 3 }}>
          <Text style={{ width: "86%", textAlign: "right", color: MUTED }}>Materials</Text>
          <Text style={[s.num, { width: "14%" }]}>{money(m.subtotal)}</Text>
        </View>
        {m.taxRate != null ? (
          <View style={{ flexDirection: "row", paddingVertical: 3 }}>
            <Text style={{ width: "86%", textAlign: "right", color: MUTED }}>{m.taxRate > 0 ? `${m.stateName} sales tax, ${rateWords(m.taxRate)}` : `${m.stateName}: no state sales tax`}</Text>
            <Text style={[s.num, { width: "14%" }]}>{money(m.tax)}</Text>
          </View>
        ) : null}
        <View style={{ flexDirection: "row", paddingVertical: 4, borderTopWidth: 1, borderTopColor: INK, marginTop: 1 }}>
          <Text style={{ width: "86%", textAlign: "right", fontFamily: "Helvetica-Bold" }}>Estimated material cost</Text>
          <Text style={[s.num, { width: "14%", fontSize: 11 }]}>{money(m.total)}</Text>
        </View>
      </View>

      <View wrap={false}>
        <Text style={[s.h2, { color: accent, marginTop: 11 }]}>Where the money goes</Text>
        <View style={{ flexDirection: "row", height: 10, marginBottom: 6 }}>
          {m.groups.map((g, i) => (
            <View key={g.name} style={{ flexGrow: Math.max(0.01, g.subtotal / m.subtotal), flexBasis: 0, backgroundColor: tint(accent, SHADES[Math.min(i, SHADES.length - 1)]), marginRight: i < m.groups.length - 1 ? 1.5 : 0 }} />
          ))}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {m.groups.map((g, i) => (
            <View key={g.name} style={{ flexDirection: "row", alignItems: "center", marginRight: 14, marginBottom: 3 }}>
              <View style={{ width: 7, height: 7, backgroundColor: tint(accent, SHADES[Math.min(i, SHADES.length - 1)]), marginRight: 4 }} />
              <Text style={{ fontSize: 7.6 }}>{`${g.name} ${pct(g.subtotal / m.subtotal)}`}</Text>
            </View>
          ))}
        </View>
      </View>

      <Text style={[s.small, { marginTop: 7, fontSize: 7, lineHeight: 1.38 }]}>{m.notes.join(" ")}</Text>
      <Footer data={data} />
    </Page>
  );
}

export function RoofReportPdfDocument({ data, pictures }: { data: RoofReportData; pictures: ReportPdfPictures }) {
  const read = !!(pictures.face || pictures.wide);
  const close = pictures.closeUps.length >= 2;
  const choices = data.choices.length > 0;
  const contents = [
    "The roof at a glance",
    ...(read ? [pictures.face && pictures.wide ? "One face, marked, and the property" : pictures.face ? "One face, marked" : "The property"] : []),
    ...(close ? ["The roof, close up"] : []),
    "The roof's lines",
    ...(choices ? [data.choices.length === 3 ? "Three ways to roof it" : "The roof for this house"] : []),
    ...(data.materials ? ["Material list and cost"] : []),
  ];
  return (
    <Document title={`Roof report — ${data.address.line1}`} author={data.company.name} creator="JobFlex" producer="JobFlex">
      <Cover data={data} pictures={pictures} contents={contents} />
      <Glance data={data} />
      {read ? <ReadPage data={data} pictures={pictures} /> : null}
      {close ? <CloseUps data={data} pictures={pictures} /> : null}
      <Measurements data={data} />
      {choices ? <Choices data={data} /> : null}
      {data.materials ? <MaterialList data={data} /> : null}
    </Document>
  );
}
