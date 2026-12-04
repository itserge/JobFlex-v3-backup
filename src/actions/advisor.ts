"use server";

// BUSINESS ADVISOR · THE TESTER'S SIDE (2026-11-23, stages 3, 5, 6, 7 and 9). What a person can do: choose what they want
// help with first; tell the Advisor about the business in their own words; answer what it will not guess; untick a
// row; and Save. Every action asks the lock first (lib/advisor/access canUseAdvisor — the same rule as the page and
// the menu), then the role. One of them — tellAdvisor — asks a model, after the day's spending limit, and with the
// owner's typed words alone. Nothing becomes a fact of the company until saveAdvisorProfile, and what is saved goes to
// the Advisor's own tables: no JobFlex record is changed, nothing is billed and nothing is sent to anyone.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isLimitedRole, requireOrg } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import { canUseAdvisor } from "@/lib/advisor/access";
import { ADVISOR_HREF } from "@/lib/advisor/gate";
import { applyFocus, type FocusRecord } from "@/lib/advisor/focus";
import { dataState } from "@/lib/advisor/known";
import { DEFAULT_WINDOW } from "@/lib/advisor/numbers";
import { readNumbers } from "@/lib/advisor/numbersServer";
import { readRatings, writeRatings, loadWeekly, readFocus, readFollow, readGrowth, readHistory, readKnown, readProgress, readTrends, readWeekly, shownDecision, shownReport, shownSnapshot, snapshotFacts, writeFocus, writeFollow, writeGrowth, writeHistory, writeProgress, writeWeekly, type ShownReport } from "@/lib/advisor/server";
import { applyRating } from "@/lib/advisor/ratings";
import { applyFirst, applyFollow, applyHanded, keepWeek, measuresOf, weekOf, weekToKeep, type FollowRecord, type WeeklyView } from "@/lib/advisor/weekly";
import { handoffFor } from "@/lib/advisor/handoff";
import { applyAiGuesses, askAbout, guessColumn, isUse, keepImport, removeImport, summarize, type Guess, type HistSummary, type HistoryRecord } from "@/lib/advisor/history";
import { readColumns } from "@/lib/advisor/historyServer";
import { pastOf } from "@/lib/advisor/pastFile";
import { ImportFileError, tablesOf } from "@/lib/import/server";
import { applyPace, applyStart, applyTarget, type GrowthRecord } from "@/lib/advisor/growth";
import { doneFor, tick } from "@/lib/advisor/today";
import { PAGE_UNREADABLE, cleanPage } from "@/lib/advisor/page";
import { readPageFacts } from "@/lib/advisor/pageServer";
import { LIMIT_REACHED, LIMIT_REACHED_ADVICE } from "@/lib/advisor/meter";
import { addSpend, readMeter } from "@/lib/advisor/meterServer";
import { addMessage, confirmDraft, keepAnswer, keepDecision, keepReport, keepSnapshot, lastOwnerMessageId, latestSnapshot, recentReports, savedFacts, threadOf, toldFacts, writeDraft, type SavedFact } from "@/lib/advisor/profile";
import { adviseFrom, decideFrom, reportFrom } from "@/lib/advisor/advise";
import { REPORT_FAILED, REPORT_REFUSED, reportFacts, type KeptReport } from "@/lib/advisor/report";
import { ASK_FIRST, DECISION_FAILED, DECISION_REFUSED, QUESTION_MAX, QUESTION_MIN, factsForCase, routeCase, type DecisionView, type KeptDecision } from "@/lib/advisor/decision";
import { sourcesForAdvice } from "@/lib/advisor/evidenceServer";
import { NOT_READY, SNAPSHOT_FAILED, SNAPSHOT_REFUSED, TOPICS, isTopic, isTopicAnswer, readyFor, type KeptSnapshot, type SnapshotView } from "@/lib/advisor/snapshot";
import { TEXT_MAX, TEXT_MIN, answer, draftView, mergeDraft, toggle, type DraftView } from "@/lib/advisor/understand";
import { AI_OFF, readOwnerWords } from "@/lib/advisor/understandServer";
import { PILOT_FIRST } from "@/lib/advisor/pilot";
import { acceptPilot, readPilot } from "@/lib/advisor/pilotServer";
import { logAdvisorChange, removeAdvisorTester } from "@/lib/advisor/access";

export type AdvisorResult = { ok: true; focus: FocusRecord } | { ok: false; error: string };

type Gate = { ok: true; org: string; userId: string; who: string | null } | { ok: false; error: string };

