// THE ROOF REPORT AS A PDF. First laid out 2026-11-13 round the facet drawing; since 2026-11-19 (owner: "professional
// roof report without diagram, just good polished pic of the roof … material lists with pricing per local state …
// pre-calculated material total cost") it is three Letter pages and no drawing:
//   1. the cover — the shop's logo, the address, ONE large aerial photo of the house (lib/roofReport/picture; a north
//      arrow and a scale bar on it, nothing else), the headline figures, and how it was measured;
//   2. the measurements — the roof's lines by length, the waste table (the contractor's copy), the facts about the
//      roof, what to check on site;
//   3. materials and cost (the contractor's copy only) — the material list priced for the state, the total, the same
//      roof in other materials, the lines roofers there use most.
// The homeowner's copy is pages 1 and 2 without the waste table. The shop's logo leads; "Measured with JobFlex" sits
// small in the footer. Built like ProposalPdf: the PDF's built-in Helvetica only.
import * as React from "react";
import { Document, Image, Page, Path, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import { REPORT_CROP, scaleBarFt } from "@/lib/roofReport/pictureFrame";
import { squaresWords, type RoofReportData } from "@/lib/roofReport/report";

const INK = "#0a0a0a";
const MUTED = "#55524c";
const RULE = "#d9d5cc";
const PAPER = "#f2f0eb";
const ACCENT = "#1854a0";

/** The page's width between its margins, and the cover picture's box (the shape lib/roofReport/pictureFrame cuts). */
const CONTENT_W = 540;
const PIC_W = CONTENT_W;
const PIC_H = Math.round(CONTENT_W / REPORT_CROP.aspect);

const s = StyleSheet.create({
  page: { paddingTop: 34, paddingBottom: 46, paddingHorizontal: 36, fontFamily: "Helvetica", fontSize: 9.5, color: INK },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1.5, borderBottomColor: INK, paddingBottom: 6, marginBottom: 14 },
  headName: { fontSize: 9, fontFamily: "Helvetica-Bold", textTransform: "uppercase", letterSpacing: 1 },
  headRight: { fontSize: 8, color: MUTED, textAlign: "right" },
  foot: { position: "absolute", bottom: 20, left: 36, right: 36, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: MUTED, borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 5 },
  coverTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  logo: { height: 42, maxWidth: 190, objectFit: "contain", objectPosition: "left" },
  coName: { fontSize: 15, fontFamily: "Helvetica-Bold" },
  coLine: { fontSize: 8.5, color: MUTED, textAlign: "right", marginTop: 1 },
  kicker: { fontSize: 8, fontFamily: "Helvetica-Bold", letterSpacing: 2, color: ACCENT, textTransform: "uppercase", marginBottom: 5 },
  addr1: { fontSize: 21, fontFamily: "Helvetica-Bold", letterSpacing: -0.3 },
  addr2: { fontSize: 11, color: "#2a2a2a", marginTop: 2 },
  meta: { fontSize: 8, color: MUTED, marginTop: 5, marginBottom: 10 },
  picBox: { width: PIC_W, height: PIC_H, position: "relative", backgroundColor: PAPER, marginBottom: 4, overflow: "hidden" },
  pic: { width: PIC_W, height: PIC_H, objectFit: "cover" },
  picNone: { position: "absolute", left: 0, right: 0, top: PIC_H / 2 - 16, textAlign: "center", fontSize: 9, color: MUTED, lineHeight: 1.5 },
  picCap: { fontSize: 7.2, color: MUTED, marginBottom: 10, flexDirection: "row", justifyContent: "space-between" },
  tiles: { flexDirection: "row", borderWidth: 1.5, borderColor: INK, marginBottom: 8 },
  tile: { flexGrow: 1, flexBasis: 0, paddingVertical: 8, paddingHorizontal: 10, borderRightWidth: 0.75, borderColor: RULE },
  tileLbl: { fontSize: 6.8, letterSpacing: 1.1, color: MUTED, textTransform: "uppercase", marginBottom: 3 },
  tileVal: { fontSize: 19, fontFamily: "Helvetica-Bold" },
  tileSub: { fontSize: 7.2, color: MUTED, marginTop: 1 },
  strip: { flexDirection: "row", borderWidth: 1, borderColor: INK, marginBottom: 9 },
  stripCell: { flexGrow: 1, flexBasis: 0, paddingVertical: 5, paddingHorizontal: 8, borderRightWidth: 0.75, borderColor: RULE },
  stripLbl: { fontSize: 6.5, letterSpacing: 0.8, textTransform: "uppercase", color: MUTED },
  stripVal: { fontSize: 10.5, fontFamily: "Helvetica-Bold", marginTop: 2 },
  stamp: { flexDirection: "row", alignItems: "center" },
  stampBox: { borderWidth: 1.5, paddingVertical: 4, paddingHorizontal: 8, marginRight: 10, flexShrink: 0 },
  stampText: { fontSize: 8, fontFamily: "Helvetica-Bold", letterSpacing: 0.6 },
  stampNote: { fontSize: 7.5, color: MUTED, flex: 1, lineHeight: 1.35 },
  h1: { fontSize: 15, fontFamily: "Helvetica-Bold", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 },
  lede: { fontSize: 8.5, color: MUTED, marginBottom: 10, lineHeight: 1.4 },
  h2: { fontSize: 9, fontFamily: "Helvetica-Bold", letterSpacing: 1.3, textTransform: "uppercase", marginTop: 11, marginBottom: 4 },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: RULE, paddingVertical: 3, alignItems: "center" },
  th: { flexDirection: "row", borderBottomWidth: 1.2, borderBottomColor: INK, paddingBottom: 3, marginBottom: 1 },
  thText: { fontSize: 7, fontFamily: "Helvetica-Bold", letterSpacing: 0.8, textTransform: "uppercase", color: MUTED },
  num: { textAlign: "right", fontFamily: "Helvetica-Bold" },
  hot: { backgroundColor: PAPER },
  li: { fontSize: 8.4, lineHeight: 1.4, marginBottom: 2.2, color: "#222" },
  facts: { flexDirection: "row", flexWrap: "wrap", borderWidth: 1, borderColor: INK, marginBottom: 6 },
  fact: { width: "33.333%", paddingVertical: 4, paddingHorizontal: 7, borderRightWidth: 0.75, borderBottomWidth: 0.75, borderColor: RULE },
  small: { fontSize: 7.2, color: MUTED, lineHeight: 1.4 },
  totalBox: { flexDirection: "row", borderWidth: 1.5, borderColor: INK, marginBottom: 12 },
  totalMain: { flexGrow: 1.4, flexBasis: 0, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: PAPER, borderRightWidth: 0.75, borderColor: RULE },
  totalVal: { fontSize: 26, fontFamily: "Helvetica-Bold", letterSpacing: -0.4 },
  totalSide: { flexGrow: 1, flexBasis: 0, paddingVertical: 10, paddingHorizontal: 12, borderRightWidth: 0.75, borderColor: RULE },
  sumRow: { flexDirection: "row", paddingVertical: 3.4 },
});

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
const ftWords = (n: number) => `${whole(n)} ft`;
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const money2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const qtyWords = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const UNIT_WORDS: Record<string, string> = { square: "sq", "linear ft": "ft", "sq ft": "sq ft", each: "ea", lot: "lot" };
const pctWords = (rate: number) => `${(rate * 100).toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`;

