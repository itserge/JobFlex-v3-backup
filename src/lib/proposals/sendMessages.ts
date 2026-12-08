// READY MESSAGES FOR THE SEND BOX (owner, 2026-11-28: "when sending emails give the option to send a message — or a
// ready message, professional — and if it's a discount then say hey, here is a discount for you. Make it smart").
// He chose ready messages over an AI writer: free, instant, the same every time. The box picks the one that fits
// what changed (lib/proposals/sendChange) or the stage being billed, and the office can edit it before it goes.
//
// Pure — the words with the real names and figures already in, so what the box shows is what the client reads.
// Paragraphs are split on a blank line by the senders (one email paragraph each).
import { formatUSD } from "@/lib/email/build/client";
import type { SendChange } from "@/lib/proposals/sendChange";

export interface ReadyMessage {
  id: string;
  /** The chip's words. */
  label: string;
  body: string;
}

export interface ReadySet {
  messages: ReadyMessage[];
  /** The id picked for this send. */
  suggested: string;
}

/** The longest message a send takes — a letter, not a document. */
export const MESSAGE_MAX = 4000;

function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] || "there";
}

function shortDate(d: Date): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(d);
}

/** A typed message as the email's paragraphs: blank lines split them, single line breaks join. */
export function messageParagraphs(text: string | null | undefined): string[] {
  return (text ?? "")
    .slice(0, MESSAGE_MAX)
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}

export interface ProposalMessageInput {
  clientName: string | null | undefined;
  org: string;
  title: string;
  change: SendChange;
  /** The client accepted before and is asked to accept the update. */
  reaccept: boolean;
  /** Signed, finished or paid, sent again with nothing changed — a copy for their records. */
  copy: boolean;
  /** The company's own "Proposal sent" template, already filled in (Settings → Email templates). */
  template?: string | null;
}

export function proposalMessages(i: ProposalMessageInput): ReadySet {
  const f = firstName(i.clientName);
  const now = formatUSD(i.change.now);
  const was = i.change.was != null ? formatUSD(i.change.was) : null;
  const sign = `Thank you,\n${i.org}`;
  const again = i.reaccept
    ? "Because you accepted the earlier version, please accept this updated one so everything stays on record."
    : "Please take a look and accept the updated proposal whenever you're ready.";
  const out: ReadyMessage[] = [];
  const template = i.template?.trim();
  if (template) out.push({ id: "template", label: "Your template", body: template });
  if (i.change.kind === "discount") {
    out.push({
      id: "discount",
      label: "Discount for you",
      body: `Hi ${f},\n\nGood news — here is a discount for you. We've taken ${formatUSD(i.change.off)} off your proposal for ${i.title}. Your new total is ${now}${was ? ` (it was ${was})` : ""}.\n\n${again}\n\n${sign}`,
    });
  }
  if (i.change.kind === "discount" || i.change.kind === "updated") {
    out.push({
      id: "updated",
      label: "Updated proposal",
      body: `Hi ${f},\n\nWe've updated your proposal for ${i.title}. The new total is ${now}${was && was !== now ? ` (it was ${was})` : ""}.\n\n${i.reaccept ? again : "Please review the changes and accept the updated proposal when you're ready."} Any questions, just reply to this email.\n\n${sign}`,
    });
  }
  if (i.copy) {
    out.push({
      id: "copy",
      label: "A copy for their records",
      body: `Hi ${f},\n\nHere is a copy of your proposal for ${i.title} for your records. Thank you again for choosing ${i.org}.\n\nIf you have any questions, just reply to this email.\n\n${sign}`,
    });
  }
  out.push({
    id: "standard",
    label: "Professional",
    body: `Hi ${f},\n\nThank you for the opportunity to quote your project. Your proposal for ${i.title} is ready — ${now} in total.\n\nYou can review every line and accept it online in a couple of minutes. If you'd like anything changed, just reply to this email.\n\n${sign}`,
  });
  if (i.change.kind === "same" && !i.copy) {
    out.push({
      id: "followup",
      label: "Friendly follow-up",
      body: `Hi ${f},\n\nI wanted to follow up on the proposal for ${i.title}. It's ready for you whenever you are — ${now} in total.\n\nHappy to answer any questions or walk through the numbers on a quick call. Just reply to this email.\n\n${sign}`,
    });
  }
  const updated = i.change.kind === "discount" || i.change.kind === "updated";
  out.push({
    id: "short",
    label: "Short",
    body: `Hi ${f} — here is your ${updated ? "updated " : ""}proposal for ${i.title}: ${now}. Any questions, just reply.\n\n${i.org}`,
  });
  const suggested =
    i.change.kind === "discount"
      ? "discount"
      : i.change.kind === "updated"
        ? "updated"
        : i.copy
          ? "copy"
          : i.change.kind === "same"
            ? "followup"
            : template
              ? "template"
              : "standard";
  return { messages: out, suggested };
}

