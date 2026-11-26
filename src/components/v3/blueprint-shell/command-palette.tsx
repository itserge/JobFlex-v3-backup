"use client";

// Blueprint command palette — the topbar search, opened.
//
// The topbar has always carried a search field and a ⌘K chip, and neither did
// anything: the input was a dead `<input>` and the chip was decoration. This is
// what they open.
//
// The classic shell already had one (src/components/layout/CommandK.tsx) with
// the right item list; this is that behaviour in the blueprint's own vocabulary,
// living in the shared shell so it is available on every blueprint page without
// each page mounting its own.
//
// GO items come from NAV_SECTIONS rather than a second hardcoded list — the nav
// map is already the single source of truth for what pages exist, and a palette
// that lists pages the sidebar does not (or misses ones it has) is worse than no
// palette. CREATE items are the two things you can make from anywhere.
//
// RECORDS (audit WORK-010, 2026-11-25): the field says "Search clients,
// proposals, leads…", but this palette only ever searched page names — an
// existing client's exact name came back "Nothing matches" while the Clients
// list held it. The classic palette searched records (actions/search
// globalSearch); this one does again, for the roles that may open those lists.
// Strong page matches come first, then the records, each tagged with its kind,
// then the loose letter-by-letter page matches.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { globalSearch, type SearchHit } from "@/actions/search";
import { canOpen, isLimitedRole, navSectionsFor, flattenNavItems } from "./nav-map";
import { useNavHidden, useNavLocked, useNavRole, useNavView, type NavView } from "./nav-role";

type Group = "Go" | "Create" | "Clients" | "Proposals" | "Leads";

type Item = {
  key: string;
  group: Group;
  label: string;
  hint: string;
  icon: string;
  href: string;
  /** A client, proposal or lead — its hint is the record's own words, not a mono section name. */
  record?: boolean;
  /** The kind's tag on a record row (CLIENT / PROPOSAL / LEAD); pages and CREATE rows use TAG. */
  tag?: string;
};

/** Each record kind: its band, its tag, its icon (the sidebar's) and the list that has to be open to the account. */
const RECORD: Record<SearchHit["type"], { group: Group; tag: string; icon: string; list: string }> = {
  client: { group: "Clients", tag: "CLIENT", icon: "i-users", list: "/dashboard/clients" },
  proposal: { group: "Proposals", tag: "PROPOSAL", icon: "i-file", list: "/dashboard/proposals" },
  lead: { group: "Leads", tag: "LEAD", icon: "i-target", list: "/dashboard/leads" },
};

const TAG: Record<"Go" | "Create", string> = { Go: "GO", Create: "CREATE" };

/** Below this a page match is a loose letter-by-letter one (score's subsequence rung). */
const STRONG = 30;

/** The two things worth making from anywhere. Everything else is navigation. */
const CREATE: Item[] = [
  {
    key: "create-smart",
    group: "Create",
    label: "Smart Proposal",
    hint: "Describe the job, get a priced breakdown",
    icon: "i-bulb",
    href: "/dashboard/advanced-ai",
  },
  {
    key: "create-manual",
    group: "Create",
    label: "Manual Proposal",
    hint: "Build it line by line",
    icon: "i-file",
    href: "/dashboard/proposals/new",
  },
];

/** The palette for one role. GO comes from that role's nav — the same
 *  navSectionsFor() the sidebar and the drawer draw — so a page the sidebar
 *  hides can never be reachable by typing its name instead. CREATE rows are
 *  tested individually: they are not nav items, so nothing else would catch a
 *  worker landing on the proposal builder from a keystroke. */
function buildItems(role: string | null, locked: readonly string[], hidden: readonly string[], view?: NavView): Item[] {
  const go: Item[] = [];
  for (const section of navSectionsFor(role, locked, hidden, view)) {
    for (const item of flattenNavItems(section.items)) {
      if (item.href === "#") continue; // surfaces with no page yet stay unlisted
      go.push({
        key: "go-" + item.href,
        group: "Go",
        label: item.label,
        hint: section.label,
        icon: item.icon,
        href: item.href,
      });
    }
  }
  return go.concat(CREATE.filter((item) => canOpen(role, item.href, locked)));
}

