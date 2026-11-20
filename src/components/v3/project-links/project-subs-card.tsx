"use client";
// SUBCONTRACTORS — the card (2026-11-07, part 2 of the plan "Projects: Remodel and New construction"; grown
// 2026-11-08 by part 1 of the subcontractors plan). On the desktop and the handheld project page: the quotes by
// stage — who was sent the request, who opened it, who answered with what (every price a version, the estimate
// opened in the viewer), against the stage's share of the Subcontractors budget, the lowest marked, over-budget
// flagged, the awarded one leading — with Award / Revision / Decline / Add their price / Mark paid / Copy link /
// Resend. 2026-11-19 (owner: "it looks like all black and white … show what comes, what's not"): each quote is a row
// in its state's colour with four steps — sent, opened, price, awarded — how the ask reached them, and what they sent
// back (lib/projectSubs/trail, ./project-subs-row.module.css). "Request quotes" is the request sheet (./request-sheet). Open Subcontractors leads to the project's own
// section with the directory, the requests, Quotes & Proposals and the history. Every write is actions/projectSubs
// (estimators and managers); everyone else reads the card. The contractor's own page is /q/<token>.
//
// 2026-11-18 (owner: "find the contractor and get the quote from them … too many clicks and hard to understand"):
// on the project page (`flow`) the card opens with THREE STEPS — find subs, ask for a price, pick the best — each a
// box with its count in words and its one button (lib/projectSubs/flow). "Find subs near the job" opens the finder
// in a sheet (subs-section/subs-find-sheet): a trade, the ticks, "Ask them for a quote". A quote can be asked before
// the stages are laid out (the trade stands in for the stage). A sub with a phone and no email gets "Text from my
// phone" — the office's own Messages with the request written out. A price in within two days wears "new".

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { acceptQuoteRead, addQuoteVersion, awardProjectQuote, declineProjectQuote, draftSubcontract, markProjectQuotePaid, readQuoteVersionNow, requestQuoteRevision, resendProjectQuote } from "@/actions/projectSubs";
import { CONTRACT_LABEL, contractNo, contractStatusOf } from "@/lib/subContracts/shared";
import { DocViewer, type ViewerDoc } from "@/components/v3/docs/doc-viewer";
import { QuoteReadPanel } from "@/components/v3/docs/quote-read-panel";
import type { PdStage, PdSubs } from "@/components/v3/project-detail-blueprint/project-detail-data";
import { QUOTE_LABEL, dollars, quoteStatusOf } from "@/lib/projectSubs/shared";
import { REVIEW_LABEL, awardWarning, reviewStatusOf } from "@/lib/subQuotes/shared";
import { DOC_ACCEPT, docSize } from "@/lib/subDocs/shared";
import { DocUploadError, uploadSubDocument } from "@/lib/subDocs/client";
import { RequestSheet, newRequestDraft, planFilesOf, requestDraftFor, type RequestDraft } from "./request-sheet";
import { SubsFindSheet } from "@/components/v3/subs-section/subs-find-sheet";
import { flowWords, freshQuote, groupWords, ownText, smsHref, subsFlow } from "@/lib/projectSubs/flow";
import { PersonMessageSheet, type MessageOpen } from "./person-message-sheet";
import f from "./project-subs-flow.module.css";
// What came and what didn't, per sub (2026-11-19): the row's colour, its four steps, how the ask reached them.
import { budgetChip, pillOf, priceHold, reachParts, trailOf } from "@/lib/projectSubs/trail";
import r from "./project-subs-row.module.css";
import { FILE_KIND_LABEL } from "@/lib/projectClient/shared";
import { PLAN_SEND_EVENT, type PlanSendDetail } from "@/lib/projectPlans/shared";
import s from "./project-hub.module.css";

type QuoteRow = PdSubs["quotes"][number];
type ContractorRow = PdSubs["contractors"][number];

const longDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The invoice link's words: the file's name when the URL ends in one ("ridge-1041.pdf"), else "open it". */
function invoiceFileName(url: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    return last && last.length <= 48 && /\.[a-z0-9]{2,5}$/i.test(last) ? last : "open it";
  } catch {
    return "open it";
  }
}

/** Two texts that begin with the same words (a quote's note and the letter it came in) — compared on their first 60
 *  letters, spaces and case aside. */
