"use client";

// THE BANNER FOR AN ACTION THAT NEVER REACHED OUR CODE (2026-11-20, lib/actionGuard).
//
// Mounted once in the root layout, so it covers the dashboard, sign-up, sign-in, the subscription page and every
// public form. Importing this file installs the fetch guard (module scope: before the first action can run).
//
//   deploy_skew      "JobFlex was just updated. Reload to continue."  [Reload]
//   session_expired  "Your session expired — sign in again."          [Sign in] → /auth/login?next=<this page>
//   too_large        no banner — the form says it at the field (the error's own message).
//
// It never reloads by itself: what is typed on the page is the person's. Reload and Sign in first write the page's
// boxes down (lib/formRescue); when the page comes back they are filled in again and a line says so.

import { useEffect, useState } from "react";
import { ACTION_HALT_EVENT, installActionGuard, lastActionHalt, onActionHalt, type ActionHaltKind, ACTION_HALT_WORDS } from "@/lib/actionGuard";
import { rescueForm, restoreForm } from "@/lib/formRescue";
import { trackTraffic, trafficRoute } from "@/lib/traffic-client";
import { TRAFFIC_EVENTS } from "@/lib/traffic-contract";
import s from "./action-halt-banner.module.css";

installActionGuard();

const EVENT_OF: Record<ActionHaltKind, (typeof TRAFFIC_EVENTS)[keyof typeof TRAFFIC_EVENTS]> = {
  deploy_skew: TRAFFIC_EVENTS.deploySkew,
  session_expired: TRAFFIC_EVENTS.sessionExpired,
  too_large: TRAFFIC_EVENTS.uploadTooLarge,
};

// One event per kind per page load: a polling badge on a stale tab must not send one a minute.
const sent = new Set<ActionHaltKind>();
if (typeof window !== "undefined") {
  onActionHalt((kind) => {
    if (sent.has(kind)) return;
    sent.add(kind);
    trackTraffic(EVENT_OF[kind], { route: trafficRoute(window.location.pathname) });
  });
}

function loginHref(): string {
  const here = `${window.location.pathname}${window.location.search}`;
  const door = window.location.pathname.startsWith("/admin") ? "/admin/login" : window.location.pathname.startsWith("/influencer") ? "/influencer/login" : "/auth/login";
  return `${door}?next=${encodeURIComponent(here)}`;
}

export function ActionHaltBanner() {
  const [kind, setKind] = useState<ActionHaltKind | null>(null);
  const [kept, setKept] = useState<number | null>(null);

  useEffect(() => {
    const show = (k: ActionHaltKind | null) => {
      if (k === "deploy_skew" || k === "session_expired") setKind((cur) => (cur === "session_expired" ? cur : k));
    };
    show(lastActionHalt());
    const onHalt = (e: Event) => show((e as CustomEvent<{ kind: ActionHaltKind }>).detail?.kind ?? null);
    window.addEventListener(ACTION_HALT_EVENT, onHalt);
    const stop = restoreForm((n) => {
      if (n > 0) setKept(n);
    });
    return () => {
      window.removeEventListener(ACTION_HALT_EVENT, onHalt);
      stop();
    };
  }, []);

  useEffect(() => {
    if (kept == null) return;
    const t = window.setTimeout(() => setKept(null), 6000);
    return () => window.clearTimeout(t);
  }, [kept]);

  if (!kind && kept == null) return null;

  if (!kind) {
    return (
      <div className={s.wrap} role="status" data-action-halt="restored">
        <div className={s.card}>
          <span className={s.text}>What you typed is back in the form.</span>
          <button type="button" className={s.ghost} onClick={() => setKept(null)}>
            OK
          </button>
        </div>
      </div>
    );
  }

  const go = () => {
    rescueForm();
    if (kind === "session_expired") window.location.assign(loginHref());
    else window.location.reload();
  };

  return (
    <div className={s.wrap} role="alert" data-action-halt={kind}>
      <div className={s.card}>
        <span className={s.text}>{ACTION_HALT_WORDS[kind]}</span>
        <button type="button" className={s.btn} onClick={go}>
          {kind === "session_expired" ? "Sign in" : "Reload"}
        </button>
      </div>
    </div>
  );
}