/** `terms`: stage 20 — everything but accepting the pilot terms (and leaving) needs them accepted first. */
async function gate(terms = true): Promise<Gate> {
  try {
    const ctx = await requireOrg();
    // The same sentence for "off", "not a tester" and "not this company": nobody learns the Advisor exists from it.
    if (!(await canUseAdvisor(ctx.user, ctx.organizationId))) return { ok: false, error: "Not found." };
    if (isLimitedRole(ctx.role)) return { ok: false, error: "The Business Advisor is for the owner and managers." };
    if (terms && !(await readPilot(ctx.organizationId, ctx.user.id))) return { ok: false, error: PILOT_FIRST };
    const who = await db.user.findUnique({ where: { id: ctx.user.id }, select: { name: true, email: true } }).catch(() => null);
    return { ok: true, org: ctx.organizationId, userId: ctx.user.id, who: who?.name?.trim() || who?.email || null };
  } catch {
    return { ok: false, error: "Sign in again to use the Business Advisor." };
  }
}

// ── stage 20 part 2: "was this useful?" ──────────────────────────────────────

/**
 * 👍 or 👎 and one optional line on the newest advice, health report or weekly review (the founder's choice for the
 * pilot). One per person per thing; rated again, replaced. Only the company's ratings row is written; the line is kept
 * as the owner's words and never sent to a model.
 */
export async function rateAdvisor(kind: string, key: string, verdict: string, note: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const now = new Date();
    let current: string | null = null;
    if (kind === "advice") current = (await latestSnapshot(g.org))?.madeAt ?? null;
    else if (kind === "report") current = (await recentReports(g.org, 1).catch(() => []))[0]?.madeAt ?? null;
    else if (kind === "weekly") {
      const company = await db.organization.findFirst({ where: { id: g.org, deletedAt: null }, select: { timezone: true } });
      current = company ? weekOf(now.toISOString(), company.timezone) : null;
    }
    const next = applyRating(await readRatings(g.org), { kind, key, verdict, note }, current, g.userId, now.toISOString());
    if (!next.ok) return next;
    await writeRatings(g.org, next.ratings);
    return { ok: true };
  } catch (err) {
    logServerError("advisor:rate", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not save. Try again." };
  }
}

// ── stage 20: the pilot terms, accepted — and leaving ────────────────────────

/** The person accepts the pilot terms (./lib/advisor/pilot), for this company. Only the acceptance is written. */
export async function acceptAdvisorPilot(agreed: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const g = await gate(false);
  if (!g.ok) return g;
  if (agreed !== true) return { ok: false, error: "Tick the box to agree first." };
  try {
    await acceptPilot(g.org, g.userId, new Date());
    await logAdvisorChange(g.who, "Accepted the pilot terms").catch(() => {});
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true };
  } catch (err) {
    logServerError("advisor:pilot", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not save. Try again." };
  }
}

/**
 * "Leave the pilot": the person takes themselves off the testers list, for this company — one press, their own. What
 * the Advisor kept stays until JobFlex is asked to delete it (the terms say so).
 */
export async function leaveAdvisorPilot(): Promise<{ ok: true } | { ok: false; error: string }> {
  const g = await gate(false);
  if (!g.ok) return g;
  try {
    const res = await removeAdvisorTester(g.userId, g.org, g.who);
    if (!res.ok) return res;
    await logAdvisorChange(g.who, "Left the pilot").catch(() => {});
    try {
      revalidatePath("/dashboard", "layout");
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true };
  } catch (err) {
    logServerError("advisor:leave", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not go through. Try again." };
  }
}

/** What the company wants help with first: one focus, and up to two more. */
export async function saveAdvisorFocus(input: { primary: string; also?: string[] }): Promise<AdvisorResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const [focus, company] = await Promise.all([readFocus(g.org), db.organization.findFirst({ where: { id: g.org, deletedAt: null }, select: { id: true } })]);
    if (!company) return { ok: false, error: "Not found." };
    const next = applyFocus(focus, { primary: input?.primary, also: input?.also }, g.who, new Date().toISOString());
    if (!next.ok) return next;
    if (next.changed) await writeFocus(g.org, next.record);
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, focus: next.record };
  } catch (err) {
    logServerError("advisor:focus", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not save your focus. Try again." };
  }
}

export type GrowthResult = { ok: true; record: GrowthRecord } | { ok: false; error: string };

/**
 * The owner's growth target (stage 15): what it counts, and how much a month. The lock first; one SyncState row is
 * written, and the target it replaces goes to that row's dated history. No model, no company record.
 */
export async function saveAdvisorGrowth(input: { measure: string; amount: string | number }): Promise<GrowthResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const next = applyTarget(await readGrowth(g.org), { measure: input?.measure, amount: input?.amount }, g.who, new Date().toISOString());
    if (!next.ok) return next;
    if (next.changed) await writeGrowth(g.org, next.record);
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, record: next.record };
  } catch (err) {
    logServerError("advisor:growth", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not save your target. Try again." };
  }
}