/** Subsequence match, so "prop" finds Proposals and "trbd" finds Trade board. */
function score(item: Item, q: string): number {
  if (!q) return 1;
  const label = item.label.toLowerCase();
  const hint = item.hint.toLowerCase();
  if (label.startsWith(q)) return 100;
  if (label.includes(q)) return 60;
  if (hint.includes(q)) return 30;
  let i = 0;
  for (const ch of label) if (ch === q[i]) i += 1;
  return i === q.length ? 10 : 0;
}

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Held separately from `open` so the box can animate OUT before it unmounts —
  // the same reason the dialogs use a `.mdl--closing` class rather than dropping
  // straight to display:none.
  const [closing, setClosing] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const role = useNavRole();
  const locked = useNavLocked();
  const hidden = useNavHidden();
  const view = useNavView();
  const items = useMemo(() => buildItems(role, locked, hidden, view), [role, locked, hidden, view]);
  // Records are searched for the office roles only — the same line the server
  // draws (globalSearch asks requireManager); a crew or sales seat searches pages.
  const searchesRecords = role !== null && !isLimitedRole(role);
  const recordKinds = useMemo(
    () => (Object.keys(RECORD) as SearchHit["type"][]).filter((k) => searchesRecords && canOpen(role, RECORD[k].list, locked)),
    [searchesRecords, role, locked],
  );
  // The record search: debounced, and only the latest answer is kept (a slow
  // reply for "meg" must not land on top of the one for "megan").
  const [found, setFound] = useState<{ q: string; hits: SearchHit[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const askId = useRef(0);
  const needleRaw = q.trim();
  useEffect(() => {
    if (!open || !recordKinds.length || needleRaw.length < 2) return;
    const id = ++askId.current;
    const t = setTimeout(() => {
      globalSearch(needleRaw)
        .then((hits) => {
          if (id !== askId.current) return;
          setFailed(false);
          setFound({ q: needleRaw, hits });
        })
        .catch(() => {
          if (id !== askId.current) return;
          setFailed(true);
          setFound({ q: needleRaw, hits: [] });
        });
    }, 180);
    return () => clearTimeout(t);
  }, [open, recordKinds, needleRaw]);
  const searching = recordKinds.length > 0 && needleRaw.length >= 2 && found?.q !== needleRaw;
  // Rows carry their own "is this the first of its group" flag, computed here
  // rather than by mutating a cursor while mapping — a running variable read and
  // written during render is exactly the pattern React's rules forbid, and it
  // silently produces the wrong headers under a re-render that starts midway.
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const scored = items
      .map((it) => ({ it, s: score(it, needle) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s);
    const records: Item[] =
      found && found.q === q.trim()
        ? found.hits
            .filter((h) => recordKinds.includes(h.type))
            .map((h) => ({
              key: `${h.type}-${h.id}`,
              group: RECORD[h.type].group,
              label: h.title,
              hint: h.subtitle ?? "",
              icon: RECORD[h.type].icon,
              href: h.href,
              record: true,
              tag: RECORD[h.type].tag,
            }))
        : [];
    const strong = scored.filter((r) => r.s >= STRONG).map((r) => r.it);
    const loose = scored.filter((r) => r.s < STRONG).map((r) => r.it);
    // With records on screen the loose page matches step back — a client's name
    // spelled out letter by letter is not a request for "Video estimator".
    const hits = strong
      .slice(0, 8)
      .concat(records, loose.slice(0, Math.max(0, (records.length ? 4 : 12) - strong.length)));
    return hits.map((it, i) => ({
      it,
      header: i === 0 || hits[i - 1].group !== it.group ? it.group : null,
    }));
  }, [items, q, found, recordKinds]);
  const scope = recordKinds.length
    ? `your ${recordKinds.map((k) => RECORD[k].group.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " and $1")} or the app's pages`
    : "the app's pages";

  const close = useCallback(() => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
    setClosing(true);
    // Matches the exit duration in the stylesheet.
    exitTimer.current = setTimeout(() => {
      setOpen(false);
      setClosing(false);
      setQ("");
      setActive(0);
    }, 160);
  }, []);

  const show = useCallback(() => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
    setClosing(false);
    setQ("");
    setActive(0);
    setOpen(true);
  }, []);

  // ⌘K / Ctrl+K from anywhere, plus the topbar field, which dispatches this.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) close();
        else show();
      }
    };
    const onOpen = () => show();
    document.addEventListener("keydown", onKey);
    document.addEventListener("jf:command-palette", onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("jf:command-palette", onOpen);
    };
  }, [open, show, close]);

  useEffect(() => {
    if (open && !closing) inputRef.current?.focus();
  }, [open, closing]);

  useEffect(() => () => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
  }, []);

  if (!open) return null;

  const run = (href: string) => {
    close();
    router.push(href as Route);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[active];
      if (hit) run(hit.it.href);
    }
  };

  return (
    <div className={"cmdk" + (closing ? " cmdk--closing" : "")} role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="cmdk-bg" onMouseDown={close} />
      <div className="cmdk-box" onKeyDown={onKeyDown}>
        <div className="cmdk-head">
          <svg className="ic cmdk-head-ic">
            <use href="#i-search" />
          </svg>
          <input
            ref={inputRef}
            className="cmdk-in"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            placeholder={recordKinds.length ? "Search clients, proposals, leads…" : "Search pages and tools…"}
            aria-label="Search"
            autoComplete="off"
          />
          <kbd className="cmdk-esc">ESC</kbd>
        </div>

        <ul className="cmdk-list" role="listbox">
          {results.map(({ it, header }, i) => {
            return (
              <li key={it.key}>
                {header && <div className="cmdk-group">{header}</div>}
                <button
                  type="button"
                  className={"cmdk-item" + (i === active ? " on" : "")}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  // mousedown, not click: the default would blur the input first
                  onMouseDown={(e) => {
                    e.preventDefault();
                    run(it.href);
                  }}
                >
                  <svg className="ic cmdk-item-ic">
                    <use href={`#${it.icon}`} />
                  </svg>
                  <span className="cmdk-item-t">
                    <span className="cmdk-item-l">{it.label}</span>
                    {it.hint && <span className={"cmdk-item-h" + (it.record ? " cmdk-item-h--rec" : "")}>{it.hint}</span>}
                  </span>
                  <span className="cmdk-tag">{it.tag ?? TAG[it.group as "Go" | "Create"]}</span>
                </button>
              </li>
            );
          })}
          {searching && (
            <li className="cmdk-empty cmdk-empty--soft" aria-live="polite">
              Searching your clients, proposals and leads…
            </li>
          )}
          {!searching && results.length === 0 && (
            <li className="cmdk-empty" aria-live="polite">
              {failed
                ? `Your clients, proposals and leads couldn't be searched just now — try again. No page matches “${q.trim()}”.`
                : `Nothing matches “${q.trim()}” in ${scope}.`}
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
