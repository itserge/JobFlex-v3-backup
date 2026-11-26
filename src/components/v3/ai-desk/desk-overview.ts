// THE AI DESK AT A GLANCE (owner, 2026-10-14: "organize the AI desk and make a better design — it's everything in one
// colour, black, so basic; get me something better, modern"). Pure: from what the settings page already loaded, the
// overview's status line, the setup progress, each tab's state and the tab to open on. desk-steps.tsx draws it.
//
// THE LIGHTS (2026-11-26; the AI desk audit of 2026-11-24, "readiness per task instead of 4 of 4"; owner: "do it").
// "4 of 4 set up" said how far the SETUP was, and was read as "everything works": Booking counted as done the moment
// it was switched on — also with "Only hours we reserve" and no hours reserved, or with nothing open on the calendar
// — and nothing said whether the desk could hand a call over, call back, or text a confirmation. `deskTasks` is one
// light per thing the desk does on a call, each with the reason when it cannot; and the Booking step is no longer
// done while the desk has no hours to book from.
import { minutesLeftWords } from "@/lib/aiDesk/shared";
import { answerHoursWords } from "@/lib/aiDesk/answerHours";
import type { DeskSettingsData } from "@/components/v3/settings-blueprint/settings-data";

export type DeskTab = "numbers" | "business" | "booking" | "voice" | "minutes";
export const SETUP_TABS = ["numbers", "business", "booking", "voice"] as const;

export type TabState = { tone: "done" | "check" | "todo" | "warn" | "info"; words: string };
export type Overview = {
  /** The overview's status: live (answering), warn (something to do), off (not answering at all). */
  status: { tone: "live" | "warn" | "off"; words: string };
  done: Record<(typeof SETUP_TABS)[number], boolean>;
  count: number;
  /** The first setup tab not done, or null when all four are. */
  next: (typeof SETUP_TABS)[number] | null;
  forwardingPending: boolean;
  tabs: Record<DeskTab, TabState>;
  minutesWords: string;
};

/** `clockAsk`: the company's zone was never chosen and this device is on another clock (lib/companyClock, known only in
 *  the browser) — the Booking step, where the clock is picked, is then not done: the desk would offer callers times
 *  on a clock that may not be the company's. */
export function deskOverview(d: DeskSettingsData, number: string | null, toCheck: number, written: boolean, clockAsk = false): Overview {
  const forwardingPending = !!number && d.forwarding !== "none" && d.forwardCheck?.status !== "works";
  // "Only hours we reserve", and none reserved: the desk books nothing — the step is not done (2026-11-26).
  const noHours = d.steps.booking && d.tasks?.hoursMode === "reserved" && d.tasks.reserved === 0;
  const done = {
    numbers: !!number && !forwardingPending,
    business: written && toCheck === 0,
    booking: d.steps.booking && !clockAsk && !noHours,
    voice: d.steps.tested,
  };
  const count = SETUP_TABS.filter((k) => done[k]).length;
  const next = SETUP_TABS.find((k) => !done[k]) ?? null;
  const b = d.minutes.balance;
  const status: Overview["status"] = !d.assistantOnPlan
    ? { tone: "off", words: "Not on your plan — calls ring your phone" }
    : !number
      ? { tone: "warn", words: "No number yet — get one in Phone & forwarding" }
      : d.paused
        ? { tone: "off", words: `Paused — calls ${pausedTo(d)} until you turn the desk back on` }
      : b.out
        ? { tone: "warn", words: "Out of minutes — calls ring your phone or take a message" }
        : forwardingPending
          ? { tone: "warn", words: "Answering its number — your forwarding isn't confirmed yet" }
          : !written
            ? { tone: "warn", words: "Answering — with your company details only, until you describe your business" }
            : { tone: "live", words: liveWords(d) };
  const minutesWords = minutesLeftWords(b);
  const tabs: Record<DeskTab, TabState> = {
    numbers: !number ? { tone: "todo", words: "To do" } : forwardingPending ? { tone: "check", words: "Forwarding to check" } : { tone: "done", words: "Done" },
    business: toCheck > 0 ? { tone: "check", words: `${toCheck} to check` } : written ? { tone: "done", words: "Done" } : { tone: "todo", words: "To do" },
    booking: clockAsk ? { tone: "check", words: "Clock to check" } : noHours ? { tone: "check", words: "No hours reserved" } : done.booking ? { tone: "done", words: "Booking on" } : { tone: "todo", words: "Messages only" },
    voice: done.voice ? { tone: "done", words: "Tested" } : { tone: "todo", words: "Not tested" },
    minutes: b.out ? { tone: "warn", words: "Out" } : b.low ? { tone: "check", words: minutesWords.replace(/ — running low$/, "") } : { tone: "info", words: minutesWords },
  };
  return { status, done, count, next, forwardingPending, tabs, minutesWords };
}