/** The pace the owner chose for the roadmap (stage 15 part 2). The lock first; the same one row. No model. */
export async function saveAdvisorPace(pace: string): Promise<GrowthResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const next = applyPace(await readGrowth(g.org), pace, new Date().toISOString());
    if (!next.ok) return next;
    if (next.changed) await writeGrowth(g.org, next.record);
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, record: next.record };
  } catch (err) {
    logServerError("advisor:pace", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not save the pace. Try again." };
  }
}

/**
 * Where the Growth tab reads "now" from (stage 16 part 2b — the founder's choice: the past file only when the owner
 * picks it): "file" or "records". The lock first; only the company's own growth row is written.
 */
export async function saveAdvisorStart(start: string): Promise<GrowthResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const next = applyStart(await readGrowth(g.org), start, new Date().toISOString());
    if (!next.ok) return next;
    if (next.changed) await writeGrowth(g.org, next.record);
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, record: next.record };
  } catch (err) {
    logServerError("advisor:start", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not save that. Try again." };
  }
}

// ── stage 16: past records from a file ──────────────────────────────────────

/** The most sample rows shown beside the columns, and the most of each cell shown: enough to recognise a column. */
const SAMPLE_ROWS = 5;
const SAMPLE_CELL = 40;
export type HistoryRead =
  | { ok: true; step: "columns"; file: string; sheets: { name: string; rows: number; more: boolean }[]; sheet: number; headers: string[]; guesses: Guess[]; sample: string[][]; /** Stage 16 part 2: how many columns an AI suggested a use for; null when no AI was asked. */ ai: number | null }
  | { ok: true; step: "summary"; file: string; summary: HistSummary }
  | { ok: true; step: "kept"; record: HistoryRecord }
  | { ok: false; error: string };

/**
 * A past file, read (stage 16; the founder's choices: CSV and Excel, only confirmed monthly sums kept). One action,
 * three steps, the file sent each time and never stored: "columns" — its sheets and, for the one picked, each column's
 * header, a guess and a few cells — the rules' guess, and for a column they could not name, inside today's limit, an
 * AI's suggestion (part 2; ./history askAbout says what it is shown); "summary" — with the columns as the owner set
 * them, the months and what was left out; "keep" — the same, kept as monthly sums in one SyncState row. The lock
 * first. No company record; a model only at "columns".
 */
export async function readAdvisorHistory(form: FormData): Promise<HistoryRead> {
  const g = await gate();
  if (!g.ok) return g;
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Pick a CSV or Excel file first." };
  const sheetAt = Number(form.get("sheet") ?? 0);
  const step = String(form.get("step") ?? "columns");
  try {
    const tables = await tablesOf(file);
    if (!tables.length) return { ok: false, error: `${file.name.replace(/\.gz$/i, "")} has no table I can read.` };
    const at = Number.isInteger(sheetAt) && sheetAt >= 0 && sheetAt < tables.length ? sheetAt : 0;
    const { name, table } = tables[at];
    if (step === "columns") {
      const ruled = table.headers.map((h, i) => guessColumn(h, table.rows.slice(0, 50).map((r) => r[i] ?? "")));
      // Part 2 (the founder's "rules, then AI, then you"): the columns the rules were not sure of — their headers and a
      // few cells, nothing else — go to an AI inside today's limit. Its answer is a suggestion the owner still checks.
      const asked = askAbout(table.headers, table.rows.slice(0, 50), ruled);
      let guesses: Guess[] = ruled;
      let ai: number | null = null;
      if (asked.length && (await readMeter(new Date(), g.org)).open) {
        const read = await readColumns(asked);
        if (read.cents > 0) await addSpend(read.cents, new Date(), g.org).catch(() => {});
        if (read.ok) {
          guesses = applyAiGuesses(ruled, asked, read.raw);
          ai = guesses.filter((x, i) => x !== ruled[i]).length;
        }
      }
      return { ok: true, step: "columns", file: name, sheets: tables.map((t) => ({ name: t.name, rows: t.table.rows.length, more: Boolean(t.table.more) })), sheet: at, headers: table.headers.map((h) => h.slice(0, 80)), guesses, sample: table.rows.slice(0, SAMPLE_ROWS).map((r) => table.headers.map((_, i) => (r[i] ?? "").slice(0, SAMPLE_CELL))), ai };
    }
    let mapping: unknown;
    try {
      mapping = JSON.parse(String(form.get("mapping") ?? "[]"));
    } catch {
      mapping = null;
    }
    if (!Array.isArray(mapping) || mapping.length !== table.headers.length || !mapping.every(isUse)) return { ok: false, error: "Set what each column is, then try again." };
    const done = summarize(table.headers, table.rows, mapping);
    if (!done.ok) return done;
    if (step !== "keep") return { ok: true, step: "summary", file: name, summary: done.summary };
    const now = new Date().toISOString();
    const record = keepImport(await readHistory(g.org), done.summary, name, g.who, now, `h${Date.now().toString(36)}`);
    await writeHistory(g.org, record);
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, step: "kept", record };
  } catch (err) {
    if (err instanceof ImportFileError) return { ok: false, error: err.message };
    logServerError("advisor:history", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "I could not read that file. Save it as CSV and try again." };
  }
}

