// BUSINESS ADVISOR · TRADE NOTES (2026-11-25, after the founder's bench: nine of the ten things he judges came out at
// 4 or 5, and "trade sense" at 3 — sound advice that could have been for any trade). The prompt asks for it in Phase 1:
// "Trade-specific intelligence, not generic business platitudes … an extensible expert playbook by trade … These are
// hypothesis categories — not claims that the current database captures all fields."
//
// So a note is WHAT TO LOOK AT in a trade, never a fact about a company and never a figure. It is handed to the model
// as its own kind of fact (label "trade"), the page shows it under the advice that used it as a "Trade note", and code
// keeps the citation only when the advice's own words take the note up (`taken`). Pure: no database, no model.
//
// `from`: "plan" — the categories are the prompt's own list for that trade (roofing; remodeler / home builder; HVAC;
// deck / fence / gutter). "draft" — the prompt names no list for the trade; written in the same manner and waiting for
// the founder's read. No note names an organisation, a study or what "most contractors" do, and none holds a number
// (the check pins both).
import type { SnapFact } from "./snapshot";

export type TradeNote = { id: string; name: string; text: string; /** Words that show an answer took this note up. */ seen: RegExp };
export type TradeBook = { id: string; trade: string; hears: RegExp; from: "plan" | "draft"; notes: TradeNote[] };

/** Said with every note, to the model and on the page. */
export const TRADE_NOTE = "How this kind of work usually runs: something to check. It is not a fact about your company.";
/** At most this many notes are handed over, the first of each trade's list first. */
export const TRADE_NOTES_MAX = 6;