/** The desk is live: what it takes — and, when the owner set hours for it (2026-11-22), in which hours, and where a
 *  call goes outside them (as while paused). */
function liveWords(d: Pick<DeskSettingsData, "mode" | "forwarding" | "answerHours" | "businessPhone">): string {
  const missed = d.mode === "FORWARD" || d.forwarding === "missed";
  if (!d.answerHours.limited) return missed ? "Live — taking the calls you miss" : "Live — answering every call";
  const when = answerHoursWords(d.answerHours);
  return missed ? `Live — taking the calls you miss, ${when}` : `Live — answering ${when}; other times calls ${pausedTo(d)}`;
}

/** Where a call goes while the desk is paused (lib/aiDesk/calls): the company phone, unless it forwards every call to
 *  the desk (that would loop) — else a message. */
export function pausedTo(d: Pick<DeskSettingsData, "businessPhone" | "forwarding">): string {
  return d.businessPhone && d.forwarding !== "all" ? `ring ${d.businessPhone}` : "take a message";
}

const ALL_TABS: readonly DeskTab[] = ["numbers", "business", "booking", "voice", "minutes"];

/**
 * The tab to open on: the one in the address (`step=`, kept as tabs are picked — a reload, or the page rebuilding
 * itself when a tablet turns, opens the same tab); back from a minutes purchase → minutes; else the first thing not
 * done; else the business.
 */
export function firstTab(o: Overview, search: string): DeskTab {
  const step = /[?&]step=([a-z]+)/.exec(search)?.[1];
  if (step && (ALL_TABS as readonly string[]).includes(step)) return step as DeskTab;
  if (/[?&]pack_paid=/.test(search)) return "minutes";
  return o.next ?? "business";
}

/* ── The lights: what the desk can do on a call right now ─────────────── */

export type DeskTaskKey = "answer" | "messages" | "booking" | "handoff" | "texts" | "callbacks" | "leadcalls";
/** ok: it does this now. warn: set up, and cannot right now. off: not set up, or switched off. */
export type DeskTask = { key: DeskTaskKey; label: string; light: "ok" | "warn" | "off"; words: string; tab: DeskTab | null };

/**
 * One light per thing the desk does on a call — in the order a call goes: it answers, takes a message, books, hands
 * over, texts the confirmation; then what it does afterwards by itself: the call back, the calls to new leads. Each
 * says why when it cannot, and names the setup step that fixes it (`tab`). Read from what the page loaded; the open
 * times were asked the way a call asks (lib/aiDesk/liveCall openTimes). Without the facts (a fixture) the list is
 * empty rather than guessed.
 */