/** Takes one kept file's sums away. The lock first; the one row. */
export async function removeAdvisorHistory(id: string): Promise<{ ok: true; record: HistoryRecord } | { ok: false; error: string }> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const next = removeImport(await readHistory(g.org), String(id ?? ""));
    if (!next) return { ok: false, error: "That file's sums are not there any more." };
    await writeHistory(g.org, next);
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, record: next };
  } catch (err) {
    logServerError("advisor:history-remove", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not take those sums away. Try again." };
  }
}

// ── stage 5: tell me about your business → here's what I understood → save ───

export type TellResult = { ok: true; draft: DraftView; understood: number; note: string | null } | { ok: false; error: string };
export type DraftResult = { ok: true; draft: DraftView } | { ok: false; error: string };
export type SaveResult = { ok: true; saved: number; told: SavedFact[]; draft: DraftView } | { ok: false; error: string };

const NOTHING_UNDERSTOOD = "I could not pick a fact out of that. Try saying what kind of work you do, how many crews you have, and about how much you sell in a month.";

/**
 * The owner's own words — typed, or spoken and then read by them in the box (`how`; stage 6). They are kept first;
 * then, inside today's limit, a model reads them and code checks what it read.
 */
export async function tellAdvisor(text: string, how: "text" | "voice" = "text"): Promise<TellResult> {
  const g = await gate();
  if (!g.ok) return g;
  const said = typeof text === "string" ? text.trim().slice(0, TEXT_MAX) : "";
  if (said.length < TEXT_MIN) return { ok: false, error: "Type or say a sentence or two about your business first." };
  const kind = how === "voice" ? "voice" : "text";
  try {
    const thread = await threadOf(g.org, g.userId);
    await addMessage(g.org, thread.id, "owner", said, null, kind);
    const meter = await readMeter(new Date(), g.org);
    if (!meter.open) return { ok: false, error: LIMIT_REACHED };
    const read = await readOwnerWords(said, thread.draft, kind === "voice" ? "owner_voice" : "owner_text");
    if (read.cents > 0) await addSpend(read.cents, new Date(), g.org).catch(() => {});
    if (!read.ok) return { ok: false, error: read.error };
    const draft = mergeDraft(thread.draft, read.fields, new Date().toISOString());
    await writeDraft(g.org, thread.id, draft);
    await addMessage(g.org, thread.id, "advisor", read.fields.length ? `Understood ${read.fields.length} ${read.fields.length === 1 ? "thing" : "things"} from that. Nothing is saved until you press Save.` : NOTHING_UNDERSTOOD, { model: read.model, promptTokens: read.promptTokens, completionTokens: read.completionTokens, cents: read.cents, offered: read.offered, dropped: read.dropped });
    return { ok: true, draft: draftView(draft), understood: read.fields.length, note: read.fields.length ? null : NOTHING_UNDERSTOOD };
  } catch (err) {
    logServerError("advisor:tell", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not go through. What you typed may not be kept; try again." };
  }
}

/** An answer to a question the Advisor will not guess (what "sales" means; whether the people are the crews). No model. */
export async function answerAdvisor(key: string, value: string): Promise<DraftResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const thread = await threadOf(g.org, g.userId);
    const next = answer(thread.draft, key, value, new Date().toISOString());
    if (!next.ok) return next;
    await writeDraft(g.org, thread.id, next.draft);
    return { ok: true, draft: draftView(next.draft) };
  } catch (err) {
    logServerError("advisor:answer", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not keep that answer. Try again." };
  }
}

/** Tick or untick a row of the draft: an unticked row is not saved. No model. */
export async function tickAdvisorRow(id: string, on: boolean): Promise<DraftResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const thread = await threadOf(g.org, g.userId);
    const next = toggle(thread.draft, id, on, new Date().toISOString());
    if (!next.ok) return next;
    await writeDraft(g.org, thread.id, next.draft);
    return { ok: true, draft: draftView(next.draft) };
  } catch (err) {
    logServerError("advisor:tick", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not change that row. Try again." };
  }
}

