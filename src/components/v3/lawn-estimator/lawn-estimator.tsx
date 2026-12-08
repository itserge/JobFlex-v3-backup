"use client";
// THE LAWN & LANDSCAPE ESTIMATOR (2026-10-18 — owner: "the landscaper uses the client's address and sees how much grass
// to service, and bark … calculates the square footage so they can estimate … and keep them on a service plan. Make it
// super smart."). Type the address: the lot comes from the county, the slope from USGS lidar, the yard is drawn
// (2026-10-19 — "let's just have a good pic and the contractor can draw lines and get the sq ft to cut") on Google's
// satellite: lawns, beds, cut-outs, ground to clear, each with its square feet.
//
// REDONE 2026-11-17 — owner: "make me a better design and polish the lawn estimator … they don't really want to think,
// they just need it as simple as possible, to see the pricing, and they can adjust it … if it's just a one-time job,
// they should understand this. Or if they want to offer the plan like a weekly … client base … schedule inside the
// lawn estimator … add option for clearing the land … lots of black and white … show the important buttons, not hide
// them in the scroll". So: tabs (New estimate · My clients · Schedule) with an EN / ES switch; four steps lit as they
// are done; two cards ask what the job is, each with its price on it (lawn-job-panel); every price has a − and a +;
// a fifth pencil draws ground to clear; and the bar that sends — the total, the client, Send — stays at the foot of
// the screen. On sale since 2026-11-20 (a tool of the new plans; lib/lawn/access).
//
// GRAVEL, PRESSURE WASHING, THE ROOF (2026-11-20 — owner: "if something needs to be regraveled or add gravel, like
// driveways or something else, that you can measure and this is where the gravel will be, and also pressure washing
// driveways. And pressure washing the roofs. And roof treatment … make it smart"). Three more pencils — Gravel, Wash,
// Roof — each its own colour and its own service; with one of them in hand the map offers what the photo already
// sees (the driveway, the house) in one tap, so most of the time nothing has to be drawn; gravel asks how deep and
// a roof how steep (lawn-work-boxes).
import * as React from "react";
import Link from "next/link";
import { Axe, Check, ChevronDown, Eraser, Expand, Hand, Home, Mountain, Pencil, Save, Send, ShowerHead, Shrink, Trash2, Undo2, Zap } from "lucide-react";
import s from "./lawn.module.css";
import { LawnDrawMap } from "./lawn-draw-map";
import { PhotoDrawMap } from "./photo-draw-map";
import { SHAPE_STYLE } from "./shape-style";
import type { PencilMode } from "./use-pencil";
import { LawnTabs } from "./lawn-tabs";
import { JobPanel, Money, RatesCard, usd } from "./lawn-job-panel";
import { QuickYard, type Manual } from "./lawn-quick";
import { attachPlacesSuggest } from "@/components/v3/blueprint-shell/places-suggest";
import { useLawnWords, type Words } from "./words";
import { decodeLabels, encodeLabels, lotMaskOf, withYard, type LawnSite } from "@/lib/lawn/site";
import { drawnShape, measureShapes, notMowedInside, outlineAt, piecesSqft, readPieces, SHAPE_KINDS, startBounds, suggestShapes, treesInside, type LawnShape, type ReadPiece, type ShapeKind } from "@/lib/lawn/shapes";
import { fromMerc, type LatLng } from "@/lib/lawn/geo";
import { cleanOptions, DEFAULT_LAWN_SETTINGS, DEFAULT_OPTIONS, gravelYards, priceYard, roofSurface, type JobType, type LawnSettings, type PricedService, type ServiceId, type ServiceOptions } from "@/lib/lawn/pricing";
import { defaultPicked, jobLines, jobQuote, jobTotals, ONE_TIME_ONLY, QUICK_KEYS, quickMeasures } from "@/lib/lawn/job";
import { monthsOf } from "@/lib/lawn/season";
import { rulesAt, type RuleKind } from "@/lib/lawn/rules";
import { seasonCalendar, type PlanVisit } from "@/lib/lawn/calendar";
import { lawnTaxed } from "@/lib/lawn/tax";
import { convertLawnToProposal, createLawnPlan, deleteLawnDraft, findLawnClients, lawnClientById, lawnQuickWhere, listLawnDrafts, loadLawnDraft, loadLawnFromProposal, readLawnProperty, readLawnSettings, saveLawnDraft, updateLawnProposal, type LawnClient, type LawnDraftRow } from "@/actions/lawnEstimator";
import type { LawnLinked } from "@/lib/lawn/proposalWrite";
import { sendProposal } from "@/actions/proposals";

// What the CLIENT reads (the proposal) is English, whatever language the estimator is in.
const sqftEn = (n: number) => `${Math.round(n).toLocaleString("en-US")} sq ft`;
const areaEn = (n: number) => (n >= 21780 ? `${(n / 43560).toFixed(2)} acres` : sqftEn(n));
const MONTH_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The drawing tools: an area of a kind, the lot line, a reshape of the selected area, or a one-tap outline. No tool =
 *  the hand: move the map, tap an area to select it. */
type Tool = ShapeKind | "wand" | "lot" | "reshape" | "erase";
const KINDS = SHAPE_KINDS;
const PENCILS = new Set<Tool>(["lawn", "bed", "cut", "clear", "gravel", "wash", "roof", "lot", "reshape"]);
const KEY_OF: Record<ShapeKind, string> = { lawn: "G", bed: "B", cut: "N", clear: "C", gravel: "R", wash: "W", roof: "T" };
const TOOL_OF_KEY: Record<string, Tool | null> = { g: "lawn", b: "bed", n: "cut", c: "clear", r: "gravel", w: "wash", t: "roof", e: "erase", h: null, v: null };
/** How the pencil draws — free hand or straight sides — is the contractor's own choice, kept on this browser. */
const STRAIGHT_KEY = "jf-lawn-straight";
/** The service a first area of a kind brings onto the job. */
const BRINGS: Partial<Record<ShapeKind, ServiceId>> = { lawn: "mow", bed: "mulch", clear: "clearing", gravel: "gravel", wash: "pressureWash", roof: "roofWash" };
/** The pencils with a picture of their own (the rest are a pencil with the area's colour). */
const PENCIL_ICON: Partial<Record<ShapeKind, React.ComponentType<{ size?: number }>>> = { clear: Axe, gravel: Mountain, wash: ShowerHead, roof: Home };
/** The kinds the photo's own reading can stand in for: the drive and paving, the house. */
type OfferKind = "gravel" | "wash" | "roof";
const isOfferKind = (t: Tool | null): t is OfferKind => t === "gravel" || t === "wash" || t === "roof";
/** A one-time estimate with nothing of the yard's season on it is named for what it is. */
const WORK_NAME: Array<[ServiceId[], string]> = [
  [["clearing"], "Land clearing"],
  [["gravel"], "Gravel"],
  [["pressureWash"], "Pressure washing"],
  [["roofWash", "roofTreat"], "Roof care"],
  [["pressureWash", "roofWash", "roofTreat"], "Pressure washing and roof care"],
  [["clearing", "gravel", "pressureWash", "roofWash", "roofTreat"], "Outdoor work"],
];
const workName = (lines: PricedService[]): string | null => WORK_NAME.find(([ids]) => lines.every((l) => ids.includes(l.id)))?.[1] ?? null;

type Sent =
  | { kind: "once"; id: string; how: "sent" | "made" | "failed" | "updated"; ref?: string; kept?: number }
  | { kind: "plan"; emailed: boolean; apartId: string | null; /** Started at once ("they already said yes"): its visits, and the mowing day picked for it. */ started: boolean; visits: number; weekday: number | null; why: "near" | "light" | "first" | null; near: number };

/** The estimate this page saved itself. Save puts its id in the address bar, and Next's router then knows the page as
 *  `?draft=<id>` — so its next refresh (any server action that revalidates: Make, Send, the plan) asks for THAT page.
 *  Without this the page took its own estimate for another one to open and started over from the saved copy: the
 *  estimate just made was forgotten (Make again made a second proposal) and what was changed since the last Save was
 *  lost (found 2026-11-20, walking Save → Make). */
let ownDraft: string | null = null;

/** The estimator for what the address bar asks: a new estimate, a saved one, a proposal opened again, a client's. A
 *  different one is a fresh estimator (nothing carried over); the same one, saved a moment ago by this page, is not. */
export function LawnEstimatorHost({ draft, proposal, client }: { draft: string | null; proposal: string | null; client: string | null }) {
  const ident = draft ?? proposal ?? client ?? "new";
  const [cur, setCur] = React.useState({ ident, n: 0, draft, proposal, client });
  if (ident !== cur.ident) {
    if (draft && draft === ownDraft) setCur({ ...cur, ident });
    else setCur({ ident, n: cur.n + 1, draft, proposal, client });
  }
  return <LawnEstimator key={cur.n} initialDraftId={cur.draft} initialProposalId={cur.proposal} initialClientId={cur.client} />;
}

