// BUSINESS ADVISOR · THE EVIDENCE LIBRARY (2026-11-24, stage 8 — the prompt's "evidence registry", §A: "source links
// must resolve", "store small, lawful quotations", "build curator tools to add, update, retire and correct entries",
// "do not silently treat AI-generated summaries as original sources"). Pure: no network, no database.
//
// A source is ONE short exact quotation from a real page, with who published it, what it supports, where it applies
// and where it does not, and its licence. The rules:
//   · THE WORDS MUST BE ON THE PAGE. A source can be approved only after its quotation was found on the page it
//     links to — by code (`quoteOnPage`: the same words in the same order; punctuation and line breaks do not matter)
//     or, where a site refuses automated reading, confirmed by hand by a platform admin, and recorded as such.
//   · A PERSON APPROVES. Every source starts PROPOSED. Only a platform admin's Approve makes it citable, and
//     changing its link or its quotation sends it back to PROPOSED, unchecked.
//   · IT SAYS WHERE IT STOPS. `limits` is not optional: a federal contract clause is not a rule for a kitchen
//     remodel, and a home builders' average is not a roofer's.
//   · NOTHING IS DELETED. A source no longer good is RETIRED and dated.
// The candidates below were found on 2026-11-23 by fetching each page; they are proposals, not approvals.

import { z } from "zod";

export const EVIDENCE_TOPICS = ["cash", "hiring", "advertising", "jobCosting", "profit"] as const;
export type EvidenceTopic = (typeof EVIDENCE_TOPICS)[number];
export const EVIDENCE_TOPIC_NAME: Record<EvidenceTopic, string> = { cash: "Cash and getting paid", hiring: "Hiring and crews", advertising: "Advertising and leads", jobCosting: "Job costs and changes", profit: "Profit, and what it is not" };

export const GRADES = ["A", "B", "C", "D"] as const;
export type Grade = (typeof GRADES)[number];
/** The prompt's grades, in its words made plain. An aid for the curator — never a promise that advice will work. */
export const GRADE_WORD: Record<Grade, string> = {
  A: "Primary: the law, an official rule or official statistics",
  B: "Respected guidance that clearly applies",
  C: "One practitioner's practice, or an example from another setting",
  D: "Unverified",
};

export const DOC_TYPES = ["Government guidance", "Government statistics", "Regulation", "Trade association guidance", "Research report"] as const;
export type SourceStatus = "PROPOSED" | "APPROVED" | "RETIRED";
export const STATUS_WORD: Record<SourceStatus, string> = { PROPOSED: "Proposed", APPROVED: "Approved", RETIRED: "Retired" };

/** A quotation is short on purpose: enough to carry one claim, small enough to be fair to its publisher. */
export const QUOTE_MAX_WORDS = 60;
export const QUOTE_MAX_CHARS = 420;

export type SourceInput = { key: string; topic: EvidenceTopic; publisher: string; title: string; docType: string; url: string; publishedText: string; quote: string; claim: string; appliesTo: string; limits: string; license: string; grade: Grade; note?: string | null };

export type Source = SourceInput & { id: string; status: SourceStatus; checkedAt: string | null; checkOk: boolean | null; checkHow: "auto" | "hand" | null; checkNote: string | null; checkedBy: string | null; approvedBy: string | null; approvedAt: string | null; retiredAt: string | null; nextReviewAt: string | null };

// ── is the quotation on the page? ────────────────────────────────────────────