/** "Looks right — save": the ticked rows become the company's facts in the Advisor's notes. Nothing else is written. */
export async function saveAdvisorProfile(): Promise<SaveResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const thread = await threadOf(g.org, g.userId);
    if (!thread.draft.fields.some((f) => f.on)) return { ok: false, error: "There is nothing ticked to save." };
    const done = await confirmDraft(g.org, thread.id, g.userId, thread.draft, await lastOwnerMessageId(g.org, thread.id));
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, saved: done.saved, told: await savedFacts(g.org), draft: draftView({ v: 1, fields: [], answers: {}, updatedAt: null }) };
  } catch (err) {
    logServerError("advisor:save", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not save. Nothing was changed; try again." };
  }
}

/** "Start over": the draft is thrown away. What was already saved stays. */
export async function discardAdvisorDraft(): Promise<DraftResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const thread = await threadOf(g.org, g.userId);
    await writeDraft(g.org, thread.id, null);
    return { ok: true, draft: draftView({ v: 1, fields: [], answers: {}, updatedAt: null }) };
  } catch (err) {
    logServerError("advisor:discard", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not clear the draft. Try again." };
  }
}

// ── stage 7: the first advice ────────────────────────────────────────────────

export type SnapshotResult = { ok: true; snapshot: SnapshotView & { madeLabel: string } } | { ok: false; error: string };
export type AnswerResult = { ok: true; topic: string; ask: string; text: string } | { ok: false; error: string };

/**
 * "Get my first advice". In order: the lock, the role, enough to go on; then the numbered facts are put together
 * by code and handed to lib/advisor/advise adviseFrom — the day's limit, the model, its price, the checks, one
 * second try — and what is left is kept beside the facts it stood on. Nothing in JobFlex is changed or sent.
 */
export async function makeAdvisorSnapshot(): Promise<SnapshotResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const now = new Date();
    const [focus, raw] = await Promise.all([readFocus(g.org), readKnown(g.org, now)]);
    if (!raw) return { ok: false, error: "Not found." };
    const [nums, told] = await Promise.all([readNumbers(g.org, DEFAULT_WINDOW, now), toldFacts(g.org)]);
    if (!readyFor(told, dataState(raw).kind)) return { ok: false, error: NOT_READY };
    const facts = snapshotFacts(focus, raw, nums, told);
    const approved = await sourcesForAdvice();
    const advised = await adviseFrom(facts, focus.primary, approved, g.org);
    if (!advised.ok) {
      if (advised.error === "refused") console.warn(`[advisor] first advice refused by its own checks after ${advised.tries} ${advised.tries === 1 ? "try" : "tries"}: ${[...new Set(advised.dropped.map((d) => d.why))].join(", ") || "nothing usable"}`);
      return { ok: false, error: advised.error === "limit" ? LIMIT_REACHED_ADVICE : advised.error === "off" ? AI_OFF : advised.error === "refused" ? SNAPSHOT_REFUSED : SNAPSHOT_FAILED };
    }
    const kept: KeptSnapshot = { v: 1, madeAt: now.toISOString(), goal: focus.primary, facts, snapshot: advised.snapshot };
    const thread = await threadOf(g.org, g.userId);
    await keepSnapshot(g.org, thread.id, kept, { model: advised.model ?? "", promptTokens: advised.promptTokens, completionTokens: advised.completionTokens, cents: advised.cents, dropped: advised.dropped.length, critical: advised.critical });
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, snapshot: shownSnapshot(kept, told, raw, approved) };
  } catch (err) {
    logServerError("advisor:snapshot", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: SNAPSHOT_FAILED };
  }
}

export type ReportResult = { ok: true; report: ShownReport } | { ok: false; error: string };

/**
 * "Write my health report" (stage 14 part 2). The lock, enough to go on, the same numbered facts as the first advice
 * with the period comparisons code made, the day's limit, the model, the checks, kept — in that order (./advise
 * reportFrom is the one path). Kept beside any earlier report with the facts it stood on; none is rewritten.
 */
