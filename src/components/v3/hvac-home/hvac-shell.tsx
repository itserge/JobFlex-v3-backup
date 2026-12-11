"use client";

// THE HVAC WORKSPACE'S FRAME (2026-12-10; admins only for now, like the workspace itself).
//
// Owner, after the first look at the new screens: "those buttons on the top, they shouldn't disappear. It just
// opens the pages under those buttons. That way you don't have to click go back." So the six buttons — New job,
// My HVAC jobs, Service desk, Stock, Service menu, Equipment catalog — are no longer a row of the home: they stand
// on top of every HVAC page, the one you are on lit, and each page opens under them.
//
// The frame is also what gives the older pages (the estimator, the service desk, the inventory, the catalog) the
// workspace's look: it carries the class `hv-one`, which hvac-one-look.css and each page's own "modern look" block
// answer to. A panel drawn outside the page (the overlay layer) is reached through `hv-one-root` on the document.
// Which button an address belongs to is lib/hvac/workspaceTabs — nothing here decides anything else.

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { usePathname, useSearchParams } from "next/navigation";
import { BookOpen, ClipboardList, Headset, Plus, Tags, Warehouse } from "lucide-react";
import { HVAC_TABS, hvacTabOf, type HvacTabId } from "@/lib/hvac/workspaceTabs";
import s from "./hvac-home.module.css";

const ICON: Record<HvacTabId, React.ReactNode> = {
  new: <Plus />,
  jobs: <ClipboardList />,
  desk: <Headset />,
  stock: <Warehouse />,
  menu: <Tags />,
  catalog: <BookOpen />,
};

function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).map((n) => s[n as string] ?? "").join(" ");
}

/** The six buttons. `current` is null only for the instant before the address is known. */
function Strip({ current }: { current: HvacTabId | null }) {
  const ref = React.useRef<HTMLElement>(null);
  // On a phone the six are one row to swipe: the lit one is brought into view, sideways only.
  React.useEffect(() => {
    const nav = ref.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !on || nav.scrollWidth <= nav.clientWidth + 1) return;
    nav.scrollLeft = Math.max(0, on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2);
  }, [current]);
  return (
    <nav ref={ref} className={cx("places")} aria-label="HVAC pages" data-hvac-tabs={current ?? ""}>
      {HVAC_TABS.map((t) => (
        <Link key={t.id} href={t.href as Route} className={cx("place", t.id === current && "place-on")} aria-current={t.id === current ? "page" : undefined} data-hvac-tab={t.id}>
          <span className={cx("place-ic")}>{ICON[t.id]}</span>
          <span className={cx("place-txt")}><b>{t.label}</b><span>{t.note}</span></span>
        </Link>
      ))}
    </nav>
  );
}

function LiveStrip() {
  const pathname = usePathname() ?? "";
  const search = useSearchParams();
  return <Strip current={hvacTabOf(pathname, search)} />;
}

export function HvacShell({ children }: { children: React.ReactNode }) {
  // The panels a page draws outside itself (a sheet in the overlay layer) take the look through the document.
  React.useEffect(() => {
    document.documentElement.classList.add("hv-one-root");
    return () => document.documentElement.classList.remove("hv-one-root");
  }, []);
  return (
    <div className={`hv-one ${cx("shell")}`} data-hvac-shell>
      <React.Suspense fallback={<Strip current={null} />}>
        <LiveStrip />
      </React.Suspense>
      {children}
    </div>
  );
}
