// Sending an INVOICE for one stage on the rail the office chose — the
// SmartSpace Pro pattern, on JobFlex's own rails: "card" hands the client to
// the hosted checkout (Stripe / Square / Stax, whichever the org has on), "bank"
// mails the org's transfer instructions and shows only those on the portal,
// "any" lets the client pick. The link carries the choice (?pay=&method=),
// the stage is stamped, and an activity line records what went where.
import { db } from "@/lib/db";
import { appBaseUrl } from "@/lib/appUrl";
import { renderEmail } from "@/lib/email/renderEmail";
import { buildInvoice } from "@/lib/email/build/client";
import { noteGmailFallback, sendOrgEmail } from "@/lib/email/orgSend";
import { isTwilioEnabled } from "@/lib/sdk/twilio";
import { sendText } from "@/lib/sms/send";
import { toE164 } from "@/lib/phone";
import { fromMinor, resolveSchedule } from "@/lib/paymentSchedule";
import { contractSchedule, contractTotal } from "@/lib/contractTotal";
import { ensureSchedule } from "@/lib/payments/settle";
import { parsePaymentSettings } from "@/lib/settings";
import { getConnections } from "@/lib/payments/connections";
import { getStripeMode } from "@/lib/stripeMode";
import { resolvePayOptions } from "@/lib/payments/payOptions";
import { recordInvoiceSent } from "@/lib/payments/invoiceRecord";
import { trackActivation } from "@/lib/activation-events";
import { trialBlocksText } from "@/lib/trialMeter";
import { invoiceMessages, messageParagraphs, type ReadyMessage } from "@/lib/proposals/sendMessages";
import { prettyPhone } from "@/lib/aiDesk/shared";

export type InvoiceMethod = "card" | "bank" | "any";

export interface InvoiceOptions {
  /** A hosted card checkout is on (Stripe, Square or Stax). */
  card: boolean;
  /** Bank-transfer instructions are set in Settings → Payments. */
  bank: boolean;
  cardVia: string[];
}

export async function invoiceOptionsFor(organizationId: string, currency = "USD"): Promise<InvoiceOptions> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { paymentSettingsJson: true } });
  const [conns, mode] = await Promise.all([getConnections(organizationId), getStripeMode()]);
  const options = resolvePayOptions({
    settings: parsePaymentSettings(org?.paymentSettingsJson),
    stripeConn: conns.stripe,
    squareConn: conns.square,
    staxConn: conns.stax,
    proposalCurrency: currency,
    stripeMode: mode,
  });
  const cardVia = [options.stripe.ok ? "Stripe" : null, options.square.ok ? "Square" : null, options.stax.ok ? "Stax" : null].filter((v): v is string => !!v);
  return { card: options.anyHosted, bank: options.bankTransfer.ok, cardVia };
}

export interface InvoiceReport {
  ok: boolean;
  error?: string;
  email: "sent" | "no-email" | "failed";
  sms: "sent" | "no-phone" | "failed" | "disabled";
  label: string;
  amount: number;
  href: string | null;
  /** The number of the row this send wrote into the invoice book. Absent only
   *  when the send failed, or when the bookkeeping write itself did. */
  number?: string;
}

/** The rail the client will pay on, in the Invoices tab's vocabulary. */
function invoiceProvider(method: InvoiceMethod, opts: InvoiceOptions): string {
  if (method === "bank" || !opts.cardVia.length) return "MANUAL";
  return opts.cardVia[0].toUpperCase();
}

/** A stage carries its own due date. Anything else is due on the org's terms
 *  — "Net 14" in Settings → Payments — rather than on an invented one. */
function netTermsDue(netTerms: string): Date {
  const parsed = Number(/(\d+)/.exec(netTerms ?? "")?.[1]);
  const days = Number.isFinite(parsed) && parsed > 0 && parsed <= 180 ? parsed : 14;
  const due = new Date();
  due.setDate(due.getDate() + days);
  return due;
}

type InvoiceAsk = { proposalId: string; installmentId: string | null; method: InvoiceMethod; organizationId: string };

/**
 * WHAT AN INVOICE WOULD BE — the stage, the amount, the link — or why it can't go. The send and the preview read the
 * same answer (owner, 2026-11-28: "when sending an invoice show a preview before"), so what the office looks at is
 * what the client gets.
 */