export async function makeAdvisorReport(): Promise<ReportResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const now = new Date();
    const [focus, raw] = await Promise.all([readFocus(g.org), readKnown(g.org, now)]);
    if (!raw) return { ok: false, error: "Not found." };
    const [nums, told] = await Promise.all([readNumbers(g.org, DEFAULT_WINDOW, now), toldFacts(g.org)]);
    if (!readyFor(told, dataState(raw).kind)) return { ok: false, error: NOT_READY };
    // Stage 16 part 2b: the kept monthly sums go in as "file" facts (the founder's choice) — inside the file only.
    const [trends, history] = await Promise.all([readTrends(g.org, raw, nums, now), readHistory(g.org)]);
    const facts = reportFacts(snapshotFacts(focus, raw, nums, told), trends, pastOf(history, now.toISOString())?.facts ?? []);
    const written = await reportFrom(facts, focus.primary, g.org);
    if (!written.ok) {
      if (written.error === "refused") console.warn(`[advisor] health report refused by its own checks after ${written.tries} ${written.tries === 1 ? "try" : "tries"}: ${[...new Set(written.dropped.map((d) => d.why))].join(", ") || "nothing usable"}`);
      return { ok: false, error: written.error === "limit" ? LIMIT_REACHED_ADVICE : written.error === "off" ? AI_OFF : written.error === "refused" ? REPORT_REFUSED : REPORT_FAILED };
    }
    const kept: KeptReport = { v: 1, madeAt: now.toISOString(), goal: focus.primary, facts, report: written.report };
    // The reports before this one, read before it is kept: the page sets the newest of them beside it (part 3).
    const earlier = await recentReports(g.org).catch(() => []);
    const thread = await threadOf(g.org, g.userId);
    await keepReport(g.org, thread.id, kept, { model: written.model ?? "", promptTokens: written.promptTokens, completionTokens: written.completionTokens, cents: written.cents, dropped: written.dropped.length, critical: written.critical });
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, report: shownReport(kept, told, raw, earlier) };
  } catch (err) {
    logServerError("advisor:report", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: REPORT_FAILED };
  }
}

/** The owner tapped an answer to the Advisor's one question. Kept as something they told it. No model. */
export async function answerAdvisorQuestion(topic: string, answer: string): Promise<AnswerResult> {
  const g = await gate();
  if (!g.ok) return g;
  if (!isTopic(topic) || !isTopicAnswer(topic, answer)) return { ok: false, error: "Pick one of the answers shown." };
  try {
    await keepAnswer(g.org, g.userId, topic, answer);
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, topic, ask: TOPICS[topic].ask, text: answer };
  } catch (err) {
    logServerError("advisor:question", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not keep that answer. Try again." };
  }
}

// ── stage 11: Today — a tick on a priority ───────────────────────────────────

export type TickResult = { ok: true; done: number[] } | { ok: false; error: string };

/**
 * The owner marks priority `n` of their newest advice done, or not done. Only the Advisor's own progress row is
 * written (lib/advisor/today tick: ticks on an older advice move to the history first); nothing in JobFlex changes,
 * no AI is asked and nothing is sent.
 */
export async function markAdvisorDone(n: number, done: boolean): Promise<TickResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const kept = await latestSnapshot(g.org);
    if (!kept) return { ok: false, error: "There is no advice to tick yet." };
    const now = new Date();
    const next = tick(await readProgress(g.org), kept.madeAt, kept.snapshot.advice.length, n, done === true, g.userId, now);
    if (!next) return { ok: false, error: "That priority is not in your newest advice. Reload the page." };
    await writeProgress(g.org, next);
    // Stage 17: the first time a priority is ticked done, the records' figures that day are kept — what the weekly
    // review checks it against. A tick taken back leaves them; the weekly review reads the tick, not this row.
    if (done === true) {
      const key = `a:${kept.madeAt}:${n}`;
      const follow = await readFollow(g.org);
      if (!follow.items[key]) {
        const mark = applyFollow(follow, key, "done", { who: g.userId, now: now.toISOString(), measures: measuresOf(await readNumbers(g.org, DEFAULT_WINDOW, now)) });
        if (mark.ok && mark.changed) await writeFollow(g.org, mark.record);
      }
    }
    return { ok: true, done: doneFor(next, kept.madeAt) };
  } catch (err) {
    logServerError("advisor:tick", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not save. Try again." };
  }
}

// ── stage 17: the weekly review ──────────────────────────────────────────────

export type WeeklyResult = { ok: true; weekly: WeeklyView; done: number[] } | { ok: false; error: string };

/** The advice ticks on the newest advice, for the Today list to follow a mark made on the weekly review. */
async function adviceDone(org: string): Promise<number[]> {
  const kept = await latestSnapshot(org);
  return kept ? doneFor(await readProgress(org), kept.madeAt) : [];
}

/**
 * The owner's mark on one piece of advice already given (stage 17 — the founder's choice: the owner marks it, the
 * records verify it): Doing, Done, Put off for `days`, Not for me, or back to open. A piece of the newest advice is
 * ticked or unticked on Today too, so the two never disagree. Only the Advisor's own rows are written; nothing in
 * JobFlex changes, no AI is asked, nothing is sent.
 */