export function LawnEstimator({ initialDraftId, initialClientId, initialProposalId }: { initialDraftId?: string | null; initialClientId?: string | null; initialProposalId?: string | null }) {
  const { w, lang, setLang } = useLawnWords();
  const [phase, setPhase] = React.useState<"start" | "reading" | "site">(initialDraftId || initialProposalId ? "reading" : "start");
  const [address, setAddress] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [site, setSite] = React.useState<LawnSite | null>(null);
  const [labels, setLabels] = React.useState<Uint8Array | null>(null);
  // The contractor's shapes, and the ones before each change (Undo).
  const [shapes, setShapes] = React.useState<LawnShape[]>([]);
  const [past, setPast] = React.useState<LawnShape[][]>([]);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [tool, setTool] = React.useState<Tool | null>("lawn");
  const [imagery, setImagery] = React.useState<"google" | "usda">("google");
  const [mapDown, setMapDown] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  // The note that says an area was deleted carries Undo with it (the note itself, so any later note drops it).
  const [undoNote, setUndoNote] = React.useState<string | null>(null);
  const [straight, setStraightState] = React.useState(false);
  React.useEffect(() => {
    try {
      setStraightState(window.localStorage.getItem(STRAIGHT_KEY) === "1");
    } catch {
      /* a private window: free hand */
    }
  }, []);
  const setStraight = (v: boolean) => {
    setStraightState(v);
    try {
      window.localStorage.setItem(STRAIGHT_KEY, v ? "1" : "0");
    } catch {
      /* not kept */
    }
  };
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [full, setFull] = React.useState(false);
  const mapCardRef = React.useRef<HTMLDivElement>(null);
  const [settings, setSettings] = React.useState<LawnSettings>(DEFAULT_LAWN_SETTINGS);
  const [ownRate, setOwnRate] = React.useState(false);
  const [options, setOptionsRaw] = React.useState<ServiceOptions>(DEFAULT_OPTIONS);
  // What is ticked, for each kind of job (null = that job's own start); and whether a job was picked at all.
  const [picks, setPicks] = React.useState<Record<JobType, Set<ServiceId> | null>>({ once: null, plan: null });
  const [jobTouched, setJobTouched] = React.useState(false);
  const [drafts, setDrafts] = React.useState<LawnDraftRow[]>([]);
  const [draftId, setDraftId] = React.useState<string | null>(initialDraftId ?? null);
  const [savedAt, setSavedAt] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [client, setClient] = React.useState<LawnClient | null>(null);
  const [showRates, setShowRates] = React.useState(false);
  const [readStep, setReadStep] = React.useState(0);
  const [counts, setCounts] = React.useState<{ clients: number; paying: number; waiting: number; monthly: number } | null>(null);
  // THE QUICK ESTIMATE (2026-11-17 — owner: "instead of looking into the address … if the person knows exactly … just
  // add like a manual simple estimate"): the yard by three numbers, no map. Null = the map's way.
  const [manual, setManual] = React.useState<Manual | null>(null);
  const addrRef = React.useRef<HTMLInputElement>(null);
  // THE PROPOSAL THIS ESTIMATE IS (2026-11-17 — owner: "when the proposal is already converted … give me the option to
  // edit, to come back with the map and options to add like clearing or gutter, so edit it again"): opened from the
  // proposal or My clients, or made a moment ago on this page. While it is set — and not signed or paid — "Make it"
  // re-prices THAT proposal; it never makes a second one.
  const [linked, setLinked] = React.useState<LawnLinked | null>(null);
  // The bar that sends: the question before it goes, a word when something is missing, what happened.
  const [ask, setAsk] = React.useState(false);
  const [warn, setWarn] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState<Sent | null>(null);
  const clientBox = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    let live = true;
    readLawnSettings().then((r) => {
      if (live && r.ok) {
        setSettings(r.settings);
        setOwnRate(r.own);
      }
    });
    listLawnDrafts().then((r) => live && r.ok && setDrafts(r.drafts));
    if (initialProposalId)
      loadLawnFromProposal(initialProposalId).then((r) => {
        if (!live) return;
        if (!r.ok) {
          setError(r.error);
          setPhase("start");
          return;
        }
        if (r.site) {
          const opened = withYard(r.site, decodeLabels(r.site.labels, r.site.grid.w * r.site.grid.h));
          setSite(opened.site);
          setLabels(opened.labels);
          setShapes(opened.site.shapes ?? []);
          setTool(null);
        } else if (r.manual) setManual(r.manual as Manual);
        setOptionsRaw(r.options);
        setPicks({ once: null, plan: null, ...(r.picked ? { [r.options.jobType]: new Set(r.picked as ServiceId[]) } : {}) });
        setJobTouched(true);
        setClient(r.client);
        setLinked(r.linked);
        setPhase("site");
      });
    if (initialClientId)
      lawnClientById(initialClientId).then((r) => {
        if (!live || !r.ok) return;
        setClient(r.client);
        if (r.client.address) setAddress(r.client.address);
      });
    if (initialDraftId)
      loadLawnDraft(initialDraftId).then((r) => {
        if (!live) return;
        if (!r.ok) {
          setError(r.error);
          setPhase("start");
          return;
        }
        const d = r.draft;
        const opened = withYard(d.site, decodeLabels(d.site.labels, d.site.grid.w * d.site.grid.h));
        // An estimate saved before the job cards carries no job: it was the season's.
        const opts = cleanOptions(d.options);
        setSite(opened.site);
        setLabels(opened.labels);
        setShapes(opened.site.shapes ?? []);
        setTool(opened.site.shapes?.length ? null : "lawn");
        setOptionsRaw(opts);
        setPicks({ once: null, plan: null, [opts.jobType]: new Set(d.picked as ServiceId[]) });
        setJobTouched(true);
        setSavedAt(r.updatedAt);
        setPhase("site");
      });
    return () => {
      live = false;
    };
  }, [initialDraftId, initialClientId, initialProposalId]);

  // A word on the map about what just happened goes away by itself.
  React.useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 9000);
    return () => clearTimeout(t);
  }, [note]);
  // The read takes a few seconds; say what it's doing while it does.
  React.useEffect(() => {
    if (phase !== "reading") return;
    const t = setInterval(() => setReadStep((n) => Math.min(n + 1, 4)), 1600);
    return () => clearInterval(t);
  }, [phase]);

  const read = async (input: { address?: string; lat?: number; lng?: number; ring?: Array<{ lat: number; lng: number }> }) => {
    setError(null);
    setReadStep(0);
    setPhase("reading");
    const r = await readLawnProperty(input);
    if (!r.ok) {
      setError(r.error);
      setPhase(site ? "site" : "start");
      return;
    }
    setManual(null);
    setSite(r.site);
    setLabels(decodeLabels(r.site.labels, r.site.grid.w * r.site.grid.h));
    setShapes([]);
    setPast([]);
    setSelected(null);
    setTool("lawn");
    setNote(null);
    setPicks({ once: null, plan: null });
    setJobTouched(false);
    setSent(null);
    setAsk(false);
    setWarn(null);
    setOptionsRaw((o) => ({ ...o, stories: r.site.lot.stories && r.site.lot.stories > 0 ? Math.min(4, r.site.lot.stories) : o.stories }));
    setPhase("site");
  };

  // THE ADDRESS FINDER (2026-11-17 — owner: "add address finder like the roofing estimator has"): Google's suggestions
  // under the address box; picking one measures it at once, at the point Google gives.
  const readRef = React.useRef(read);
  React.useEffect(() => {
    readRef.current = read;
  });
  React.useEffect(() => {
    if (phase !== "start" || !addrRef.current) return;
    return attachPlacesSuggest(addrRef.current, {
      onPick: (place) => {
        if (place.typed) return;
        setAddress(place.formatted);
        void readRef.current({ address: place.formatted, lat: place.lat, lng: place.lng });
      },
    });
  }, [phase]);

  /** The quick estimate: no map — the place (for the season, the tax and the city's prices) from the address typed,
   *  or the company's own. */
  const startQuick = async () => {
    setError(null);
    const typed = address.trim();
    const r = await lawnQuickWhere({ address: typed, locate: !!typed });
    const at = r.ok ? r : { address: typed, state: null, factor: 1, placeName: "", at: null, own: !typed };
    setManual({ address: at.address, state: at.state, factor: at.factor, placeName: at.placeName, own: at.own, at: at.at, lawn: 0, bed: 0, clear: 0, gravel: 0, wash: 0, roof: 0 });
    setSite(null);
    setLabels(null);
    setShapes([]);
    setPast([]);
    setPicks({ once: null, plan: null });
    setJobTouched(false);
    setSent(null);
    setAsk(false);
    setWarn(null);
    setPhase("site");
  };
  /** The quick estimate's address changed: its place again. */
  const quickWhere = async (text: string) => {
    const typed = text.trim();
    if (!manual || typed === manual.address) return;
    const r = await lawnQuickWhere({ address: typed, locate: !!typed });
    if (r.ok) setManual((m) => (m ? { ...m, address: r.address, state: r.state, factor: r.factor, placeName: r.placeName, own: r.own, at: r.at } : m));
  };

  /** The job changed: what was asked or sent a moment ago no longer stands. */
  const touch = () => {
    setAsk(false);
    setWarn(null);
    setSent(null);
  };
  const setOptions = (o: ServiceOptions) => {
    touch();
    setOptionsRaw(o);
  };

  const lotInfo = React.useMemo(() => (site ? lotMaskOf(site) : null), [site]);
  // The yard by the shapes: their own areas, the edges and trees as the USDA photo shows them along and in them.
  const shaped = React.useMemo(() => (site && labels ? measureShapes(site, labels, shapes) : null), [site, labels, shapes]);
  const manualMeasures = React.useMemo(() => (manual ? quickMeasures(manual) : null), [manual]);
  const measures = manual ? manualMeasures : (shaped?.measures ?? null);
  /** Where the yard is, whichever way it was measured. */
  const spot = React.useMemo(
    () => (manual ? { address: manual.address, place: manual.placeName, state: manual.state, county: null as string | null, factor: manual.factor, at: manual.at } : site ? { address: site.address, place: site.place, state: site.state, county: site.county ?? null, factor: site.locationFactor, at: { lat: site.lat, lng: site.lng } as { lat: number; lng: number } | null } : null),
    [manual, site],
  );
  // What each shape counts for: a lawn less the beds and cut-outs in it.
  const sqftOf = React.useMemo(() => Object.fromEntries(Object.entries(shaped?.areas.each ?? {}).map(([k, v]) => [k, v.net])), [shaped]);
  const frame = React.useMemo(() => (site && labels ? startBounds(site, labels) : null), [site, labels]);
  // The yard priced as a season, then as each kind of job with the contractor's own prices on top.
  const seasonQuote = React.useMemo(() => (spot && measures ? priceYard({ measures, settings, options, locationFactor: spot.factor, state: spot.state, ownRate }) : null), [spot, measures, settings, options, ownRate]);
  const quoteOnce = React.useMemo(() => (seasonQuote ? jobQuote(seasonQuote, "once", options.prices) : null), [seasonQuote, options.prices]);
  const quotePlan = React.useMemo(() => (seasonQuote ? jobQuote(seasonQuote, "plan", options.prices) : null), [seasonQuote, options.prices]);
  const chosenOnce = React.useMemo(() => picks.once ?? (quoteOnce ? defaultPicked(quoteOnce.services, "once") : new Set<ServiceId>()), [picks.once, quoteOnce]);
  const chosenPlan = React.useMemo(() => picks.plan ?? (quotePlan ? defaultPicked(quotePlan.services, "plan") : new Set<ServiceId>()), [picks.plan, quotePlan]);
  const rules = React.useMemo(() => (spot ? rulesAt(spot.state, spot.county, spot.place) : null), [spot]);
  // The season, date by date, from today: what the plan books and what the proposal counts.
  const calendar = React.useMemo<PlanVisit[]>(() => (quotePlan && rules ? seasonCalendar({ start: new Date(), quote: quotePlan, picked: chosenPlan, fertRounds: options.fertRounds, frequency: options.frequency, rules, crewSize: settings.crewSize }) : []), [quotePlan, rules, chosenPlan, options.fertRounds, options.frequency, settings.crewSize]);
  const state = spot?.state ?? null;
  const both = React.useMemo(() => {
    const taxed = (cls: PricedService["taxClass"]) => lawnTaxed(state, cls);
    const linesOnce = quoteOnce ? jobLines(quoteOnce, chosenOnce, "once", []) : [];
    const linesPlan = quotePlan ? jobLines(quotePlan, chosenPlan, "plan", calendar) : [];
    return { linesOnce, linesPlan, totalsOnce: jobTotals(linesOnce, "once", taxed), totalsPlan: jobTotals(linesPlan, "plan", taxed) };
  }, [quoteOnce, quotePlan, chosenOnce, chosenPlan, calendar, state]);

  // The job: nothing until an area is drawn; a one-time job when there is no grass or bed to come back to; else the
  // card the contractor picked.
  const drawn = manual ? QUICK_KEYS.some((k) => (manual[k] ?? 0) > 0) : shapes.length > 0;
  const canPlan = (measures?.lawnSqft ?? 0) > 0 || (measures?.bedSqft ?? 0) > 0;
  const jobType: JobType | null = !drawn ? null : !canPlan ? "once" : jobTouched ? options.jobType : null;
  const quote = jobType === "once" ? quoteOnce : jobType === "plan" ? quotePlan : null;
  const chosen = jobType === "once" ? chosenOnce : chosenPlan;
  const lines = jobType === "once" ? both.linesOnce : jobType === "plan" ? both.linesPlan : [];
  const totals = jobType === "once" ? both.totalsOnce : jobType === "plan" ? both.totalsPlan : null;
  const apartLines = jobType === "plan" ? lines.filter((l) => ONE_TIME_ONLY.has(l.id)) : [];

  /** A change to the shapes, undoable. */
  const commit = (next: LawnShape[]) => {
    touch();
    setPast((p) => [...p.slice(-40), shapes]);
    setShapes(next);
  };
  const names = shapes.map((x) => x.name);
  /** The first area of a kind brings its service onto a job whose ticks were already changed by hand. */
  const bring = (kind: ShapeKind) => {
    const brings = BRINGS[kind];
    if (brings && !shapes.some((x) => x.kind === kind)) setPicks((p) => ({ once: p.once ? new Set([...p.once, brings]) : null, plan: p.plan ? new Set([...p.plan, brings]) : null }));
  };
  // WHAT THE PHOTO ALREADY SEES (2026-11-20): with the Gravel, Wash or Roof pencil in hand and none of that kind drawn
  // yet, the drive and paving (or the house) as the USDA photo reads them — offered on the map, taken in one tap.
  const offerKind: OfferKind | null = isOfferKind(tool) && !shapes.some((x) => x.kind === tool) ? tool : null;
  const offered = React.useMemo(() => (site && offerKind ? readPieces(site, offerKind) : []), [site, offerKind]);
  // Where the driveway was told from the rest of the paving, a wash can take the driveway alone.
  const offeredDrive = offered.filter((x: ReadPiece) => x.part === "drive");
  const offeredOther = offered.filter((x: ReadPiece) => x.part === "other");
  const takeOffer = (only?: "drive") => {
    if (!offerKind || !offered.length) return;
    // Named again against the areas there now (the offer was read before they were).
    const taken = [...names];
    const pieces = (only === "drive" ? offeredDrive : offered).map((piece: ReadPiece) => {
      // On the map it is an area like any other: which part of the paving it was is the offer's own business.
      const x: LawnShape = { id: piece.id, kind: piece.kind, name: piece.name, ring: piece.ring };
      let name = x.name;
      for (let n = 2; taken.includes(name); n++) name = `${x.name.replace(/ \d+$/, "")} ${n}`;
      taken.push(name);
      return { ...x, name };
    });
    bring(offerKind);
    commit([...shapes, ...pieces]);
    setSelected(null);
    setTool(null);
    setNote(w.offerTook(pieces.length, `${piecesSqft(pieces).toLocaleString("en-US")} ${w.sqft}`));
  };
  /** The pencil locked an area: it joins the list under its name, and the pencil stays in hand for the next one. */
  const lockArea = (ring: LatLng[]) => {
    if (!site || !labels || !tool || tool === "wand" || tool === "reshape" || tool === "erase") return;
    if (tool === "lot") {
      setTool(null);
      void read({ lat: site.lat, lng: site.lng, address: site.address, ring });
      return;
    }
    const sh = drawnShape(site, tool, ring, labels, names);
    // Grass drawn round the house or the drive: those come out of it as "not mowed" areas, read from the USDA photo.
    const out = tool === "lawn" ? notMowedInside(site, ring, [...names, sh.name]) : [];
    const next = [...shapes, sh, ...out];
    bring(tool);
    commit(next);
    setSelected(null);
    const net = measureShapes(site, labels, next).areas.each[sh.id]?.net ?? 0;
    const took = [...new Set(out.map((x) => x.name.replace(/ \d+$/, "").toLowerCase()))].join(", ");
    setNote(w.locked(sh.name, net, tool, took));
  };
  /** An area deleted — from its row, its bar on the map, the eraser, or the Delete key. The note offers Undo. */
  const removeArea = (id: string) => {
    const sh = shapes.find((x) => x.id === id);
    if (!sh) return;
    commit(shapes.filter((x) => x.id !== id));
    if (selected === id) setSelected(null);
    if (tool === "reshape") setTool(null);
    const words = w.deleted(sh.name);
    setNote(words);
    setUndoNote(words);
  };
  // With the last area gone the eraser has nothing to do: the hand again.
  React.useEffect(() => {
    if (tool === "erase" && !shapes.length) setTool(null);
  }, [tool, shapes.length]);
  /** The picked area dragged to a new place on the map: the same shape, moved. */
  const moveArea = (id: string, ring: LatLng[]) => {
    const sh = shapes.find((x) => x.id === id);
    if (!sh) return;
    commit(shapes.map((x) => (x.id === id ? { ...x, ring } : x)));
    setNote(w.movedArea(sh.name));
  };
  /** One stroke redrew a stretch of the selected area's edge. */
  const reshapeArea = (ring: LatLng[]) => {
    const sh = shapes.find((x) => x.id === selected);
    if (!sh || !site || !labels) return;
    const before = sqftOf[sh.id] ?? 0;
    const next = shapes.map((x) => (x.id === sh.id ? { ...x, ring } : x));
    commit(next);
    const after = measureShapes(site, labels, next).areas.each[sh.id]?.net ?? 0;
    setNote(w.reshaped(sh.name, before, after));
  };
  /** A tool picked: a pencil, the hand (null), or the tap outline. */
  const pick = (t: Tool | null) => {
    setTool(t);
    setMoreOpen(false);
    if (t && t !== "reshape") setSelected(null);
    setNote(null);
  };
  const wand = (at: LatLng) => {
    if (!site || !labels) return;
    const sh = outlineAt(site, labels, at, names);
    if (!sh) {
      setNote(w.noRead);
      return;
    }
    bring(sh.kind);
    commit([...shapes, sh]);
    setSelected(sh.id);
    setNote(null);
  };
  const suggest = () => {
    if (!site || !labels) return;
    if (shapes.length && !window.confirm(w.suggestSure)) return;
    const next = suggestShapes(site, labels);
    if (!next.length) {
      setNote(w.noLawnRead);
      return;
    }
    commit(next);
    setSelected(null);
    setTool(null);
    setNote(w.suggested(next.length));
  };
  const undo = () => {
    if (!past.length) return;
    touch();
    setShapes(past[past.length - 1]);
    setPast(past.slice(0, -1));
    setUndoNote(null);
    setNote(null);
  };
  // Keys on the yard: G grass, B bark & beds, N not mowed, C clearing, R gravel (rock), W wash, T the roof (top), H (or
  // V) the hand, ⌘Z undo — never while typing. The pencil takes ⌘Z itself while a drawing is open.
  const keys = React.useRef({ undo, pick, removeArea, selected, tool });
  React.useEffect(() => {
    keys.current = { undo, pick, removeArea, selected, tool };
  });
  React.useEffect(() => {
    if (phase !== "site") return;
    const kd = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        keys.current.undo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Delete (or Backspace) takes the picked area off — with the hand, never in the middle of a drawing.
      if ((e.key === "Delete" || e.key === "Backspace") && keys.current.selected && !keys.current.tool) {
        e.preventDefault();
        keys.current.removeArea(keys.current.selected);
        return;
      }
      const k = e.key.toLowerCase();
      if (k in TOOL_OF_KEY) keys.current.pick(TOOL_OF_KEY[k]);
    };
    window.addEventListener("keydown", kd);
    return () => window.removeEventListener("keydown", kd);
  }, [phase]);
  // Full screen takes the map and its tools together.
  React.useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement && document.fullscreenElement === mapCardRef.current);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const toggleFull = () => {
    const el = mapCardRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void el.requestFullscreen?.().catch(() => {});
  };

  const onJob = (t: JobType) => {
    touch();
    setJobTouched(true);
    setOptionsRaw((o) => ({ ...o, jobType: t }));
  };
  const toggle = (id: ServiceId) => {
    if (!jobType) return;
    touch();
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicks((p) => ({ ...p, [jobType]: next }));
  };
  /** The contractor's own price for a service on this kind of job (null = back to the estimator's); it ticks it too. */
  const setPrice = (id: ServiceId, price: number | null) => {
    if (!jobType) return;
    touch();
    setOptionsRaw((o) => {
      const mine = { ...o.prices[jobType] };
      if (price == null) delete mine[id];
      else mine[id] = price;
      return { ...o, prices: { ...o.prices, [jobType]: mine } };
    });
    if (price != null && !chosen.has(id)) setPicks((p) => ({ ...p, [jobType]: new Set([...chosen, id]) }));
  };

  const draftOf = () => (site && labels ? { site: { ...site, labels: encodeLabels(labels), shapes }, options: { ...options, jobType: jobType ?? options.jobType }, picked: [...chosen], clientId: client?.id ?? null, title: site.address } : null);
  const save = async () => {
    const d = draftOf();
    if (!d) return;
    setBusy("save");
    const r = await saveLawnDraft({ id: draftId, draft: d, lawnSqft: measures?.lawnSqft ?? null });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setDraftId(r.id);
    setSavedAt(r.updatedAt);
    // Before the address bar carries it: this page's own estimate, not another one to open (LawnEstimatorHost).
    ownDraft = r.id;
    if (typeof window !== "undefined") window.history.replaceState(null, "", `/dashboard/lawn-estimator?draft=${r.id}`);
  };

  /** The lines → a draft proposal the client reads (in English). */
  const makeProposal = async (useLines: PricedService[], type: JobType, apart = false): Promise<{ id: string; ref: string; updated: boolean; kept: number } | null> => {
    if (!spot || !measures || !seasonQuote || !useLines.length) return null;
    setError(null);
    const where = spot.address || "the property";
    const sum = useLines.reduce((t, l) => t + l.unitPrice * l.qty, 0);
    const taxAny = useLines.some((l) => lawnTaxed(spot.state, l.taxClass));
    // Nothing of the yard's season on it: the estimate is named for the work it is.
    const work = workName(useLines);
    const months = monthsOf(seasonQuote.climate);
    const measured = [
      measures.lawnSqft ? `${sqftEn(measures.lawnSqft)} of lawn` : "",
      measures.bedSqft ? `${sqftEn(measures.bedSqft)} of beds` : "",
      measures.clearSqft ? `${areaEn(measures.clearSqft)} of ground to clear` : "",
      measures.gravelSqft ? `${sqftEn(measures.gravelSqft)} for gravel` : "",
      measures.washSqft ? `${sqftEn(measures.washSqft)} to pressure wash` : "",
      measures.roofSqft ? `${sqftEn(roofSurface(measures.roofSqft, options.roof.pitch))} of roof` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const scope =
      type === "once"
        ? [`${work ?? "One-time lawn and landscape work"} at ${where}.`, measured ? `${manual ? "By the numbers given" : "Measured on the aerial photo"}: ${measured}.` : "", ...useLines.map((l) => `${l.name}: ${l.desc}.`), `The job comes to ${usd(sum)}${taxAny ? " plus sales tax on the lines the state taxes" : ""}, due when the work is done.`]
        : [
            `Lawn and landscape care for ${where}, ${MONTH_EN[months[0] - 1]} through ${MONTH_EN[months[months.length - 1] - 1]}.`,
            `Measured on the aerial photo: ${sqftEn(measures.lawnSqft)} of lawn (front ${sqftEn(measures.lawnByZone.front)}, back ${sqftEn(measures.lawnByZone.back)}, sides ${sqftEn(measures.lawnByZone.side)}) and ${sqftEn(measures.bedSqft)} of beds on a ${areaEn(measures.lotSqft)} lot${shapes.length ? ` — ${shapes.filter((x) => x.kind !== "cut").map((x) => `${x.name} ${sqftEn(sqftOf[x.id] ?? 0)}`).join(", ")}` : ""}.`,
            ...useLines.map((l) => `${l.name}: ${l.desc}.`),
            `The season comes to ${usd(both.totalsPlan.season)}${taxAny ? " plus sales tax on the lines the state taxes" : ""} — ${usd(both.totalsPlan.monthly)} a month over 12 months on a service plan.${both.totalsPlan.oneTime ? ` One-time work beside it: ${usd(both.totalsPlan.oneTime)}.` : ""}`,
          ];
    const input = {
      title: `${type === "plan" ? "Lawn care" : (work ?? "Lawn job")} — ${spot.address || client?.name || spot.place || "quick estimate"}`,
      clientId: client?.id ?? null,
      address: spot.address || null,
      state: spot.state,
      scope: scope.filter(Boolean).join("\n"),
      lines: useLines.map((l) => ({ key: l.id, name: l.name, description: l.desc, quantity: l.qty, unit: l.unit, unitPrice: l.unitPrice, labor: l.labor, taxClass: l.taxClass })),
      draftId,
      site: draftOf()?.site ?? null,
      measures,
      jobType: type,
      // The estimator's own state, to open the proposal again as it was left.
      plan: { options: { ...options, jobType: type }, picked: useLines.map((l) => l.id), manual },
    };
    // The proposal this estimate already is gets re-priced; a signed or paid one — and the land clearing made apart
    // from a plan — is a new proposal.
    if (linked && !linked.lock && !apart) {
      const r = await updateLawnProposal({ proposalId: linked.id, ...input });
      if (!r.ok) {
        setError(r.error);
        return null;
      }
      return { id: r.id, ref: r.ref, updated: true, kept: r.kept };
    }
    const r = await convertLawnToProposal(input);
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    if (!apart) setLinked({ id: r.id, ref: r.ref, title: input.title, status: "DRAFT", lock: null, seen: false, clientId: client?.id ?? null });
    return { id: r.id, ref: r.ref, updated: false, kept: 0 };
  };
  /** Send was pressed: the client first, then the question. */
  const clickSend = () => {
    setSent(null);
    if (!client) {
      setAsk(false);
      setWarn(w.pickClientFirst);
      clientBox.current?.focus();
      return;
    }
    if (jobType === "once" && !client.email) {
      setAsk(false);
      setWarn(w.noEmail(client.name));
      return;
    }
    setWarn(null);
    setAsk(true);
  };
  /** "Yes, send it": a one-time job goes out as its estimate; a regular service as the plan to say yes to. */
  const sendNow = async (start = false) => {
    setAsk(false);
    if (!jobType || !client || !spot || !totals) return;
    setBusy("send");
    if (jobType === "once") {
      const made = await makeProposal(lines, "once");
      let how: "sent" | "failed" = "sent";
      if (made) await sendProposal(made.id).catch(() => (how = "failed"));
      setBusy(null);
      if (made) setSent({ kind: "once", id: made.id, how });
      return;
    }
    const months = seasonQuote ? monthsOf(seasonQuote.climate) : [];
    const recurring = lines.filter((l) => !ONE_TIME_ONLY.has(l.id));
    const r = await createLawnPlan({
      clientId: client.id,
      name: "Lawn care plan",
      description: `The season's lawn care for ${spot.address || "your home"}${months.length ? `, ${MONTH_EN[months[0] - 1]}–${MONTH_EN[months[months.length - 1] - 1]}` : ""}: every visit on our calendar, billed in twelve equal months.`,
      address: spot.address || null,
      monthly: totals.monthly,
      visits: calendar,
      benefits: recurring.map((l) => `${l.name}${l.qty > 1 ? ` (${l.qty}${l.unit === "cu yd" ? " cu yd" : ""})` : ""}`),
      send: !start,
      start,
      place: spot.at,
    });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setSent({ kind: "plan", emailed: r.emailed, apartId: null, started: r.started, visits: r.visits, weekday: r.weekday, why: r.why, near: r.near });
  };
  const makeOnly = async () => {
    if (!jobType) return;
    setAsk(false);
    setWarn(null);
    setBusy("make");
    const made = await makeProposal(lines, jobType);
    setBusy(null);
    if (made) setSent({ kind: "once", id: made.id, how: made.updated ? "updated" : "made", ref: made.ref, kept: made.kept });
  };
  /** Beside a plan: the land clearing as its own one-time estimate. */
  const makeApart = async () => {
    setBusy("make");
    const made = await makeProposal(apartLines, "once", true);
    setBusy(null);
    if (made) setSent((x) => (x && x.kind === "plan" ? { ...x, apartId: made.id } : x));
  };

  const tabs = (
    <>
      <LawnTabs active="estimate" w={w} lang={lang} setLang={setLang} onCounts={setCounts} />
      {linked && phase === "site" ? (
        <p className={`${s.editBar} ${linked.lock ? s.editBarLocked : ""}`} role="status" data-lawn-editing={linked.lock ?? "open"}>
          {linked.lock ? (
            w.editingLocked(linked.ref, w.lockWhy[linked.lock] ?? linked.lock)
          ) : (
            <>
              <b>{w.editing(linked.ref, linked.title, w.proposalStatus[linked.status] ?? linked.status.toLowerCase())}</b> {w.editingHow}
              {linked.seen ? ` ${w.editingSeen}` : ""}
            </>
          )}{" "}
          <a href={`/dashboard/proposals/${linked.id}`}>{w.openIt} →</a>
        </p>
      ) : null}
    </>
  );
  const rates = showRates ? <RatesCard settings={settings} own={ownRate} w={w} onSaved={(x) => { setSettings(x); setOwnRate(true); }} /> : null;

  /* ── Start ── */
  if (phase === "start") {
    return (
      <div className={s.studio} data-lawn-start>
        {tabs}
        {error ? <p className={`${s.note} ${s.noteWarn}`}>{error}</p> : null}
        <form
          className={s.hero}
          onSubmit={(e) => {
            e.preventDefault();
            if (address.trim()) void read({ address: address.trim() });
          }}
        >
          <h1 className={s.heroTitle}>{w.startTitle}</h1>
          <p className={s.heroSub}>{w.startSub}</p>
          <label className={s.heroLbl} htmlFor="lawn-address">
            {w.addressLabel}
          </label>
          <div className={s.heroForm}>
            <input id="lawn-address" ref={addrRef} className={s.heroIn} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={w.addressHint} autoComplete="off" data-lawn-address />
            <button type="submit" className={s.btnGo} disabled={!address.trim()} data-lawn-measure>
              {w.measure} →
            </button>
          </div>
          <div className={s.howRow}>
            {w.how.map((t, i) => (
              <div key={t} className={s.how}>
                <span className={s.howN}>{i + 1}</span>
                {t}
              </div>
            ))}
          </div>
        </form>
        <section className={s.quickStart} data-lawn-quick-start>
          <span>
            <b>{w.quickTitle}</b>
            <span>{w.quickSub}</span>
          </span>
          <button type="button" className={`${s.btn} ${s.btnSun}`} onClick={() => void startQuick()} data-lawn-quick-go>
            <Zap size={15} aria-hidden="true" /> {w.quickGo}
          </button>
        </section>
        {counts && counts.paying > 0 ? (
          <Link href="/dashboard/lawn-estimator/clients" className={s.payStrip} data-lawn-paying>
            <span>
              <b>{w.payingNow(counts.paying, usd(counts.monthly))}</b>
            </span>
            <span>{w.seeClients} →</span>
          </Link>
        ) : null}
        <div className={s.startGrid}>
          <section className={s.card}>
            <div className={s.head}>
              <div>
                <div className={s.cardTitle}>{w.yourEstimates}</div>
                <p className={s.cardSub}>{drafts.length ? w.estimatesSome : w.estimatesNone}</p>
              </div>
            </div>
            <div className={s.body}>
              {drafts.map((d) => (
                <div key={d.id} style={{ display: "flex", gap: 6 }}>
                  <button type="button" className={s.draft} onClick={() => (window.location.href = `/dashboard/lawn-estimator?draft=${d.id}`)} data-lawn-draft={d.id}>
                    <span className={s.draftName}>{d.title}</span>
                    <span className={s.mono}>{d.lawnSqft ? `${Math.round(d.lawnSqft).toLocaleString("en-US")} ${w.sqft}` : ""}</span>
                  </button>
                  <button
                    type="button"
                    className={`${s.btn} ${s.btnSm} ${s.btnDanger}`}
                    aria-label={`${w.del} ${d.title}`}
                    onClick={async () => {
                      if (!window.confirm(w.deleteEstimate(d.title))) return;
                      await deleteLawnDraft(d.id);
                      setDrafts((x) => x.filter((y) => y.id !== d.id));
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </section>
          <section className={s.card}>
            <div className={s.head}>
              <div>
                <div className={s.cardTitle}>{w.myPrices}</div>
                <p className={s.cardSub}>{ownRate ? w.r.own : w.r.notOwn}</p>
              </div>
              <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setShowRates((v) => !v)} data-lawn-rates-toggle>
                {showRates ? w.hidePrices : w.myPrices}
              </button>
            </div>
            {rates ? <div className={s.body}>{rates}</div> : null}
          </section>
        </div>
      </div>
    );
  }

  /* ── Reading ── */
  if (phase === "reading" || !measures || !seasonQuote || (!manual && (!site || !labels || !lotInfo))) {
    return (
      <div className={s.studio} data-lawn-reading>
        {tabs}
        <section className={s.card}>
          <div className={s.progress}>
            <div className={s.cardTitle}>{w.reading}</div>
            <div className={s.bar}>
              <div className={`${s.barFill} ${s.barFillLawn}`} style={{ width: `${((readStep + 1) / w.readSteps.length) * 100}%` }} />
            </div>
            {w.readSteps.map((t, i) => (
              <p key={t} className={`${s.note} ${i < readStep ? s.noteGood : ""}`}>
                {i < readStep ? "✓ " : i === readStep ? "… " : ""}
                {t}
              </p>
            ))}
          </div>
        </section>
      </div>
    );
  }

  /* ── The yard ── */
  const sq = (n: number) => `${Math.round(n).toLocaleString("en-US")} ${w.sqft}`;
  const clearSqft = measures.clearSqft ?? 0;
  const gravelSqft = measures.gravelSqft ?? 0;
  const washSqft = measures.washSqft ?? 0;
  const roofPlanSqft = measures.roofSqft ?? 0;
  // The four steps: drawn, the job picked, the price looked at, sent.
  const step = !drawn ? 0 : !jobType ? 1 : sent ? 4 : 2;
  const canSend = !!jobType && lines.length > 0 && !busy && (jobType === "once" || calendar.length > 0);
  const guide = (
    <ol className={s.guide} style={{ listStyle: "none", margin: 0, padding: 0 }} data-lawn-guide={step}>
      {(manual ? [w.quickYard, ...w.guide.slice(1)] : w.guide).map((t, i) => (
        <li key={t} className={`${s.guideStep} ${i < step ? s.guideDone : i === step ? s.guideNow : ""}`} aria-current={i === step ? "step" : undefined}>
          <span className={s.guideN}>{i < step ? <Check size={14} aria-hidden="true" /> : i + 1}</span>
          <span>{t}</span>
        </li>
      ))}
    </ol>
  );
  const panel = (
    <aside className={s.side}>
      <JobPanel
        w={w}
        jobType={jobType}
        canOnce={drawn}
        canPlan={drawn && canPlan}
        onJob={onJob}
        totalsOnce={both.totalsOnce}
        totalsPlan={both.totalsPlan}
        quote={quote}
        chosen={chosen}
        lines={lines}
        totals={totals}
        visits={calendar.length}
        onToggle={toggle}
        onPrice={setPrice}
        options={options}
        setOptions={setOptions}
        clearSqft={clearSqft}
        gravelSqft={gravelSqft}
        roofSqft={roofPlanSqft}
        clearingRead={measures.clearing ?? null}
        stateCode={spot?.state ?? null}
        ownRate={ownRate}
        quick={manual !== null}
      />
      <button type="button" className={s.link} onClick={() => setShowRates((v) => !v)} data-lawn-rates-toggle>
        {showRates ? w.hidePrices : w.myPrices}
      </button>
      {rates}
    </aside>
  );
  // The bar that sends: always in sight.
  const bar = (
    <div className={s.cta} data-lawn-cta data-lawn-cta-job={jobType ?? "none"}>
      <div className={s.ctaTotal}>
        <span className={s.ctaKind}>{jobType === "once" ? w.once : jobType === "plan" ? w.plan : w.pickJob}</span>
        <span className={s.ctaBig} data-lawn-cta-total>
          {totals ? (
            <>
              <Money n={jobType === "once" ? totals.total : totals.monthly} /> <small>{jobType === "once" ? w.total : w.aMonth}</small>
            </>
          ) : (
            "—"
          )}
        </span>
        {totals && jobType === "plan" ? (
          <span className={s.ctaSmall}>
            {totals.perVisit != null ? w.visitsLine(usd(totals.perVisit), calendar.length) : `${calendar.length} ${w.visitsYear.toLowerCase()}`}
            {totals.oneTime > 0 ? ` · ${w.planAlso(usd(totals.oneTime))}` : ""}
          </span>
        ) : null}
      </div>
      <ClientBox client={client} onPick={(c) => { setClient(c); setWarn(null); setAsk(false); }} w={w} boxRef={clientBox} />
      <div className={s.ctaBtns}>
        {manual ? null : (
          <button type="button" className={s.btnGhost} onClick={() => void save()} disabled={!!busy} data-lawn-save>
            <Save size={15} aria-hidden="true" /> {busy === "save" ? w.saving : w.save}
          </button>
        )}
        <button type="button" className={s.btnGhost} onClick={() => void makeOnly()} disabled={!canSend} data-lawn-proposal>
          {linked && !linked.lock ? (busy === "make" ? w.updating : w.updateIt(linked.ref)) : busy === "make" ? w.making : w.makeOnly}
        </button>
        <button type="button" className={s.btnSend} onClick={clickSend} disabled={!canSend} data-lawn-send>
          <Send size={17} aria-hidden="true" /> {busy === "send" ? w.sending : jobType === "plan" ? w.sendPlan : w.sendOnce}
        </button>
      </div>
      {warn ? (
        <div className={`${s.ctaMsg} ${s.ctaMsgWarn}`} role="status" data-lawn-cta-warn>
          {warn}
        </div>
      ) : null}
      {ask && client && totals ? (
        <div className={s.ctaMsg} role="alertdialog" aria-label={w.yesSend} data-lawn-cta-ask>
          <span style={{ flex: "1 1 auto" }}>{jobType === "plan" ? w.sureSendPlan(usd(totals.monthly), client.name) : w.sureSendOnce(usd(totals.total), client.name)}</span>
          <button type="button" className={s.btnGhost} style={{ height: 40 }} onClick={() => setAsk(false)}>
            {w.notNow}
          </button>
          {jobType === "plan" ? (
            <button type="button" className={s.btnGhost} style={{ height: 40 }} onClick={() => void sendNow(true)} data-lawn-start-now>
              {w.alreadyYes}
            </button>
          ) : null}
          <button type="button" className={s.btnSend} style={{ height: 40 }} onClick={() => void sendNow()} data-lawn-send-yes>
            {w.yesSend}
          </button>
        </div>
      ) : null}
      {sent ? (
        <div className={`${s.ctaMsg} ${sent.kind === "once" && sent.how === "failed" ? s.ctaMsgWarn : ""}`} role="status" data-lawn-made data-lawn-sent={sent.kind === "once" ? sent.how : sent.started ? "started" : "plan"}>
          {sent.kind === "once" ? (
            <>
              <span>{sent.how === "sent" ? w.sentOnce(client?.name ?? "") : sent.how === "made" ? w.madeOnce : sent.how === "updated" ? w.updatedOnce(sent.ref ?? "", sent.kept ?? 0) : w.sendFailed}</span>
              <a href={`/dashboard/proposals/${sent.id}`}>{w.openIt} →</a>
            </>
          ) : (
            <>
              {sent.started ? (
                <>
                  <span>{sent.weekday ? w.placed(client?.name ?? "", w.weekdaysLong[sent.weekday % 7], sent.why, sent.near) : w.placedPlain(client?.name ?? "", sent.visits)}</span>
                  <Link href="/dashboard/lawn-estimator/routes">{w.toSchedule} →</Link>
                </>
              ) : (
                <>
                  <span>
                    {w.sentPlan(client?.name ?? "", sent.emailed)} {w.planShows}
                  </span>
                  <Link href="/dashboard/lawn-estimator/clients">{w.toMyClients} →</Link>
                </>
              )}
              {apartLines.length ? (
                <span style={{ flex: "1 1 100%", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }} data-lawn-apart-note>
                  {w.clearingApart(usd(totals?.oneTime ?? 0), apartLines.map((l) => w.svc[l.id].name).join(" + "))}
                  {sent.apartId ? (
                    <a href={`/dashboard/proposals/${sent.apartId}`}>{w.openIt} →</a>
                  ) : (
                    <button type="button" className={s.btnGhost} style={{ height: 36 }} onClick={() => void makeApart()} disabled={!!busy} data-lawn-apart-make>
                      {w.makeClearing}
                    </button>
                  )}
                </span>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );

  /* ── The quick estimate: the yard by its numbers, no map ── */
  if (manual) {
    /** A number set: the first grass, bed, ground to clear, gravel, wash or roof brings its service onto a job ticked by hand. */
    const setQuick = (next: Manual) => {
      touch();
      const brings = QUICK_KEYS.filter((k) => (manual[k] ?? 0) <= 0 && (next[k] ?? 0) > 0).map((k) => BRINGS[k]!);
      if (brings.length) setPicks((x) => ({ once: x.once ? new Set([...x.once, ...brings]) : null, plan: x.plan ? new Set([...x.plan, ...brings]) : null }));
      setManual(next);
    };
    return (
      <div className={s.studio} data-lawn-site data-lawn-quick>
        {tabs}
        <header className={s.pageHead}>
          <div>
            <h1 className={s.pageTitle}>{manual.address || w.quickHead}</h1>
            <p className={s.pageSub}>{w.quickWhere(manual.placeName || "the US", manual.state, manual.own)}</p>
          </div>
          <div className={s.row}>
            <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => (window.location.href = "/dashboard/lawn-estimator")}>
              {w.newOne}
            </button>
          </div>
        </header>
        {guide}
        {error ? <p className={`${s.note} ${s.noteWarn}`}>{error}</p> : null}
        <div className={s.work}>
          <div className={s.stage}>
            <QuickYard
              manual={manual}
              w={w}
              onChange={setQuick}
              onAddress={(text) => void quickWhere(text)}
              onMap={() => {
                const a = manual.address.trim();
                if (a) void read({ address: a });
                else {
                  setManual(null);
                  setPhase("start");
                }
              }}
            />
          </div>
          {panel}
        </div>
        {bar}
      </div>
    );
  }
  if (!site || !labels || !lotInfo) return null;
  const g = site.grid;
  // The USDA photo's corners, for laying it over the satellite.
  const usdaSw = fromMerc({ x: g.box[0], y: g.box[1] });
  const usdaNe = fromMerc({ x: g.box[2], y: g.box[3] });
  const photoUrl = site.photo ? `/api/lawn/photo?item=${encodeURIComponent(site.photo.itemId)}&box=${g.box.map((v) => v.toFixed(2)).join(",")}&w=${g.w}&h=${g.h}&kind=rgb` : "";
  const sel = shapes.find((x) => x.id === selected) ?? null;
  const lawnShapes = shapes.filter((x) => x.kind === "lawn");
  // The pencil, if one is in hand; what its line goes onto (the other areas and the lot line — never the area being
  // reshaped itself).
  const pencil: PencilMode | null = tool && PENCILS.has(tool) ? (tool as PencilMode) : null;
  // Every tree the photo found on ground drawn to clear, for its mark on the map.
  const clearTrees = treesInside(site, shapes.filter((x) => x.kind === "clear").map((x) => x.ring));
  const snapRings = [...shapes.filter((x) => !(tool === "reshape" && x.id === selected)).map((x) => x.ring), site.lot.ring];
  // The tally on the map: grass to mow, bark and beds (with the mulch they take), what isn't mowed, what is cleared.
  const cutSqft = shapes.filter((x) => x.kind === "cut").reduce((t, x) => t + (shaped?.areas.each[x.id]?.sqft ?? 0), 0);
  const mulchYd = seasonQuote.services.find((x) => x.id === "mulch")?.qty ?? 0;
  const mapProps = {
    center: { lat: site.lat, lng: site.lng },
    lotRing: site.lot.ring,
    frame,
    usda: site.photo ? { url: photoUrl, bounds: { south: usdaSw.lat, west: usdaSw.lng, north: usdaNe.lat, east: usdaNe.lng } } : null,
    imagery,
    shapes,
    sqftOf,
    selected,
    pencil,
    wand: tool === "wand",
    snapRings,
    onLock: lockArea,
    onReshape: reshapeArea,
    onWand: wand,
    onSelect: (id: string | null) => {
      setSelected(id);
      if (id) setTool(null);
    },
    onNote: (x: string) => setNote(w.pencilNote[x] ?? x),
    onPutDown: () => pick(null),
    onUnavailable: () => setMapDown(true),
    words: { tool: w.tool, sqft: w.sqft, ...w.draw },
    straight,
    onStraight: setStraight,
    erase: tool === "erase",
    onErase: removeArea,
    onMoveArea: moveArea,
    onDeleteArea: removeArea,
    onFixArea: (id: string) => {
      setSelected(id);
      setTool("reshape");
      setNote(null);
    },
    trees: clearTrees,
    areaWords: { fix: w.fixEdge, del: w.del, sqft: w.sqft, tree: w.treeMark },
  };
  const months = monthsOf(seasonQuote.climate);
  const photoDate = site.photo ? new Date(site.photo.date) : null;
  return (
    <div className={s.studio} data-lawn-site>
      {tabs}
      <header className={s.pageHead}>
        <div>
          <h1 className={s.pageTitle}>{site.address || site.place}</h1>
          <p className={s.pageSub}>
            {sq(measures.lotSqft)} {w.lot}
            {site.lot.acreage ? ` (${site.lot.acreage.toFixed(2)} ${w.acre})` : ""} · {site.place}
            {photoDate ? ` · ${w.photoOf} ${w.months[photoDate.getUTCMonth()]} ${photoDate.getUTCFullYear()}, ${Math.round(site.photo!.gsdM * 100)} cm` : ""}
          </p>
        </div>
        <div className={s.row}>
          <span className={s.mono} data-lawn-saved>
            {busy === "save" ? w.saving : savedAt ? w.savedAt(new Date(savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })) : w.notSaved}
          </span>
          <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => (window.location.href = "/dashboard/lawn-estimator")}>
            {w.newOne}
          </button>
        </div>
      </header>
      {guide}
      {error ? <p className={`${s.note} ${s.noteWarn}`}>{error}</p> : null}
      <div className={s.work}>
        <div className={s.stage}>
          <div className={s.mapHead} data-lawn-tools>
            <p className={`${s.note} ${s.mapHint}`} data-lawn-hint>
              {tool ? w.hint[tool] : w.hint.hand}
            </p>
            <div className={s.row}>
              <div className={s.seg} role="group" aria-label="Photo">
                <button type="button" className={`${s.segB} ${imagery === "google" && !mapDown ? s.on : ""}`} onClick={() => setImagery("google")} disabled={mapDown} data-lawn-imagery="google">
                  {w.satellite}
                </button>
                <button type="button" className={`${s.segB} ${imagery === "usda" || mapDown ? s.on : ""}`} onClick={() => setImagery("usda")} disabled={!site.photo || mapDown} data-lawn-imagery="usda">
                  USDA {photoDate ? photoDate.getUTCFullYear() : ""}
                </button>
              </div>
              <div className={s.more}>
                <button type="button" className={`${s.btn} ${s.btnSm} ${moreOpen ? s.btnOn : ""}`} onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} data-lawn-more>
                  {w.more} <ChevronDown size={14} aria-hidden="true" />
                </button>
                {moreOpen ? (
                  <div className={s.moreMenu} role="menu" data-lawn-more-menu>
                    <button type="button" role="menuitem" onClick={() => pick(tool === "wand" ? null : "wand")} data-lawn-tool="wand">
                      <b>{w.outlinePiece}</b>
                      <span>{w.outlinePieceSub}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        suggest();
                      }}
                      data-lawn-suggest
                    >
                      <b>{w.suggest}</b>
                      <span>{w.suggestSub}</span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => pick(tool === "lot" ? null : "lot")} data-lawn-lot-draw>
                      <b>{tool === "lot" ? w.cancelLot : w.redrawLot}</b>
                      <span>{w.redrawLotSub}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!shapes.length}
                      onClick={() => {
                        setMoreOpen(false);
                        if (!window.confirm(w.clearAllSure)) return;
                        commit([]);
                        setSelected(null);
                        pick("lawn");
                      }}
                      data-lawn-clear
                    >
                      <b className={s.dangerWord}>{w.clearAll}</b>
                      <span>{w.clearAllSub}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          <div className={`${s.mapCard} ${full ? s.mapCardFull : ""}`} ref={mapCardRef} data-lawn-map-card>
            {mapDown ? <PhotoDrawMap key={site.readAt} {...mapProps} grid={g} photoUrl={photoUrl} /> : <LawnDrawMap key={site.readAt} {...mapProps} />}
            <div className={s.toolPlate} role="toolbar" aria-label="Draw" data-lawn-plate>
              <button type="button" className={`${s.plateBtn} ${!tool ? s.plateOn : ""}`} onClick={() => pick(null)} aria-pressed={!tool} title={`${w.move} (H)`} data-lawn-tool="hand">
                <Hand size={18} aria-hidden="true" />
                <span>{w.move}</span>
              </button>
              {KINDS.map((k) => {
                const Icon = PENCIL_ICON[k] ?? Pencil;
                return (
                  <button key={k} type="button" className={`${s.plateBtn} ${tool === k ? s.plateOn : ""}`} onClick={() => pick(tool === k ? null : k)} aria-pressed={tool === k} title={`${w.tool[k]} (${KEY_OF[k]})`} data-lawn-tool={k}>
                    <span className={s.plateIcon}>
                      <Icon size={16} aria-hidden="true" />
                      <i style={{ background: SHAPE_STYLE[k].fill }} />
                    </span>
                    <span>{w.tool[k]}</span>
                  </button>
                );
              })}
              <button type="button" className={`${s.plateBtn} ${s.plateErase} ${tool === "erase" ? s.plateOn : ""}`} onClick={() => pick(tool === "erase" ? null : "erase")} aria-pressed={tool === "erase"} disabled={!shapes.length} title={`${w.erase} (E)`} data-lawn-tool="erase">
                <span className={s.plateIcon}>
                  <Eraser size={16} aria-hidden="true" />
                </span>
                <span>{w.erase}</span>
              </button>
              <span className={s.plateRule} />
              {/* Undo and Full screen share the last row, so the tools fit the map's height. */}
              <div className={s.plateRow}>
                <button type="button" className={s.plateBtn} onClick={undo} disabled={!past.length} title={`${w.undo} (⌘Z)`} aria-label={w.undo} data-lawn-undo>
                  <Undo2 size={18} aria-hidden="true" />
                </button>
                <button type="button" className={s.plateBtn} onClick={toggleFull} title={full ? w.exitFull : w.fullScreen} aria-label={full ? w.exitFull : w.fullScreen} data-lawn-full>
                  {full ? <Shrink size={18} aria-hidden="true" /> : <Expand size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>

            <div className={s.mapTop}>
            {/* What just happened, said ON the map: nothing above the photo changes size while the pencil is in hand. */}
            {note ? (
              <div className={`${s.mapToast} ${undoNote === note ? s.mapToastAct : ""}`} role="status" data-lawn-note data-pencil-skip>
                <span>{note}</span>
                {undoNote === note && past.length ? (
                  <button type="button" className={s.mapToastBtn} onClick={undo} data-lawn-note-undo>
                    <Undo2 size={14} aria-hidden="true" /> {w.undo}
                  </button>
                ) : null}
              </div>
            ) : offerKind && offered.length ? (
              <div className={s.mapOffer} role="status" data-lawn-offer={offerKind} data-pencil-skip>
                {offerKind === "wash" && offeredDrive.length && offeredOther.length ? (
                  <>
                    <b>{w.offerTwo(`${piecesSqft(offeredDrive).toLocaleString("en-US")} ${w.sqft}`, `${piecesSqft(offeredOther).toLocaleString("en-US")} ${w.sqft}`)}</b>
                    <button type="button" className={s.mapOfferBtn} onClick={() => takeOffer()} data-lawn-offer-use>
                      {w.offerUseAll}
                    </button>
                    <button type="button" className={`${s.mapOfferBtn} ${s.mapOfferBtn2}`} onClick={() => takeOffer("drive")} data-lawn-offer-drive>
                      {w.offerUseDrive}
                    </button>
                  </>
                ) : (
                  <>
                    <b>{(offerKind !== "roof" && !offeredDrive.length && offeredOther.length ? w.offerPaving : w.offer[offerKind])(`${piecesSqft(offered).toLocaleString("en-US")} ${w.sqft}`)}</b>
                    <button type="button" className={s.mapOfferBtn} onClick={() => takeOffer()} data-lawn-offer-use>
                      {w.offerUse}
                    </button>
                  </>
                )}
                <span>{w.offerOr}</span>
              </div>
            ) : null}
            <div className={s.tally} data-lawn-tally>
              <span>
                <i style={{ background: SHAPE_STYLE.lawn.fill }} />
                {w.tally.lawn} <b data-lawn-tally-grass>{sq(measures.lawnSqft)}</b>
              </span>
              <span>
                <i style={{ background: SHAPE_STYLE.bed.fill }} />
                {w.tally.bed} <b data-lawn-tally-bed>{sq(measures.bedSqft)}</b>
                {mulchYd ? <em> · {w.cuYdAt(mulchYd, options.mulchDepthIn)}</em> : null}
              </span>
              {cutSqft ? (
                <span>
                  <i style={{ background: SHAPE_STYLE.cut.fill }} />
                  {w.tally.cut} <b>{sq(cutSqft)}</b>
                </span>
              ) : null}
              {clearSqft ? (
                <span>
                  <i style={{ background: SHAPE_STYLE.clear.fill }} />
                  {w.tally.clear} <b data-lawn-tally-clear>{sq(clearSqft)}</b>
                </span>
              ) : null}
              {gravelSqft ? (
                <span>
                  <i style={{ background: SHAPE_STYLE.gravel.fill }} />
                  {w.tally.gravel} <b data-lawn-tally-gravel>{sq(gravelSqft)}</b>
                  <em> · {w.cuYdAt(gravelYards(gravelSqft, options.gravelDepthIn), options.gravelDepthIn)}</em>
                </span>
              ) : null}
              {washSqft ? (
                <span>
                  <i style={{ background: SHAPE_STYLE.wash.fill }} />
                  {w.tally.wash} <b data-lawn-tally-wash>{sq(washSqft)}</b>
                </span>
              ) : null}
              {roofPlanSqft ? (
                <span>
                  <i style={{ background: SHAPE_STYLE.roof.fill }} />
                  {w.tally.roof} <b data-lawn-tally-roof>{sq(roofSurface(roofPlanSqft, options.roof.pitch))}</b>
                </span>
              ) : null}
            </div>
            </div>
          </div>
          <section className={s.areas} data-lawn-shapes>
            <div className={s.areasHead}>
              <span className={s.cardTitle}>{w.areas}</span>
              <span className={s.note} data-lawn-shape-totals>
                {w.areasLine(lawnShapes.length, sq(measures.lawnSqft), sq(measures.bedSqft), clearSqft ? sq(clearSqft) : null, { gravel: gravelSqft ? sq(gravelSqft) : null, wash: washSqft ? sq(washSqft) : null, roof: roofPlanSqft ? sq(roofSurface(roofPlanSqft, options.roof.pitch)) : null })}
              </span>
            </div>
            {!shapes.length ? <p className={s.note}>{w.areasEmpty}</p> : null}
            {shapes.map((x) => {
              const on = x.id === selected;
              return (
                <div key={x.id} className={`${s.areaRow} ${on ? s.areaRowOn : ""}`} style={{ ["--kc" as string]: SHAPE_STYLE[x.kind].fill }} data-lawn-shape={x.id} data-lawn-area-kind={x.kind}>
                  <button
                    type="button"
                    className={s.areaMain}
                    onClick={() => {
                      setSelected(on ? null : x.id);
                      if (!on) setTool(null);
                    }}
                    aria-expanded={on}
                  >
                    <span className={s.shapeKey} style={{ background: SHAPE_STYLE[x.kind].fill }} />
                    <span className={s.areaName}>
                      {x.name}
                      <span className={s.areaKind}>{w.kindLine[x.kind]}</span>
                    </span>
                    <span className={s.areaSq}>{sq(sqftOf[x.id] ?? 0)}</span>
                  </button>
                  <span className={s.areaActs}>
                    <button
                      type="button"
                      className={s.areaAct}
                      onClick={() => {
                        setSelected(x.id);
                        setTool("reshape");
                        setNote(null);
                        mapCardRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                      }}
                      title={w.reshape}
                      aria-label={`${w.reshape}: ${x.name}`}
                      data-lawn-row-fix
                    >
                      <Pencil size={15} aria-hidden="true" />
                    </button>
                    <button type="button" className={`${s.areaAct} ${s.areaActDel}`} onClick={() => removeArea(x.id)} title={w.del} aria-label={`${w.del}: ${x.name}`} data-lawn-row-delete>
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </span>
                  {on && sel ? (
                    <div className={s.areaEdit} data-lawn-shape-edit>
                      <input className={s.in} value={sel.name} onChange={(e) => setShapes(shapes.map((y) => (y.id === sel.id ? { ...y, name: e.target.value.slice(0, 60) } : y)))} aria-label={w.areaName} data-lawn-shape-name />
                      <div className={s.seg} role="group" aria-label="Kind">
                        {KINDS.map((k) => (
                          <button key={k} type="button" className={`${s.segB} ${sel.kind === k ? s.on : ""}`} onClick={() => commit(shapes.map((y) => (y.id === sel.id ? { ...y, kind: k } : y)))} data-lawn-shape-kind={k}>
                            {w.tool[k]}
                          </button>
                        ))}
                      </div>
                      <span className={s.mono}>{w.ftAround(shaped?.areas.each[sel.id]?.ft ?? 0)}</span>
                      <div className={s.row}>
                        <button type="button" className={`${s.btn} ${s.btnSm} ${tool === "reshape" ? s.btnOn : ""}`} onClick={() => pick(tool === "reshape" ? null : "reshape")} data-lawn-reshape>
                          <Pencil size={14} aria-hidden="true" /> {tool === "reshape" ? w.reshaping : w.reshape}
                        </button>
                        <button
                          type="button"
                          className={`${s.btn} ${s.btnSm} ${s.btnDanger}`}
                          onClick={() => removeArea(sel.id)}
                          data-lawn-shape-delete
                        >
                          <Trash2 size={14} aria-hidden="true" /> {w.del}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </section>
          <details className={s.fold} data-lawn-details>
            <summary>
              <span>
                <span className={s.cardTitle}>{w.yardDetails}</span>
                <span className={s.cardSub} style={{ display: "block", marginTop: 2 }}>
                  {w.yardDetailsSub}
                </span>
              </span>
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <div className={s.foldBody}>
              <div className={s.numbers} data-lawn-numbers>
                <Num v={sq(measures.lawnSqft)} l={w.num.lawn} />
                <Num v={sq(measures.lawnByZone.front)} l={w.num.front} />
                <Num v={sq(measures.lawnByZone.back)} l={w.num.back} />
                <Num v={sq(measures.lawnByZone.side)} l={w.num.side} />
                <Num v={sq(measures.bedSqft)} l={w.num.beds} />
                <Num v={`${measures.treesInLawn}`} l={w.num.trees} />
                <Num v={`${measures.edges.hardFt} ft`} l={w.num.hard} />
                <Num v={`${measures.edges.houseFt + measures.edges.treeFt + measures.edges.lotLineFt} ft`} l={w.num.trim} />
              </div>
              <dl className={s.facts}>
                <dt>{w.factSlope}</dt>
                <dd>{measures.slope.source === "lidar" ? w.slopeLine(Math.round(measures.slope.flat * 100), Math.round(measures.slope.moderate * 100), Math.round(measures.slope.steep * 100)) : w.slopeNone}</dd>
                <dt>{w.factTrees}</dt>
                <dd>{w.treesLine(sq(measures.yardCanopySqft ?? measures.treeCanopySqft), measures.canopyOverLawnSqft ? sq(measures.canopyOverLawnSqft) : null)}</dd>
                <dt>{w.factAlso}</dt>
                <dd>{w.alsoLine(sq(measures.hardSqft), sq(measures.houseSqft), measures.poolSqft ? sq(measures.poolSqft) : null)}</dd>
                <dt>{w.factGrass}</dt>
                <dd>{w.grassLine(seasonQuote.climate.grasses, w.months[months[0] - 1], w.months[months[months.length - 1] - 1])}</dd>
              </dl>
              {jobType === "plan" ? <SeasonStrip visits={calendar} w={w} /> : null}
              {rules?.rules.length ? (
                <div style={{ display: "grid", gap: 8 }} data-lawn-rules>
                  <div>
                    <div className={s.cardTitle} style={{ fontSize: 12.5 }}>
                      {w.rulesTitle}
                    </div>
                    <p className={s.cardSub}>
                      {site.state}
                      {site.county ? `, ${site.county}` : ""} — {w.rulesNote}
                    </p>
                  </div>
                  {rules.rules.map((r) => (
                    <div key={r.title + r.detail} style={{ display: "grid", gap: 2 }}>
                      <div style={{ fontSize: 13, fontWeight: 800 }}>
                        <span className={s.mono} style={{ marginRight: 8 }}>
                          {KIND_WORD[r.kind]}
                        </span>
                        {r.title}
                      </div>
                      <div className={s.note}>{r.detail}</div>
                      <div className={s.market}>{r.source}</div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </details>
        </div>

        {panel}
      </div>

      {bar}
    </div>
  );
}

const KIND_WORD: Record<RuleKind, string> = { fertilizer: "Fertilizer", pesticide: "Weed control", license: "Licence", water: "Water", equipment: "Equipment" };

/** The year at a glance: each month, what happens in it. */
function SeasonStrip({ visits, w }: { visits: PlanVisit[]; w: Words }) {
  if (!visits.length) return null;
  const byMonth = new Map<string, PlanVisit[]>();
  for (const v of visits) {
    const k = v.date.slice(0, 7);
    byMonth.set(k, [...(byMonth.get(k) ?? []), v]);
  }
  const first = new Date(`${visits[0].date}T00:00:00Z`);
  const keys = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1));
    return d.toISOString().slice(0, 7);
  });
  return (
    <div style={{ display: "grid", gap: 8 }} data-lawn-season-strip>
      <div>
        <div className={s.cardTitle} style={{ fontSize: 12.5 }}>
          {w.seasonTitle}
        </div>
        <p className={s.cardSub}>{w.seasonSub}</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 6 }}>
        {keys.map((k) => {
          const list = byMonth.get(k) ?? [];
          const mows = list.filter((v) => v.service === "mow").length;
          const rest = list.filter((v) => v.service !== "mow");
          const [y, m] = k.split("-").map(Number);
          return (
            <div key={k} className={`${s.monthCell} ${list.length ? s.monthOn : ""}`} style={{ opacity: list.length ? 1 : 0.6 }}>
              <div className={s.numL}>
                {w.months[m - 1]} {String(y).slice(2)}
              </div>
              <div style={{ fontSize: 12, fontWeight: 800, marginTop: 4 }}>{mows ? w.mowTimes(mows) : list.length ? "" : "—"}</div>
              {rest.map((v) => (
                <div key={v.date + v.service} style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)" }}>
                  {w.svc[v.service]?.name ?? v.label} {Number(v.date.slice(8))}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Num({ v, l }: { v: string; l: string }) {
  return (
    <div className={s.num}>
      <div className={s.numV}>{v}</div>
      <div className={s.numL}>{l}</div>
    </div>
  );
}

/** The client, in the bar that sends: typed in, picked from the list that opens above it. */
function ClientBox({ client, onPick, w, boxRef }: { client: LawnClient | null; onPick: (c: LawnClient | null) => void; w: Words; boxRef: React.RefObject<HTMLInputElement | null> }) {
  const [q, setQ] = React.useState("");
  const [found, setFound] = React.useState<LawnClient[] | null>(null);
  React.useEffect(() => {
    if (!q.trim()) return;
    let live = true;
    const t = setTimeout(() => findLawnClients(q).then((r) => live && r.ok && setFound(r.clients)), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  if (client)
    return (
      <div className={s.ctaClient} data-lawn-client-picked>
        <span className={s.lbl}>{w.client}</span>
        <div className={s.ctaPicked}>
          <span>
            {w.forClient} {client.name}
          </span>
          <button type="button" onClick={() => onPick(null)}>
            {w.change}
          </button>
        </div>
      </div>
    );
  return (
    <div className={s.ctaClient}>
      <label className={s.lbl} htmlFor="lawn-client">
        {w.client}
      </label>
      <input id="lawn-client" ref={boxRef} className={s.in} value={q} onChange={(e) => setQ(e.target.value)} placeholder={w.findClient} autoComplete="off" data-lawn-client />
      {q.trim() && found ? (
        <div className={s.ctaFound} data-lawn-client-found>
          {found.length ? (
            found.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onPick(c);
                  setQ("");
                  setFound(null);
                }}
                data-lawn-client-option={c.id}
              >
                <b>{c.name}</b>
                <span>{[c.address, c.phone, c.email].filter(Boolean).join(" · ")}</span>
              </button>
            ))
          ) : (
            <p>{w.noClients}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