export const TRADE_BOOKS: readonly TradeBook[] = [
  {
    id: "roofing",
    trade: "Roofing",
    hears: /\broof|\btecho|\btejad/i,
    from: "plan",
    notes: [
      { id: "pay", name: "how each kind of roof is paid", text: "Insurance and storm work is usually paid by the insurer, in parts, and after the work; a roof the homeowner pays for can carry a deposit. Check which kind most of the work is, and how long each takes to pay, before counting on the money.", seen: /insur|storm|adjust[eo]r|claims?\b|homeowner pays/i },
      { id: "days", name: "days on the roof against days priced", text: "Weather, rotten decking found at tear-off and waiting on a material delivery are where a roof's labor runs over. Check the days priced against the days worked on the last few roofs.", seen: /weather|rain|decking|tear[- ]?off|deliver|days (?:priced|worked|on the roof)|crew[- ]days?/i },
      { id: "materials", name: "materials against the measure", text: "Shingles and underlayment ordered against what the roof measured, and what was wasted or went back to the supplier.", seen: /shingles?|underlayment|waste|went back|supplier|roof measured|takeoff/i },
      { id: "callbacks", name: "callbacks and leaks", text: "A return trip to a roof already paid for is a cost that never shows on the job. Check how many jobs needed one.", seen: /callbacks?|call[- ]backs?|leaks?|return trips?|warranty|go(?:ing|es)? back/i },
      { id: "season", name: "storm weeks and slow weeks", text: "Crews, trucks and payments sized for the storm weeks are still paid for in the slow ones. Check what the slow months cost before adding anything that is paid every month.", seen: /season|storm|slow (?:months?|weeks?|season)|winter|off[- ]season/i },
    ],
  },
  {
    id: "gutters",
    trade: "Gutters",
    hears: /\bgutter|\bcanal(?:o|ó)n|\bcanaletas?\b/i,
    from: "plan",
    notes: [
      { id: "throughput", name: "jobs a crew finishes in a day", text: "Gutter jobs are short, so drive time between them and a second trip for a missed part decide what a crew brings in. Check the jobs finished per crew-day before deciding the crews are full.", seen: /drive time|driving|route|second trip|per crew[- ]day|jobs? (?:a|per|each|in a) day|crew[- ]days?|finish(?:es|ed)? in a day/i },
      { id: "pay", name: "paid the day the job is done", text: "A short job can be paid the day the crew finishes. Check how many are still unpaid a week after the crew left: that gap is cash a new crew would need.", seen: /day (?:the crew|it|they) finish|same day|on completion|unpaid a week after|before the crew leaves|day the job is done|short jobs?/i },
      { id: "measure", name: "feet measured against feet installed", text: "Corners, downspouts and guards priced one by one rather than guessed, and feet measured against feet installed.", seen: /downspouts?|corners?|guards?|\bfeet\b|footage/i },
      { id: "season", name: "the autumn rush and the quiet months", text: "Check whether the work that fills the book today is a rush that ends, before taking on anything paid every week.", seen: /season|autumn|fall|rush|quiet months?|slow months?/i },
    ],
  },
  {
    id: "remodel",
    trade: "Remodeling",
    hears: /\bremodel|\brenovat|\bkitchen|\bbath|\bhome ?build|\bnew construction|\bgeneral contract|\badditions?\b|\bremodelaci|\brenovaci|\bcocinas?\b|\bba(?:ñ|n)os?\b|\bconstrucci(?:o|ó)n nueva|\bcontratista general|\bampliaci/i,
    from: "plan",
    notes: [
      { id: "changes", name: "changes and what is found behind the wall", text: "Work the customer adds, and what turns up once a wall or floor is opened. Each one priced and agreed in writing before it starts, or it is work done for nothing.", seen: /change orders?|in writing|written|sign(?:ed|s)? off|opened up|behind the wall|hidden|concealed|agreed before/i },
      { id: "draws", name: "how a long job is paid", text: "A deposit and a payment as each stage finishes, against everything at the end. A remodel paid at the end is paid for by the company for weeks.", seen: /\bstages?\b|\bdraws?\b|progress payments?|milestones?/i },
      { id: "allowances", name: "allowances and picks", text: "Fixtures and finishes chosen above their allowance, and small upgrades that add up. Check what was allowed against what was bought.", seen: /allowances?|selections?|picks\b|fixtures?|finishes|upgrades?/i },
      { id: "subs", name: "subcontractors' quotes against their bills", text: "What each subcontractor quoted against what each billed, and costs already promised on jobs that are still open.", seen: /subcontractors?|\bsubs\b|committed|quoted against/i },
      { id: "schedule", name: "late decisions and long waits", text: "A customer decision that comes late, or cabinets and windows ordered late, leave a crew standing. Check which jobs waited, and on what.", seen: /long[- ]lead|cabinets?|windows?|late decisions?|decisions? (?:that )?comes? late|waiting on|standing/i },
    ],
  },
  {
    id: "hvac",
    trade: "HVAC",
    hears: /\bhvac\b|\bheating\b|\bcooling\b|\bair[- ]?condition|\bfurnace|\bcalefacci|\baire acondicionado|\bclimatizaci|\bcalentador/i,
    from: "plan",
    notes: [
      { id: "mix", name: "service calls against installs", text: "They are two kinds of work. A service call goes to whoever answers first; an install is won by the quote and the follow-up. Check which one most of the work is: it decides where a slow reply costs the most.", seen: /service calls?|installs?|installations?|replacements?|repairs?|maintenance/i },
      { id: "techs", name: "technician hours on paid work", text: "Hours on paid work against hours driving, waiting on a part or going back. Check a week of one technician's days.", seen: /technicians?|techs?\b|driving|drive time|waiting on (?:a )?parts?|paid work|billable/i },
      { id: "season", name: "the peaks and the slow months", text: "Summer and winter fill the book; spring and autumn do not. Maintenance plans sold in the slow months steady the year. Check what the slow months bring in.", seen: /season|peaks?|slow (?:months?|spring|fall|autumn)|maintenance (?:plans?|agreements?|contracts?)|spring|autumn/i },
      { id: "equipment", name: "equipment and parts", text: "What a unit cost against what it was priced at, and parts used from the truck that were never billed.", seen: /equipment|units?\b|parts\b|from the truck/i },
      { id: "callbacks", name: "callbacks", text: "A return visit to a job already paid for. Check how many jobs needed one, and for what.", seen: /callbacks?|call[- ]backs?|return visits?|go(?:ing|es)? back|warranty/i },
    ],
  },
  {
    id: "decks",
    trade: "Decks",
    hears: /\bdeck|\bterrazas?\b|\btarimas?\b/i,
    from: "plan",
    notes: [
      { id: "takeoff", name: "the material list against what was used", text: "Boards, posts and hardware counted before the job against what was used, and the waste on cuts. Check it on the last few decks.", seen: /material list|takeoff|waste|lumber|boards?|posts?\b|hardware/i },
      { id: "days", name: "crew days priced against crew days worked", text: "Footings, permits, inspections and weather are where a deck stands waiting while the crew is paid. Check the days priced against the days worked.", seen: /crew[- ]days?|days (?:priced|worked)|permits?|inspections?|footings?|weather/i },
      { id: "season", name: "a full summer and a thin winter", text: "Overhead goes on through the months with little building. Deposits taken in winter for spring decks bridge them. Check what the thin months cost.", seen: /season|winter|spring|thin months?|slow months?|off[- ]season/i },
      { id: "changes", name: "changes on site", text: "A bigger deck, another set of stairs, a different railing: priced and agreed before it is built.", seen: /stairs?|railings?|bigger deck|agreed before it is built|changes? on site/i },
      { id: "leadtime", name: "special-order materials", text: "Decking and railings ordered late hold up the job and its last payment.", seen: /lead time|special[- ]order|ordered late|railings?|composite|hold up/i },
    ],
  },
  {
    id: "fences",
    trade: "Fences",
    hears: /\bfenc|\bcercas?\b|\bvallas?\b|\bcercos?\b/i,
    from: "plan",
    notes: [
      { id: "estimates", name: "a price sheet for the common fences", text: "A written price by the foot for the common fence types, with gates, corners and hard ground priced on their own, lets someone other than the owner quote a simple job.", seen: /price sheet|price list|by the foot|per[- ]foot|standard prices?|gates?|quote (?:a|the) simple/i },
      { id: "days", name: "what must be settled before the crew is sent", text: "Utility marking, permits and the property line decide when a fence can start. A crew sent before they are settled loses the day.", seen: /utilit(?:y|ies)|marking|permits?|property lines?|survey|before the crew|job sheet|loses? the day/i },
      { id: "materials", name: "materials ordered against materials used", text: "Posts, panels and concrete ordered against what the job took, and special-order gates ordered late.", seen: /panels?|posts?\b|materials? (?:ordered|used|order)|special[- ]order|ordered late/i },
      { id: "season", name: "a full summer and a thin winter", text: "Overhead goes on through the months when the ground is frozen or wet. Check what those months cost.", seen: /season|winter|frozen|thin months?|slow months?|off[- ]season/i },
    ],
  },
  {
    id: "lawn",
    trade: "Lawn care and landscaping",
    hears: /\blawn|\blandscap|\bmow|\byard|\bjard(?:i|í)n|\bc(?:e|é)sped|\bpaisaj|\bjardiner/i,
    from: "draft",
    notes: [
      { id: "winter", name: "what the months without work cost", text: "Where winter stops the work, trucks, insurance and any pay kept on still go out. Add up what those months cost, and what must be put aside in the season to cover them.", seen: /winter|off[- ]season|months? without work|december|put aside|set aside|cover (?:the|those) months/i },
      { id: "winterwork", name: "work and money for the cold months", text: "Work the same crews and trucks can do in the cold months, such as snow and ice or clean-ups at each end of the season, and next season's service sold in autumn with a payment up front. Which fits depends on what the customers ask for.", seen: /snow|\bice\b|plow|clean[- ]?ups?|sold in (?:the )?(?:autumn|fall)|next season|pre[- ]?(?:sold|sell|pay|paid)|renew/i },
      { id: "route", name: "the route", text: "Repeat visits are the business: the stops a crew makes in a day, the drive time between them, and the customers who leave during the season.", seen: /route|stops? (?:a|per|in a|each) day|drive time|repeat (?:visits?|customers?)|recurring|customers? who (?:leave|left|cancel)/i },
      { id: "price", name: "the price of a visit against the time it takes", text: "Old customers on old prices are where a route stops paying. Check the minutes a visit really takes against what it is charged.", seen: /per visit|a visit|minutes|old prices?/i },
      { id: "billing", name: "how repeat customers pay", text: "After each visit, by the month, or for the season ahead. Small monthly bills paid late add up; a card kept on file or payment ahead closes the gap.", seen: /by the month|monthly (?:bills?|billing|invoices?)|after each visit|season ahead|card (?:kept )?on file|payment ahead/i },
      { id: "installs", name: "one-off jobs against the route", text: "A planting or stone job needs a deposit for its materials, and should not pull the crews off the repeat route.", seen: /one[- ]off|planting|stone|\binstalls?\b|off the (?:repeat )?route/i },
    ],
  },
  {
    id: "painting",
    trade: "Painting",
    hears: /\bpaint|\bpintur|\bpintor/i,
    from: "draft",
    notes: [
      { id: "labor", name: "hours priced against hours worked", text: "Labor is most of a paint job, and preparation (scraping, patching, masking) is where the hours go over. Check the hours priced against the hours worked on the last few jobs.", seen: /hours (?:priced|worked)|\bprep\b|preparation|scrap|patch|mask/i },
      { id: "scope", name: "what the price covered", text: "Coats, rooms, trim and repairs. An extra room or a colour changed on site: agreed and billed, or done on a handshake.", seen: /coats?\b|\btrim\b|colou?rs?|extra rooms?|handshake|what the price covered/i },
      { id: "weather", name: "outside work and the cold months", text: "Outside work stops for rain and for the cold months. Check whether inside work is lined up for them.", seen: /weather|rain|outside work|exterior|interior|inside work|cold months|winter/i },
      { id: "repeat", name: "where the work comes from", text: "Repeat customers, builders and property managers want a quote fast; a homeowner buying once compares prices. Check which the work mostly is: it decides whether speed or price wins it.", seen: /repeat customers?|builders?|property managers?|compares? prices|where (?:the|your) work comes from|buying once/i },
      { id: "pay", name: "a deposit and the last day", text: "A deposit that covers the paint, and the rest on the last day at the walk-through, keeps a short job from waiting to be paid.", seen: /deposit (?:that covers|for) the paint|paint deposit|walk[- ]?through|last day/i },
    ],
  },
  {
    id: "concrete",
    trade: "Concrete",
    hears: /\bconcrete|\bflatwork|\bconcreto|\bcemento|\bhormig/i,
    from: "draft",
    notes: [
      { id: "added", name: "work added on the day", text: "A wider drive, another pad, a thicker slab: agreed and priced before the forms go in, or it is poured for nothing.", seen: /wider|another pad|thicker|\bslabs?\b|driveways?|before the forms|\bpours?\b|poured/i },
      { id: "base", name: "what is under it", text: "A deeper base, more rebar or poor ground found on the day belongs in the price as its own line, not as a pad on every job.", seen: /base\b|rebar|ground|soil|own line|excavat/i },
      { id: "yards", name: "concrete ordered against concrete poured", text: "A short load, an overage or a second truck are costs the price may not carry. Check the yards ordered against the yards poured.", seen: /yards?\b|short loads?|overage|second truck|ordered against|ready[- ]mix/i },
      { id: "weather", name: "the pour day", text: "Rain, heat and frost move a pour, and a crew and a pump booked for a lost day are still paid.", seen: /weather|rain|frost|heat|pour day|pump|lost day/i },
      { id: "callbacks", name: "cracks and callbacks", text: "A return trip or a repair after the job is paid. Check how many jobs needed one.", seen: /cracks?|callbacks?|call[- ]backs?|return trips?|repairs? after/i },
    ],
  },
  {
    id: "plumbing",
    trade: "Plumbing",
    hears: /\bplumb|\bplomer|\bfontaner/i,
    from: "draft",
    notes: [
      { id: "mix", name: "service calls against larger jobs", text: "A small service call and an install or a remodel job are two kinds of work with two prices. Count them apart: one figure for both hides what each brings in.", seen: /service calls?|\binstalls?\b|larger jobs?|two kinds|repairs?/i },
      { id: "pricing", name: "how a call is priced", text: "By the hour or a set price for the job, and whether coming out is charged at all.", seen: /by the hour|hourly|set price|flat|call[- ]?out|coming out|trip charge/i },
      { id: "techs", name: "time on paid work", text: "Hours on paid work against drive time and trips to the supplier for a part.", seen: /drive time|driving|supplier|supply house|trips? (?:to|for)|paid work|billable/i },
      { id: "pay", name: "paid before the truck leaves", text: "Service work can be paid on the spot. Check how much is billed afterwards and waits.", seen: /on the spot|before the truck leaves|billed afterwards|same day|at the door/i },
      { id: "callbacks", name: "callbacks", text: "Going back to a job already paid for. Check how many needed it.", seen: /callbacks?|call[- ]backs?|go(?:ing|es)? back|return visits?|warranty/i },
    ],
  },
  // Stage 21 (the founder's pick, 2026-11-27): electrical — a first draft until he or an expert reviews it.
  {
    id: "electrical",
    trade: "Electrical",
    hears: /\belectric|\bel(?:e|é)ctric|\belectricidad|\belectricista/i,
    from: "draft",
    notes: [
      { id: "permits", name: "permits and inspection waits", text: "A permit, and a crew waiting on an inspection, are where an electrical job's days run over. Check how many jobs waited on an inspector, and whether the wait was in the price.", seen: /permits?|inspect(?:ion|or)s?|waited on|sign[- ]off/i },
      { id: "mix", name: "service calls against larger jobs", text: "A service call is paid fast but small, and drive time eats the day between them; a panel change or a rewire is two kinds of work with two prices. Count them apart.", seen: /service calls?|panel|rewire|larger jobs?|drive time|two kinds/i },
      { id: "materials", name: "wire and parts priced against bought", text: "Copper wire, panels and breakers can change price between the bid and the purchase. Check what the last few jobs' materials cost against what was priced.", seen: /copper|wire|breakers?|panels?|materials? (?:cost|bought|priced)|price between/i },
      { id: "extras", name: "outlets and circuits added on site", text: "An outlet, a light or a circuit added on the day: written down and billed, or given away.", seen: /outlets?|circuits?|added on (?:site|the day)|extras?\b|given away|change orders?/i },
      { id: "callbacks", name: "callbacks and failed inspections", text: "A return trip for a breaker that trips or a failed inspection is labor nobody pays for. Check how many jobs needed one.", seen: /callbacks?|call[- ]backs?|return trips?|failed inspections?|trips? again|go(?:ing|es)? back/i },
    ],
  },
];