function sameStart(a: string, b: string): boolean {
  const t = (x: string) => x.replace(/[“”"]/g, "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 60);
  return t(a).length > 10 && t(a) === t(b);
}

/** A version's document as the viewer takes it. */
export function viewerDocOf(v: QuoteRow["versions"][number], who: string): ViewerDoc | null {
  if (!v.document) return null;
  return { id: v.document.id, name: v.document.name, href: `/api/subs/doc/${v.document.id}`, contentType: v.document.contentType, downloadHref: `/api/subs/doc/${v.document.id}?download=1`, meta: `${who} · V${v.version} · ${longDay(v.submittedAt)}${v.document.bytes ? ` · ${docSize(v.document.bytes)}` : ""}` };
}

/** The status line of a quote row, with its version and document. */
export function quoteTag(q: QuoteRow): string {
  const st = quoteStatusOf(q.status);
  const vs = q.versions.length > 1 ? ` · V${q.versions.length}` : "";
  const doc = q.versions.some((v) => v.document) ? " · PDF" : "";
  if (st === "ASKED") return q.overdue ? `Overdue — sent for ${q.dueBy ? longDay(q.dueBy) : "a reply"}` : `Sent${q.dueBy ? ` · reply by ${longDay(q.dueBy)}` : ""}`;
  if (st === "VIEWED") return q.overdue ? `Viewed, overdue — reply was due ${q.dueBy ? longDay(q.dueBy) : ""}` : `Viewed${q.viewedAt ? ` ${longDay(q.viewedAt)}` : ""}${q.dueBy ? ` · reply by ${longDay(q.dueBy)}` : ""}`;
  // Part 2: a quote that came by email carries its document and no typed price — the AI's read waits for a person.
  if (st === "QUOTED") return q.amount == null ? `Quoted · price to confirm${vs}${doc}` : `Quoted ${dollars(q.amount)}${vs}${doc}${q.best ? " · lowest" : ""}${q.over && q.overBy != null ? ` · ${dollars(q.overBy)} over the line` : ""}`;
  if (st === "REVISION") return `Revision asked${q.amount != null ? ` · was ${dollars(q.amount)}` : ""}${vs}`;
  if (st === "AWARDED") return `Awarded${q.amount != null ? ` · ${dollars(q.amount)}` : ""}${vs} · waiting for the invoice`;
  if (st === "INVOICED") return `Invoice in · ${q.invoiceAmount != null ? dollars(q.invoiceAmount) : ""}${q.amount != null && q.invoiceAmount != null && q.invoiceAmount > q.amount ? ` (quoted ${dollars(q.amount)})` : ""}`;
  if (st === "PAID") return `Paid${q.invoiceAmount != null ? ` · ${dollars(q.invoiceAmount)}` : ""}`;
  if (st === "DECLINED") return `Declined${q.declineReason ? ` — ${q.declineReason}` : ""}`;
  return QUOTE_LABEL[st];
}

export function quoteTone(q: QuoteRow): string {
  const st = quoteStatusOf(q.status);
  if (st === "PAID" || st === "AWARDED") return s.tagIn;
  if (q.overdue || (st === "QUOTED" && q.over)) return s.tagLate;
  if (st === "REVISION" || st === "VIEWED") return s.tagOrdered;
  return "";
}

export function ProjectSubsCard({ projectId, subs, stages, canManage, sectionHref, onOpenContract, onOpenInvoices, flow = false, siteAddress = null, projectName = "the project", askSub = null }: {
  projectId: string;
  subs: PdSubs;
  stages: PdStage[];
  canManage: boolean;
  sectionHref?: string | null;
  onOpenContract?: (contractId: string) => void;
  onOpenInvoices?: () => void;
  /** The project page's card: the three steps and the finder. The section's Quotes tab draws the list alone. */
  flow?: boolean;
  /** Where the job is, for the finder. */
  siteAddress?: string | null;
  projectName?: string;
  /** A sub picked on the company's list ("Ask for a quote" there): the request opens with them ticked. */
  askSub?: string | null;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  // A row's earlier replies, shown on a tap (the newest one always shows).
  const [moreReplies, setMoreReplies] = useState<Record<string, boolean>>({});
  // The card's one line of news. A row's own button (Resend, Copy link, a revision asked) puts it under that row —
  // often far below the card's top, where it went unseen (2026-11-19); everything else on top.
  const [news, setNews] = useState<{ text: string; at: string | null } | null>(null);
  const note = news && news.at === null ? news.text : null;
  const setNote = useCallback((text: string | null, at: string | null = null) => setNews(text ? { text, at } : null), []);
  const planIds = () => planFilesOf(subs.files).map((p) => p.id);
  const [ask, setAsk] = useState<RequestDraft | null>(() => (askSub && canManage && subs.contractors.some((c) => c.id === askSub) ? requestDraftFor(stages, subs.contractors.find((c) => c.id === askSub)?.trade ?? null, [askSub], planIds()) : null));
  const [finding, setFinding] = useState(false);
  // Email or text a sub from here (2026-11-18, ./person-message-sheet).
  const [message, setMessage] = useState<MessageOpen | null>(null);
  // "Now" for the two-day "new" mark: read once when the card mounts (a render must not read the clock).
  const [now] = useState(() => Date.now());
  // Plans the Plans card sent before the page's own read has them (an upload a moment ago): shown in the sheet too.
  const [sentPlans, setSentPlans] = useState<PdSubs["files"]>([]);
  const sheetFiles = useMemo(() => [...sentPlans.filter((p) => !subs.files.some((f) => f.id === p.id)), ...subs.files], [sentPlans, subs.files]);
  const [paying, setPaying] = useState<Record<string, string>>({});
  const [revising, setRevising] = useState<{ id: string; note: string } | null>(null);
  const [uploadFor, setUploadFor] = useState<{ id: string; amount: string; pct: number | null } | null>(null);
  // The viewer opens a version's document with "What the AI read" beside it (part 2); the version is looked up on
  // every render so the panel follows a refresh.
  const [viewing, setViewing] = useState<{ doc: ViewerDoc; versionId: string } | null>(null);
  const [awarding, setAwarding] = useState<string | null>(null);
  const [contractors, setContractors] = useState<ContractorRow[]>(subs.contractors);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const viewingVersion = viewing ? (subs.quotes.flatMap((q) => q.versions).find((v) => v.id === viewing.versionId) ?? null) : null;

  // "Send to subs" on the Building plans card (2026-11-18): a new request with exactly those plans ticked.
  useEffect(() => {
    if (!canManage) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<PlanSendDetail>).detail;
      if (!d || d.projectId !== projectId) return;
      setNote(null);
      setSentPlans(d.files.map((f) => ({ id: f.id, name: f.name, kind: FILE_KIND_LABEL.PLAN })));
      setAsk(newRequestDraft(stages, stages[0]?.id ?? "", d.files.map((f) => f.id)));
    };
    window.addEventListener(PLAN_SEND_EVENT, on);
    return () => window.removeEventListener(PLAN_SEND_EVENT, on);
  }, [canManage, projectId, stages, setNote]);

  /** `at`: the quote row the news belongs under (see `news`). */
  async function run(key: string, fn: () => Promise<string | null | void>, at: string | null = null) {
    setBusy(key);
    setNote(null);
    try {
      const words = await fn();
      if (typeof words === "string") setNote(words, at);
      startTransition(() => router.refresh());
    } catch (err) {
      setNote(err instanceof Error ? err.message : "That didn't go through.", at);
    } finally {
      setBusy(null);
    }
  }

  // The quotes by stage, in the stages' order, the project-wide ones last.
  const groups = useMemo(() => {
    const byStage = new Map<string, QuoteRow[]>();
    // Asked with no stage (2026-11-18: by its trade, before the stages are laid out): grouped under the request's
    // own name — "Electrical" — not all together under "The project".
    const loose = new Map<string, QuoteRow[]>();
    const nameOf = (q: QuoteRow) => subs.requests.find((r) => r.id === q.requestId)?.title?.trim() || q.contractorTrade || "The project";
    for (const q of subs.quotes) {
      if (q.stageId) byStage.set(q.stageId, [...(byStage.get(q.stageId) ?? []), q]);
      else loose.set(nameOf(q), [...(loose.get(nameOf(q)) ?? []), q]);
    }
    return [
      ...stages.filter((st) => byStage.has(st.id)).map((st) => ({ key: st.id, stageId: st.id as string | null, stageName: st.name, quotes: byStage.get(st.id)! })),
      ...[...loose].map(([name, quotes]) => ({ key: `loose:${name}`, stageId: null as string | null, stageName: name, quotes })),
    ];
  }, [subs.quotes, subs.requests, stages]);
  const open = subs.quotes.filter((q) => ["ASKED", "VIEWED", "QUOTED", "REVISION", "AWARDED", "INVOICED"].includes(q.status));
  const quoted = subs.quotes.filter((q) => q.status === "QUOTED");
  const overdue = subs.quotes.filter((q) => q.overdue);
  const steps = subsFlow(subs.quotes, contractors.length, now);
  const stepWords = flowWords(steps);
  // An estimate being read right now (2026-11-19): the card looks again every 20 seconds, five minutes at most, so
  // the price — and the open Award — shows up without a reload.
  const reading = canManage && subs.quotes.some((q) => priceHold(q)?.kind === "reading");
  const looked = useRef(0);
  useEffect(() => {
    if (!reading) {
      looked.current = 0;
      return;
    }
    const t = setInterval(() => {
      looked.current += 1;
      if (looked.current > 15) clearInterval(t);
      else startTransition(() => router.refresh());
    }, 20_000);
    return () => clearInterval(t);
  }, [reading, router]);
  const openAsk = () => {
    setNote(null);
    setAsk(newRequestDraft(stages, stages[0]?.id ?? "", planFilesOf(sheetFiles).map((p) => p.id)));
  };

  async function uploadEstimate(q: QuoteRow, file: File) {
    const amount = Number((uploadFor?.amount ?? "").replace(/[^\d.]/g, ""));
    await run(`upload:${q.id}`, async () => {
      try {
        const up = await uploadSubDocument({ kind: "office", projectId }, file, (pct) => setUploadFor((cur) => (cur ? { ...cur, pct } : cur)));
        const v = await addQuoteVersion({ quoteId: q.id, amount: Number.isFinite(amount) && amount > 0 ? amount : null, note: null, file: { url: up.url, name: up.name, contentType: up.contentType, bytes: up.bytes } });
        setUploadFor(null);
        return `${q.contractorName}'s estimate kept as V${v.version}${v.amount != null ? ` (${dollars(v.amount)})` : ""}.`;
      } catch (err) {
        if (err instanceof DocUploadError) throw new Error(err.message);
        throw err;
      } finally {
        if (fileRef.current) fileRef.current.value = "";
      }
    });
  }

  return (
    <div className={s.w}>
      <section className={`${s.card} ${f.flow}`} aria-label="Subcontractors" data-project-subs data-subs-step={flow ? steps.step : undefined}>
        <div className={s.head}>
          <h3 className={s.title}>Subcontractors</h3>
          <span className={s.headSub} data-subs-head>
            {flow ? (
              <>
                {stepWords.head}
                {subs.subsBudget != null ? ` · subs budget ${dollars(subs.subsBudget)}` : ""}
              </>
            ) : subs.quotes.length ? (
              <>
                <b>{open.length}</b> open{quoted.length ? ` · ${quoted.length} quoted` : ""}{overdue.length ? ` · ${overdue.length} overdue` : ""}
                {subs.subsBudget != null ? ` · subs budget ${dollars(subs.subsBudget)}` : ""}
              </>
            ) : (
              "Send a request for quotes on a stage; every estimate is kept, the lowest and the budget line are marked when the prices come in"
            )}
          </span>
          <div className={s.acts}>
            {sectionHref ? (
              <a className={s.btnSm} href={sectionHref} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} data-subs-open-section>
                {flow ? "Contracts, invoices & more" : "Open Subcontractors"}
              </a>
            ) : null}
            {canManage && !flow ? (
              <button type="button" className={s.btnSm} disabled={busy !== null} onClick={openAsk} data-subs-ask>
                Request quotes
              </button>
            ) : null}
          </div>
        </div>
        {flow ? (
          <div className={f.steps} data-subs-flow>
            <div className={`${f.step} ${steps.step === 1 ? f.stepNow : f.stepDone}`} data-subs-flow-step="1">
              <span className={f.stepHead}>
                <span className={f.no}>{steps.step > 1 ? "✓" : "1"}</span>
                Find subs
              </span>
              <span className={f.words} data-subs-flow-find>
                {stepWords.find}. Licensed subs near the job, from the state register and Google.
              </span>
              {canManage ? (
                <span className={f.stepActs}>
                  <button type="button" className={steps.step === 1 ? s.btnPrimary : s.btnSm} disabled={busy !== null} onClick={() => { setNote(null); setFinding(true); }} data-subs-find-open>
                    Find subs near the job
                  </button>
                </span>
              ) : null}
            </div>
            <div className={`${f.step} ${steps.step === 2 ? f.stepNow : steps.step > 2 ? f.stepDone : ""}`} data-subs-flow-step="2">
              <span className={f.stepHead}>
                <span className={f.no}>{steps.step > 2 ? "✓" : "2"}</span>
                Ask for a price
              </span>
              <span className={f.words} data-subs-flow-ask>
                {stepWords.ask}. Each sub gets their own link with the scope and the plans.
              </span>
              {canManage ? (
                <span className={f.stepActs}>
                  <button type="button" className={steps.step === 2 ? s.btnPrimary : s.btnSm} disabled={busy !== null} onClick={openAsk} data-subs-ask>
                    {contractors.length ? "Ask my subs for quotes" : "Ask for quotes"}
                  </button>
                </span>
              ) : null}
            </div>
            <div className={`${f.step} ${steps.step === 3 ? f.stepNow : ""}`} data-subs-flow-step="3">
              <span className={f.stepHead}>
                <span className={f.no}>3</span>
                Pick the best
                {steps.fresh ? <span className={f.fresh} data-subs-flow-fresh>{steps.fresh} new</span> : null}
              </span>
              <span className={f.words} data-subs-flow-pick>
                {stepWords.pick}.{steps.quoted ? " Press Award on the one you want, below." : ""}
                {/* Replies by email are not received yet (lib/subInbound off): a sub's answer to the email reaches the
                    company's own inbox, so say where it goes and how it gets onto the card (2026-11-19). */}
                {!subs.emailReplies && steps.waiting > 0 ? " A sub who answers your email reaches your own inbox — put their price on with Add their price…" : ""}
              </span>
              {steps.quoted >= 2 && sectionHref ? (
                <span className={f.stepActs}>
                  <a className={steps.step === 3 ? s.btnPrimary : s.btnSm} href={`${sectionHref}?tab=compare`} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }} data-subs-flow-compare>
                    Compare side by side
                  </a>
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
        {note ? (
          <p className={s.note} role="status" data-subs-note>
            {note}
          </p>
        ) : null}
        {groups.map((g) => {
          const line = g.quotes[0]?.line ?? null;
          // The budget the stage's prices are measured by (2026-11-19): its own line in the project's budget, else its
          // share of the Subcontractors budget — or none, and the head says how to get one.
          const lineFrom = g.quotes[0]?.lineFrom ?? null;
          const lineNames = g.quotes[0]?.lineNames ?? [];
          return (
            <div key={g.key} className={`${s.group} ${r.sh}`} data-subs-stage>
              <div className={r.stageHead}>
                <b className={r.stageName}>{g.stageName}</b>
                {line != null ? (
                  <span className={r.stageLine} data-subs-stage-budget={lineFrom ?? ""}>
                    {lineFrom === "stage" ? `budget ${dollars(line)}${lineNames.length ? ` · the budget's ${lineNames.map((n) => `“${n}”`).join(" + ")}` : ""}` : `subs budget share ${dollars(line)}`}
                  </span>
                ) : (
                  <span className={r.stageLine} data-subs-stage-budget="">
                    no budget for this stage yet — add it on the Budget card and every price is checked against it
                  </span>
                )}
                {flow ? <span className={r.stageSum} data-subs-group-words>{groupWords(g.quotes)}</span> : null}
              </div>
              {g.quotes.map((q) => {
                // WHAT CAME AND WHAT DIDN'T (2026-11-19, lib/projectSubs/trail): the row's colour and word, the four
                // steps, how the ask reached them, what they sent back — and what to do with a price that came another way.
                const pill = pillOf(q);
                const steps = trailOf({ status: q.status, amount: q.amount, dueBy: q.dueBy, viewedAt: q.viewedAt, overdue: q.overdue, versions: q.versions.length, when: q.when }, subs.today);
                const reach = reachParts(q.reach);
                const waiting = ["ASKED", "VIEWED", "REVISION"].includes(q.status);
                const noPrice = q.amount == null && q.versions.length === 0;
                const hint = !canManage || !waiting || !noPrice ? null : q.replies.length ? "They answered. If they gave you a price, put it on with Add their price…" : !subs.emailReplies && q.contractorEmail && (q.viewedAt || q.overdue) ? "A sub who answers your email reaches your own inbox. If they sent their price there, put it on with Add their price…" : null;
                // What holds the award (2026-11-19 — owner: "I cannot award it … make smart understandable"): their
                // estimate is in with no price yet — being read, read (Use it), or not readable (type it).
                const hold = canManage ? priceHold(q) : null;
                // Their newest estimate with a file — shown as its own card.
                const docV = [...q.versions].reverse().find((v) => v.document) ?? null;
                const chip = budgetChip({ amount: q.amount, line: q.line, lineFrom: q.lineFrom });
                const noun = q.lineFrom === "stage" ? ("budget" as const) : ("share" as const);
                return (
                <div key={q.id} className={r.sr} data-tone={pill.tone} data-subs-quote data-subs-status={q.status} data-subs-versions={q.versions.length}>
                    <div className={r.head}>
                      <span className={r.name}>{q.contractorName}</span>
                      {q.contractorTrade || q.requestNumber ? <span className={r.meta}>{[q.contractorTrade, q.requestNumber ? `RFQ-${q.requestNumber}` : null].filter(Boolean).join(" · ")}</span> : null}
                      {freshQuote(q, now) ? <span className={f.fresh} data-subs-fresh>new</span> : null}
                      <span className={r.pill} title={quoteTag(q)} data-subs-tag data-subs-tone={pill.tone}>
                        {pill.words}
                      </span>
                    </div>
                    <ol className={r.track} aria-label={`Where ${q.contractorName}'s price stands`} data-subs-trail>
                      {steps.map((st) => (
                        <li key={st.key} className={r.step} data-step={st.key} data-state={st.state} data-subs-trail-step={st.key}>
                          <span className={r.bar} aria-hidden="true" />
                          <span className={r.label}>{st.label}</span>
                          {st.caption ? <span className={r.cap}>{st.caption}</span> : null}
                        </li>
                      ))}
                    </ol>
                    {/* THEIR ESTIMATE (2026-11-19 — owner: "that file when came in the quote, just it's very small … make it
                        more prioritized"): the file they sent as a card right under the steps — its name, pages, size,
                        how and when it came, Open — with what holds Award inside it (being read · Use $X · not read). */}
                    {docV?.document ? (
                      <div className={r.doc} data-subs-estimate data-kind={hold?.kind ?? (q.amount != null ? "priced" : "")}>
                        <div className={r.docTop}>
                          <span className={r.docIcon} aria-hidden="true">
                            {/pdf/i.test(docV.document.contentType ?? docV.document.name) ? "PDF" : "IMG"}
                          </span>
                          <span className={r.docMain}>
                            <span className={r.docLabel}>Their estimate{q.versions.length > 1 ? ` · V${docV.version}` : ""}</span>
                            <button type="button" className={r.docName} onClick={() => { const d = viewerDocOf(docV, q.contractorName); if (d) setViewing({ doc: d, versionId: docV.id }); }} data-subs-estimate-name>
                              {docV.document.name}
                            </button>
                            <span className={r.docMeta}>
                              {[docV.read?.pages ? `${docV.read.pages} page${docV.read.pages === 1 ? "" : "s"}` : null, docV.document.bytes ? docSize(docV.document.bytes) : null, `${docV.source === "EMAIL" ? "emailed" : docV.source === "UPLOAD" ? "added by the office" : "sent from their page"} ${longDay(docV.submittedAt)}`].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <button type="button" className={r.docOpen} onClick={() => { const d = viewerDocOf(docV, q.contractorName); if (d) setViewing({ doc: d, versionId: docV.id }); }} data-subs-estimate-open>
                            Open
                          </button>
                        </div>
                        {hold ? (
                          <div className={r.hold} data-kind={hold.kind} data-subs-hold={hold.kind}>
                            <span className={r.holdWords}>
                              {hold.kind === "reading" ? (
                                <>Award opens once their price is in — it is being read from the estimate now, usually within a minute.</>
                              ) : hold.kind === "read" ? (
                                <>
                                  The AI read <b>{dollars(hold.total)}</b> as their total. Use it as their price, then Award.
                                </>
                              ) : (
                                <>
                                  {hold.why === "no total in it" ? "The AI could not find their total in it" : "The estimate could not be read"}. Open it and type their total with <b>Add their price…</b> — Award opens once the price is in.
                                </>
                              )}
                            </span>
                            <span className={r.holdActs}>
                              {hold.kind === "read" ? (
                                <button
                                  type="button"
                                  className={r.holdMain}
                                  disabled={busy !== null}
                                  onClick={() =>
                                    void run(`use:${q.id}`, async () => {
                                      const res = await acceptQuoteRead(hold.versionId);
                                      return res.amount != null ? `${q.contractorName}'s price is ${dollars(res.amount)} — Award is open.` : "The estimate states no total — type it with Add their price….";
                                    }, q.id)
                                  }
                                  data-subs-hold-use
                                >
                                  Use {dollars(hold.total)}
                                </button>
                              ) : null}
                              {hold.kind === "unread" ? (
                                <button type="button" className={r.holdMain} disabled={busy !== null} onClick={() => setUploadFor({ id: q.id, amount: "", pct: null })} data-subs-hold-type>
                                  Add their price…
                                </button>
                              ) : null}
                              {hold.kind === "unread" ? (
                                <button
                                  type="button"
                                  className={r.holdBtn}
                                  disabled={busy !== null}
                                  onClick={() =>
                                    void run(`read:${q.id}`, async () => {
                                      const res = await readQuoteVersionNow(hold.versionId);
                                      return res.ok ? "Read — what it found is on the row now." : `Still could not read it — type their total with Add their price….`;
                                    }, q.id)
                                  }
                                  data-subs-hold-read
                                >
                                  {busy === `read:${q.id}` ? "Reading…" : "Read it again"}
                                </button>
                              ) : null}
                            </span>
                          </div>
                        ) : q.amount != null ? (
                          <div className={r.docPrice} data-subs-estimate-price>
                            Their price <b>{dollars(q.amount)}</b>
                            {docV.amount != null && docV.reviewStatus === "REVIEWED" ? " · read from the estimate" : q.versions[q.versions.length - 1]?.source === "UPLOAD" ? " · put on by the office" : ""}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {reach.length || q.when.reminded || chip ? (
                      <div className={r.reach} data-subs-reach>
                        {chip ? (
                          <span className={r.budget} data-ok={chip.ok ? "1" : "0"} data-subs-budget>
                            {chip.ok ? "✓" : "!"} {chip.words}
                          </span>
                        ) : null}
                        {reach.map((w) => (
                          <span key={w.way} className={r.way} data-ok={w.ok ? "1" : "0"} data-state={(w.way === "email" ? q.reach.email?.state : q.reach.text?.state) ?? ""} data-subs-reach-way={w.way}>
                            {w.ok ? "✓" : "!"} {w.words}
                          </span>
                        ))}
                        {q.when.reminded ? <span className={r.reminded}>Reminded {q.when.reminded}</span> : null}
                      </div>
                    ) : null}
                    {/* What they sent back — the newest on show, the earlier ones a tap away (2026-11-19: "organize a
                        little bit more"). */}
                    {(moreReplies[q.id] ? q.replies : q.replies.slice(0, 1)).map((rep, i) => (
                      <div key={`${rep.at}-${i}`} className={r.reply} data-via={rep.via} data-subs-reply={rep.via}>
                        <span className={r.replyWords} title={rep.words}>
                          “{rep.words}”
                        </span>
                        <span className={r.replyMeta}>
                          {rep.via === "text" ? "Texted back" : "Emailed back"} · {rep.when}
                        </span>
                        {canManage && (q.contractorPhone || q.contractorEmail) ? (
                          <span className={r.replyAct}>
                            <button type="button" className={r.replyBtn} onClick={() => setMessage({ to: { kind: "sub", contractorId: q.contractorId, name: q.contractorName }, channel: rep.via === "text" && q.contractorPhone ? "sms" : q.contractorEmail ? "email" : "sms" })} data-subs-reply-answer>
                              Reply
                            </button>
                          </span>
                        ) : null}
                      </div>
                    ))}
                    {q.replies.length > 1 ? (
                      <button type="button" className={r.more} onClick={() => setMoreReplies((cur) => ({ ...cur, [q.id]: !cur[q.id] }))} data-subs-replies-more>
                        {moreReplies[q.id] ? "Show only the newest" : `${q.replies.length - 1} earlier ${q.replies.length - 1 === 1 ? "reply" : "replies"}`}
                      </button>
                    ) : null}
                    {hint ? (
                      <p className={r.hint} data-subs-hint>
                        {hint}
                      </p>
                    ) : null}
                    {/* Their note — unless it is their letter's words, already shown above. */}
                    {q.note && !q.replies.some((rep) => sameStart(rep.words, q.note ?? "")) ? <div className={r.note}>{q.note}</div> : null}
                    {q.versions.length ? (
                      <div className={r.versions} data-subs-versions-list>
                        {q.versions.map((v) => (
                          <div key={v.id} className={s.lineSub} data-subs-version data-subs-version-n={v.version} data-subs-read-status={v.reviewStatus}>
                            V{v.version}
                            {v.amount != null ? ` · ${dollars(v.amount)}` : ""} · {longDay(v.submittedAt)}
                            {v.source === "UPLOAD" ? " · by the office" : v.source === "EMAIL" ? " · by email" : ""}
                            {v.approved ? " · approved" : ""}
                            {v.document ? (
                              <>
                                {" · "}
                                <button type="button" className={s.link} style={{ textDecoration: "underline", background: "none", border: 0, padding: 0, cursor: "pointer", font: "inherit" }} onClick={() => { const d = viewerDocOf(v, q.contractorName); if (d) setViewing({ doc: d, versionId: v.id }); }} data-subs-open-doc>
                                  {v.document.name}
                                </button>
                              </>
                            ) : null}
                            {v.document && v.reviewStatus !== "NONE" ? ` · ${v.reviewStatus === "PENDING" && v.readError ? "could not read it yet" : REVIEW_LABEL[reviewStatusOf(v.reviewStatus)]}` : ""}
                            {v.read?.read.total.value != null && v.amount == null ? ` · read ${dollars(v.read.read.total.value)}` : ""}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {q.invoiceUrl && /^https?:\/\//i.test(q.invoiceUrl) ? (
                      <div style={{ fontSize: 13 }}>
                        Invoice:{" "}
                        <a className={s.link} href={q.invoiceUrl} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                          {invoiceFileName(q.invoiceUrl)}
                        </a>
                      </div>
                    ) : null}
                    {canManage ? (
                      <div className={r.acts}>
                        {q.status === "QUOTED" ? (
                          <button
                            type="button"
                            className={r.win}
                            disabled={busy !== null || q.amount == null}
                            title={q.amount == null ? "Award opens once their price is in — use the AI's read, or type it with Add their price…" : undefined}
                            onClick={() => {
                              // Part 2: over the stage's budget (its own line, or its share of the subs budget), the
                              // warning comes first and the award waits for a second press.
                              if (awardWarning(q.amount, q.line, g.stageName, noun)) setAwarding(q.id);
                              else void run(`award:${q.id}`, async () => { await awardProjectQuote(q.id); return `${g.stageName} awarded to ${q.contractorName}; the others were told.`; });
                            }}
                            data-subs-award
                          >
                            Award
                          </button>
                        ) : null}
                        {waiting ? (
                          <button type="button" className={r.main} disabled={busy !== null} onClick={() => void run(`resend:${q.id}`, async () => { const res = await resendProjectQuote(q.id); const how = [res.email === "sent" ? "email" : null, res.text === "sent" ? "text" : null].filter(Boolean).join(" and "); return how ? `Sent to ${q.contractorName} again by ${how}.` : (res.note ?? `${q.contractorName} has no phone or email on file — copy the link.`); }, q.id)} data-subs-resend>
                            Resend
                          </button>
                        ) : null}
                        {q.status === "QUOTED" ? (
                          <button type="button" disabled={busy !== null} onClick={() => setRevising({ id: q.id, note: "" })} data-subs-revise>
                            Ask for a revision
                          </button>
                        ) : null}
                        {["ASKED", "VIEWED", "QUOTED", "REVISION", "AWARDED"].includes(q.status) ? (
                          <button type="button" disabled={busy !== null} onClick={() => setUploadFor({ id: q.id, amount: "", pct: null })} data-subs-upload>
                            Add their price…
                          </button>
                        ) : null}
                        {(q.status === "AWARDED" || q.status === "INVOICED") && !q.contract ? (
                          // Part 4: the award's next step — the agreement drafted from this quote, opened in the Contracts tab.
                          <button
                            type="button"
                            className={r.main}
                            disabled={busy !== null || q.amount == null}
                            onClick={() =>
                              void run(`contract:${q.id}`, async () => {
                                const row = await draftSubcontract(q.id);
                                if (onOpenContract) onOpenContract(row.id);
                                else if (sectionHref) router.push(`${sectionHref}?tab=contracts&contract=${row.id}` as Route);
                                return `Subcontract ${contractNo(row.number)} drafted from ${q.contractorName}'s quote — check it, then sign and send.`;
                              })
                            }
                            data-subs-draft-contract
                          >
                            {busy === `contract:${q.id}` ? "Drafting…" : "Draft the contract"}
                          </button>
                        ) : null}
                        {q.contract ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenContract) onOpenContract(q.contract!.id);
                              else if (sectionHref) router.push(`${sectionHref}?tab=contracts&contract=${q.contract!.id}` as Route);
                            }}
                            data-subs-open-contract
                          >
                            {contractNo(q.contract.number)} · {CONTRACT_LABEL[contractStatusOf(q.contract.status)]}
                          </button>
                        ) : null}
                        {q.invoiceCount > 0 || q.paidOut > 0 ? (
                          // Part 5a: invoiced work is paid on its invoices — the Invoices tab, not a lump "paid" here.
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenInvoices) onOpenInvoices();
                              else if (sectionHref) router.push(`${sectionHref}?tab=invoices` as Route);
                            }}
                            data-subs-open-invoices
                          >
                            {q.invoiceCount} invoice{q.invoiceCount === 1 ? "" : "s"}
                            {q.paidOut > 0 ? ` · ${dollars(q.paidOut)} paid` : ""}
                          </button>
                        ) : null}
                        {(q.status === "AWARDED" || q.status === "INVOICED") && !q.contract && q.invoiceCount === 0 && q.paidOut === 0 ? (
                          <>
                            <input className={s.input} inputMode="decimal" style={{ width: 110 }} value={paying[q.id] ?? String(q.invoiceAmount ?? q.amount ?? "")} onChange={(e) => setPaying((cur) => ({ ...cur, [q.id]: e.target.value }))} aria-label={`Paid to ${q.contractorName}`} data-subs-paid />
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() =>
                                void run(`paid:${q.id}`, async () => {
                                  const n = Number((paying[q.id] ?? String(q.invoiceAmount ?? q.amount ?? "")).replace(/[^\d.]/g, ""));
                                  const r = await markProjectQuotePaid({ quoteId: q.id, amount: Number.isFinite(n) && n > 0 ? n : null });
                                  return `${q.contractorName} marked paid — the cost is on the project's budget.${r.stage ? ` ${r.stage}` : ""}`;
                                })
                              }
                              data-subs-mark-paid
                            >
                              Mark paid
                            </button>
                          </>
                        ) : null}
                        {/* The award's letter sent again (a waiting request's Resend leads the row; a price in has nothing to resend). */}
                        {q.status === "AWARDED" || q.status === "INVOICED" ? (
                          <button type="button" disabled={busy !== null} onClick={() => void run(`resend:${q.id}`, async () => { const res = await resendProjectQuote(q.id); const how = [res.email === "sent" ? "email" : null, res.text === "sent" ? "text" : null].filter(Boolean).join(" and "); return how ? `Sent to ${q.contractorName} again by ${how}.` : (res.note ?? `${q.contractorName} has no phone or email on file — copy the link.`); }, q.id)} data-subs-resend>
                            Resend
                          </button>
                        ) : null}
                        {q.contractorPhone || q.contractorEmail ? (
                          <button type="button" onClick={() => setMessage({ to: { kind: "sub", contractorId: q.contractorId, name: q.contractorName }, channel: q.contractorEmail ? "email" : "sms" })} data-subs-message>
                            Message
                          </button>
                        ) : null}
                        <button type="button" onClick={() => void navigator.clipboard?.writeText(q.link).then(() => setNote("Link copied.", q.id))} data-subs-copy>
                          Copy link
                        </button>
                        {/* Only for a sub with no email: everyone else is reached from Message, from JobFlex. */}
                        {["ASKED", "VIEWED", "REVISION"].includes(q.status) && !q.contractorEmail?.trim() && smsHref(q.contractorPhone, "x") ? (
                          <a
                            href={smsHref(q.contractorPhone, ownText({ project: projectName, work: g.stageName === "The project" ? q.contractorTrade : g.stageName, link: q.link, dueBy: q.dueBy ? longDay(q.dueBy) : null })) ?? undefined}
                            title="Opens your own Messages with the request written out — for a sub with no email on file"
                            data-subs-own-text
                          >
                            Text from my phone
                          </a>
                        ) : null}
                        {["ASKED", "VIEWED", "QUOTED", "REVISION"].includes(q.status) ? (
                          <button type="button" className={r.quiet} disabled={busy !== null} onClick={() => void run(`decline:${q.id}`, async () => { await declineProjectQuote(q.id, null); return null; })} data-subs-decline>
                            Decline
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {awarding === q.id ? (
                      <div className={r.warn} data-subs-award-warning>
                        <span className={r.warnWords}>{awardWarning(q.amount, q.line, g.stageName, noun)}</span>
                        <div className={r.acts}>
                          <button type="button" className={r.win} disabled={busy !== null} onClick={() => { setAwarding(null); void run(`award:${q.id}`, async () => { await awardProjectQuote(q.id); return `${g.stageName} awarded to ${q.contractorName} over the ${noun === "budget" ? "budget" : "share"}; the others were told.`; }); }} data-subs-award-anyway>
                            Award anyway
                          </button>
                          <button type="button" className={r.quiet} onClick={() => setAwarding(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {/* The sub's link, spelled out — on the section's list. The project card keeps Copy link alone: a
                        row of buttons with a long address in the middle was the hardest thing on the card to read. */}
                    {canManage && !flow && !["DECLINED", "PAID", "EXPIRED", "CANCELLED"].includes(q.status) ? <span className={`${s.link} ${r.linkLine}`} data-subs-link>{q.link}</span> : null}
                    {news && news.at === q.id ? (
                      <p className={r.news} role="status" data-subs-note data-subs-row-note>
                        {news.text}
                      </p>
                    ) : null}
                    {revising?.id === q.id ? (
                      <div className={s.form} style={{ marginTop: 8 }} data-subs-revise-form>
                        <textarea className={s.input} rows={2} maxLength={1000} value={revising.note} onChange={(e) => setRevising({ id: q.id, note: e.target.value })} placeholder="What should change — the scope, the price, the exclusions." data-subs-revise-note />
                        <div className={r.acts}>
                          <button type="button" className={r.main} disabled={busy !== null} onClick={() => void run(`revise:${q.id}`, async () => { const res = await requestQuoteRevision({ quoteId: q.id, note: revising.note.trim() || null }); setRevising(null); return res.email === "sent" || res.text === "sent" ? `${q.contractorName} was asked for a revised quote.` : `Marked for revision — ${q.contractorName} has no phone or email on file, copy the link.`; }, q.id)} data-subs-revise-send>
                            Send
                          </button>
                          <button type="button" className={r.quiet} disabled={busy !== null} onClick={() => setRevising(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {uploadFor?.id === q.id ? (
                      <div className={s.form} style={{ marginTop: 8 }} data-subs-upload-form>
                        <span className={r.formWords}>The price {q.contractorName} gave you by email, text or phone — and their estimate if you have it. It goes on as their next version.</span>
                        <input className={s.input} inputMode="decimal" style={{ width: 140 }} placeholder="Their price ($)" value={uploadFor.amount} onChange={(e) => setUploadFor({ ...uploadFor, amount: e.target.value })} data-subs-upload-amount />
                        <input ref={fileRef} type="file" accept={DOC_ACCEPT} style={{ display: "none" }} onChange={(e) => e.target.files?.[0] && void uploadEstimate(q, e.target.files[0])} data-subs-upload-file />
                        <div className={r.acts}>
                          <button
                            type="button"
                            className={r.main}
                            disabled={busy !== null || !(Number(uploadFor.amount.replace(/[^\d.]/g, "")) > 0)}
                            onClick={() =>
                              void run(`price:${q.id}`, async () => {
                                const amount = Number(uploadFor.amount.replace(/[^\d.]/g, ""));
                                const v = await addQuoteVersion({ quoteId: q.id, amount, note: null, file: null });
                                setUploadFor(null);
                                return `${q.contractorName}'s price ${dollars(amount)} kept as V${v.version}.`;
                              }, q.id)
                            }
                            data-subs-upload-price
                          >
                            Save the price
                          </button>
                          <button type="button" disabled={busy !== null} onClick={() => fileRef.current?.click()} data-subs-upload-pick>
                            {busy === `upload:${q.id}` ? `Uploading… ${uploadFor.pct ?? 0}%` : "Attach their PDF or picture"}
                          </button>
                          <button type="button" className={r.quiet} disabled={busy !== null} onClick={() => setUploadFor(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                </div>
                );
              })}
            </div>
          );
        })}
        {subs.quotes.length === 0 && !flow ? (
          <p className={s.empty} data-subs-empty>
            {contractors.length ? `${contractors.length} contractor${contractors.length === 1 ? "" : "s"} on your list.` : "No contractors on your list yet — add one when you ask."}
          </p>
        ) : null}
      </section>

      <RequestSheet projectId={projectId} draft={ask} setDraft={(fn) => setAsk((cur) => fn(cur))} stages={stages} contractors={contractors} setContractors={(fn) => setContractors((cur) => fn(cur))} files={sheetFiles} onFind={() => { setAsk(null); setFinding(true); }} onSent={(words) => { setAsk(null); setNote(words); startTransition(() => router.refresh()); }} onClose={() => setAsk(null)} />
      <PersonMessageSheet open={message} projectId={projectId} projectName={projectName} onClose={() => setMessage(null)} />
      <SubsFindSheet
        open={finding}
        onClose={() => setFinding(false)}
        projectId={projectId}
        stages={stages}
        siteAddress={siteAddress}
        canManage={canManage}
        onSaved={(row) => setContractors((cur) => (cur.some((c) => c.id === row.id) ? cur : [...cur, row].sort((a, b) => a.name.localeCompare(b.name))))}
        onRequestMany={(ids, trade) => {
          setFinding(false);
          setNote(null);
          setAsk(requestDraftFor(stages, trade, ids, planFilesOf(sheetFiles).map((p) => p.id)));
        }}
      />
      <DocViewer doc={viewing?.doc ?? null} onClose={() => setViewing(null)} side={viewingVersion ? <QuoteReadPanel version={viewingVersion} canManage={canManage} onChanged={() => startTransition(() => router.refresh())} /> : undefined} />
    </div>
  );
}