/** The north arrow on the photo: a white disc, the needle, an N. */
function NorthArrow() {
  return (
    <View style={{ position: "absolute", right: 10, top: 10, width: 30, height: 30 }}>
      <Svg width={30} height={30} viewBox="0 0 30 30">
        <Path d="M15 1 A14 14 0 1 1 14.99 1 Z" fill="#ffffff" stroke={INK} strokeWidth={0.8} />
        <Path d="M15 4.5 L19 16 L15 13.6 L11 16 Z" fill={INK} />
      </Svg>
      <Text style={{ position: "absolute", left: 0, top: 17.5, width: 30, textAlign: "center", fontSize: 7, fontFamily: "Helvetica-Bold" }}>N</Text>
    </View>
  );
}

/** The scale bar on the photo: a round number of feet, drawn to the picture's own scale. */
function ScaleBar({ widthFt }: { widthFt: number }) {
  const feet = scaleBarFt(widthFt);
  const w = (feet / widthFt) * PIC_W;
  return (
    <View style={{ position: "absolute", left: 10, bottom: 10, paddingVertical: 4, paddingHorizontal: 7, backgroundColor: "#ffffff", borderWidth: 0.8, borderColor: INK }}>
      <View style={{ width: w, height: 5, borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1.4, borderColor: INK }} />
      <Text style={{ fontSize: 6.6, fontFamily: "Helvetica-Bold", marginTop: 2, textAlign: "center", width: w }}>{`${feet} ft`}</Text>
    </View>
  );
}