export async function markAdvisorFollow(key: string, state: string, days: number | null = null): Promise<WeeklyResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const now = new Date();
    const loaded = await loadWeekly(g.org);
    if (!loaded) return { ok: false, error: "Not found." };
    const item = loaded.input.candidates.find((c) => c.key === key);
    if (!item) return { ok: false, error: "That is not in your newest advice or report any more. Reload the page." };
    const next = applyFollow(await readFollow(g.org), key, state, { days, who: g.userId, now: now.toISOString(), measures: measuresOf(loaded.input.nums) });
    if (!next.ok) return next;
    if (next.changed) await writeFollow(g.org, next.record);
    if (item.source === "advice") {
      const kept = await latestSnapshot(g.org);
      if (kept) {
        const ticked = tick(await readProgress(g.org), kept.madeAt, kept.snapshot.advice.length, item.n, state === "done", g.userId, now);
        if (ticked) await writeProgress(g.org, ticked);
      }
    }
    const fresh = await loadWeekly(g.org);
    if (!fresh) return { ok: false, error: "Not found." };
    return { ok: true, weekly: fresh.view, done: await adviceDone(g.org) };
  } catch (err) {
    logServerError("advisor:follow", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not save. Try again." };
  }
}

export type StepResult = { ok: true; follow: FollowRecord; weekly: WeeklyView } | { ok: false; error: string };

/**
 * The owner's mark on one step of their Growth roadmap (stage 17 part 2 — the founder's choice: marked like advice,
 * the records verify): Doing, Done, Put off, Not for me (on a check: did not pass), or back. Only a step of the plan
 * at the pace they picked; only the Advisor's own row is written; the plan's dates never move.
 */
export async function markAdvisorStep(key: string, state: string, days: number | null = null): Promise<StepResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const loaded = await loadWeekly(g.org);
    if (!loaded) return { ok: false, error: "Not found." };
    if (!(loaded.input.steps ?? []).includes(key)) return { ok: false, error: "That step is not in your plan as it is now. Reload the page." };
    const next = applyFollow(await readFollow(g.org), key, state, { days, who: g.userId, now: new Date().toISOString(), measures: measuresOf(loaded.input.nums) });
    if (!next.ok) return next;
    if (next.changed) await writeFollow(g.org, next.record);
    const fresh = await loadWeekly(g.org);
    if (!fresh) return { ok: false, error: "Not found." };
    return { ok: true, follow: next.record, weekly: fresh.view };
  } catch (err) {
    logServerError("advisor:step", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not save. Try again." };
  }
}

/**
 * Stage 18: a piece of advice handed to the AI Operator — the page has already opened the Operator with the look-up
 * in its box (nothing is sent until the owner sends it, and the Operator asks its own Yes before acting). This only
 * notes when, in the Advisor's own row; the owner's mark is left as it was. Only advice an Operator tool fits.
 */
export async function handAdvisorItem(key: string): Promise<WeeklyResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const loaded = await loadWeekly(g.org);
    if (!loaded) return { ok: false, error: "Not found." };
    const item = loaded.input.candidates.find((c) => c.key === key);
    if (!item || !handoffFor(item.basedOn)) return { ok: false, error: "That piece of advice has nothing to hand to the AI Operator." };
    const next = applyHanded(await readFollow(g.org), key, new Date().toISOString());
    if (!next.ok) return next;
    await writeFollow(g.org, next.record);
    const fresh = await loadWeekly(g.org);
    if (!fresh) return { ok: false, error: "Not found." };
    return { ok: true, weekly: fresh.view, done: await adviceDone(g.org) };
  } catch (err) {
    logServerError("advisor:handoff", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not save. Try again." };
  }
}

/** "Do this first" — the owner's own order for what needs a decision; pressed again, it goes back to its place. */
export async function firstAdvisorFollow(key: string, on: boolean): Promise<WeeklyResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const loaded = await loadWeekly(g.org);
    if (!loaded) return { ok: false, error: "Not found." };
    if (!loaded.input.candidates.some((c) => c.key === key)) return { ok: false, error: "That is not in your newest advice or report any more. Reload the page." };
    const next = applyFirst(await readFollow(g.org), key, on === true, g.userId, new Date().toISOString(), measuresOf(loaded.input.nums));
    if (!next.ok) return next;
    if (next.changed) await writeFollow(g.org, next.record);
    const fresh = await loadWeekly(g.org);
    if (!fresh) return { ok: false, error: "Not found." };
    return { ok: true, weekly: fresh.view, done: await adviceDone(g.org) };
  } catch (err) {
    logServerError("advisor:first", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not save. Try again." };
  }
}

