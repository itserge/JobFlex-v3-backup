// HOW A SIGN-UP WENT, as the trial's row and its "Why" say it (owner, 2026-12-07 — lib/trialSignupFacts): the way in,
// the $1 card check, the email, the "Finish setting up your company" window, the browser, and a "repeat trial" badge
// linking the earlier company. Words only; the facts are worked out on the server (actions/trialWatch).
import Link from "next/link";
import type { Route } from "next";
import { OWES_LABEL, PATH_LABEL, REPEAT_LABEL, SETUP_LABEL, browserWords, cardCheckWords, type SignupFacts } from "@/lib/trialSignupFacts";
import s from "@/components/v3/admin-overview/admin-shared.module.css";
import { shortDay } from "@/components/v3/admin-overview/admin-ui";
import t from "./admin-trials.module.css";

export const priorHref = (orgId: string) => `/admin/subscribers?org=${encodeURIComponent(orgId)}` as Route;

export function emailWords(f: SignupFacts["email"]): string {
  const base =
    f.state === "confirmed" ? `Email confirmed ${f.by === "google" ? "by Google" : "by code"}${f.at ? ` · ${shortDay(f.at)}` : ""}` : f.state === "waiting" ? "Email not confirmed yet" : "Email not asked for a code (before Dec 2)";
  return `${base}${f.corrected ? " · address corrected after sign-up" : ""}${f.bounced ? " · a letter came back" : ""}`;
}

/** "Phone: confirmed / not yet" (lib/phoneConfirm, owner 2026-12-10). */
export function phoneWords(f: SignupFacts["phone"]): string | null {
  if (!f || f.state === "not-asked") return null;
  if (f.state === "waiting") return "Phone: not yet";
  const how = f.via === "signup" ? " · by the sign-up's text" : f.via === "call" ? " · by a call" : " · by text";
  return `Phone: confirmed${how}${f.at ? ` · ${shortDay(f.at)}` : ""}`;
}

export function setupWords(f: SignupFacts["setup"]): string {
  if (f.state === "done") return `${SETUP_LABEL.done}${f.at ? ` · ${shortDay(f.at)}` : ""}`;
  if (f.state === "not-asked") return SETUP_LABEL["not-asked"];
  return `${SETUP_LABEL[f.state]} · owes ${f.owes.map((o) => OWES_LABEL[o]).join(" and ")}`;
}

export function RepeatBadge({ repeat }: { repeat: NonNullable<SignupFacts["repeat"]> }) {
  return (
    <Link className={t.repeat} href={priorHref(repeat.orgId)} data-repeat-trial={repeat.orgId} title={`${repeat.name} · signed up ${shortDay(repeat.createdAt)} · ${repeat.reasons.map((r) => REPEAT_LABEL[r]).join(", ")}`}>
      repeat trial
    </Link>
  );
}

/** The row's own cell: four short lines. */
export function SignupCell({ f }: { f: SignupFacts }) {
  const cardTone = f.card?.result === "declined" || (f.card?.declined ?? 0) > 0 ? "warn" : undefined;
  const emailTone = f.email.bounced ? "bad" : f.email.state === "waiting" ? "warn" : undefined;
  const setupTone = f.setup.state === "open-seen" || f.setup.state === "open-unseen" ? "warn" : undefined;
  return (
    <div className={t.facts} data-signup-path={f.path} data-signup-app={f.browser?.app ?? "unknown"}>
      <div>
        <b>{PATH_LABEL[f.path]}</b>
        {f.comp ? <span className={t.tag}>Complimentary</span> : null}
        {f.adminTrial ? <span className={t.tag}>Admin trial</span> : null}
      </div>
      <div className={t.fact} data-fact="browser" data-app={f.browser?.app}>
        {browserWords(f.browser)}
      </div>
      <div className={t.fact} data-fact="card" data-tone={cardTone}>
        {cardCheckWords(f.card)}
      </div>
      <div className={t.fact} data-fact="email" data-tone={emailTone}>
        {f.email.state === "confirmed" ? "Email confirmed" : f.email.state === "waiting" ? "Email not confirmed" : "Email not asked"}
        {f.email.corrected ? " · corrected" : ""}
        {f.email.bounced ? " · bounced" : ""}
      </div>
      {f.phone && f.phone.state !== "not-asked" ? (
        <div className={t.fact} data-fact="phone" data-tone={f.phone.state === "waiting" ? "warn" : undefined}>
          {f.phone.state === "confirmed" ? "Phone: confirmed" : "Phone: not yet"}
        </div>
      ) : null}
      <div className={t.fact} data-fact="setup" data-tone={setupTone}>
        {f.setup.state === "done" ? "Setup window done" : f.setup.state === "open-seen" ? "Setup window open" : f.setup.state === "open-unseen" ? "Setup window waiting" : "No setup window"}
      </div>
    </div>
  );
}

/** The "Why" panel's block: the same facts in whole sentences. */
export function SignupDetail({ f }: { f: SignupFacts }) {
  return (
    <div data-signup-detail>
      <div className={s.detailHead}>Sign-up</div>
      <ul className={t.factList}>
        <li>
          {PATH_LABEL[f.path]}
          {f.comp ? " · came from the Complimentary plan" : ""}
          {f.adminTrial ? " · a trial given by an admin" : ""}
        </li>
        <li>{browserWords(f.browser)}</li>
        <li>{cardCheckWords(f.card)}</li>
        <li>{emailWords(f.email)}</li>
        {phoneWords(f.phone) ? <li data-phone-detail>{phoneWords(f.phone)}</li> : null}
        <li>{setupWords(f.setup)}</li>
        {f.repeat ? (
          <li data-repeat-detail>
            Repeat trial — <Link href={priorHref(f.repeat.orgId)}>{f.repeat.name}</Link> signed up {shortDay(f.repeat.createdAt)} ({f.repeat.deleted ? "deleted" : f.repeat.status.toLowerCase().replace(/_/g, " ")}): {f.repeat.reasons.map((r) => REPEAT_LABEL[r]).join(", ")}
          </li>
        ) : null}
      </ul>
    </div>
  );
}
