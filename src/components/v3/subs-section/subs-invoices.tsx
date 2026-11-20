"use client";
// THE INVOICES AND PAYMENTS TABS (2026-11-09, the subcontractors plan, part 5a). Invoices: the figures (billed, approved,
// paid, retainage held, owed now), each signed contract's money with "Release retainage", then every invoice — SI-1001,
// the sub, their number, the payment of the schedule it bills, the amount, its state and the rules' flags — and one
// panel per invoice (on the right on a desk — the page sits in SheetsOnTheSide; 2026-11-20, owner: "I don't like this
// pop-out … right in the middle of the screen"): where it is (a band with the money and four steps: received, approved,
// paid, the stage), their file as a card with what the AI read in it, what to check, the figures, Approve / Question
// it / Void, then PAY — Ramp's Bill Pay when connected, or "Paid another way?": one tap on how (ACH, Zelle, check,
// card…), the amount and day filled in, Mark $X paid — with where the money goes (their email, phone, the invoice's
// remit-to) and, said once, that the Stripe / Square / Stax connected for clients' payments cannot pay a sub. After the
// money: the stage — closed when every sub on it is paid (or "Close Site Prep" when tasks are open) and its money
// against its budget. "+ Invoice" enters one the office received. Payments: every payment with its waiver (or "waiver
// missing"), Void, + Waiver. Every write is actions/projectSubs.

import { useMemo, useRef, useState, type CSSProperties } from "react";
import {
  approveSubInvoice,
  closeStageWhenPaid,
  disputeSubInvoice,
  editSubInvoice,
  enterSubInvoice,
  keepSubWaiver,
  readSubInvoiceNow,
  recordSubPayment,
  releaseSubRetainage,
  sendSubInvoiceToRamp,
  setAsideSubInvoiceRead,
  adoptSubInvoiceRead,
  voidSubInvoice,
  voidSubPayment,
} from "@/actions/projectSubs";
import { BlueprintSheet } from "@/components/ui/BlueprintSheet";
import { DocViewer, type ViewerDoc } from "@/components/v3/docs/doc-viewer";
import type { QuoteRow } from "@/lib/projectSubs/server";
import type { ContractRow } from "@/lib/subContracts/server";
import { contractNo, milestoneAmounts } from "@/lib/subContracts/shared";
import type { InvoiceRow, InvoiceStage, InvoicesRead, PaymentRow } from "@/lib/subInvoices/server";
import {
  CHOICE_LABEL,
  INVOICE_LABEL,
  MANUAL_METHODS,
  METHOD_LABEL,
  PAY_CHOICES,
  REFERENCE_LABEL,
  WAIVER_KINDS,
  WAIVER_LABEL,
  cantPayWords,
  invoiceNo,
  invoiceReadSummary,
  invoiceStatusOf,
  readAmountOf,
  readEmptyOf,
  usd,
  waiverKindFor,
  SELF_RECORDED,
  type Connected,
  type PayMethod,
  type WaiverKind,
} from "@/lib/subInvoices/shared";
import { MIN_CARD_CENTS, cardChargeWords, cardTotals, cents, depositsWords, money, type CardPayRead } from "@/lib/subPay/shared";
import { checkSubDeposits, emailSubDepositsLink, paySubByCard, removeSubPayLink, saveSubPayLink, subDepositsLink } from "@/actions/subPay";
import { payLinkWords } from "@/lib/subPay/payLink";
import { REVIEW_LABEL, reviewStatusOf } from "@/lib/subQuotes/shared";
import { DOC_ACCEPT, docSize } from "@/lib/subDocs/shared";
import { DocUploadError, uploadSubDocument, type UploadedFile } from "@/lib/subDocs/client";
import h from "@/components/v3/project-links/project-hub.module.css";
import s from "./subs.module.css";
import p from "./subs-pay.module.css";

const shortDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const todayIso = () => new Date().toISOString().slice(0, 10);
const num = (v: string) => Number(v.replace(/[^\d.-]/g, ""));
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function tone(status: string): string {
  const st = invoiceStatusOf(status);
  return st === "PAID" ? s.pillIn : st === "APPROVED" ? s.pillIn : st === "DISPUTED" || st === "VOID" ? s.pillLate : s.pillWait;
}

type Props = {
  read: InvoicesRead;
  quotes: QuoteRow[];
  contracts: ContractRow[];
  canManage: boolean;
  ramp: boolean;
  connected: Connected;
  /** Paying a sub by card through JobFlex (lib/subPay): whether it can be offered, each sub's card deposits. */
  cardPay: CardPayRead;
  projectId: string;
  /** Back from Stripe's card page: the invoice to open and what happened, said in its panel. */
  initialOpen?: string | null;
  initialNews?: { words: string; err: boolean } | null;
  onNote: (w: string | null) => void;
  refresh: () => void;
};

/** The note inside the panel after a press — kept by the tab, since the panel starts afresh when the invoice's state
 *  changes (paid → its key changes). */
type PanelNews = { id: string; words: string; err: boolean };

/** The file's kind for its badge: PDF, or a picture's own extension. */
function fileBadge(d: { name: string; contentType: string | null }): { text: string; pic: boolean } {
  const ext = (d.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? "").toUpperCase();
  if ((d.contentType ?? "") === "application/pdf" || ext === "PDF") return { text: "PDF", pic: false };
  if ((d.contentType ?? "").startsWith("image/") || /^(JPE?G|PNG|GIF|WEBP|HEIC|HEIF)$/.test(ext)) return { text: ext === "JPEG" || !ext ? "JPG" : ext.slice(0, 4), pic: true };
  return { text: ext.slice(0, 4) || "FILE", pic: false };
}

/** One file picked and sent through the office's door, with a progress number. */
function useOfficeUpload(projectId: string) {
  const [pct, setPct] = useState<number | null>(null);
  async function up(file: File): Promise<UploadedFile> {
    try {
      setPct(1);
      return await uploadSubDocument({ kind: "office", projectId }, file, setPct);
    } finally {
      setPct(null);
    }
  }
  return { pct, up };
}