/** The words a send uses when the box sent none: the ready message for an update, else nothing (the template). */
export function defaultUpdateMessage(i: ProposalMessageInput): string | null {
  if (i.change.kind !== "discount" && i.change.kind !== "updated") return null;
  const set = proposalMessages({ ...i, template: null });
  return set.messages.find((m) => m.id === set.suggested)?.body ?? null;
}

// ── invoices ─────────────────────────────────────────────────────────────────

export type InvoiceMethodWord = "card" | "bank" | "any";

export interface InvoiceMessageInput {
  clientName: string | null | undefined;
  org: string;
  title: string;
  /** The stage — "Deposit", "Final payment", "Remaining balance". */
  label: string;
  amount: number;
  method: InvoiceMethodWord;
  dueDate?: Date | null;
}

/** How they pay, said the way the email's button or bank details below it work. */
export function howToPay(method: InvoiceMethodWord): string {
  return method === "bank"
    ? "Please pay by bank transfer using the details below, and reply to this email once it's sent."
    : method === "card"
      ? "You can pay by card online in a minute using the button below."
      : "You can pay online, or see the other ways to pay on the page below.";
}

/** Which ready message fits the stage, by its name. */
export function invoiceStageKind(label: string): "deposit" | "final" | "stage" | "plain" {
  const l = label.toLowerCase();
  if (/deposit|down ?payment|retainer|upfront|up-front|booking/.test(l)) return "deposit";
  if (/final|completion|complete|finish/.test(l)) return "final";
  if (l === "payment" || l === "remaining balance" || l === "full payment") return "plain";
  return "stage";
}

export function invoiceMessages(i: InvoiceMessageInput): ReadySet {
  const f = firstName(i.clientName);
  const amount = formatUSD(i.amount);
  const stage = i.label.toLowerCase();
  const due = i.dueDate ? ` It's due ${shortDate(i.dueDate)}.` : "";
  const how = howToPay(i.method);
  const sign = `Thank you,\n${i.org}`;
  const messages: ReadyMessage[] = [
    {
      id: "standard",
      label: "Professional",
      body: `Hi ${f},\n\nHere is the invoice for the ${stage} on ${i.title}: ${amount}.${due}\n\n${how}\n\nThank you for your business,\n${i.org}`,
    },
    {
      id: "deposit",
      label: "Deposit",
      body: `Hi ${f},\n\nThank you for choosing ${i.org} — we're looking forward to getting started on ${i.title}. To reserve your spot on our schedule, here is the invoice for the ${stage}: ${amount}.${due}\n\n${how}\n\n${sign}`,
    },
    {
      id: "stage",
      label: "Next stage",
      body: `Hi ${f},\n\nWork on ${i.title} is moving along well. Here is the invoice for the next stage, ${i.label}: ${amount}.${due}\n\n${how}\n\n${sign}`,
    },
    {
      id: "final",
      label: "Job finished",
      body: `Hi ${f},\n\nThe work on ${i.title} is finished — thank you for having us. Here is the invoice for the ${stage}: ${amount}.${due}\n\n${how}\n\nIf anything isn't right, reply to this email and we'll take care of it.\n\n${sign}`,
    },
    {
      id: "short",
      label: "Short",
      body: `Hi ${f} — your invoice for the ${stage} on ${i.title} is ${amount}.${due} ${how}\n\n${i.org}`,
    },
  ];
  const kind = invoiceStageKind(i.label);
  return { messages, suggested: kind === "plain" ? "standard" : kind };
}
