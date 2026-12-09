"use client";

// Blueprint CRM — page CONTENT only. The donor's `.content` children
// (jobflex-crm-blueprint_1.html), verbatim; the sidebar, topbar and SVG sprite
// come from the shared shell (components/v3/blueprint-shell), which persists
// across navigation. The donor's sprite is byte-identical to the shell's, so
// no local copy is needed.
//
// Dynamic regions (#statGrid, #freshList, #actionList, #recentList, #cbTiles,
// #cbChips, #cbCaption, #cbBody, #ruleForm, #rulesList, #queueBody,
// #queuePager) are left empty exactly like the donor and filled by the ported
// script on mount — same architecture, same timing.
//
// Returning a fragment keeps these blocks as DIRECT children of `.content`,
// which the donor's reveal cascade (`.content > *`) depends on.

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useBlueprintContent } from "@/components/v3/blueprint-shell/use-blueprint-content";
import { initCrmContent } from "./crm-behavior";
import type { CrmContentData } from "./crm-data";
import type { CrmBrief } from "@/lib/crm/brief";
import { CrmNav } from "./crm-nav";
import { OfficePanel, TodayPanel } from "./crm-brief";
import { CompanyPulse } from "./company-pulse";
import { AgentDesk } from "./crm-agent";
import { WinBackPanel } from "./win-back";
import { SmartCrmOffer } from "./smart-crm-offer";
import { smartTabsShown } from "@/lib/crm/smartAccess";
import { deskOpen, type CrmDesk } from "@/lib/crm/desk";

/**
 * @param data the org's real CRM rows, read in the page's server component.
 *   The behavior module takes them as its starting state and then keeps itself
 *   in step with the database through the follow-up server actions.
 */
/**
 * @param brief today's checks and the office figures (lib/crm/briefServer) —
 *   drawn by React inside two `.ppanel` sections the behavior module switches
 *   like any other tab. Today is the sheet the CRM opens on.
 */
/**
 * @param desk the follow-ups waiting for a yes and the promise tracker (lib/crm/deskServer) — the band at the top of
 *   Today. Null when it could not be read: the page still opens, without the band.
 */
