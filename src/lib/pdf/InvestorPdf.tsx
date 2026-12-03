// THE INVESTOR FIGURES AS A PDF (2026-10-06) — the same reading as the page
// (lib/investors), on paper: the two lead sentences, the figures, the measured
// trial-to-paid rate and what it expects of the running trials, what came in
// against the spend, where the money went, the curve as a table of milestones,
// and how it is figured. Nothing assumed (2026-10-24). Built like ProposalPdf.
import * as React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { InvestorReport } from "@/lib/investors";
import { aheadAt, bigDollars, dayOfYear, milestoneWhen, recurringAhead, recurringStory } from "@/lib/investorRecurring";
import { countedAds, customerCostStory, customersWords, daysBetween, dollars, ONE_TIME_RULE, longDate, monthlyPace, outlookSentence, payMonthlyDay, runRateReading, runRateStory, runRateWindow, standingSentence, type CurvePoint } from "@/lib/investorModel";

const s = StyleSheet.create({
  page: { padding: 40, fontFamily: "Helvetica", fontSize: 10, color: "#0a0a0a" },
  kicker: { fontSize: 8, letterSpacing: 2, color: "#555", marginBottom: 6, textTransform: "uppercase" },
  h1: { fontSize: 22, fontFamily: "Helvetica-Bold", letterSpacing: -0.5, marginBottom: 4 },
  sub: { fontSize: 9, color: "#555", marginBottom: 16 },
  lead: { borderLeftWidth: 4, borderLeftColor: "#1854a0", paddingLeft: 10, marginBottom: 16 },
  leadText: { fontSize: 12, fontFamily: "Helvetica-Bold", lineHeight: 1.4 },
  leadMore: { fontSize: 9.5, color: "#2a2a2a", lineHeight: 1.45, marginTop: 4 },
  grid: { flexDirection: "row", flexWrap: "wrap", borderWidth: 1.5, borderColor: "#0a0a0a", marginBottom: 14 },
  cell: { width: "33.33%", padding: 8, borderRightWidth: 1, borderBottomWidth: 1, borderColor: "#ddd" },
  lbl: { fontSize: 7, letterSpacing: 1.2, color: "#555", textTransform: "uppercase", marginBottom: 3 },
  val: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  note: { fontSize: 7.5, color: "#555", marginTop: 2 },
  h2: { fontSize: 10, fontFamily: "Helvetica-Bold", letterSpacing: 1.5, textTransform: "uppercase", marginTop: 10, marginBottom: 6 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#ddd", paddingVertical: 4 },
  rowStrong: { backgroundColor: "#f2f0eb" },
  c1: { width: "42%" }, c2: { width: "18%", textAlign: "right", fontFamily: "Helvetica-Bold", paddingRight: 10 }, c3: { width: "40%", color: "#555", fontSize: 8.5 },
  two: { flexDirection: "row", gap: 18 }, half: { width: "50%" },
  li: { fontSize: 8.5, color: "#2a2a2a", lineHeight: 1.45, marginBottom: 3 },
  foot: { position: "absolute", bottom: 24, left: 40, right: 40, fontSize: 7.5, color: "#777", flexDirection: "row", justifyContent: "space-between" },
});

const money = (v: number | null) => (v === null ? "—" : dollars(v));
const pct = (v: number | null, suffix = "%") => (v === null ? "—" : `${v}${suffix}`);

/** Month by month at a few days (2026-10-25): the first, a week back, today, a week and a month ahead, the day a
 *  month first earns more than its ads, and every 30 days after — as curve indices. */
function milestones(curve: CurvePoint[], today: string): number[] {
  const pace = monthlyPace(curve, today);
  const { todayIndex: ti } = runRateWindow(curve, today, null);
  const cross = payMonthlyDay(curve, pace, ti);
  // From a week back — not the count's first day (owner, 2026-10-26: the total, not the start).
  const picks = new Set<number>([ti - 7, ti, ti + 7, ti + 30, cross?.index ?? -1]);
  for (let i = ti + 60; i < curve.length; i += 30) picks.add(i);
  return [...picks].filter((i) => i >= 0 && i < curve.length).sort((x, y) => x - y);
}

export function InvestorPdfDocument({ report }: { report: InvestorReport }) {
  const f = report.figures;
  const a = report.settings;
  const r = f.rate;
  const ex = f.expected;
  const m = f.unit.matured;
  const got = report.collected;
  // A first charge still being retried: not converted until it goes through (2026-12-03), told apart.
  const retrying = f.outcomes?.retrying ?? 0;
  const read =new Date(report.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  const about = (v: number) => (Number.isInteger(v) ? String(v) : `about ${Math.round(v)}`);
  const range = r.lowPct !== null && r.highPct !== null ? `likely ${r.lowPct}–${r.highPct}%` : "";
  const exRange = ex.payersLow !== null && ex.payersHigh !== null && ex.payersLow !== ex.payersHigh ? `likely ${ex.payersLow}–${ex.payersHigh} · ` : "";
  const rows: Array<[string, string, string, boolean?]> = [
    ["Trials that ended", String(r.ended), r.ended === 0 ? "none yet" : `${r.paid} converted, ${r.ended - r.paid - retrying} did not${f.outcomes && f.outcomes.refunded > 0 ? ` (${f.outcomes.refunded} paid, then got it all back)` : ""}${retrying > 0 ? ` · ${retrying} with a card still being retried` : ""}`],
    ...(f.outcomes ? [["Came back later", String(f.outcomes.cameBack), "paid after their trial had ended"] as [string, string, string]] : []),
    ["Trial to paid", pct(r.pct), r.pct === null ? "measured once a trial ends" : `${r.paid} of ${r.ended}${range ? ` · ${range}` : ""}`, true],
    ["On trial now", String(f.trials.count), `${dollars(f.trials.mrrCents)}/mo at list price`],
    ["Expected to pay", ex.payers === null ? "—" : about(ex.payers), ex.payers === null ? "no measured rate yet" : `${exRange}+${dollars(ex.mrrCents ?? 0)}/mo`],
    ["Monthly revenue then", dollars(ex.mrrWithPayingCents), `paying now ${dollars(f.paying.mrrCents)} + expected`, true],
  ];
  const costs: Array<[string, string, string, boolean?]> = [
    ["Spent on ads", dollars(f.spend.totalCents), `since ${longDate(f.since)}`],
    ["Collected so far", got.read ? dollars(got.cents) : "—", got.read ? `Stripe, ${got.invoices} payments${got.refundedCents > 0 ? ` · ${dollars(got.refundedCents)} refunded, taken out` : ""}${got.cents !== got.wonCents ? ` · ${dollars(got.wonCents)} from the ads' customers` : ""}` : "Stripe not read", true],
    ["Customers the ads brought", String(f.won.count), f.won.left > 0 ? `${f.won.paying} paying · ${dollars(f.paying.wonMrrCents)}/mo · ${f.won.left} paid and stopped since` : `paying · ${dollars(f.paying.wonMrrCents)}/mo`],
    ["Per lead (signup)", money(f.unit.costPerSignupCents), `${f.signups} signed up`, true],
    ["Per customer, expected", f.unit.costPerCustomerExpectedCents !== null ? `≈ ${dollars(f.unit.costPerCustomerExpectedCents)}` : "—", f.unit.costPerCustomerExpectedCents !== null ? `once the running trials convert at ${r.pct}%` : "once a trial has ended"],
    // Counted on the signups whose trial is over (2026-11-02, lib/investorModel unit.matured).
    ["Per customer, counted", money(f.unit.costPerPayingCents), m.through === null ? "once the first trials are over" : m.won + m.left > 0 ? `${countedAds(m.spendCents, m.offsetCents)} ÷ ${customersWords(m.won, m.left)} · ads up to ${longDate(m.through)}, trials over` : `none yet from signups up to ${longDate(m.through)}`],
    ["Earns the spend back in", pct(f.unit.paybackMonths, " mo"), m.wonMrrCents > 0 ? `at ${dollars(m.wonMrrCents)} a month${m.left > 0 ? " from the ones paying today" : ""}` : "once a customer pays"],
  ];
  return (
    <Document title="JobFlex · Investor figures" author="JobFlex">
      <Page size="LETTER" style={s.page}>
        <Text style={s.kicker}>JobFlex · Investors</Text>
        <Text style={s.h1}>Ads, trials and payback</Text>
        <Text style={s.sub}>Day {report.launch.day} since JobFlex launched on {longDate(report.launch.date)} · {f.since !== report.startDay ? `live figures since ${longDate(f.since)}, from when every trial needed a card` : `live figures since ${longDate(f.since)}, the day the first campaign went live`} · read {read}</Text>
        <View style={s.lead}>
          <Text style={s.lbl}>Where the ads stand today</Text>
          <Text style={s.leadText}>{standingSentence(f)}</Text>
          <Text style={s.leadMore}>{outlookSentence(f)}</Text>
        </View>
        <View style={s.grid}>
          {[
            ["Ad spend", dollars(f.spend.totalCents), f.spend.dailyBudgetCents !== null && f.spend.budgetFrom ? `${dollars(f.spend.dailyBudgetCents)}/day, all ads, since ${longDate(f.spend.budgetFrom)}` : `${dollars(f.spend.perDayRecentCents)}/day lately`],
            ["Visitors", f.visitors === null ? "—" : f.visitors.toLocaleString("en-US"), f.visitors === null ? "analytics not reached" : `${money(f.unit.costPerVisitorCents)} each`],
            ["Signed up", String(f.signups), `${f.unit.signupsPerDay}/day · ${pct(f.unit.visitorToSignupPct)} of visitors`],
            ["Paying", String(f.paying.count), `${report.recurring ? `${dollars(report.recurring.mrrCents)} MRR · ${dollars(report.recurring.mrrCents * 12)} ARR` : `${dollars(f.paying.mrrCents)}/mo · ${dollars(f.paying.arrCents)} a year`}${f.paying.fromNoCard > 0 ? ` · ${f.paying.fromNoCard} started without a card` : ""}`],
            ["Trial to paid", pct(r.pct), r.pct === null ? "no trial has ended yet" : `${r.paid} of ${r.ended} ended trials converted${f.outcomes && f.outcomes.cameBack > 0 ? ` · ${f.outcomes.cameBack} came back later` : ""}`],
            ["On trial now", String(f.trials.count), ex.payers === null ? "no measured rate yet" : `${about(ex.payers)} expected to pay · +${dollars(ex.mrrCents ?? 0)}/mo`],
          ].map(([l, v, nt]) => (
            <View key={l} style={s.cell}>
              <Text style={s.lbl}>{l}</Text>
              <Text style={s.val}>{v}</Text>
              <Text style={s.note}>{nt}</Text>
            </View>
          ))}
        </View>
        <View style={s.two}>
          <View style={s.half}>
            <Text style={s.h2}>Trial to paid, measured</Text>
            {rows.map(([l, v, nt, strong]) => (
              <View key={l} style={[s.row, ...(strong ? [s.rowStrong] : [])]}><Text style={s.c1}>{l}</Text><Text style={s.c2}>{v}</Text><Text style={s.c3}>{nt}</Text></View>
            ))}
          </View>
          <View style={s.half}>
            <Text style={s.h2}>Paying against the spend</Text>
            {costs.map(([l, v, nt, strong]) => (
              <View key={l} style={[s.row, ...(strong ? [s.rowStrong] : [])]}><Text style={s.c1}>{l}</Text><Text style={s.c2}>{v}</Text><Text style={s.c3}>{nt}</Text></View>
            ))}
          </View>
        </View>
        <Text style={s.h2}>The ad spend by period{report.meta.lastPulledAt ? " (Meta's own figures)" : ""}</Text>
        {report.periods.map((p) => (
          <View key={p.key} style={s.row}><Text style={s.c1}>{p.label}</Text><Text style={s.c2}>{dollars(p.cents)}</Text><Text style={s.c3}>{p.days === 0 ? "nothing yet" : `${dollars(p.perDayCents)}/day over ${p.days} ${p.days === 1 ? "day" : "days"}`}</Text></View>
        ))}
        {/* Recurring revenue — MRR and ARR (2026-11-02, lib/investorRecurring): the words, today and a quarter at a time
            ahead at today's pace with the likely range, and the ARR milestones on the way. */}
        {report.recurring && (() => {
          const rec = report.recurring;
          const a = recurringAhead(rec);
          const st = recurringStory(rec, a);
          return (
            <View wrap={false}>
              <Text style={s.h2}>Recurring revenue — MRR and ARR{rec.basis === "record" ? " (Stripe not read: the record, list prices)" : ""}</Text>
              <Text style={s.li}>{[st.now, st.yearly, st.moved, st.pace, st.ahead, st.churn].filter(Boolean).join(" ")}</Text>
              <View style={s.row}><Text style={[s.c1, { fontFamily: "Helvetica-Bold" }]}>Day</Text><Text style={s.c2}>MRR</Text><Text style={s.c2}>ARR</Text><Text style={s.c3}>Likely ARR</Text></View>
              {[0, 90, 180, 365].map((k) => {
                const p = aheadAt(a, k);
                return (
                  <View key={k} style={[s.row, ...(k === 0 ? [s.rowStrong] : [])]}>
                    <Text style={s.c1}>{longDate(p.date)}{k === 0 ? " · today, counted" : ` · in ${k === 365 ? "12 months" : `${k / 30} months`}`}</Text>
                    <Text style={s.c2}>{dollars(p.mrrCents)}</Text>
                    <Text style={s.c2}>{k === 0 ? dollars(p.mrrCents * 12) : bigDollars(p.mrrCents * 12)}</Text>
                    <Text style={s.c3}>{k === 0 ? `${rec.customers} paying customers` : a.share === null ? "no measured rate yet" : `${bigDollars(p.lowCents * 12)} to ${bigDollars(p.highCents * 12)}`}</Text>
                  </View>
                );
              })}
              {a.milestones.map((m) => (
                <View key={m.arrCents} style={s.row}>
                  <Text style={s.c1}>{bigDollars(m.arrCents)} ARR</Text>
                  <Text style={s.c2}>{m.date ? `in ${daysBetween(rec.today, m.date)} days` : "—"}</Text>
                  <Text style={[s.c3, { width: "58%" }]}>{[m.date ? dayOfYear(m.date, rec.today) : null, milestoneWhen(m, rec.today)].filter(Boolean).join(" · ")}</Text>
                </View>
              ))}
            </View>
          );
        })()}
        <View wrap={false}>
          <Text style={s.h2}>Month by month: ads against revenue, at list price</Text>
          {(() => {
            const st = runRateStory(f.curve, f.today, 30, r.pct);
            return <Text style={s.li}>{[st.now, st.past, st.ahead, st.cross].filter(Boolean).join(" ")}</Text>;
          })()}
          <View style={s.row}><Text style={[s.c1, { fontFamily: "Helvetica-Bold" }]}>Day</Text><Text style={s.c2}>A month in</Text><Text style={s.c2}>A month of ads</Text><Text style={s.c2}>Covers</Text></View>
          {(() => {
            const pace = monthlyPace(f.curve, f.today);
            const cross = payMonthlyDay(f.curve, pace, runRateWindow(f.curve, f.today, null).todayIndex);
            return milestones(f.curve, f.today).map((i) => {
              const m = runRateReading(f.curve, pace, i);
              const isCross = cross?.index === i;
              return (
                <View key={m.date} style={[s.row, ...(isCross || m.date === f.today ? [s.rowStrong] : [])]}>
                  <Text style={s.c1}>{longDate(m.date)}{m.date === f.today ? " · today" : isCross ? " · earns more than its ads" : m.projected ? " · ahead" : ""}</Text>
                  <Text style={s.c2}>{dollars(m.revenueCents)}</Text><Text style={s.c2}>{dollars(m.adsCents)}</Text><Text style={s.c2}>{m.coverPct === null ? "—" : `${m.coverPct}%`}</Text>
                </View>
              );
            });
          })()}
        </View>
        {/* What a customer costs, from the first day (2026-11-02, lib/investorModel customerCostSeries): the words, the
            days that matter — the first counted, today, a month on at a time — and each week's signups. */}
        <View wrap={false}>
          <Text style={s.h2}>What a customer costs, from the first day</Text>
          {(() => {
            const st = customerCostStory(f);
            return <Text style={s.li}>{[st.now, st.weeks, st.pace, st.ahead, st.paidBack].filter(Boolean).join(" ")}</Text>;
          })()}
          <View style={s.row}><Text style={[s.c1, { fontFamily: "Helvetica-Bold" }]}>Day</Text><Text style={s.c2}>To win</Text><Text style={s.c2}>After paying</Text><Text style={s.c2}>Customers</Text></View>
          {(() => {
            const pts = f.cost.points;
            const first = pts.findIndex((p) => p.grossCents !== null && !p.projected);
            const ti = pts.findIndex((p) => p.date === f.today);
            const picks = [...new Set([first, ti, ti + 30, ti + 60, pts.length - 1].filter((i) => i >= 0 && i < pts.length))].sort((x, y) => x - y);
            return picks.map((i) => {
              const p = pts[i];
              return (
                <View key={p.date} style={[s.row, ...(p.date === f.today ? [s.rowStrong] : [])]}>
                  <Text style={s.c1}>{longDate(p.date)}{i === first && i !== ti ? " · first counted" : p.date === f.today ? " · today" : p.projected ? " · at today's pace" : ""}</Text>
                  <Text style={s.c2}>{money(p.grossCents)}</Text>
                  <Text style={s.c2}>{p.netCents === null ? "—" : p.netCents <= 0 ? "paid back" : dollars(p.netCents)}</Text>
                  <Text style={s.c2}>{about(p.customers)}</Text>
                </View>
              );
            });
          })()}
          <View style={s.row}><Text style={[s.c1, { fontFamily: "Helvetica-Bold" }]}>Week of signups</Text><Text style={s.c2}>A customer</Text><Text style={s.c3}>Ads ÷ the customers they became</Text></View>
          {f.cost.weeks.map((w) => (
            <View key={w.from} style={s.row}>
              <Text style={s.c1}>{longDate(w.from)}{w.state === "trial" ? " · trials running" : ""}</Text>
              <Text style={s.c2}>{w.costCents === null ? "—" : `${w.state === "trial" ? "about " : ""}${dollars(w.costCents)}`}</Text>
              <Text style={s.c3}>{countedAds(w.spendCents, w.offsetCents)} ÷ {w.paying} paying{w.expected ? ` + about ${Math.round(w.expected * 10) / 10} expected` : ""}</Text>
            </View>
          ))}
        </View>
        {report.spend.byPlatform.length > 0 && (
          <>
            <Text style={s.h2}>Where the ad money went</Text>
            {report.spend.byPlatform.map((p) => (
              <View key={p.platform} style={s.row}><Text style={s.c1}>{p.label}</Text><Text style={s.c2}>{dollars(p.cents)}</Text><Text style={s.c3}>{p.days} days · {dollars(Math.round(p.cents / Math.max(1, p.days)))}/day</Text></View>
            ))}
          </>
        )}
        <View wrap={false}>
        <Text style={s.h2}>How these are figured</Text>
        <Text style={s.li}>· Counting from {longDate(report.startDay)}, the day the first campaign went live{f.since !== report.startDay ? ` — the figures from ${longDate(f.since)}, from when every trial needed a card` : ""} — only what happened from that day on. Visitors are unique people on www.jobflex.app, bots and previews out.</Text>
        <Text style={s.li}>· Nothing here is a share we chose. &quot;Trial to paid&quot; is measured on the trials that have ended ({r.pct === null ? "none has ended yet" : `${r.paid} of ${r.ended} converted`}): converted means a payment went through and was kept (one that left since still converted; one paid after its trial had ended counted as &quot;came back later&quot;); not converted means canceled during the trial (from the day the cancel is booked), no payment yet — a first charge that failed is not converted until it goes through, and converts the day it pays — or paid and then refunded in full or lost to a chargeback. A customer is a signup whose payment went through: the cost of a customer divides the ads by the ones paying today and the ones that paid and have stopped since alike — what it costs to win a customer, not how long one stays. MRR is what Stripe bills a month by the rule Admin → Revenue reads (active paid plans, a standing coupon taken off, no trials, grants or test accounts); ARR is MRR × 12; ahead, at today&apos;s pace — signups at the last full week&apos;s, converting at the measured rate, billed what a new customer is billed — with the measured churn taken off once a renewal is due, and the rate&apos;s and churn&apos;s 90% ranges as the likely range. &quot;Likely&quot; is the 90% range for that many trials. The running trials are expected to pay at the measured rate.</Text>
        <Text style={s.li}>· Ad spend is {a.dailyBudgetCents !== null && a.dailyBudgetCents !== undefined && a.budgetFrom ? `the daily budget, ${dollars(a.dailyBudgetCents)} for all ads together, counted as spent every day since ${longDate(a.budgetFrom)}` : "what was booked per day"}; tomorrow on it runs at the last full week&apos;s pace, {dollars(f.spend.perDayProjectedCents)} a day. &quot;Collected so far&quot; is what Stripe took for subscriptions since the start day from the accounts counted here, less refunds and chargebacks lost.</Text>
        <Text style={s.li}>· {f.since !== report.startDay ? `Ad spend, visitors, signups and the trial-to-paid rate are counted from ${longDate(f.since)}, from when every trial needed a card. ` : "Every trial counted here took a card. "}{f.paying.fromNoCard > 0 ? `${f.paying.fromNoCard} paying ${f.paying.fromNoCard === 1 ? "customer" : "customers"} who started on an earlier free trial without a card ${f.paying.fromNoCard === 1 ? "is" : "are"} counted as paying — not as signups, in the rate, or in the cost of a customer.` : ""}</Text>
        {/* One-time sales lessen the cost of a customer (owner, 2026-11-23; lib/investorOneTime) — the rule, no amount. */}
        <Text style={s.li}>· {ONE_TIME_RULE}</Text>
        {/* The complimentary plan is kept apart (owner, 2026-11-19; lib/compPlan/stats) — the rule, as the page states it. */}
        <Text style={s.li}>· The free Complimentary plan is kept apart. A company on it that has bought nothing is not a signup, a trial, a customer or a user here, and that offer&apos;s own ad campaigns and landing page are left out of the ad spend read from Meta and of the visitors. A company is counted as a signup from the day it starts a paid plan.</Text>
        <Text style={s.li}>· A trial is worth its plan&apos;s monthly list price (a yearly plan as a twelfth, a custom plan by its pages). Discounts, taxes and churn are not modelled.</Text>
        <Text style={s.li}>· The curve: a paying account earns a thirtieth of its monthly price a day from the day it started paying, a running trial at the measured rate from the day it ends; new signups arrive at {f.unit.signupsPerDay}/day at {dollars(f.trials.avgMonthlyCents)}/mo and pay at the measured rate after a {f.trials.lengthDays}-day trial; spend continues at {dollars(f.spend.perDayProjectedCents)}/day for {a.horizonDays} days.</Text>
        </View>
        <View style={s.foot} fixed><Text>JobFlex · investor figures · {read}</Text><Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} /></View>
      </Page>
    </Document>
  );
}