const noteId = (book: TradeBook, note: TradeNote) => `k.${book.id}.${note.id}`;

/** The trades' books that the owner's own words for their work name, in the books' order. */
export function booksFor(trades: string): TradeBook[] {
  return TRADE_BOOKS.filter((b) => b.hears.test(trades));
}

/**
 * The trade notes for a company, as facts of their own kind. With several trades each gives its first notes, so the
 * list stays short. No trade the books know: none, and the advice is written without them, as before.
 */
export function tradeNotes(trades: string, max = TRADE_NOTES_MAX): SnapFact[] {
  const books = booksFor(trades);
  if (!books.length) return [];
  const per = Math.max(2, Math.floor(max / books.length));
  const out: SnapFact[] = [];
  for (const b of books) for (const n of b.notes.slice(0, per)) if (out.length < max) out.push({ id: noteId(b, n), label: "trade", name: `${b.trade}: ${n.name}`, text: n.text, note: TRADE_NOTE });
  return out;
}

export const isTradeId = (id: string): boolean => id.startsWith("k.");

/**
 * The trade notes an advice or an answer stands on. Listing a note's id is not using it, and a model may list one note
 * and write about another: so, when it listed a trade note at all, these are the notes it was handed that its own
 * words take up — the ones it listed first. At most `max`; none when it listed none.
 */
export function notesTaken(listed: readonly string[], handed: readonly string[], words: string, max = 2): string[] {
  if (!listed.some(isTradeId)) return [];
  const used = handed.filter((id) => taken(id, words));
  return [...listed.filter((id) => used.includes(id)), ...used.filter((id) => !listed.includes(id))].slice(0, max);
}

/** Whether these words take the note up. */
export function taken(id: string, words: string): boolean {
  for (const b of TRADE_BOOKS) for (const n of b.notes) if (noteId(b, n) === id) return n.seen.test(words);
  return false;
}