async function invoicePlan(input: InvoiceAsk) {
  const proposal = await db.proposal.findFirst({
    where: { id: input.proposalId, organizationId: input.organizationId },
    include: {
      client: true,
      organization: { select: { id: true, name: true, billingEmail: true, gmailSettingsJson: true, gmailTokensJson: true, logoUrl: true, phone: true, paymentSettingsJson: true } },
      installments: { orderBy: { position: "asc" } },
      changeOrders: { where: { status: "APPROVED" }, select: { status: true, total: true } },
    },
  });
  const no = (error: string) => ({ ok: false as const, error });
  if (!proposal) return no("Not found");
  if (!proposal.client?.email && !toE164(proposal.client?.phone)) return no("The client has no email or phone on file.");
  const settings = parsePaymentSettings(proposal.organization.paymentSettingsJson);
  const opts = await invoiceOptionsFor(proposal.organizationId, proposal.currency);
  if (input.method === "card" && !opts.card) return no("No card processor is connected (Settings → Integrations / Payments).");
  if (input.method === "bank" && !opts.bank) return no("Bank-transfer instructions aren't set (Settings → Integrations / Payments).");

  const installments = proposal.installments.length ? proposal.installments : await ensureSchedule(proposal.id);
  const schedule = resolveSchedule({ ...contractSchedule(proposal.total, proposal.changeOrders), currency: proposal.currency, installments });
  if (schedule.remainingMinor <= 0) return no("Nothing is owed on this proposal.");
  const stageRow = input.installmentId ? installments.find((i) => i.id === input.installmentId) ?? null : null;
  if (input.installmentId && !stageRow) return no("That stage no longer exists.");
  const stage = stageRow ? schedule.stages.find((s) => s.id === stageRow.id) ?? null : null;
  if (stageRow && (stage?.status === "PAID" || stage?.status === "WAIVED")) return no("That stage is already paid.");
  const amount = stage ? fromMinor(stage.amountMinor) : fromMinor(schedule.remainingMinor);
  if (amount <= 0) return no("That stage has nothing to collect right now.");
  const label = stageRow?.label ?? (schedule.unpaidCount > 1 ? "Remaining balance" : "Payment");

  const appUrl = await appBaseUrl();
  const params = new URLSearchParams();
  if (stageRow) params.set("pay", stageRow.id);
  params.set("method", input.method);
  const href = `${appUrl}/portal/q/${proposal.publicId}?${params.toString()}`;
  return { ok: true as const, proposal, settings, opts, schedule, stageRow, amount, label, href, phone: toE164(proposal.client?.phone) };
}

type Plan = Extract<Awaited<ReturnType<typeof invoicePlan>>, { ok: true }>;

/** The invoice email. `message`: the Send box's words (lib/proposals/sendMessages); empty = the house line. */
function invoiceMail(plan: Plan, method: InvoiceMethod, message: string | null | undefined) {
  const { proposal, stageRow, schedule } = plan;
  const org = proposal.organization;
  return renderEmail(
    buildInvoice({
      org: { id: proposal.organizationId, name: org.name, logoUrl: org.logoUrl, phone: org.phone },
      clientName: proposal.client?.name ?? "there",
      title: proposal.title,
      label: plan.label,
      amount: plan.amount,
      dueDate: stageRow?.dueDate ?? null,
      agreedTotal: contractTotal(proposal.total, proposal.changeOrders),
      paidToDate: fromMinor(schedule.paidMinor),
      href: plan.href,
      method,
      bankInstructions: method === "bank" ? plan.settings.bankTransferInstructions : null,
      message: messageParagraphs(message),
    }),
  );
}

/** The text that goes with it — the company's own number, a client who said yes (lib/sms/send). */
function invoiceText(plan: Plan, method: InvoiceMethod): string {
  const how = method === "bank" ? "Bank-transfer details are in your email." : method === "card" ? "Pay by card here:" : "Pay here:";
  return `${plan.proposal.organization.name}: invoice for ${plan.label.toLowerCase()} on ${plan.proposal.title} — $${plan.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}. ${how} ${plan.href}`;
}

export interface InvoicePreview {
  ok: boolean;
  error?: string;
  subject: string;
  html: string;
  /** The client's email; null = no email goes. */
  to: string | null;
  /** The text and where it goes; null = no text (`textWhy` says why). */
  text: { to: string; body: string } | null;
  textWhy: string | null;
  label: string;
  amount: number;
  dueDate: string | null;
  messages: ReadyMessage[];
  suggested: string;
  /** The words the preview used — the suggested ready message when none was sent. */
  message: string;
}

/**
 * THE INVOICE BEFORE IT GOES (owner, 2026-11-28) — read only: the email built exactly as the send builds it, the
 * text and where it would go, and the ready messages for this stage. Nothing is sent, stamped or booked.
 */
export async function previewInvoice(input: InvoiceAsk & { message?: string | null }): Promise<InvoicePreview> {
  const plan = await invoicePlan(input);
  if (!plan.ok) return { ok: false, error: plan.error, subject: "", html: "", to: null, text: null, textWhy: null, label: "", amount: 0, dueDate: null, messages: [], suggested: "", message: "" };
  const { proposal, stageRow } = plan;
  const set = invoiceMessages({ clientName: proposal.client?.name, org: proposal.organization.name, title: proposal.title, label: plan.label, amount: plan.amount, method: input.method, dueDate: stageRow?.dueDate ?? null });
  const message = input.message ?? set.messages.find((m) => m.id === set.suggested)?.body ?? "";
  const { subject, html } = invoiceMail(plan, input.method, message);
  // The text, said plainly. The trial meter is NOT asked here — asking it takes a text off the trial's count.
  let text: InvoicePreview["text"] = null;
  let textWhy: string | null = null;
  if (!plan.phone) textWhy = "No phone on the client's record — no text goes.";
  else if (!(await isTwilioEnabled())) textWhy = "Texts are off here — only the email goes.";
  else text = { to: prettyPhone(plan.phone), body: invoiceText(plan, input.method) };
  const day = stageRow?.dueDate ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(stageRow.dueDate) : null;
  return { ok: true, subject, html, to: proposal.client?.email ?? null, text, textWhy, label: plan.label, amount: plan.amount, dueDate: day, messages: set.messages, suggested: set.suggested, message };
}