export function SubsInvoices({ read, quotes, contracts, canManage, ramp, connected, cardPay, projectId, initialOpen = null, initialNews = null, onNote, refresh }: Props) {
  const [openId, setOpenId] = useState<string | null>(() => (initialOpen && read.invoices.some((x) => x.id === initialOpen) ? initialOpen : null));
  const [panelNews, setPanelNews] = useState<PanelNews | null>(() => (initialOpen && initialNews ? { id: initialOpen, words: initialNews.words, err: initialNews.err } : null));
  const [entering, setEntering] = useState(false);
  const [releasing, setReleasing] = useState<{ contractId: string; amount: string; method: PayMethod; reference: string; paidAt: string; key: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const open = read.invoices.find((x) => x.id === openId) ?? null;
  const t = read.totals;

  async function act(k: string, fn: () => Promise<string | null | void>) {
    setBusy(k);
    onNote(null);
    try {
      const words = await fn();
      if (typeof words === "string") onNote(words);
      refresh();
    } catch (err) {
      onNote(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className={s.tiles} data-subs-invoice-tiles>
        <Tile label="Billed" value={usd(t.billed)} sub={`${read.invoices.filter((x) => x.status !== "VOID").length} invoice${read.invoices.length === 1 ? "" : "s"}`} />
        <Tile label="To review" value={String(t.toReview)} sub="received, not approved" warn={t.toReview > 0} />
        <Tile label="Owed now" value={usd(t.owed)} sub="approved, not yet paid" warn={t.owed > 0} />
        <Tile label="Paid" value={usd(t.paid)} sub="recorded payments" />
        <Tile label="Retainage held" value={usd(t.held)} sub="still owed, paid with the last" />
      </div>

      {read.contracts.length ? (
        <section className={h.card} aria-label="Contracts' money" data-subs-contract-money>
          <div className={h.head}>
            <h3 className={h.title}>By contract</h3>
            <span className={h.headSub}>billed, paid and held against each signed contract</span>
          </div>
          <div className={s.table}>
            {read.contracts.map((c) => (
              <div key={c.id} className={`${s.row} ${s.waitRow}`} data-subs-contract-money-row data-subs-contract-money-no={c.number}>
                <div className={s.name}>
                  {contractNo(c.number)} · {c.contractorName}
                  <div className={s.mono}>
                    {c.stageName ?? "The project"}
                    {c.retainagePct ? ` · ${c.retainagePct}% retainage` : " · no retainage"}
                  </div>
                </div>
                <div className={s.muted} style={{ fontSize: 13 }}>
                  {usd(c.money.total)} · billed {usd(c.money.billed)} · paid {usd(c.money.paid)}
                  {c.money.held ? ` · held ${usd(c.money.held)}` : ""}
                  <br />
                  {c.money.left > 0 ? `${usd(c.money.left)} left to bill` : "billed in full"}
                  {c.money.owed > 0 ? ` · ${usd(c.money.owed)} owed now` : ""}
                </div>
                <div className={h.stageActs}>
                  {canManage && c.money.held > 0 ? (
                    <button type="button" className={h.btnSm} disabled={busy !== null} onClick={() => setReleasing({ contractId: c.id, amount: String(c.money.held), method: "CHECK", reference: "", paidAt: todayIso(), key: newKey() })} data-subs-release-open>
                      Release retainage
                    </button>
                  ) : null}
                </div>
                {releasing?.contractId === c.id ? (
                  <div className={h.form} style={{ gridColumn: "1 / -1", marginTop: 6 }} data-subs-release-form>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8 }}>
                      <input className={h.input} inputMode="decimal" value={releasing.amount} onChange={(e) => setReleasing({ ...releasing, amount: e.target.value })} aria-label="Amount released" data-subs-release-amount />
                      <select className={h.input} value={releasing.method} onChange={(e) => setReleasing({ ...releasing, method: e.target.value as PayMethod })} aria-label="How">
                        {MANUAL_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {METHOD_LABEL[m]}
                          </option>
                        ))}
                      </select>
                      <input className={h.input} value={releasing.reference} maxLength={60} onChange={(e) => setReleasing({ ...releasing, reference: e.target.value })} placeholder="Check # or reference" aria-label="Reference" />
                      <input className={h.input} type="date" value={releasing.paidAt} onChange={(e) => setReleasing({ ...releasing, paidAt: e.target.value })} aria-label="Paid on" />
                    </div>
                    <div className={h.stageActs} style={{ justifyContent: "flex-start" }}>
                      <button
                        type="button"
                        className="bps-btn bps-btn--primary"
                        disabled={busy !== null}
                        onClick={() =>
                          void act("release", async () => {
                            const r = await releaseSubRetainage({ contractId: c.id, amount: num(releasing.amount) || null, method: releasing.method, reference: releasing.reference.trim() || null, paidAt: releasing.paidAt, key: releasing.key });
                            setReleasing(null);
                            return `${r.payment.words} — ${c.contractorName}.${r.stage ? ` ${r.stage}` : ""}`;
                          })
                        }
                        data-subs-release-send
                      >
                        {busy === "release" ? "Recording…" : "Record the release"}
                      </button>
                      <button type="button" className="bps-btn bps-btn--ghost" onClick={() => setReleasing(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className={h.card} aria-label="Invoices" data-subs-invoices>
        <div className={h.head}>
          <h3 className={h.title}>Invoices</h3>
          <span className={h.headSub}>
            <b>{t.toReview}</b> to review · {usd(t.owed)} approved and unpaid
          </span>
          {canManage ? (
            <div className={h.acts}>
              <button type="button" className={h.btnSm} onClick={() => setEntering(true)} disabled={!quotes.some((q) => q.status === "AWARDED" || q.status === "INVOICED")} data-subs-invoice-enter>
                + Invoice
              </button>
            </div>
          ) : null}
        </div>
        {read.invoices.length ? (
          <div className={s.table}>
            {read.invoices.map((x) => (
              <div key={x.id} className={`${s.row} ${s.contractRow}`} data-subs-invoice data-subs-invoice-no={x.number} data-subs-invoice-status={x.status}>
                <div className={s.name}>
                  <button type="button" className={s.linkBtn} onClick={() => setOpenId(x.id)} data-subs-invoice-open>
                    {invoiceNo(x.number)} · {x.contractorName}
                  </button>
                  <div className={s.mono}>
                    {x.invoiceNumber ? `#${x.invoiceNumber} · ` : ""}
                    {x.milestoneName ?? x.stageName ?? "the work"} · {shortDay(x.receivedAt)}
                    {x.source === "EMAIL" ? " · by email" : x.source === "OFFICE" ? " · entered by the office" : ""}
                    {x.payLink ? ` · has a Pay button${x.payLink.site ? ` (${x.payLink.site})` : ""}` : ""}
                  </div>
                </div>
                <div className={s.amt}>
                  {x.amount != null ? usd(x.amount) : "amount to confirm"}
                  {x.paid || x.held ? <div className={s.mono}>{usd(x.paid)} paid{x.held ? ` · ${usd(x.held)} held` : ""}</div> : null}
                </div>
                <div>
                  <span className={`${s.pill} ${tone(x.status)}`}>{INVOICE_LABEL[invoiceStatusOf(x.status)]}</span>
                  {x.flags.length && (x.status === "RECEIVED" || x.status === "APPROVED") ? (
                    <span className={`${s.pill} ${s.pillLate}`} data-subs-invoice-flagcount>
                      {x.flags.length} to check
                    </span>
                  ) : null}
                  {x.document && x.reviewStatus !== "NONE" && x.status === "RECEIVED" ? <div className={s.muted} style={{ fontSize: 12.5, marginTop: 2 }}>{REVIEW_LABEL[reviewStatusOf(x.reviewStatus)]}</div> : null}
                </div>
                <div className={h.stageActs}>
                  <button type="button" className={canManage && x.status === "APPROVED" ? h.btnPrimary : h.btnSm} onClick={() => { setPanelNews(null); setOpenId(x.id); }} data-subs-invoice-open-btn>
                    {canManage && x.status === "APPROVED" ? "Pay" : "Open"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className={h.empty}>No invoices yet — subs send them from their signed contract&apos;s page, by email, or you enter one with + Invoice.</p>
        )}
      </section>

      <InvoiceSheet
        key={open ? `${open.id}:${open.status}` : "none"}
        invoice={open}
        stage={open?.stageId ? (read.stages[open.stageId] ?? null) : null}
        contracts={contracts}
        canManage={canManage}
        ramp={ramp}
        connected={connected}
        cardPay={cardPay}
        projectId={projectId}
        news={open && panelNews?.id === open.id ? panelNews : null}
        setNews={(words, err = false) => setPanelNews(open && words ? { id: open.id, words, err } : null)}
        onClose={() => { setOpenId(null); setPanelNews(null); }}
        onNote={onNote}
        refresh={refresh}
      />
      <EnterSheet open={entering} quotes={quotes} contracts={contracts} projectId={projectId} onClose={() => setEntering(false)} onDone={(row) => { setEntering(false); setOpenId(row.id); onNote(`${invoiceNo(row.number)} entered — check it, then approve it.`); refresh(); }} />
    </>
  );
}

function InvoiceSheet({
  invoice,
  stage,
  contracts,
  canManage,
  ramp,
  connected,
  cardPay,
  projectId,
  news,
  setNews,
  onClose,
  onNote,
  refresh,
}: {
  invoice: InvoiceRow | null;
  stage: InvoiceStage | null;
  contracts: ContractRow[];
  canManage: boolean;
  ramp: boolean;
  connected: Connected;
  cardPay: CardPayRead;
  projectId: string;
  news: PanelNews | null;
  setNews: (words: string | null, err?: boolean) => void;
  onClose: () => void;
  onNote: (w: string | null) => void;
  refresh: () => void;
}) {
  const x = invoice;
  const [busy, setBusy] = useState<string | null>(null);
  const [viewing, setViewing] = useState<ViewerDoc | null>(null);
  const [edit, setEdit] = useState(() => ({ amount: x?.amount != null ? String(x.amount) : "", invoiceNumber: x?.invoiceNumber ?? "", milestone: x?.milestone != null ? String(x.milestone) : "", issuedAt: x?.issuedAt ?? "", dueAt: x?.dueAt ?? "" }));
  const [showFigures, setShowFigures] = useState(() => x?.status === "RECEIVED");
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [disputing, setDisputing] = useState<string | null>(null);
  const [how, setHow] = useState<PayMethod | null>(null);
  const [waiverOpen, setWaiverOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  // The box where the office pastes the sub's own "Pay now" link: null = closed.
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const [pay, setPay] = useState(() => ({ amount: x?.suggest ? String(x.suggest.amount) : "", held: x?.suggest ? String(x.suggest.held) : "0", reference: "", paidAt: todayIso(), waiverKind: waiverKindFor(false) as WaiverKind, waiver: null as File | null, key: newKey() }));
  const up = useOfficeUpload(projectId);
  const waiverRef = useRef<HTMLInputElement | null>(null);
  const contract = x?.contractId ? (contracts.find((c) => c.id === x.contractId) ?? null) : null;
  const msRows = useMemo(() => (contract ? milestoneAmounts(contract.amount, contract.milestones) : []), [contract]);

  /** A press: its words to the page's note and the panel's — or, as { note, panel }, the whole to the page and the
   *  panel only what its own blocks below do not already say (the stage's words sit in the stage block). */
  async function act(k: string, fn: () => Promise<string | { note: string; panel: string } | null | void>) {
    setBusy(k);
    setNews(null);
    try {
      const words = await fn();
      if (typeof words === "string") {
        onNote(words);
        setNews(words);
      } else if (words && typeof words === "object") {
        onNote(words.note);
        setNews(words.panel);
      }
      refresh();
    } catch (e) {
      setNews(e instanceof Error ? e.message : "That didn't go through.", true);
    } finally {
      setBusy(null);
    }
  }

  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1600);
    } catch {
      setCopied(null);
    }
  }

  if (!x) return <BlueprintSheet open={false} onClose={onClose} />;
  const st = invoiceStatusOf(x.status);
  const editable = canManage && (st === "RECEIVED" || st === "APPROVED") && !x.payments.some((pp) => pp.status === "RECORDED");
  const doc: ViewerDoc | null = x.document ? { id: x.document.id, name: x.document.name, href: `/api/subs/doc/${x.document.id}`, contentType: x.document.contentType, downloadHref: `/api/subs/doc/${x.document.id}?download=1`, meta: `${x.contractorName} · ${invoiceNo(x.number)}${x.document.bytes ? ` · ${docSize(x.document.bytes)}` : ""}` } : null;
  const read = x.read?.read ?? null;
  const empty = readEmptyOf(read);
  const readAmount = readAmountOf(read);
  const flags = st === "RECEIVED" || st === "APPROVED" ? x.flags.filter((f) => f.kind !== "read-empty") : [];
  const came = x.source === "EMAIL" ? "emailed" : x.source === "OFFICE" ? "entered by the office" : "sent from their page";
  const lastPaid = x.payments.filter((pp) => pp.status === "RECORDED").slice(-1)[0] ?? null;
  const toPay = x.suggest?.amount ?? x.left ?? x.amount ?? 0;
  const keptPct = x.retainagePct && x.retainagePct > 0 ? x.retainagePct : null;
  const cant = cantPayWords(connected);
  // Paying by card through JobFlex (lib/subPay): the sub's deposits, and what the card is charged for what is left.
  const deposits = cardPay.off ? null : (cardPay.accounts[x.contractorId] ?? null);
  const cardT = cardTotals(cents(toPay));
  const cardOn = !cardPay.off && cardT.amountCents >= MIN_CARD_CENTS;
  const tone = st === "PAID" ? "paid" : st === "RECEIVED" ? "review" : st === "DISPUTED" ? "disputed" : st === "VOID" ? "void" : "approved";
  const band =
    st === "RECEIVED"
      ? { what: "To review", money: x.amount != null ? usd(x.amount) : "Amount to confirm", sub: "Check it, then approve it — then pay it here." }
      : st === "APPROVED"
        ? { what: "Approved — to pay", money: usd(x.left ?? x.amount ?? 0), sub: x.amount != null && x.left != null && x.left < x.amount ? `left of ${usd(x.amount)}` : `${x.milestoneName ?? x.stageName ?? "the work"}${x.dueAt ? ` · due ${shortDay(x.dueAt)}` : ""}` }
        : st === "PAID"
          ? { what: "Paid in full", money: usd(x.amount ?? x.paid), sub: `${lastPaid ? lastPaid.words : "paid"}${x.held ? ` · ${usd(x.held)} retainage held, paid with the last payment` : ""}` }
          : st === "DISPUTED"
            ? { what: "Questioned", money: x.amount != null ? usd(x.amount) : "—", sub: x.disputeReason ?? "The sub was told what is wrong." }
            : { what: "Void", money: x.amount != null ? usd(x.amount) : "—", sub: x.voidReason ?? "Not counted." };
  const steps: Array<{ key: string; label: string; cap: string; state: "done" | "now" | "next" }> = [
    { key: "in", label: "Received", cap: `${shortDay(x.receivedAt)} · ${came}`, state: "done" },
    { key: "ok", label: "Approved", cap: x.approvedAt ? shortDay(x.approvedAt) : st === "RECEIVED" ? "your check" : "—", state: st === "RECEIVED" ? "now" : st === "APPROVED" || st === "PAID" ? "done" : "next" },
    { key: "paid", label: "Paid", cap: st === "PAID" ? (lastPaid ? shortDay(lastPaid.paidAt) : "yes") : x.paid > 0 ? `${usd(x.paid)} so far` : "—", state: st === "PAID" ? "done" : st === "APPROVED" ? "now" : "next" },
  ];
  if (stage) steps.push({ key: "stage", label: "Stage", cap: `${stage.name} · ${stage.status === "DONE" ? "closed" : "open"}`, state: stage.status === "DONE" ? "done" : st === "PAID" && stage.next.kind === "close" ? "now" : "next" });
  const showStage = !!stage && stage.next.kind !== "none" && (st === "PAID" || stage.next.kind === "close" || stage.next.kind === "closed");
  const badge = x.document ? fileBadge(x.document) : null;
  const payAmount = num(pay.amount) || 0;

  return (
    <>
      <BlueprintSheet open onClose={() => busy === null && onClose()} title={`${invoiceNo(x.number)} · ${x.contractorName}`} description={`${x.invoiceNumber ? `Their #${x.invoiceNumber} · ` : ""}${x.milestoneName ?? x.stageName ?? "the work"}${x.contractNumber ? ` · ${contractNo(x.contractNumber)}` : ""}`} width="min(640px, 100%)">
        <div className={h.w}>
          <div className={p.pp} data-tone={tone} data-subs-invoice-sheet data-subs-invoice-sheet-status={x.status}>
            {/* Where it is. */}
            <div className={p.band} data-subs-invoice-band>
              <div className={p.bandTop}>
                <span className={p.bandWhat}>{band.what}</span>
                <span className={p.bandSub}>{band.sub}</span>
              </div>
              <span className={p.bandMoney} data-subs-invoice-money>{band.money}</span>
              <ol className={p.steps} style={{ ["--n" as string]: String(steps.length) } as CSSProperties}>
                {steps.map((t) => (
                  <li key={t.key} className={p.step} data-state={t.state} data-subs-invoice-step={t.key}>
                    <span className={p.stepBar} />
                    <span className={p.stepLabel}>{t.label}</span>
                    <span className={p.stepCap}>{t.cap}</span>
                  </li>
                ))}
              </ol>
            </div>

            {news ? (
              <p className={p.news} data-kind={news.err ? "err" : undefined} role="status" data-subs-invoice-news>
                {news.words}
              </p>
            ) : null}

            {/* Their file, and what the AI read in it. */}
            {x.document && doc && badge ? (
              <div className={p.doc} data-kind={empty ? "empty" : undefined} data-subs-invoice-file>
                <div className={p.docTop}>
                  <span className={p.docIcon} data-kind={badge.pic ? "pic" : undefined} aria-hidden="true">
                    {badge.text}
                  </span>
                  <div className={p.docMain}>
                    <span className={p.label}>Their invoice</span>
                    <button type="button" className={p.docName} onClick={() => setViewing(doc)} data-subs-invoice-file-name>
                      {x.document.name}
                    </button>
                    <span className={p.docMeta}>
                      {[x.document.bytes ? docSize(x.document.bytes) : null, `${came} ${shortDay(x.receivedAt)}`].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                  <button type="button" className={p.docOpen} onClick={() => setViewing(doc)} data-subs-invoice-doc>
                    Open
                  </button>
                </div>
                {x.reviewStatus === "PENDING" ? (
                  <div className={p.read} data-kind="reading" data-subs-invoice-read="reading">
                    <span className={p.readWords}>The AI is reading it…</span>
                  </div>
                ) : x.reviewStatus === "FAILED" ? (
                  <div className={p.read} data-kind="failed" data-subs-invoice-read="failed">
                    <span className={p.readWords}>It could not be read{x.readError ? ` — ${x.readError}` : ""}. Open it and check the amount yourself.</span>
                    {canManage && (st === "RECEIVED" || st === "APPROVED") ? (
                      <button type="button" className={p.btn} disabled={busy !== null} onClick={() => void act("reread", async () => { const o = await readSubInvoiceNow(x.id); return o.ok ? "Read again." : (o.error ?? "It could not be read."); })} data-subs-invoice-reread>
                        {busy === "reread" ? "Reading…" : "Read it again"}
                      </button>
                    ) : null}
                  </div>
                ) : read && empty ? (
                  <div className={p.read} data-kind="empty" data-subs-invoice-read="empty">
                    <span className={p.readWords}>
                      <b>The AI found no amount in it</b> — it reads as: “{empty.replace(/[.\s]+$/, "")}.”{st === "RECEIVED" || st === "APPROVED" ? ` Open it before you pay${x.amount != null ? ` the ${usd(x.amount)} they typed` : ""}.` : ""}
                    </span>
                    {canManage && (st === "RECEIVED" || st === "APPROVED") ? (
                      <button type="button" className={p.btn} disabled={busy !== null} onClick={() => void act("reread", async () => { const o = await readSubInvoiceNow(x.id); return o.ok ? "Read again." : (o.error ?? "It could not be read."); })} data-subs-invoice-reread>
                        {busy === "reread" ? "Reading…" : "Read it again"}
                      </button>
                    ) : null}
                  </div>
                ) : read ? (
                  <div className={p.read} data-subs-invoice-read="read">
                    <span className={p.readWords}>
                      The AI read <b>{invoiceReadSummary(read) || "it"}</b>
                      {readAmount != null && x.amount != null ? (Math.abs(readAmount - x.amount) < 0.51 ? " — the same as the amount on it." : ` — ${usd(x.amount)} is on it; check which is right.`) : "."}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className={p.cant} data-subs-invoice-nofile>
                No file with it — {x.source === "PORTAL" ? "they typed the amount on their page." : x.source === "EMAIL" ? "it came as an email." : "the amount was typed in."}
                {x.payLink ? (
                  <>
                    {" "}
                    <a href={x.payLink.url} target="_blank" rel="noopener noreferrer" className={h.link} style={{ textDecoration: "underline" }} data-subs-invoice-nofile-link>
                      See it on their {x.payLink.site ?? x.payLink.host} page ↗
                    </a>
                  </>
                ) : null}
              </p>
            )}

            {flags.length ? (
              <section className={p.section} data-subs-invoice-flags>
                <span className={p.label}>To check</span>
                <ul className={p.flags}>
                  {flags.map((f, i) => (
                    <li key={i} className={p.flag} data-subs-invoice-flag={f.kind}>
                      {f.text}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* To review: the figures open, then Approve. */}
            {editable && showFigures ? (
              <section className={p.section} data-subs-invoice-edit>
                <div className={p.sectionHead}>
                  <span className={p.label}>The figures</span>
                  {st !== "RECEIVED" ? (
                    <button type="button" className={`${p.btn} ${p.btnQuiet}`} onClick={() => setShowFigures(false)}>
                      Hide
                    </button>
                  ) : null}
                </div>
                <div className={p.fields}>
                  <label className={p.field}>
                    <span className={h.lab}>Amount $</span>
                    <input className={h.input} inputMode="decimal" value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} data-subs-invoice-amount />
                  </label>
                  <label className={p.field}>
                    <span className={h.lab}>Their invoice #</span>
                    <input className={h.input} value={edit.invoiceNumber} maxLength={60} onChange={(e) => setEdit({ ...edit, invoiceNumber: e.target.value })} data-subs-invoice-number />
                  </label>
                  <label className={p.field}>
                    <span className={h.lab}>Invoice date</span>
                    <input className={h.input} type="date" value={edit.issuedAt} onChange={(e) => setEdit({ ...edit, issuedAt: e.target.value })} />
                  </label>
                  <label className={p.field}>
                    <span className={h.lab}>Due</span>
                    <input className={h.input} type="date" value={edit.dueAt} onChange={(e) => setEdit({ ...edit, dueAt: e.target.value })} data-subs-invoice-due />
                  </label>
                </div>
                {msRows.length ? (
                  <label className={p.field}>
                    <span className={h.lab}>The payment of the schedule it bills</span>
                    <select className={h.input} value={edit.milestone} onChange={(e) => setEdit({ ...edit, milestone: e.target.value })} data-subs-invoice-milestone>
                      <option value="">Not one payment of the schedule</option>
                      {msRows.map((m, i) => (
                        <option key={i} value={String(i)}>
                          {m.name} · {m.pct}% · {usd(m.amount)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <div className={p.acts}>
                  <button
                    type="button"
                    className={p.btn}
                    disabled={busy !== null}
                    onClick={() =>
                      void act("save", async () => {
                        await editSubInvoice({ invoiceId: x.id, amount: edit.amount.trim() ? num(edit.amount) : null, invoiceNumber: edit.invoiceNumber.trim() || null, milestone: edit.milestone === "" ? null : Number(edit.milestone), issuedAt: edit.issuedAt || null, dueAt: edit.dueAt || null });
                        return `${invoiceNo(x.number)} saved.`;
                      })
                    }
                    data-subs-invoice-save
                  >
                    {busy === "save" ? "Saving…" : "Save the figures"}
                  </button>
                </div>
              </section>
            ) : null}

            {canManage && st === "RECEIVED" ? (
              <div className={p.acts}>
                <button
                  type="button"
                  className={`${p.btn} ${p.btnPay}`}
                  disabled={busy !== null || x.amount == null}
                  title={x.amount == null ? "Confirm the amount first — use the AI's read, or type it." : undefined}
                  onClick={() => {
                    // Flags show first; with any, Approve asks once more.
                    if (flags.length && !confirmApprove) {
                      setConfirmApprove(true);
                      return;
                    }
                    void act("approve", async () => {
                      await approveSubInvoice(x.id);
                      return `${invoiceNo(x.number)} approved — ${x.amount != null ? usd(x.amount) : ""} to pay.`;
                    });
                  }}
                  data-subs-invoice-approve
                >
                  {busy === "approve" ? "Approving…" : flags.length && confirmApprove ? "Approve anyway" : "Approve"}
                </button>
                <button type="button" className={p.btn} disabled={busy !== null} onClick={() => setDisputing("")} data-subs-invoice-dispute>
                  Question it
                </button>
                <button type="button" className={`${p.btn} ${p.btnQuiet}`} disabled={busy !== null} onClick={() => void act("void", async () => { await voidSubInvoice({ invoiceId: x.id, reason: null }); onClose(); return `${invoiceNo(x.number)} voided.`; })} data-subs-invoice-void>
                  Void
                </button>
              </div>
            ) : null}
            {disputing !== null ? (
              <div className={p.section} data-subs-invoice-dispute-form>
                <textarea className={h.input} rows={2} maxLength={500} value={disputing} onChange={(e) => setDisputing(e.target.value)} placeholder="What is wrong — the sub reads it (the rough-in is not done yet; the amount is above the payment)." data-subs-invoice-dispute-reason />
                <div className={p.acts}>
                  <button type="button" className={`${p.btn} ${p.btnRamp}`} disabled={busy !== null || !disputing.trim()} onClick={() => void act("dispute", async () => { await disputeSubInvoice({ invoiceId: x.id, reason: disputing.trim() }); setDisputing(null); return `${x.contractorName} was told what is wrong with ${invoiceNo(x.number)}.`; })} data-subs-invoice-dispute-send>
                    Send to the sub
                  </button>
                  <button type="button" className={p.btn} onClick={() => setDisputing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}

            {/* PAY: Ramp when connected; else (or as well) the payment made outside JobFlex, one tap on how. */}
            {canManage && st === "APPROVED" ? (
              <section className={p.pay} data-subs-pay-form>
                <div className={p.payHead}>
                  <span className={p.payTitle}>Pay {x.contractorName}</span>
                  <span className={p.payAmount} data-subs-pay-total>
                    {usd(toPay)}
                  </span>
                </div>
                <span className={p.payNote}>
                  {invoiceNo(x.number)}
                  {x.milestoneName ? ` · ${x.milestoneName}` : ""}
                  {x.suggest && x.suggest.held > 0 ? ` · ${usd(x.suggest.held)} retainage kept back (${keptPct ?? ""}% under ${x.contractNumber ? contractNo(x.contractNumber) : "the contract"})` : ""}
                </span>
                {/* ON THEIR OWN INVOICE PAGE (2026-11-20, lib/subPay/payLink — owner: "an invoice from QuickBooks with the
                    button Pay Now … can I just put my card info and pay it?"): the sub's own pay link — found in their
                    email or PDF on a payment site JobFlex knows, or pasted here — opened in one click; the card is typed
                    on their page (no app can type it there), and the payment is marked here in one more. */}
                {x.payLink
                  ? (() => {
                      const link = x.payLink;
                      const lw = payLinkWords(x.contractorName, link);
                      const where = link.site ?? link.host;
                      const mark = (method: PayMethod) =>
                        void act(`linkpaid:${method}`, async () => {
                          const r = await recordSubPayment({ invoiceId: x.id, amount: toPay, held: x.suggest?.held ?? 0, method, reference: `on their ${where} page`.slice(0, 60), paidAt: todayIso(), waiverKind: null, waiverFile: null, note: null, key: pay.key });
                          setPay((cur) => ({ ...cur, key: newKey() }));
                          if (r.duplicate) return "That payment was recorded already.";
                          const paid = `${r.payment.words} — ${x.contractorName}${r.email === "sent" ? ", who was emailed" : ""}.`;
                          return { note: `${paid}${r.stage ? ` ${r.stage}` : ""}`, panel: paid };
                        });
                      return (
                        <div className={p.way} data-kind={link.known ? undefined : "caution"} data-subs-pay-way="link" data-subs-pay-link={link.known ? "known" : "unknown"}>
                          <div className={p.wayWords}>
                            <span className={p.wayName}>
                              Pay on their invoice page <small data-tone={link.known ? undefined : "caution"}>{lw.tag}</small>
                            </span>
                            <span className={p.wayHow} data-subs-pay-link-words>
                              {lw.words}
                            </span>
                          </div>
                          <div className={p.acts}>
                            <a className={`${p.btn} ${p.btnPay}`} href={link.url} target="_blank" rel="noopener noreferrer" data-subs-pay-link-open>
                              {lw.button} ↗
                            </a>
                            <button type="button" className={`${p.btn} ${p.btnRamp}`} disabled={busy !== null} onClick={() => mark("CARD")} data-subs-pay-link-paid="CARD">
                              {busy === "linkpaid:CARD" ? "Recording…" : `Paid there — mark ${usd(toPay)} paid`}
                            </button>
                            <button type="button" className={`${p.btn} ${p.btnQuiet}`} disabled={busy !== null} onClick={() => mark("ACH")} data-subs-pay-link-paid="ACH">
                              I paid by bank there
                            </button>
                            <button type="button" className={`${p.btn} ${p.btnQuiet}`} disabled={busy !== null} onClick={() => void act("linkdrop", async () => { const r = await removeSubPayLink(x.id); if (!r.ok) throw new Error(r.error); return r.words; })} data-subs-pay-link-remove>
                              Remove the link
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  : null}
                {/* BY CARD THROUGH JOBFLEX (2026-11-20, lib/subPay): the sub set up deposits once → Pay $X by card (Stripe's
                    page; the payment records itself); not yet → the setup link, by email or copied. */}
                {cardOn ? (
                  <div className={p.way} data-subs-pay-way="card" data-subs-pay-card={deposits?.status ?? "NONE"}>
                    <div className={p.wayWords}>
                      <span className={p.wayName}>
                        Pay by card <small>{deposits?.status === "READY" ? "ready" : "set up once"}</small>
                      </span>
                      <span className={p.wayHow} data-subs-pay-card-words>
                        {deposits?.status === "READY" ? cardChargeWords(x.contractorName, cardT, deposits.to) : depositsWords(x.contractorName, deposits, deposits?.linkSentAt ? shortDay(deposits.linkSentAt) : null)}
                      </span>
                    </div>
                    {deposits?.status === "READY" ? (
                      <button
                        type="button"
                        className={`${p.btn} ${p.btnPay}`}
                        disabled={busy !== null}
                        onClick={() =>
                          void act("card", async () => {
                            // From the phone's page Stripe sends them back to the phone's page.
                            const r = await paySubByCard(x.id, window.location.pathname.startsWith("/mobile-"));
                            if (!r.ok) throw new Error(r.error);
                            window.location.assign(r.url);
                            return null;
                          })
                        }
                        data-subs-pay-card-go
                      >
                        {busy === "card" ? "Opening the card page…" : `Pay ${money(cardT.totalCents)} by card`}
                      </button>
                    ) : (
                      <div className={p.acts}>
                        <button type="button" className={`${p.btn} ${p.btnRamp}`} disabled={busy !== null} onClick={() => void act("cardmail", async () => { const r = await emailSubDepositsLink(x.id); if (!r.ok) throw new Error(`${r.error}${r.link ? ` The link: ${r.link}` : ""}`); return r.words; })} data-subs-pay-card-email>
                          {busy === "cardmail" ? "Sending…" : deposits?.linkSentAt ? "Email the link again" : "Email them the setup link"}
                        </button>
                        <button
                          type="button"
                          className={p.btn}
                          disabled={busy !== null}
                          onClick={() =>
                            void act("cardcopy", async () => {
                              const r = await subDepositsLink(x.id);
                              if (!r.ok) throw new Error(r.error);
                              try {
                                await navigator.clipboard.writeText(r.link);
                                return `The setup link is copied — text it to ${x.contractorName}: ${r.link}`;
                              } catch {
                                return `Send ${x.contractorName} this link: ${r.link}`;
                              }
                            })
                          }
                          data-subs-pay-card-copy
                        >
                          Copy the link
                        </button>
                        {deposits && deposits.status !== "NONE" ? (
                          <button type="button" className={`${p.btn} ${p.btnQuiet}`} disabled={busy !== null} onClick={() => void act("cardcheck", async () => { const r = await checkSubDeposits(x.id); if (!r.ok) throw new Error(r.error); return r.words; })} data-subs-pay-card-check>
                            {busy === "cardcheck" ? "Checking…" : "Check again"}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : null}
                {ramp ? (
                  x.rampBillId ? (
                    <div className={p.way} data-subs-pay-ramp-sent>
                      <div className={p.wayWords}>
                        <span className={p.wayName}>In Ramp&apos;s Bill Pay</span>
                        <span className={p.wayHow}>Ramp pays them; the payment is recorded here when it does.</span>
                      </div>
                    </div>
                  ) : (
                    <div className={p.way} data-subs-pay-way="ramp">
                      <div className={p.wayWords}>
                        <span className={p.wayName}>
                          Ramp Bill Pay <small>connected</small>
                        </span>
                        <span className={p.wayHow}>Ramp sends the money by ACH or check; it is recorded here when Ramp pays.</span>
                      </div>
                      <button type="button" className={`${p.btn} ${p.btnRamp}`} disabled={busy !== null} onClick={() => void act("ramp", async () => { const r = await sendSubInvoiceToRamp(x.id); if (!r.ok) throw new Error(r.error); return `${invoiceNo(x.number)} is in Ramp's Bill Pay — the payment is recorded here when Ramp pays.${r.warning ? ` ${r.warning}` : ""}`; })} data-subs-pay-ramp>
                        {busy === "ramp" ? "Sending…" : `Pay ${usd(toPay)} with Ramp`}
                      </button>
                    </div>
                  )
                ) : null}

                <div className={p.section}>
                  <span className={p.label}>{ramp || cardOn || x.payLink ? "Or paid another way? Pick how" : "Paid it? Pick how"}</span>
                  <div className={p.chips} role="group" aria-label="How it was paid">
                    {PAY_CHOICES.map((m) => (
                      <button key={m} type="button" className={p.chip} aria-pressed={how === m} onClick={() => setHow(how === m ? null : m)} data-subs-pay-how={m}>
                        {CHOICE_LABEL[m]}
                      </button>
                    ))}
                  </div>
                </div>

                {how ? (
                  <div className={p.section} data-subs-pay-details={how}>
                    <div className={p.fields}>
                      <label className={p.field}>
                        <span className={h.lab}>Paid $</span>
                        <input className={h.input} inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} data-subs-pay-amount />
                      </label>
                      <label className={p.field}>
                        <span className={h.lab}>Paid on</span>
                        <input className={h.input} type="date" value={pay.paidAt} onChange={(e) => setPay({ ...pay, paidAt: e.target.value })} data-subs-pay-date />
                      </label>
                      <label className={p.field}>
                        <span className={h.lab}>{REFERENCE_LABEL[how]}</span>
                        <input className={h.input} value={pay.reference} maxLength={60} onChange={(e) => setPay({ ...pay, reference: e.target.value })} data-subs-pay-reference />
                      </label>
                      {keptPct || num(pay.held) > 0 ? (
                        <label className={p.field}>
                          <span className={h.lab}>Retainage kept $</span>
                          <input className={h.input} inputMode="decimal" value={pay.held} onChange={(e) => setPay({ ...pay, held: e.target.value })} data-subs-pay-held />
                        </label>
                      ) : null}
                    </div>
                    {waiverOpen ? (
                      <div className={p.fields}>
                        <label className={p.field}>
                          <span className={h.lab}>Their lien waiver</span>
                          <select className={h.input} value={pay.waiverKind} onChange={(e) => setPay({ ...pay, waiverKind: e.target.value as WaiverKind })} aria-label="Kind of waiver">
                            {WAIVER_KINDS.map((k) => (
                              <option key={k} value={k}>
                                {WAIVER_LABEL[k]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className={p.field}>
                          <span className={h.lab}>The file</span>
                          <input ref={waiverRef} type="file" accept={DOC_ACCEPT} style={{ display: "none" }} onChange={(e) => setPay({ ...pay, waiver: e.target.files?.[0] ?? null })} data-subs-pay-waiver-input />
                          <button type="button" className={p.btn} onClick={() => waiverRef.current?.click()} data-subs-pay-waiver-pick>
                            {pay.waiver ? `${pay.waiver.name} — change` : "+ Attach the waiver"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className={p.acts}>
                        <button type="button" className={`${p.btn} ${p.btnQuiet}`} onClick={() => setWaiverOpen(true)} data-subs-pay-waiver-open>
                          + Their lien waiver (optional)
                        </button>
                      </div>
                    )}
                    <div className={p.acts}>
                      <button
                        type="button"
                        className={`${p.btn} ${p.btnPay}`}
                        disabled={busy !== null || !(payAmount > 0 || num(pay.held) > 0) || (how === "OTHER" && !pay.reference.trim())}
                        title={how === "OTHER" && !pay.reference.trim() ? "Say how it was paid." : undefined}
                        onClick={() =>
                          void act("pay", async () => {
                            const waiverFile = pay.waiver ? await up.up(pay.waiver) : null;
                            const r = await recordSubPayment({ invoiceId: x.id, amount: payAmount, held: num(pay.held) || 0, method: how, reference: pay.reference.trim() || null, paidAt: pay.paidAt, waiverKind: waiverFile ? pay.waiverKind : null, waiverFile, note: null, key: pay.key });
                            setPay((cur) => ({ ...cur, key: newKey(), waiver: null }));
                            if (r.duplicate) return "That payment was recorded already.";
                            const paid = `${r.payment.words} — ${x.contractorName}${r.email === "sent" ? ", who was emailed" : ""}.`;
                            return { note: `${paid}${r.stage ? ` ${r.stage}` : ""}`, panel: paid };
                          })
                        }
                        data-subs-pay-send
                      >
                        {busy === "pay" ? (up.pct != null ? `Uploading… ${up.pct}%` : "Recording…") : `Mark ${usd(payAmount)} paid`}
                      </button>
                      <span className={p.payNote}>Records it here, puts the cost on the budget, and tells {x.contractorName}.</span>
                    </div>
                  </div>
                ) : null}

                {!x.payLink ? (
                  linkDraft === null ? (
                    <div className={p.acts}>
                      <button type="button" className={`${p.btn} ${p.btnQuiet}`} onClick={() => setLinkDraft("")} data-subs-pay-link-add>
                        + Their invoice has a Pay Now button? Paste its link
                      </button>
                    </div>
                  ) : (
                    <div className={p.section} data-subs-pay-link-form>
                      <label className={p.field}>
                        <span className={h.lab}>Their Pay Now link</span>
                        <input className={h.input} inputMode="url" placeholder="https://…" value={linkDraft} maxLength={2000} onChange={(e) => setLinkDraft(e.target.value)} data-subs-pay-link-input />
                      </label>
                      <span className={p.payNote}>In their invoice email, right-click the Pay button, choose Copy link address, and paste it here. JobFlex then opens their page from this box.</span>
                      <div className={p.acts}>
                        <button type="button" className={`${p.btn} ${p.btnRamp}`} disabled={busy !== null || !linkDraft.trim()} onClick={() => void act("linksave", async () => { const r = await saveSubPayLink(x.id, linkDraft.trim()); if (!r.ok) throw new Error(r.error); setLinkDraft(null); return r.words; })} data-subs-pay-link-save>
                          {busy === "linksave" ? "Saving…" : "Save the link"}
                        </button>
                        <button type="button" className={p.btn} onClick={() => setLinkDraft(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )
                ) : null}

                {x.contractorEmail || x.contractorPhone || read?.remitTo ? (
                  <div className={p.to} data-subs-pay-to>
                    <span className={p.label}>Pay to</span>
                    <div className={p.toLine}>
                      <span>
                        <b>{x.contractorName}</b>
                      </span>
                    </div>
                    {x.contractorEmail ? (
                      <div className={p.toLine}>
                        <span>{x.contractorEmail}</span>
                        <button type="button" className={p.copy} onClick={() => void copy("email", x.contractorEmail!)} data-subs-pay-copy="email">
                          {copied === "email" ? "Copied" : "Copy"}
                        </button>
                      </div>
                    ) : null}
                    {x.contractorPhone ? (
                      <div className={p.toLine}>
                        <span>{x.contractorPhone}</span>
                        <button type="button" className={p.copy} onClick={() => void copy("phone", x.contractorPhone!)} data-subs-pay-copy="phone">
                          {copied === "phone" ? "Copied" : "Copy"}
                        </button>
                      </div>
                    ) : null}
                    {read?.remitTo ? (
                      <div className={p.toLine}>
                        <span>Remit to, on their invoice: {read.remitTo}</span>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {(!cardOn && (cant || cardPay.off)) || !ramp ? (
                  <p className={p.cant} data-subs-pay-cant>
                    {!cardOn && cant ? `${cant} ` : ""}
                    {!cardOn && cardPay.off ? `${cardPay.off} ` : ""}
                    {!ramp ? (
                      <>
                        {cardOn ? "Ramp can pay subs by ACH or check too — connect it in " : "To pay subs by ACH or check from here, connect Ramp in "}
                        <a href="/dashboard/settings?sub=ramp" className={h.link} style={{ textDecoration: "underline" }}>
                          Settings → Integrations → Ramp
                        </a>
                        .
                      </>
                    ) : !cardOn ? (
                      "Ramp is the one that pays subs."
                    ) : null}
                  </p>
                ) : null}
                {/* For JobFlex's own operator only (a platform admin): the server setting that keeps cards off. */}
                {cardPay.operatorNote ? (
                  <p className={p.cant} style={{ fontFamily: "var(--font-mono)", fontSize: 11.5 }} data-subs-pay-operator>
                    {cardPay.operatorNote}
                  </p>
                ) : null}
              </section>
            ) : null}

            {/* After the money: the stage, and its money against its budget. */}
            {showStage && stage ? (
              <section className={p.stage} data-kind={stage.next.kind} data-subs-invoice-stage={stage.next.kind}>
                <span className={p.label}>The stage · {stage.name}</span>
                {stage.next.words ? (
                  <span className={p.stageWords} data-subs-invoice-stage-words>
                    {stage.next.kind === "closed" ? "✓ " : ""}
                    {stage.next.words}
                  </span>
                ) : null}
                {stage.next.money ? (
                  <span className={p.stageMoney} data-subs-invoice-stage-money>
                    {stage.next.money}
                  </span>
                ) : null}
                {canManage && stage.next.kind === "close" ? (
                  <div className={p.acts}>
                    <button type="button" className={`${p.btn} ${p.btnPay}`} disabled={busy !== null} onClick={() => void act("close", async () => { const r = await closeStageWhenPaid(stage.id); if (!r.ok) throw new Error(r.error); return r.words; })} data-subs-invoice-stage-close>
                      {busy === "close" ? "Closing…" : `Close ${stage.name}`}
                    </button>
                  </div>
                ) : null}
              </section>
            ) : null}

            {x.payments.length ? (
              <section className={p.section} data-subs-invoice-payments>
                <span className={p.label}>Payments on it</span>
                {x.payments.map((pp) => (
                  <PaymentLine key={pp.id} p={pp} canManage={canManage} projectId={projectId} busy={busy} act={act} />
                ))}
              </section>
            ) : null}

            {editable && !showFigures ? (
              <div className={p.acts}>
                <button type="button" className={`${p.btn} ${p.btnQuiet}`} onClick={() => setShowFigures(true)} data-subs-invoice-edit-open>
                  Edit the figures
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </BlueprintSheet>
      <DocViewer doc={viewing} onClose={() => setViewing(null)} side={x.read ? <InvoiceReadPanel invoice={x} canManage={canManage} busy={busy} act={act} /> : undefined} />
    </>
  );
}

function InvoiceReadPanel({ invoice, canManage, busy, act }: { invoice: InvoiceRow; canManage: boolean; busy: string | null; act: (k: string, fn: () => Promise<string | null | void>) => Promise<void> }) {
  const r = invoice.read!.read;
  const fig = (label: string, f: { value: number | null; source: string | null }) => (
    <div className={s.fact}>
      <dt className={s.factLbl}>{label}</dt>
      <dd className={s.factVal}>
        {f.value != null ? usd(f.value) : "—"}
        {f.source ? <div className={s.muted} style={{ fontSize: 11.5, fontWeight: 400 }}>“{f.source}”</div> : null}
      </dd>
    </div>
  );
  return (
    <div className={h.w}>
      <div className={h.form} data-invoice-read>
        <span className={h.lab}>What the AI read · {REVIEW_LABEL[reviewStatusOf(invoice.reviewStatus)]}</span>
        <p className={s.muted} style={{ margin: 0, fontSize: 13 }}>{r.about}</p>
        <dl className={s.facts}>
          {fig("Amount due", r.amountDue)}
          {r.subtotal.value != null ? fig("Subtotal", r.subtotal) : null}
          {r.retainage.value != null ? fig("Retainage", r.retainage) : null}
          {r.previouslyPaid.value != null ? fig("Paid before", r.previouslyPaid) : null}
          <div className={s.fact}>
            <dt className={s.factLbl}>Number · dates</dt>
            <dd className={s.factVal}>
              {r.invoiceNumber ? `#${r.invoiceNumber.replace(/^#/, "")}` : "—"}
              {r.date ? ` · ${r.date}` : ""}
              {r.dueDate ? ` · due ${r.dueDate}` : ""}
            </dd>
          </div>
          {r.period ? (
            <div className={s.fact}>
              <dt className={s.factLbl}>Bills</dt>
              <dd className={s.factVal}>{r.period}</dd>
            </div>
          ) : null}
        </dl>
        {r.flags.length ? (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }} data-invoice-read-flags>
            {r.flags.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        ) : null}
        {canManage && invoice.status === "RECEIVED" ? (
          <div className={h.stageActs} style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
            <button type="button" className="bps-btn bps-btn--primary" disabled={busy !== null || readAmountOf(r) == null} onClick={() => void act("use", async () => { await adoptSubInvoiceRead(invoice.id); return `The AI's figures are on ${invoiceNo(invoice.number)}.`; })} data-invoice-read-use>
              Use these
            </button>
            <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={() => void act("reject", async () => { await setAsideSubInvoiceRead(invoice.id); return "The read is set aside — type the figures."; })} data-invoice-read-reject>
              Not right
            </button>
            <button type="button" className="bps-btn bps-btn--ghost" disabled={busy !== null} onClick={() => void act("reread", async () => { const o = await readSubInvoiceNow(invoice.id); return o.ok ? "Read again." : (o.error ?? "It could not be read."); })} data-invoice-read-again>
              Read again
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function PaymentLine({ p, canManage, projectId, busy, act }: { p: PaymentRow; canManage: boolean; projectId: string; busy: string | null; act: (k: string, fn: () => Promise<string | null | void>) => Promise<void> }) {
  const ref = useRef<HTMLInputElement | null>(null);
  const up = useOfficeUpload(projectId);
  return (
    <div className={s.row} style={{ gridTemplateColumns: "1fr", padding: "8px 0" }} data-subs-payment data-subs-payment-status={p.status}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
        <span>
          {p.words}
          {p.invoiceNo ? <span className={s.muted}> · {p.invoiceNo}</span> : null}
          {p.status === "VOID" && p.voidReason ? <span className={s.muted}> — {p.voidReason}</span> : null}
        </span>
        {p.status === "RECORDED" && p.amount > 0 ? (
          p.waiver ? (
            <a className={`${s.pill} ${s.pillIn}`} href={`/api/subs/doc/${p.waiver.id}`} target="_blank" rel="noreferrer" data-subs-payment-waiver>
              Waiver{p.waiverKind ? ` · ${WAIVER_LABEL[p.waiverKind].split(",")[0].toLowerCase()}` : ""}
            </a>
          ) : (
            <span className={`${s.pill} ${s.pillWait}`} data-subs-payment-waiver-missing>
              Waiver missing
            </span>
          )
        ) : null}
      </div>
      {canManage && p.status === "RECORDED" ? (
        <div className={h.stageActs} style={{ justifyContent: "flex-start", marginTop: 4 }}>
          {!p.waiver && p.amount > 0 ? (
            <>
              <input ref={ref} type="file" accept={DOC_ACCEPT} style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void act(`waiver:${p.id}`, async () => { const file = await up.up(f); await keepSubWaiver({ paymentId: p.id, kind: p.retainageRelease ? "UNCONDITIONAL_FINAL" : "UNCONDITIONAL_PROGRESS", file }); return "The waiver is kept on the payment."; }); }} data-subs-payment-waiver-input />
              <button type="button" className={h.btnSm} disabled={busy !== null} onClick={() => ref.current?.click()} data-subs-payment-waiver-add>
                {busy === `waiver:${p.id}` ? (up.pct != null ? `Uploading… ${up.pct}%` : "Keeping…") : "+ Waiver"}
              </button>
            </>
          ) : null}
          {!(SELF_RECORDED as readonly string[]).includes(p.method) ? (
            <button type="button" className={h.btnSm} disabled={busy !== null} onClick={() => void act(`voidpay:${p.id}`, async () => { await voidSubPayment({ paymentId: p.id, reason: null }); return "The payment is voided; its expense is off the project."; })} data-subs-payment-void>
              Void
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function EnterSheet({ open, quotes, contracts, projectId, onClose, onDone }: { open: boolean; quotes: QuoteRow[]; contracts: ContractRow[]; projectId: string; onClose: () => void; onDone: (row: InvoiceRow) => void }) {
  const billable = quotes.filter((q) => q.status === "AWARDED" || q.status === "INVOICED");
  const [d, setD] = useState({ quoteId: billable[0]?.id ?? "", amount: "", invoiceNumber: "", milestone: "", issuedAt: todayIso(), file: null as File | null, payLink: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLInputElement | null>(null);
  const up = useOfficeUpload(projectId);
  const q = billable.find((x) => x.id === d.quoteId) ?? billable[0] ?? null;
  const contract = q?.contract?.status === "EXECUTED" ? (contracts.find((c) => c.id === q.contract!.id) ?? null) : null;
  const ms = contract ? milestoneAmounts(contract.amount, contract.milestones) : [];

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      if (!q) throw new Error("Pick the work it bills.");
      const file = d.file ? await up.up(d.file) : null;
      if (!file && !d.amount.trim()) throw new Error("Type the amount, or attach the invoice for the AI to read.");
      const row = await enterSubInvoice({ quoteId: q.id, amount: d.amount.trim() ? num(d.amount) : null, invoiceNumber: d.invoiceNumber.trim() || null, milestone: d.milestone === "" ? null : Number(d.milestone), issuedAt: d.issuedAt || null, dueAt: null, note: null, file, payLink: d.payLink.trim() || null });
      setD({ ...d, amount: "", invoiceNumber: "", milestone: "", file: null, payLink: "" });
      onDone(row);
    } catch (e) {
      setErr(e instanceof DocUploadError || e instanceof Error ? e.message : "That didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <BlueprintSheet open={open} onClose={() => !busy && onClose()} title="Enter an invoice" description="One a sub gave you on paper or by email: the work it bills, the amount (or the PDF for the AI to read), their number.">
      {open ? (
        <div className={h.w}>
          <div className={h.form} data-subs-enter-sheet>
            <label className={h.field}>
              <span className={h.lab}>The work</span>
              <select className={h.input} value={q?.id ?? ""} onChange={(e) => setD({ ...d, quoteId: e.target.value, milestone: "" })} data-subs-enter-quote>
                {billable.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.contractorName} · {x.stageName ?? "the project"}
                    {x.contract?.status === "EXECUTED" ? ` · ${contractNo(x.contract.number)}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {ms.length ? (
              <label className={h.field}>
                <span className={h.lab}>The payment it bills</span>
                <select className={h.input} value={d.milestone} onChange={(e) => setD({ ...d, milestone: e.target.value, amount: e.target.value === "" ? d.amount : String(ms[Number(e.target.value)].amount) })} data-subs-enter-milestone>
                  <option value="">Not one payment of the schedule</option>
                  {ms.map((m, i) => (
                    <option key={i} value={String(i)}>
                      {m.name} · {m.pct}% · {usd(m.amount)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8 }}>
              <input className={h.input} inputMode="decimal" value={d.amount} onChange={(e) => setD({ ...d, amount: e.target.value })} placeholder="Amount $" aria-label="Amount" data-subs-enter-amount />
              <input className={h.input} value={d.invoiceNumber} maxLength={60} onChange={(e) => setD({ ...d, invoiceNumber: e.target.value })} placeholder="Their invoice #" aria-label="Their invoice number" data-subs-enter-number />
              <input className={h.input} type="date" value={d.issuedAt} onChange={(e) => setD({ ...d, issuedAt: e.target.value })} aria-label="Invoice date" />
            </div>
            <input ref={ref} type="file" accept={DOC_ACCEPT} style={{ display: "none" }} onChange={(e) => setD({ ...d, file: e.target.files?.[0] ?? null })} data-subs-enter-file />
            <button type="button" className="bps-btn bps-btn--ghost" onClick={() => ref.current?.click()} data-subs-enter-file-pick>
              {d.file ? `${d.file.name}${d.file.size ? ` · ${docSize(d.file.size)}` : ""} — change` : "+ Attach the invoice (the AI reads it)"}
            </button>
            {/* Their own "Pay now" (2026-11-20, lib/subPay/payLink): the button's link from a QuickBooks, Square or Stripe
                invoice email — the pay box then opens their page in one click. */}
            <label className={h.field}>
              <span className={h.lab}>Their Pay Now link (optional)</span>
              <input className={h.input} inputMode="url" placeholder="https://… — in their email, right-click the Pay button → Copy link address" value={d.payLink} maxLength={2000} onChange={(e) => setD({ ...d, payLink: e.target.value })} data-subs-enter-paylink />
            </label>
            {q?.mailTo ? (
              <p className={h.note} style={{ margin: 0 }} data-subs-enter-forward>
                Or skip the typing: forward their invoice email to <b style={{ overflowWrap: "anywhere" }}>{q.mailTo}</b> — JobFlex files it as {q.contractorName}&apos;s invoice, with its file and its Pay button.{" "}
                <button
                  type="button"
                  className={h.btnSm}
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(q.mailTo!)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false));
                  }}
                  data-subs-enter-forward-copy
                >
                  {copied ? "Copied" : "Copy the address"}
                </button>
              </p>
            ) : null}
            {err ? <p className={h.err}>{err}</p> : null}
            <div className={h.stageActs}>
              <button type="button" className="bps-btn bps-btn--ghost" disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="bps-btn bps-btn--primary" disabled={busy || !q} onClick={() => void save()} data-subs-enter-save>
                {busy ? (up.pct != null ? `Uploading… ${up.pct}%` : "Saving…") : "Enter the invoice"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </BlueprintSheet>
  );
}

/** The Payments tab: every payment on the project with its waiver, newest first. */
export function SubsPayments({ read, canManage, projectId, onNote, refresh }: { read: InvoicesRead; canManage: boolean; projectId: string; onNote: (w: string | null) => void; refresh: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function act(k: string, fn: () => Promise<string | null | void>) {
    setBusy(k);
    onNote(null);
    try {
      const words = await fn();
      if (typeof words === "string") onNote(words);
      refresh();
    } catch (err) {
      onNote(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setBusy(null);
    }
  }
  const t = read.totals;
  return (
    <section className={h.card} aria-label="Payments" data-subs-payments>
      <div className={h.head}>
        <h3 className={h.title}>Payments</h3>
        <span className={h.headSub}>
          <b>{usd(t.paid)}</b> paid · {usd(t.held)} retainage held{t.waiversMissing ? ` · ${t.waiversMissing} waiver${t.waiversMissing === 1 ? "" : "s"} missing` : ""}
        </span>
      </div>
      {read.payments.length ? (
        <div className={s.table} style={{ padding: "0 12px" }}>
          {read.payments.map((p) => (
            <div key={p.id}>
              <div className={s.mono} style={{ paddingTop: 8 }}>{p.contractorName}</div>
              <PaymentLine p={p} canManage={canManage} projectId={projectId} busy={busy} act={act} />
            </div>
          ))}
        </div>
      ) : (
        <p className={h.empty}>No payments yet — approve an invoice, then record what you paid on it.</p>
      )}
    </section>
  );
}

function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`${s.tile} ${warn ? s.tileWarn : ""}`} data-subs-tile={label}>
      <div className={s.tileLbl}>{label}</div>
      <div className={s.tileVal}>{value}</div>
      {sub ? <div className={s.tileSub}>{sub}</div> : null}
    </div>
  );
}
