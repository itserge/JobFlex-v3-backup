"use client";

// THE OPEN SETTINGS PANE RIDES IN THE ADDRESS (audit brief 10, SET-005, 2026-12-01) — one hook for the desk shell
// (settings-content) and the phone shell (mobile-settings).
//
// Picking a pane used to change only the page's memory, so Settings → SmartBook → "Texting" → Back came home to
// Account and the owner had to find SmartBook again. Now:
//   · picking a pane (or an Integrations sub-tab) writes `?tab=` (+ `&sub=`) with replaceState — Back and Forward land
//     on it, and the address can be shared (settings-data settingsPlaceSearch);
//   · the address steers a page that is already open — the sidebar's Settings while a pane is up is a clean visit, and
//     a clean /dashboard/settings opens Account as before. Derived from the params when they change, without an effect;
//     our own replaceState asks for the pane already showing, so it changes nothing.
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { settingsPaneOf, settingsPlaceSearch, type RailKey, type SubTabKey } from "./settings-data";

/** `subKeys`: the shell's own sub-tabs — a `?sub=` among them always means Integrations / Payments. */
export function useSettingsPlace(initialPane: RailKey | undefined, subKeys: ReadonlySet<string>): { active: RailKey; sub: SubTabKey | undefined; show: (rail: RailKey, next?: SubTabKey) => void } {
  const params = useSearchParams();
  const tabParam = params.get("tab");
  const subParam = params.get("sub");
  const subOf = (raw: string | null) => (raw && subKeys.has(raw) ? (raw as SubTabKey) : undefined);
  const [active, setActive] = useState<RailKey>(settingsPaneOf(tabParam, subParam, subKeys, initialPane));
  const [sub, setSub] = useState<SubTabKey | undefined>(subOf(subParam));

  const place = `${tabParam ?? ""}|${subParam ?? ""}`;
  const [seenPlace, setSeenPlace] = useState(place);
  if (place !== seenPlace) {
    setSeenPlace(place);
    const want = settingsPaneOf(tabParam, subParam, subKeys, initialPane);
    if (want !== active) setActive(want);
    const wantSub = subOf(subParam);
    if (wantSub && wantSub !== sub) setSub(wantSub);
  }

  const show = (rail: RailKey, next?: SubTabKey) => {
    setActive(rail);
    if (next) setSub(next);
    if (typeof window === "undefined") return;
    const search = settingsPlaceSearch(window.location.search, rail, rail === "integrations" ? (next ?? sub) : undefined);
    if (search !== window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname + search + window.location.hash);
  };
  return { active, sub, show };
}