/** `actorId`: the member who pressed Send, so the trail carries their name; null when a cron or the system sent it.
 *  `message`: the Send box's words (2026-11-28); absent = the house line, as before. */
export async function sendInvoice(input: InvoiceAsk & { actorId?: string | null; message?: string | null }): Promise<InvoiceReport> {
  const fail = (error: string): InvoiceReport => ({ ok: false, error, email: "no-email", sms: "no-phone", label: "", amount: 0, href: null });
  const plan = await invoicePlan(input);
  if (!plan.ok) return fail(plan.error);
  const { proposal, settings, opts, schedule, stageRow, amount, label, href } = plan;
  const org = proposal.organization;
  const report: InvoiceReport = { ok: true, email: "no-email", sms: "no-phone", label, amount, href };

  if (proposal.client?.email) {
    try {
      const { subject, html } = invoiceMail(plan, input.method, input.message);
      const sent = await sendOrgEmail(org, { mailClass: "transactional", to: proposal.client.email, subject, html, clientId: proposal.clientId, kind: "invoice" });
      report.email = "sent";
      await noteGmailFallback(sent, { organizationId: org.id, proposalId: proposal.id, clientId: proposal.clientId, what: "The invoice email" });
    } catch (err) {
      console.warn("[invoices] email failed:", err);
      report.email = "failed";
    }
  }
  const phone = plan.phone;
  if (phone) {
    if (!await isTwilioEnabled()) report.sms = "disabled";
    // The card-less trial sends no texts (lib/trialMeter); the email went.
    else if (await trialBlocksText(proposal.organizationId, "invoice")) report.sms = "disabled";
    else {
      try {
        // From the company's own number to a client who said yes (lib/sms/send, 2026-10-02).
        const sent = await sendText({ organizationId: proposal.organizationId, to: phone, body: invoiceText(plan, input.method), kind: "invoice" });
        report.sms = !sent.ok ? "failed" : sent.status === "SKIPPED" ? "disabled" : "sent";
      } catch (err) {
        console.warn("[invoices] sms failed:", err);
        report.sms = "failed";
      }
    }
  }
  const sent = report.email === "sent" || report.sms === "sent";
  if (!sent) return { ...report, ok: false, error: "Nothing could be sent — no working email or phone." };
  // It reached the client by at least one channel. The method is the label; never the amount.
  trackActivation("invoice_sent", proposal.organizationId, { method: input.method, by_email: report.email === "sent", by_sms: report.sms === "sent" });
  if (stageRow) {
    await db.installment.update({ where: { id: stageRow.id }, data: { invoiceMethod: input.method, invoiceSentAt: new Date() } }).catch(() => {});
  }
  await db.activityEvent.create({
    data: {
      organizationId: proposal.organizationId,
      actorId: input.actorId ?? null,
      proposalId: proposal.id,
      clientId: proposal.clientId ?? null,
      kind: "EMAIL",
      summary: `Invoice (${input.method}) · ${label} · $${amount.toFixed(2)} — email ${report.email}, text ${report.sms}`,
      meta: JSON.stringify({ amount, method: input.method, installmentId: stageRow?.id ?? null }),
    },
  });
  // The book. An invoice that went out is a row in the Invoices tab, not just
  // a stamp on the stage — but the money is already asked for by this point,
  // so a bookkeeping failure is logged, never raised at the sender.
  try {
    // What this invoice bills: the one stage named, or every stage the balance
    // covers. The book keys on those ids, so a later invoice over the same
    // stages replaces this claim instead of billing the money twice.
    const billed = stageRow
      ? [stageRow.id]
      : schedule.stages
          .filter((s) => !s.synthetic && (s.status === "UNPAID" || s.status === "PENDING"))
          .map((s) => s.id);
    report.number = await recordInvoiceSent({
      organizationId: proposal.organizationId,
      proposalId: proposal.id,
      clientId: proposal.clientId,
      stageIds: billed,
      stages: schedule.stages,
      amount,
      provider: invoiceProvider(input.method, opts),
      dueDate: stageRow?.dueDate ?? netTermsDue(settings.netTerms),
    });
  } catch (err) {
    console.warn("[invoices] could not write the invoice row:", err);
  }
  return report;
}