/** The weekly review read afresh — after a priority is ticked on Today, so the two agree. Reads only. */
export async function readAdvisorWeekly(): Promise<WeeklyResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const fresh = await loadWeekly(g.org);
    if (!fresh) return { ok: false, error: "Not found." };
    return { ok: true, weekly: fresh.view, done: await adviceDone(g.org) };
  } catch (err) {
    logServerError("advisor:weekly", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "Could not read this week's review. Reload the page." };
  }
}

/**
 * "Done with this week": this week is kept with the facts as they are and every piece of advice's state, so next
 * week's review says what changed since. Kept again the same week, it replaces itself.
 */
export async function keepAdvisorWeek(): Promise<WeeklyResult> {
  const g = await gate();
  if (!g.ok) return g;
  try {
    const loaded = await loadWeekly(g.org);
    if (!loaded) return { ok: false, error: "Not found." };
    await writeWeekly(g.org, keepWeek(await readWeekly(g.org), weekToKeep(loaded.input, loaded.view, g.userId)));
    const fresh = await loadWeekly(g.org);
    if (!fresh) return { ok: false, error: "Not found." };
    return { ok: true, weekly: fresh.view, done: await adviceDone(g.org) };
  } catch (err) {
    logServerError("advisor:week", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: "That did not save. Try again." };
  }
}

// ── stage 9: the owner's own question ────────────────────────────────────────

export type AskResult = { ok: true; decision: DecisionView & { madeLabel: string } } | { ok: false; error: string };

/**
 * "Ask me a question". In order: the lock, the role, a real question; the question is kept first (the owner's own
 * words, typed or spoken); code decides which case it is; the numbered facts are put together by code and handed to
 * lib/advisor/advise decideFrom — the day's limit, the model, its price, the checks, one second try — and what is
 * left is kept beside the question and the facts it stood on. Nothing in JobFlex is changed or sent.
 */
export async function askAdvisor(question: string, how: "text" | "voice" = "text", page: unknown = null): Promise<AskResult> {
  const g = await gate();
  if (!g.ok) return g;
  const asked = typeof question === "string" ? question.replace(/\s+/g, " ").trim().slice(0, QUESTION_MAX) : "";
  if (asked.length < QUESTION_MIN) return { ok: false, error: ASK_FIRST };
  try {
    const now = new Date();
    const [focus, raw] = await Promise.all([readFocus(g.org), readKnown(g.org, now)]);
    if (!raw) return { ok: false, error: "Not found." };
    // Asked from the floating button about the page it was on (stage 12): that one record, read inside this company —
    // or, when it cannot be read, said so and nothing guessed (FLOAT-08). Read before anything is kept.
    const on = cleanPage(page);
    const pageFacts = on ? await readPageFacts(g.org, on, now) : [];
    if (on && !pageFacts) return { ok: false, error: PAGE_UNREADABLE(on.kind) };
    const thread = await threadOf(g.org, g.userId);
    await addMessage(g.org, thread.id, "owner", asked, on ? { asked: true, page: on.kind } : { asked: true }, how === "voice" ? "voice" : "text");
    const [nums, told] = await Promise.all([readNumbers(g.org, DEFAULT_WINDOW, now), toldFacts(g.org)]);
    const def = routeCase(asked, focus.primary);
    // A question about growing is handed code's own verdict on whether the business is ready (lib/advisor/readiness).
    const facts = [...factsForCase(def, snapshotFacts(focus, raw, nums, told), told), ...(pageFacts ?? [])];
    const approved = await sourcesForAdvice();
    const decided = await decideFrom(asked, facts, focus.primary, def, approved, g.org);
    if (!decided.ok) {
      if (decided.error === "refused") console.warn(`[advisor] answer refused by its own checks after ${decided.tries} ${decided.tries === 1 ? "try" : "tries"} (${def.id}): ${[...new Set(decided.dropped.map((d) => d.why))].join(", ") || "nothing usable"}`);
      return { ok: false, error: decided.error === "limit" ? LIMIT_REACHED_ADVICE : decided.error === "off" ? AI_OFF : decided.error === "refused" ? DECISION_REFUSED : DECISION_FAILED };
    }
    const kept: KeptDecision = { v: 1, madeAt: now.toISOString(), goal: focus.primary, question: asked, facts, decision: decided.decision };
    await keepDecision(g.org, thread.id, kept, { model: decided.model ?? "", promptTokens: decided.promptTokens, completionTokens: decided.completionTokens, cents: decided.cents, dropped: decided.dropped.length, critical: decided.critical });
    try {
      revalidatePath(ADVISOR_HREF);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, decision: shownDecision(kept, told, raw, approved) };
  } catch (err) {
    logServerError("advisor:ask", err, { kind: "action", organizationId: g.org });
    return { ok: false, error: DECISION_FAILED };
  }
}

