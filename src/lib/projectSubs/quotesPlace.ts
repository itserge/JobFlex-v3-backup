// THE QUOTES QUEUE KEEPS ITS PLACE (audit brief 03, CON-002, 2026-11-30). Pure, client-safe.
//
// Construction → Quotes → Status "Quoted" → a row's project → the project's Subcontractors desk → its
// "Quotes & Proposals" link came back on Every status, all the quotes and the whole amount: the owner picked Quoted
// again to go on with the same review. The queue's choices now ride in its address (`?status=QUOTED&sort=amount-desc`,
// replaceState, the Leads list's way from brief 01), so browser Back lands on them; the last address is kept in this
// tab (`jf:quotes:list`) for the desk's link. A fresh Quotes (the sidebar) still opens on everything. The rows, the
// count and the amount are always worked out again from the quotes the server reads now — only the choices are kept.

import { QUOTE_STATUSES } from "@/lib/projectSubs/shared";

export const QUOTE_SORTS = ["newest", "oldest", "amount-desc", "amount-asc", "company"] as const;
export type QuoteSort = (typeof QUOTE_SORTS)[number];

export type QuotesPlace = {
  q: string;
  project: string;
  trade: string;
  status: string;
  min: string;
  max: string;
  from: string;
  to: string;
  sort: QuoteSort;
};

export const QUOTES_START: QuotesPlace = { q: "", project: "", trade: "", status: "", min: "", max: "", from: "", to: "", sort: "newest" };

/** This tab's last queue address — read by the project desk's "Quotes & Proposals" link. */
export const QUOTES_LIST_KEY = "jf:quotes:list";

const PARAMS = ["q", "project", "trade", "status", "min", "max", "from", "to", "sort"] as const;

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function get(p: Params, k: string): string {
  if (p instanceof URLSearchParams) return p.get(k) ?? "";
  const v = p[k];
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/** The queue's choices from an address. Anything odd is dropped, never trusted: this is typed by hand at worst. */
export function readQuotesPlace(p: Params): QuotesPlace {
  const q = get(p, "q");
  const project = get(p, "project");
  const trade = get(p, "trade");
  const status = get(p, "status");
  const sort = get(p, "sort");
  const amount = (v: string) => (/^[\d.,$ ]{1,14}$/.test(v) ? v : "");
  const day = (v: string) => (/^[\d-]{1,10}$/.test(v) ? v : "");
  return {
    q: q.length <= 100 ? q : "",
    project: /^[A-Za-z0-9_-]{1,64}$/.test(project) ? project : "",
    trade: trade.length <= 60 ? trade : "",
    status: (QUOTE_STATUSES as readonly string[]).includes(status) ? status : "",
    min: amount(get(p, "min")),
    max: amount(get(p, "max")),
    from: day(get(p, "from")),
    to: day(get(p, "to")),
    sort: (QUOTE_SORTS as readonly string[]).includes(sort) ? (sort as QuoteSort) : "newest",
  };
}

/** `search` with the queue's choices written in — only what differs from the start; other parameters are kept. */
export function quotesPlaceSearch(search: string, place: QuotesPlace): string {
  const p = new URLSearchParams(search);
  PARAMS.forEach((k) => p.delete(k));
  PARAMS.forEach((k) => {
    const v = place[k];
    if (v && v !== QUOTES_START[k]) p.set(k, v);
  });
  const out = p.toString();
  return out ? `?${out}` : "";
}

/** A kept queue address the desk's link may use: the queue's own page (`base`), with a query at most. */
export function quotesReturnHref(kept: string | null | undefined, base: string): string | null {
  if (!kept || kept.length > 700) return null;
  const [path, query = ""] = kept.split("?");
  if (path !== base || kept.includes("#") || /\s/.test(kept)) return null;
  return query ? `${base}?${query}` : base;
}