/** The words and numbers of a text, in order, lower-cased; punctuation, bullets and line breaks dropped. */
export function wordsOf(text: string): string[] {
  return text
    .normalize("NFKC")
    .replace(/[­​-‍﻿]/g, "")
    .replace(/[’‘`´]/g, "'")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+(?:['.,][\p{L}\p{N}]+)*/gu) ?? [];
}

/** Are the quotation's words on the page, the same words in the same order with nothing between them? */
export function quoteOnPage(pageText: string, quote: string): boolean {
  const q = wordsOf(quote);
  if (q.length < 4) return false;
  const p = wordsOf(pageText);
  const first = q[0];
  for (let i = 0; i + q.length <= p.length; i++) {
    if (p[i] !== first) continue;
    let k = 1;
    while (k < q.length && p[i + k] === q[k]) k++;
    if (k === q.length) return true;
  }
  return false;
}

/** A web page's visible words: scripts, styles and tags out, entities read. */
export function htmlText(html: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16) || 32))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d) || 32))
    .replace(/&([a-z]+);/gi, (m, n: string) => named[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

// ── which addresses may be fetched ───────────────────────────────────────────

/**
 * A source's link must be a public https page. Anything else — plain http, a bare IP address, "localhost", a
 * machine name without a dot, a private network — is refused before any request is made: the checker fetches what
 * the library says, and the library must not be a way to reach inside a network.
 */
export function safeUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 600) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost") || host === "localhost") return null;
  if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return null;
  return u;
}

// ── what a curator may type ──────────────────────────────────────────────────

const line = (max: number) => z.string().trim().min(2).max(max);
const inputSchema = z.object({
  key: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "letters, numbers and dashes").min(3).max(60),
  topic: z.enum(EVIDENCE_TOPICS),
  publisher: line(120),
  title: line(240),
  docType: z.enum(DOC_TYPES),
  url: z.string().trim().max(600),
  publishedText: line(160),
  quote: z.string().trim().min(20).max(QUOTE_MAX_CHARS),
  claim: line(400),
  appliesTo: line(300),
  limits: line(500),
  license: line(400),
  grade: z.enum(GRADES),
  note: z.string().trim().max(500).nullish(),
});

export type InputResult = { ok: true; input: SourceInput } | { ok: false; error: string };

/** A source as typed by a curator, or the first thing wrong with it, in words. */
export function cleanSourceInput(raw: unknown): InputResult {
  const p = inputSchema.safeParse(raw);
  if (!p.success) {
    const issue = p.error.issues[0];
    const field = String(issue?.path[0] ?? "the source");
    return { ok: false, error: `${FIELD_NAME[field] ?? field}: ${issue?.message === "Required" ? "is missing" : issue?.message ?? "is not right"}.` };
  }
  if (!safeUrl(p.data.url)) return { ok: false, error: "The link must be a public https address (no IP address, no localhost, no sign-in in the link)." };
  if (wordsOf(p.data.quote).length > QUOTE_MAX_WORDS) return { ok: false, error: `The quotation is over ${QUOTE_MAX_WORDS} words. Keep it to the one passage that carries the claim.` };
  if (wordsOf(p.data.quote).length < 6) return { ok: false, error: "The quotation is too short to be checked against the page." };
  return { ok: true, input: { ...p.data, url: safeUrl(p.data.url)!.toString(), note: p.data.note?.trim() || null } };
}
const FIELD_NAME: Record<string, string> = { key: "Short name", topic: "Topic", publisher: "Publisher", title: "Title", docType: "Kind of document", url: "Link", publishedText: "Date shown on the page", quote: "Quotation", claim: "What it supports", appliesTo: "Applies to", limits: "Limits", license: "Licence", grade: "Grade", note: "Note" };

/** Did the link or the words change? Then what was checked and approved was a different source. */
export const needsRecheck = (before: Pick<SourceInput, "url" | "quote">, after: Pick<SourceInput, "url" | "quote">): boolean => before.url !== after.url || wordsOf(before.quote).join(" ") !== wordsOf(after.quote).join(" ");

/** Why a source cannot be approved yet, or null when it can. */
export function whyNotApprove(s: Pick<Source, "status" | "checkOk" | "url" | "quote">): string | null {
  if (s.status === "APPROVED") return "It is already approved.";
  if (!safeUrl(s.url)) return "Its link is not a public https address.";
  if (s.checkOk !== true) return "Its quotation has not been found on the page yet. Press “Check the link”, or open the link yourself and confirm it by hand.";
  return null;
}

export const CHECK_FOUND = "The quotation was found on the page.";
export const CHECK_NOT_FOUND = "The page loaded, but the quotation was not found on it. The page may have changed, or the quotation is not exact.";
export const CHECK_BY_HAND = "Confirmed by hand: a person opened the link and found the quotation.";
/** Added when a later automated read could not open a page that was confirmed by hand: the confirmation stands. */
export const CHECK_SINCE = "An automated read since then could not open the page, so the confirmation by hand stands.";
export const checkRefused = (status: number) =>
  status === 404 || status === 410
    ? `The link answered ${status}: the page may have moved or been removed. Open the link yourself. If the page is there and carries the quotation, confirm it by hand; if not, correct the link or retire the source.`
    : `The site refused an automated read (it answered ${status}). Open the link yourself; if the quotation is there, confirm it by hand.`;
export const CHECK_UNREACHABLE = "The page could not be reached. Try again later, or open the link yourself and confirm it by hand.";
export const CHECK_TOO_BIG = "The page is too large to read automatically. Open the link yourself and confirm it by hand.";

export type LibrarySummary = { total: number; proposed: number; approved: number; retired: number; unchecked: number; byTopic: { topic: EvidenceTopic; name: string; approved: number; total: number }[]; thin: string[] };

/** Where the library stands, and which topics have no approved source at all (there the Advisor stays a reasoned view). */
export function summarizeLibrary(sources: readonly Pick<Source, "status" | "topic" | "checkOk">[]): LibrarySummary {
  const live = sources.filter((s) => s.status !== "RETIRED");
  const byTopic = EVIDENCE_TOPICS.map((topic) => ({ topic, name: EVIDENCE_TOPIC_NAME[topic], approved: sources.filter((s) => s.topic === topic && s.status === "APPROVED").length, total: live.filter((s) => s.topic === topic).length }));
  return { total: sources.length, proposed: sources.filter((s) => s.status === "PROPOSED").length, approved: sources.filter((s) => s.status === "APPROVED").length, retired: sources.filter((s) => s.status === "RETIRED").length, unchecked: live.filter((s) => s.checkOk !== true).length, byTopic, thin: byTopic.filter((t) => t.approved === 0).map((t) => t.name) };
}

// ── the researched candidates (fetched 2026-11-23; proposals, not approvals) ──

const US_GOV = "A work of the US federal government.";
const FTC_PD = "FTC website policy: most material is a work of the US Government, in the public domain.";

export const EVIDENCE_CANDIDATES: readonly SourceInput[] = [
  { key: "fdic-cash-reserve", topic: "cash", publisher: "FDIC with the US Small Business Administration", title: "Money Smart for Small Business, Module 10: Managing Cash Flow (Participant Guide)", docType: "Government guidance", url: "https://www.fdic.gov/consumer-resource-center/mssb-m10-pg.pdf", publishedText: "Not shown (document FDIC-029-2025)", quote: "One of the best ways to protect your business from cash flow challenges is to maintain a cash reserve. A cash reserve for a business is a fund you can draw on to meet business needs.", claim: "Keeping a cash reserve is a recommended way to protect a business from cash-flow trouble.", appliesTo: "All small businesses.", limits: "General guidance, not written for contractors; the guide says it is not professional advice.", license: "FDIC calls the Money Smart for Small Business curriculum customizable and copyright-free.", grade: "B" },
  { key: "fed-sbcs-2025-cash", topic: "cash", publisher: "Federal Reserve Banks", title: "2025 Report on Employer Firms: Findings from the 2024 Small Business Credit Survey", docType: "Research report", url: "https://www.fedsmallbusiness.org/reports/survey/2025/2025-report-on-employer-firms", publishedText: "March 27, 2025", quote: "More than half of firms cited paying operating expenses (56%) or uneven cash flows (51%) as challenges.", claim: "More than half of small employer firms in the Federal Reserve survey reported paying operating expenses or uneven cash flows as challenges.", appliesTo: "US small employer firms, all industries.", limits: "Not contractor-specific. The figures are from the 2024 survey; a newer edition exists.", license: "Site terms allow reproduction only if it is not distributed for commercial purposes (CC BY-NC 4.0). Credit: Small Business Credit Survey, Federal Reserve Banks.", grade: "A", note: "Not recommended for a paid product: the licence is non-commercial." },
  { key: "ftc-home-improvement-deposit", topic: "cash", publisher: "Federal Trade Commission, Consumer Advice", title: "How To Avoid a Home Improvement Scam", docType: "Government guidance", url: "https://consumer.ftc.gov/articles/how-avoid-home-improvement-scam", publishedText: "July 2022", quote: "Don’t pay the full amount for the project up front. Some states actually limit the amount of money a contractor can ask for as a down payment.", claim: "The FTC tells homeowners not to pay a whole project up front, and says some states cap the down payment a contractor may ask for.", appliesTo: "US consumers hiring home-improvement contractors.", limits: "Written for the customer, not the contractor. State deposit limits vary and the page gives no figures.", license: FTC_PD, grade: "B" },
  { key: "irs-contractor-or-employee", topic: "hiring", publisher: "Internal Revenue Service", title: "Independent contractor (self-employed) or employee?", docType: "Government guidance", url: "https://www.irs.gov/businesses/small-businesses-self-employed/independent-contractor-self-employed-or-employee", publishedText: "Page last reviewed or updated 19-May-2026", quote: "There is no “magic” or set number of factors that “makes” the worker an employee or an independent contractor and no one factor stands alone in making this determination.", claim: "For federal tax purposes, whether a worker is an employee or a contractor is decided by weighing the whole relationship, not by any single factor.", appliesTo: "US federal tax law.", limits: "Federal tax only. Department of Labor wage rules and state tests differ.", license: US_GOV, grade: "A" },
  { key: "dol-misclassification", topic: "hiring", publisher: "US Department of Labor, Wage and Hour Division", title: "Misclassification of Employees as Independent Contractors Under the Fair Labor Standards Act", docType: "Government guidance", url: "https://www.dol.gov/agencies/whd/flsa/misclassification", publishedText: "Not shown", quote: "Employers are responsible for determining whether a worker is properly classified as an independent contractor or an employee under the FLSA.", claim: "Under federal wage-and-hour law, it is the employer's responsibility to classify each worker correctly.", appliesTo: "US federal law (the Fair Labor Standards Act).", limits: "IRS and state tests differ. Supports only the general duty: say nothing about the test's factors from this page.", license: "DOL: materials created by the federal government are generally in the public domain.", grade: "A", note: "The page describes a new final rule announced November 19, 2026, not yet in effect. Check again after it takes effect." },
  { key: "irs-p15-social-security", topic: "hiring", publisher: "Internal Revenue Service", title: "Publication 15 (2026), (Circular E), Employer’s Tax Guide", docType: "Government guidance", url: "https://www.irs.gov/publications/p15", publishedText: "For use in 2026", quote: "The rate of social security tax on taxable wages is 6.2% each for the employer and employee.", claim: "An employer pays social security tax of 6.2% on an employee's taxable wages, on top of the wage itself.", appliesTo: "US federal payroll tax for 2026.", limits: "Federal only. State unemployment tax, workers' compensation and benefits are extra and are not in this quotation. The link moves to the next year's edition.", license: US_GOV, grade: "A" },
  { key: "bls-ecec-2026-06", topic: "hiring", publisher: "US Bureau of Labor Statistics", title: "Employer Costs for Employee Compensation – June 2026", docType: "Government statistics", url: "https://www.bls.gov/news.release/archives/ecec_09092026.htm", publishedText: "September 9, 2026", quote: "Wages and salaries averaged $32.82 and accounted for 70.0 percent of employer costs, while benefit costs averaged $14.07 and accounted for the remaining 30.0 percent.", claim: "For private-industry workers, benefits made up 30.0 percent of what employers paid for compensation and wages 70.0 percent.", appliesTo: "US private industry, all firm sizes and industries.", limits: "An average across all industries: not construction and not small firms. New figures come out each quarter.", license: "BLS: what it publishes is in the public domain; it asks to be cited as the source.", grade: "A" },
  { key: "ftc-advertising-faq", topic: "advertising", publisher: "Federal Trade Commission", title: "Advertising FAQ's: A Guide for Small Business", docType: "Government guidance", url: "https://www.ftc.gov/business-guidance/resources/advertising-faqs-guide-small-business", publishedText: "April 2001; edited January 2025", quote: "Advertising must be truthful and non-deceptive; Advertisers must have evidence to back up their claims; and Advertisements cannot be unfair.", claim: "Federal law requires advertising to be truthful, backed by evidence and not unfair.", appliesTo: "US federal law, every advertiser.", limits: "State consumer-protection laws also apply.", license: FTC_PD, grade: "A" },
  { key: "sba-marketing-roi", topic: "advertising", publisher: "US Small Business Administration", title: "Manage your business: Marketing and sales", docType: "Government guidance", url: "https://www.sba.gov/counseling/manage-your-business/#marketing-and-sales", publishedText: "Not shown (page modified October 27, 2026)", quote: "Plan to compare your marketing and sales costs to the revenue it generates. You want to make sure you’re getting a positive return on investment, or ROI.", claim: "The SBA advises comparing marketing and sales costs with the revenue they bring in, to check that the return is positive.", appliesTo: "All small businesses.", limits: "General guidance, not written for contractors.", license: "SBA: government information on SBA.gov is in the public domain; it asks to be acknowledged.", grade: "B" },
  { key: "ftc-tsr-inquiry-calls", topic: "advertising", publisher: "Federal Trade Commission", title: "Q&A for Telemarketers & Sellers About DNC Provisions in TSR", docType: "Government guidance", url: "https://www.ftc.gov/business-guidance/resources/qa-telemarketers-sellers-about-dnc-provisions-tsr", publishedText: "August 2016; edited September 2026", quote: "If a consumer makes an inquiry or submits an application to a company, the company can call for three months.", claim: "After a consumer's inquiry, the FTC's telemarketing rule allows the company to phone that consumer for three months.", appliesTo: "The US federal Telemarketing Sales Rule, for numbers on the Do Not Call Registry.", limits: "It ends if the consumer asks not to be called. It does not cover texting or autodialed calls (FCC rules) or stricter state laws.", license: FTC_PD, grade: "A" },
  { key: "ftc-reviews-rule", topic: "advertising", publisher: "Federal Trade Commission", title: "The Consumer Reviews and Testimonials Rule: Questions and Answers", docType: "Government guidance", url: "https://www.ftc.gov/business-guidance/resources/consumer-reviews-testimonials-rule-questions-answers", publishedText: "November 2024", quote: "The rule authorizes courts to impose civil penalties for knowing violations and is important because fake, false, or otherwise deceptive reviews and testimonials have polluted the marketplace.", claim: "A federal rule lets courts impose civil penalties for knowing violations involving fake or deceptive reviews and testimonials.", appliesTo: "A US federal rule, all businesses.", limits: "The page says its staff guidance is not definitive or comprehensive.", license: FTC_PD, grade: "A" },
  { key: "irs-p5522-bid-budget", topic: "jobCosting", publisher: "Internal Revenue Service", title: "Construction Industry Audit Technique Guide (Publication 5522, Rev. 4-2021)", docType: "Government guidance", url: "https://www.irs.gov/pub/irs-pdf/p5522.pdf", publishedText: "Revised April 19, 2021", quote: "The preparation of the bid is the first step in the cost control system. The bid becomes the budget by which the contractor measures the actual expenditures.", claim: "A contractor's bid serves as the budget against which actual job spending is measured.", appliesTo: "Construction.", limits: "Written to train IRS examiners; it says it is not an official statement of the law. Use it as a description of practice, not as legal authority.", license: US_GOV, grade: "B" },
  { key: "far-52-243-4-changes", topic: "jobCosting", publisher: "Federal Acquisition Regulation", title: "52.243-4 Changes", docType: "Regulation", url: "https://www.acquisition.gov/far/52.243-4", publishedText: "FAC 2026-01, effective March 13, 2026", quote: "Except as provided in this clause, no order, statement, or conduct of the Contracting Officer shall be treated as a change under this clause or entitle the Contractor to an equitable adjustment.", claim: "In federal contracts with this clause, only changes ordered the way the clause provides entitle the contractor to a price adjustment.", appliesTo: "US federal government contracts only.", limits: "An illustration of how a formal changes clause works. A private job is governed by its own contract and state law, not by this.", license: "A US federal regulation.", grade: "C" },
  { key: "cfma-wip-change-orders", topic: "jobCosting", publisher: "Construction Financial Management Association", title: "Work-in-Progress in Construction", docType: "Trade association guidance", url: "https://cfma.org/articles/work-in-progress-in-construction", publishedText: "Not shown", quote: "At those meetings, we also review all outstanding change order requests and push to have those followed up on just as much as a billed receivable.", claim: "A construction finance officer quoted by CFMA reviews outstanding change order requests at regular meetings and chases them as hard as billed receivables.", appliesTo: "Construction, in a commercial or specialty contractor setting.", limits: "One practitioner's practice from an interview-style article, not an association standard.", license: "© CFMA. Short quotation only.", grade: "C" },
  { key: "irs-p334-net-profit", topic: "profit", publisher: "Internal Revenue Service", title: "Publication 334 (2025), Tax Guide for Small Business", docType: "Government guidance", url: "https://www.irs.gov/publications/p334", publishedText: "2025 edition", quote: "After figuring your business income and expenses, you are ready to figure the net profit or net loss from your business. You do this by subtracting business expenses from business income.", claim: "Net profit is what remains after business expenses are subtracted from business income.", appliesTo: "US federal tax, sole proprietors filing Schedule C.", limits: "A tax definition, not management accounting. The link moves to a new edition each year.", license: US_GOV, grade: "A" },
  { key: "irs-p538-accrual", topic: "profit", publisher: "Internal Revenue Service", title: "Publication 538 (01/2022), Accounting Periods and Methods", docType: "Government guidance", url: "https://www.irs.gov/publications/p538", publishedText: "Revised January 2022", quote: "Under the accrual method, you generally report income in the tax year you earn it, regardless of when payment is received.", claim: "Under accrual accounting, income is reported when it is earned, whether or not the customer has paid yet.", appliesTo: "US federal tax accounting rules.", limits: "It supports “profit on paper is not cash in the bank” only by inference; it is not written about contractors.", license: US_GOV, grade: "A" },
  { key: "sba-break-even", topic: "profit", publisher: "US Small Business Administration", title: "Plan your business: Break-even point", docType: "Government guidance", url: "https://www.sba.gov/counseling/plan-your-business/#breakeven-point", publishedText: "Not shown (page modified October 29, 2026)", quote: "The break-even point is the point at which total cost and total revenue are equal, meaning there is no loss or gain for your small business.", claim: "The break-even point is where total cost equals total revenue, so the business neither loses nor gains.", appliesTo: "All small businesses.", limits: "Written for business planning; general, not contractor-specific.", license: "SBA: government information on SBA.gov is in the public domain; it asks to be acknowledged.", grade: "B" },
  { key: "nahb-builder-margins-2025", topic: "profit", publisher: "National Association of Home Builders", title: "NAHB’s New Study Provides Statistics and Data on Builder Financial Performance", docType: "Trade association guidance", url: "https://www.nahb.org/news-and-economics/press-releases/2025/04/nahbs-new-study-provides-statistics-and-data-on-builder-financial-performance", publishedText: "April 9, 2025", quote: "The average gross profit margin increased from 18.2% in 2020 to 20.7% in 2023. The average net profit margin rose from 7.0% to 8.7% during this period.", claim: "NAHB reports that builders' average gross margin rose from 18.2% to 20.7% and net margin from 7.0% to 8.7% between 2020 and 2023.", appliesTo: "Single-family home builders only.", limits: "Not remodelers and not trades such as roofing, HVAC or decks. An average is not a target, and the full study is a paid book.", license: "© National Association of Home Builders, all rights reserved. Short quotation only.", grade: "B", note: "Home builders only. Do not show it to a company in another trade." },
] as const;

/** How many months until a source should be looked at again; sooner where the page itself says it is about to change. */
export const reviewMonths = (key: string): number => (key === "dol-misclassification" ? 2 : 6);