function PageHead({ data, title }: { data: RoofReportData; title: string }) {
  return (
    <View style={s.head} fixed>
      <Text style={s.headName}>{`${data.company.name} · ${title}`}</Text>
      <Text style={s.headRight}>{`${data.address.line1}${data.address.line2 ? ` · ${data.address.line2}` : ""}\nReport ${data.number}`}</Text>
    </View>
  );
}

function Footer({ data }: { data: RoofReportData }) {
  return (
    <View style={s.foot} fixed>
      <Text>{`Roof report ${data.number} · ${data.copy === "homeowner" ? "Homeowner's copy" : "Contractor's copy"} · Measured with JobFlex`}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

function Tile({ label, value, sub, last }: { label: string; value: string; sub?: string; last?: boolean }) {
  return (
    <View style={[s.tile, last ? { borderRightWidth: 0 } : {}]}>
      <Text style={s.tileLbl}>{label}</Text>
      <Text style={s.tileVal}>{value}</Text>
      {sub ? <Text style={s.tileSub}>{sub}</Text> : null}
    </View>
  );
}

function Cover({ data, pictureSrc }: { data: RoofReportData; pictureSrc: string | null }) {
  const c = data.company;
  const h = data.headline;
  const contact = [c.phone, c.website].filter(Boolean) as string[];
  const strip: Array<{ label: string; value: string }> = [];
  if (h.facets) strip.push({ label: "Roof faces", value: String(h.facets) });
  if (h.footprintSqft) strip.push({ label: "Footprint", value: `${whole(h.footprintSqft)} sq ft` });
  if (data.roofAgeYears != null) strip.push({ label: "Roof age", value: `About ${Math.round(data.roofAgeYears)} years` });
  if (data.copy === "contractor") strip.push({ label: `To order at ${data.suggestedWastePct}% waste`, value: `${squaresWords(data.orderSquares)} squares` });
  const photo = data.photo;
  return (
    <Page size="LETTER" style={s.page}>
      <View style={s.coverTop}>
        {c.logoSrc ? (
          // eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf Image has no alt prop
          <Image src={c.logoSrc} style={s.logo} />
        ) : (
          <Text style={s.coName}>{c.name}</Text>
        )}
        <View>
          {c.logoSrc ? <Text style={[s.coLine, { fontFamily: "Helvetica-Bold", color: INK, fontSize: 10 }]}>{c.name}</Text> : null}
          {contact.map((t) => (
            <Text key={t} style={s.coLine}>{t}</Text>
          ))}
        </View>
      </View>
      <Text style={s.kicker}>{data.copy === "homeowner" ? "Roof report · homeowner's copy" : "Roof report"}</Text>
      <Text style={s.addr1}>{data.address.line1}</Text>
      {data.address.line2 ? <Text style={s.addr2}>{data.address.line2}</Text> : null}
      <Text style={s.meta}>{`Report ${data.number} · ${data.dateWords}`}</Text>

      <View style={s.picBox}>
        {pictureSrc ? (
          // eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf Image has no alt prop
          <Image src={pictureSrc} style={s.pic} />
        ) : (
          <Text style={s.picNone}>{"No aerial photo of this address could be had today.\nThe measurements below do not depend on it."}</Text>
        )}
        {pictureSrc ? <NorthArrow /> : null}
        {pictureSrc && photo.widthFt ? <ScaleBar widthFt={photo.widthFt} /> : null}
      </View>
      <View style={s.picCap}>
        <Text>{pictureSrc ? `Aerial photo: ${photo.from === "eagleview" ? "EagleView" : "Google"}${photo.date ? `, flown ${photo.date}` : ""}. North is up.` : " "}</Text>
        <Text>{pictureSrc ? "Nothing is drawn on the photo." : " "}</Text>
      </View>

      <View style={s.tiles}>
        <Tile label="Total roof area" value={whole(h.areaSqft)} sub="square feet, along the slope" />
        <Tile label="Squares" value={h.squares.toFixed(1)} sub="100 sq ft each, before waste" />
        <Tile label="Main pitch" value={h.pitch} sub="rise over 12" />
        <Tile label="Stories" value={h.stories != null ? String(h.stories) : "—"} sub={h.stories != null ? "from the eave height" : "not reported"} last />
      </View>
      {strip.length ? (
        <View style={s.strip}>
          {strip.map((x, i) => (
            <View key={x.label} style={[s.stripCell, i === strip.length - 1 ? { borderRightWidth: 0 } : {}]}>
              <Text style={s.stripLbl}>{x.label}</Text>
              <Text style={s.stripVal}>{x.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={s.stamp}>
        <View style={[s.stampBox, { borderColor: h.areaFrom === "eagleview" ? ACCENT : MUTED }]}>
          <Text style={[s.stampText, { color: h.areaFrom === "eagleview" ? ACCENT : MUTED }]}>{h.areaFrom === "eagleview" ? "MEASURED FROM THE AIR" : "ESTIMATED FROM THE AIR"}</Text>
        </View>
        <Text style={s.stampNote}>
          {h.areaFrom === "eagleview"
            ? "Area and pitch are EagleView's aerial measurement of this roof. Confirm on site before ordering."
            : "Area and pitch are an estimate from Google's aerial 3D data; EagleView had no measurement for this address. Confirm on site."}
        </Text>
      </View>
      <View style={{ marginTop: 10, borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 7 }}>
        <Text style={[s.tileLbl, { marginBottom: 3 }]}>How this was measured</Text>
        <Text style={[s.small, { fontSize: 7.4 }]}>{data.howMeasured.join(" ")}</Text>
      </View>
      <Footer data={data} />
    </Page>
  );
}

function Measurements({ data }: { data: RoofReportData }) {
  const contractor = data.copy === "contractor";
  return (
    <Page size="LETTER" style={s.page}>
      <PageHead data={data} title="Roof measurements" />
      <Text style={s.h1}>Roof measurements</Text>
      <Text style={s.lede}>{`${whole(data.headline.areaSqft)} sq ft of roof (${data.headline.squares.toFixed(1)} squares) at a main pitch of ${data.headline.pitch}.`}</Text>

      {data.lines.length ? (
        <View wrap={false}>
          <Text style={[s.h2, { marginTop: 2 }]}>The roof&apos;s lines</Text>
          <View style={s.th}>
            <Text style={[s.thText, { width: "22%" }]}>Line</Text>
            <Text style={[s.thText, { width: "14%", textAlign: "right" }]}>Count</Text>
            <Text style={[s.thText, { width: "18%", textAlign: "right" }]}>Length</Text>
            <Text style={[s.thText, { width: "46%", paddingLeft: 14 }]}>Used for</Text>
          </View>
          {data.lines.map((l) => (
            <View key={l.key} style={s.tr}>
              <Text style={{ width: "22%", fontFamily: "Helvetica-Bold" }}>{l.words}</Text>
              <Text style={{ width: "14%", textAlign: "right", color: MUTED }}>{l.count != null ? String(l.count) : ""}</Text>
              <Text style={[s.num, { width: "18%" }]}>{`${data.linesEstimated && l.key !== "eave" ? "~ " : ""}${ftWords(l.feet)}`}</Text>
              <Text style={{ width: "46%", paddingLeft: 14, color: MUTED, fontSize: 8.4 }}>{l.use}</Text>
            </View>
          ))}
          <Text style={[s.small, { marginTop: 4 }]}>
            Lengths run along the slope. Eaves come from the building&apos;s outline. Lines marked ~ are estimated from the outline, the roof&apos;s shape and its number of faces, on the generous side; they were not traced one by one.
          </Text>
        </View>
      ) : null}

      {contractor ? (
        <View wrap={false}>
          <Text style={s.h2}>Waste and squares</Text>
          <View style={s.th}>
            <Text style={[s.thText, { width: "25%" }]}>Waste</Text>
            <Text style={[s.thText, { width: "25%", textAlign: "right" }]}>Area, sq ft</Text>
            <Text style={[s.thText, { width: "25%", textAlign: "right" }]}>Squares to order</Text>
            <Text style={[s.thText, { width: "25%", paddingLeft: 14 }]}> </Text>
          </View>
          {data.waste.map((w) => (
            <View key={w.pct} style={[s.tr, w.suggested ? s.hot : {}]}>
              <Text style={{ width: "25%", fontFamily: w.suggested ? "Helvetica-Bold" : "Helvetica" }}>{`${w.pct}%`}</Text>
              <Text style={{ width: "25%", textAlign: "right" }}>{whole(w.areaSqft)}</Text>
              <Text style={[s.num, { width: "25%" }]}>{squaresWords(w.squares)}</Text>
              <Text style={{ width: "25%", paddingLeft: 14, fontSize: 8, color: ACCENT, fontFamily: "Helvetica-Bold" }}>{w.suggested ? "Suggested for this roof" : ""}</Text>
            </View>
          ))}
          <Text style={[s.small, { marginTop: 4 }]}>Squares are rounded up to a third: three bundles to a square.</Text>
        </View>
      ) : null}

      {data.facts.length ? (
        <View wrap={false}>
          <Text style={s.h2}>About the roof</Text>
          <View style={s.facts}>
            {data.facts.map((f) => (
              <View key={f.label} style={s.fact}>
                <Text style={s.tileLbl}>{f.label}</Text>
                <Text style={{ fontSize: 10, fontFamily: "Helvetica-Bold" }}>{f.value}</Text>
              </View>
            ))}
          </View>
          {data.eaves.length ? <Text style={s.small}>{`Eave height by side: ${data.eaves.map((e) => `${e.side} ${e.feet} ft`).join(" · ")}.`}</Text> : null}
        </View>
      ) : null}

      <View wrap={false}>
        <Text style={s.h2}>Check on site</Text>
        {data.checkOnSite.map((t, i) => (
          <Text key={i} style={s.li}>{`${i + 1}.  ${t}`}</Text>
        ))}
      </View>
      <Footer data={data} />
    </Page>
  );
}

function Materials({ data }: { data: RoofReportData }) {
  const m = data.materials;
  if (!m) return null;
  const where = m.stateName ?? "the US";
  return (
    <Page size="LETTER" style={s.page}>
      <PageHead data={data} title="Materials and cost" />
      <Text style={s.h1}>Materials and cost</Text>
      <Text style={s.lede}>{`What a new roof takes in material: ${m.system}, with underlayment, ice and water, edge metal, caps and the small parts, at typical prices in ${where}. Labor is not in it.`}</Text>

      <View style={s.totalBox}>
        <View style={s.totalMain}>
          <Text style={s.tileLbl}>{`Estimated material cost${m.taxRate ? ", tax in" : ""}`}</Text>
          <Text style={s.totalVal}>{money(m.total)}</Text>
          <Text style={s.tileSub}>{`${m.system} · ${m.wastePct}% waste in`}</Text>
        </View>
        <View style={s.totalSide}>
          <Text style={s.tileLbl}>A square of roof</Text>
          <Text style={{ fontSize: 15, fontFamily: "Helvetica-Bold" }}>{money(m.perSquare)}</Text>
          <Text style={s.tileSub}>material, all in</Text>
        </View>
        <View style={[s.totalSide, { borderRightWidth: 0 }]}>
          <Text style={s.tileLbl}>{`Prices for`}</Text>
          <Text style={{ fontSize: 15, fontFamily: "Helvetica-Bold" }}>{m.state ?? "US"}</Text>
          <Text style={s.tileSub}>{m.state ? (m.index === 1 ? "at the US average" : `${m.index > 1 ? "+" : "-"}${Math.abs(Math.round((m.index - 1) * 100))}% on the US average`) : "state not known"}</Text>
        </View>
      </View>

      <View style={s.th}>
        <Text style={[s.thText, { width: "40%" }]}>Material</Text>
        <Text style={[s.thText, { width: "13%", textAlign: "right" }]}>Quantity</Text>
        <Text style={[s.thText, { width: "20%", paddingLeft: 10 }]}>Buy</Text>
        <Text style={[s.thText, { width: "13%", textAlign: "right" }]}>Each</Text>
        <Text style={[s.thText, { width: "14%", textAlign: "right" }]}>Total</Text>
      </View>
      {m.rows.map((r, i) => (
        <View key={i} style={s.tr} wrap={false}>
          <Text style={{ width: "40%", fontSize: 8.8 }}>{r.item}</Text>
          <Text style={{ width: "13%", textAlign: "right", fontSize: 8.8 }}>{`${r.estimated ? "~ " : ""}${qtyWords(r.qty)} ${UNIT_WORDS[r.unit] ?? r.unit}`}</Text>
          <Text style={{ width: "20%", paddingLeft: 10, fontSize: 8, color: MUTED }}>{r.pack ?? ""}</Text>
          <Text style={{ width: "13%", textAlign: "right", fontSize: 8.8, color: MUTED }}>{money2(r.each)}</Text>
          <Text style={[s.num, { width: "14%", fontSize: 8.8 }]}>{money(r.total)}</Text>
        </View>
      ))}
      <View wrap={false}>
        <View style={s.sumRow}>
          <Text style={{ width: "86%", textAlign: "right", color: MUTED }}>Materials</Text>
          <Text style={[s.num, { width: "14%" }]}>{money(m.subtotal)}</Text>
        </View>
        {m.taxRate != null ? (
          <View style={s.sumRow}>
            <Text style={{ width: "86%", textAlign: "right", color: MUTED }}>{m.taxRate > 0 ? `${m.stateName} sales tax, ${pctWords(m.taxRate)}` : `${m.stateName}: no state sales tax`}</Text>
            <Text style={[s.num, { width: "14%" }]}>{money(m.tax)}</Text>
          </View>
        ) : null}
        <View style={[s.sumRow, { borderTopWidth: 1.2, borderTopColor: INK, marginTop: 1 }]}>
          <Text style={{ width: "86%", textAlign: "right", fontFamily: "Helvetica-Bold" }}>Estimated material cost</Text>
          <Text style={[s.num, { width: "14%", fontSize: 11 }]}>{money(m.total)}</Text>
        </View>
      </View>

      {m.options.length ? (
        <View wrap={false}>
          <Text style={s.h2}>The same roof in other materials</Text>
          {m.options.map((o) => (
            <View key={o.label} style={s.tr}>
              <Text style={{ width: "38%", fontFamily: "Helvetica-Bold", fontSize: 8.8 }}>{o.label}</Text>
              <Text style={{ width: "46%", color: MUTED, fontSize: 8.2 }}>{o.why ?? ""}</Text>
              <Text style={[s.num, { width: "16%" }]}>{money(o.total)}</Text>
            </View>
          ))}
          <Text style={[s.small, { marginTop: 4 }]}>{`Material only${m.taxRate ? ", tax in" : ""}, with each material's own underlayment, caps and waste.`}</Text>
        </View>
      ) : null}

      {m.brands.length ? (
        <View wrap={false}>
          <Text style={s.h2}>{`Lines roofers use most${m.stateName ? ` in ${m.stateName}` : ""}`}</Text>
          {m.brands.map((b) => (
            <View key={b.name} style={s.tr}>
              <Text style={{ width: "38%", fontFamily: "Helvetica-Bold", fontSize: 8.8 }}>{b.name}</Text>
              <Text style={{ width: "62%", color: MUTED, fontSize: 8.2 }}>{b.why ?? ""}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View wrap={false} style={{ marginTop: 10 }}>
        {m.notes.map((t, i) => (
          <Text key={i} style={[s.small, { marginBottom: 2 }]}>{t}</Text>
        ))}
      </View>
      <Footer data={data} />
    </Page>
  );
}

export function RoofReportPdfDocument({ data, pictureSrc }: { data: RoofReportData; pictureSrc: string | null }) {
  return (
    <Document title={`Roof report — ${data.address.line1}`} author={data.company.name} creator="JobFlex" producer="JobFlex">
      <Cover data={data} pictureSrc={pictureSrc} />
      <Measurements data={data} />
      {data.materials ? <Materials data={data} /> : null}
    </Document>
  );
}
