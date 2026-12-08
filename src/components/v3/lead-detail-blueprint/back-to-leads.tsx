"use client";
// "‹ MY LEADS" GOES BACK TO THE SAME LIST (audit WORK-001, 2026-11-25). The Leads sheet keeps its search and
// filters in its address and leaves the last one in this tab (leads-behavior keepListInAddress, sessionStorage
// `jf:leads:list`); this link returns there instead of to the whole list. Anything that isn't the Leads page's own
// address is ignored, so a stored value can never send the link anywhere else.
import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState } from "react";

const LIST_KEY = "jf:leads:list";
const SAFE = /^\/dashboard\/leads(\?[^#\s]{0,600})?$/;

export function BackToLeads({ className }: { className?: string }) {
  const [href, setHref] = useState("/dashboard/leads");
  useEffect(() => {
    try {
      const kept = window.sessionStorage.getItem(LIST_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this tab's storage after hydration
      if (kept && SAFE.test(kept)) setHref(kept);
    } catch {
      /* storage off: the whole list */
    }
  }, []);
  return (
    <Link className={className} href={href as Route}>
      ‹ My leads
    </Link>
  );
}