export function CrmContent({ data, brief, desk }: { data: CrmContentData; brief: CrmBrief; desk: CrmDesk | null }) {
  const router = useRouter();
  // Smart CRM on this plan (lib/crm/smartAccess, owner 2026-11-16): the basic CRM is every plan's; the paid parts are
  // drawn only where it is open.
  const smart = data.smartCrm;
  // What the band holds for the person today (waiting follow-ups + promises overdue or due today): it joins the Today
  // tab's count and keeps the "nothing waiting on you" block away.
  const [deskN, setDeskN] = useState(() => deskOpen(desk));
  // A follow-up sent, skipped or done from the band also leaves the queue the behavior module draws.
  const followUpClosed = useCallback((id: string) => {
    window.dispatchEvent(new CustomEvent("crm:follow-up-closed", { detail: id }));
  }, []);

  // The payload reaches `init` through refs, NOT through the callback's deps.
  // `useBlueprintContent` re-runs whenever `init` changes identity, and a re-run
  // tears the page down and replays the whole reveal cascade — so the init has
  // to stay referentially stable for the life of the mount.
  //
  // Neither ref is written after creation, and neither needs to be: they are
  // seeded on the first render, the layout effect that reads them runs against
  // that same commit, and from then on the behavior module owns the rules and
  // the queue and keeps itself in step with the database through the actions. A
  // navigation away unmounts the component, so the next visit gets fresh refs
  // holding freshly-queried rows.
  const seedRef = useRef(data);
  const routerRef = useRef(router);

  const init = useCallback(
    (content: HTMLElement) =>
      initCrmContent(content, {
        data: seedRef.current,
        // Client-side navigation: the two overview rows that used to fake a
        // "flash" now actually go where they say they go, and going through the
        // router keeps the persistent shell mounted instead of reloading it.
        // `typedRoutes` is on, so `push` wants a `Route`, not a bare string;
        // the hrefs are literals owned by the behavior module.
        navigate: (href: string) =>
          routerRef.current.push(href as Parameters<typeof routerRef.current.push>[0]),
      }),
    [],
  );
  useBlueprintContent(init);

  return (
    <>
      {/* PAGE HEAD */}
      <div className="page-head">
        <h1 className="page-title">CRM</h1>
      </div>

      {/* CRM TABS (Smart CRM part 1, 2026-11-08; one bar with the Inbox and the Pipeline since 2026-12-08 — ./crm-nav).
          The tabs say what they are for on hover (audit WORK-004: Today = what to do next, Office = the company,
          Overview = sales at a glance); the chosen tab rides in the address (lib/crm/sheet) so Back from the Inbox or
          a client returns to it. Inbox and Pipeline: a new-plan shop without Smart CRM doesn't see them (no locks — its
          menu leaves them out too); a Classic shop whose plan ended keeps them, leading to the plan-ended page. Office
          and Win back are the office's. */}
      <CrmNav here="sheet" smart={smartTabsShown(smart)} office={Boolean(brief.office)} todayN={brief.today.score.open + deskN} />

      {/* ========== TODAY — what to check ========== */}
      <section className="ppanel" data-panel="today">
        <TodayPanel key={brief.today.dayKey} today={brief.today} extraOpen={deskN} extra={desk ? <AgentDesk initial={desk} onFollowUpClosed={followUpClosed} onCount={setDeskN} /> : null} />
      </section>

      {/* ========== OFFICE — how the company is doing, right now ========== */}
      {brief.office && (
        <section className="ppanel is-hidden" data-panel="office">
          <OfficePanel office={brief.office} company={data.org.name} extra={smart.open ? <CompanyPulse /> : <SmartCrmOffer access={smart} place="pulse" />} />
        </section>
      )}

      {/* ========== WIN BACK — bring past clients back ========== */}
      {brief.office && (
        <section className="ppanel is-hidden" data-panel="winback">
          {smart.open ? <WinBackPanel /> : <SmartCrmOffer access={smart} place="winback" />}
        </section>
      )}

      {/* ========== OVERVIEW ========== */}
      <section className="ppanel is-hidden" data-panel="overview">
        <div className="stat-grid" id="statGrid"></div>

        <div className="crm-cols">
          <section className="plate">
            <div className="plate-head">
              <h2 className="plate-t">What needs you</h2>
            </div>
            <ul className="actions" id="actionList"></ul>
          </section>

          <section className="plate">
            <div className="plate-head">
              <h2 className="plate-t">Fresh leads</h2>
              <button type="button" className="plate-link" data-nav="/dashboard/leads">
                All leads
              </button>
            </div>
            <ul className="fresh" id="freshList"></ul>
          </section>
        </div>

        <section className="plate">
          <div className="plate-head">
            <h2 className="plate-t">Recent activity</h2>
          </div>
          <ul className="recent-list" id="recentList"></ul>
        </section>
      </section>

      {/* ========== CUSTOMER BOOK ========== */}
      <section className="ppanel is-hidden" data-panel="customers">
        <div className="cb-tiles" id="cbTiles"></div>
        <div className="cb-filters">
          <div className="cb-chips" id="cbChips"></div>
          <span className="cb-caption" id="cbCaption"></span>
        </div>
        {/* Who is on this list, said where the list is chosen (audit WORK-008): the book is people with a proposal;
            a contact without one is on Clients — one press away, not a second search. The behavior module's
            `[data-nav]` handler takes the button. */}
        <p className="cb-note" data-crm-book-note>
          Everyone with at least one proposal. A contact with no proposal yet is in
          <button type="button" className="cb-note-link" data-nav="/dashboard/clients">
            Clients
          </button>
        </p>
        <div className="card card--table">
          <table className="ptable cb-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Status</th>
                <th className="num">Proposals</th>
                <th className="num">Quoted</th>
                <th className="num">Paid to date</th>
                <th>Last activity</th>
              </tr>
            </thead>
            <tbody id="cbBody"></tbody>
          </table>
        </div>
      </section>

      {/* ========== WORKFLOWS ==========
          Two cards side by side: the rules on the left, and to their RIGHT the
          message that actually goes out. The preview is not decoration — it is
          rendered by the same module the dispatcher sends from
          (src/lib/followUps/copy.ts + lib/email/renderEmail), so what a
          contractor approves here is byte-for-byte what the homeowner opens. */}
      <section className="ppanel is-hidden" data-panel="workflows">
        {/* One line over the rules: are follow-ups going out, and when the
            next one goes (crm-behavior renderFuStatus). Off → Turn on defaults. */}
        <div className="fu-status" id="fuStatus" role="status">
          <p className="fu-status-txt">
            <span className="fu-dot" aria-hidden="true" />
            <span id="fuStatusTxt" />
          </p>
          <button className="btn btn-primary btn--sm is-hidden" type="button" id="fuDefaultsBtn">
            Turn on defaults
          </button>
        </div>
        <div className="wf-cols">
          <section className="plate">
            <div className="plate-head">
              <h2 className="plate-t">Follow-up rules</h2>
              <button className="btn btn-primary newrule-btn" type="button" id="newRuleBtn">
                <svg className="ic">
                  <use href="#i-plus" />
                </svg>
                New rule
              </button>
            </div>
            <div className="rule-form is-hidden" id="ruleForm"></div>
            {/* Toggle / delete run straight against the database; when the action
                refuses (rule CRUD is manager-only) the reason lands here rather
                than the row silently snapping back. */}
            <div className="mf-err mf-err--boxed is-hidden" id="rulesErr" role="alert"></div>
            <ul className="rules" id="rulesList"></ul>
            <div className="pempty is-hidden" id="rulesEmpty">
              <b>No rules yet</b>
              <br />
              Create one to start automating reminders.
            </div>
          </section>

          <section className="plate prev-card">
            <div className="plate-head">
              <h2 className="plate-t">What they receive</h2>
              <span className="bp-sel prev-pick">
                <select className="bp-sel-in" id="prevTrigger" aria-label="Preview moment"></select>
              </span>
              <p className="plate-sub" id="prevSub"></p>
            </div>
            <div className="prev-stage" id="prevStage"></div>
          </section>
        </div>
      </section>

      {/* ========== FOLLOW-UP QUEUE ========== */}
      <section className="ppanel is-hidden" data-panel="queue">
        <div className="ptabs" id="qTabs">
          <button className="ptab active" type="button" data-q="ALL">
            All
            <span className="ptab-count" data-qn="ALL">
              0
            </span>
          </button>
          <button className="ptab" type="button" data-q="DUE">
            Due now
            <span className="ptab-count" data-qn="DUE">
              0
            </span>
          </button>
          <button className="ptab" type="button" data-q="SCHEDULED">
            Scheduled
            <span className="ptab-count" data-qn="SCHEDULED">
              0
            </span>
          </button>
        </div>
        {/* Done / Send dispatch real follow-ups; a refusal is reported here. */}
        <div className="mf-err mf-err--boxed mf-err--flush is-hidden" id="queueErr" role="alert"></div>
        <div className="card card--table" id="queueCard">
          <table className="ptable q-table">
            <thead>
              <tr>
                <th>Follow-up</th>
                <th>Status</th>
                <th>Scheduled</th>
                <th className="th-open"></th>
              </tr>
            </thead>
            <tbody id="queueBody"></tbody>
          </table>
        </div>
        <div className="pempty is-hidden" id="queueEmpty">
          <b>Queue is clear</b>
          <br />
          Follow-ups are scheduled by your workflow rules. When proposals trigger them,
          they&apos;ll land here.
        </div>
        <div className="pager" id="queuePager"></div>
      </section>

      <div className="pmenu" id="pMenu"></div>
    </>
  );
}