export function deskTasks(d: DeskSettingsData, number: string | null, clockAsk = false): DeskTask[] {
  const t = d.tasks;
  if (!t) return [];
  const forwardingPending = !!number && d.forwarding !== "none" && d.forwardCheck?.status !== "works";
  const b = d.minutes.balance;
  const answer: DeskTask = !d.assistantOnPlan
    ? { key: "answer", label: "Answers calls", light: "off", words: "Not on your plan — calls ring your phone.", tab: null }
    : !number
      ? { key: "answer", label: "Answers calls", light: "off", words: "No desk number yet.", tab: "numbers" }
      : d.paused
        ? { key: "answer", label: "Answers calls", light: "off", words: `Paused — calls ${pausedTo(d)}.`, tab: null }
        : b.out
          ? { key: "answer", label: "Answers calls", light: "off", words: "Out of minutes — calls ring your phone or take a message.", tab: "minutes" }
          : !t.live
            ? { key: "answer", label: "Answers calls", light: "warn", words: "The live desk is not connected — callers are asked to leave a recording.", tab: null }
            : forwardingPending
              ? { key: "answer", label: "Answers calls", light: "warn", words: "On its own number. Your phone's forwarding isn't confirmed yet.", tab: "numbers" }
              : { key: "answer", label: "Answers calls", light: "ok", words: `${liveWords(d).replace(/^Live — /, "").replace(/^./, (c) => c.toUpperCase())}.`, tab: null };
  // Nothing below happens on a call the desk does not take.
  const talking = answer.light !== "off" && t.live;
  // (The desk's own reason first: "no number" is not "the live desk is not connected".)
  const idle = (key: DeskTaskKey, label: string): DeskTask => ({ key, label, light: "off", words: answer.light === "off" || t.live ? "Not while the desk is not answering." : "Not while the live desk is not connected.", tab: null });

  const messages: DeskTask = !talking ? idle("messages", "Takes messages") : { key: "messages", label: "Takes messages", light: "ok", words: "Writes the message on a lead, puts it in the Inbox and tells your team.", tab: null };

  const booking: DeskTask = !talking
    ? idle("booking", "Books visits")
    : !d.booking.enabled
      ? { key: "booking", label: "Books visits", light: "off", words: "Booking by phone is off — the desk takes a message instead.", tab: "booking" }
      : clockAsk
        ? { key: "booking", label: "Books visits", light: "warn", words: "Check your company's clock first — the times it offers may be on the wrong one.", tab: "booking" }
        : t.hoursMode === "reserved" && t.reserved === 0
          ? { key: "booking", label: "Books visits", light: "warn", words: "Set to “Only hours we reserve”, and no hours are reserved — the desk takes a message instead.", tab: "booking" }
          : t.openTimes === 0
            ? { key: "booking", label: "Books visits", light: "warn", words: `Nothing is open in the next 14 days${t.hoursMode === "reserved" ? " in the hours you reserved" : ""} — the desk takes a message instead.`, tab: "booking" }
            : { key: "booking", label: "Books visits", light: "ok", words: t.hoursMode === "reserved" ? "Offers times from the hours you reserved." : "Offers times from your open hours.", tab: null };

  const handoff: DeskTask = !talking
    ? idle("handoff", "Hands a call to a person")
    : !d.businessPhone
      ? { key: "handoff", label: "Hands a call to a person", light: "off", words: "No company phone to ring — the desk takes a message instead.", tab: "numbers" }
      : d.forwarding === "all"
        ? { key: "handoff", label: "Hands a call to a person", light: "off", words: `${d.businessPhone} forwards every call to the desk, so the desk cannot ring it — it takes a message instead.`, tab: "numbers" }
        : { key: "handoff", label: "Hands a call to a person", light: "ok", words: `Rings ${d.businessPhone} when a caller asks for a person.`, tab: null };

  const texts: DeskTask = !talking
    ? idle("texts", "Texts the confirmation")
    : !d.booking.enabled
      ? { key: "texts", label: "Texts the confirmation", light: "off", words: "Nothing to confirm while booking is off.", tab: "booking" }
      : t.canText
        ? { key: "texts", label: "Texts the confirmation", light: "ok", words: "Texts the visit's day and time when the caller says yes to a text.", tab: null }
        : { key: "texts", label: "Texts the confirmation", light: "off", words: "No texting number yet — the visit is confirmed on the call only.", tab: null };

  const dial = (key: DeskTaskKey, label: string, on: boolean, ready: boolean, why: string | null, okWords: string): DeskTask =>
    !on ? { key, label, light: "off", words: "Turned off.", tab: null } : !ready ? { key, label, light: "warn", words: why ? why.replace(/\.?$/, ".") : "The desk can't place calls right now.", tab: null } : { key, label, light: "ok", words: okWords, tab: null };
  const callbacks = dial("callbacks", "Calls back when asked", d.callBacks.on, d.callBacks.ready, d.callBacks.why, "Calls a caller back itself at the time they ask for.");
  const leadcalls = dial("leadcalls", "Calls new leads", d.leadCalls.on, d.leadCalls.ready, d.leadCalls.why, `Calls a new lead nobody reached after ${d.leadCalls.afterMinutes} min.`);

  return [answer, messages, booking, handoff, texts, callbacks, leadcalls];
}
