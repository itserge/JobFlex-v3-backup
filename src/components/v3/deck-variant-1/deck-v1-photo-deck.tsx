"use client";
// AI PHOTO TO DECK — THE STUDIO'S SIDE (2026-11-20). Owner: "upload a reference photograph of a deck and have AI
// automatically recreate a similar deck as a fully editable 3D project inside the existing Deck Studio".
//
// What is here is only the asking and the showing; the deck is the studio's own:
//   · the button in the studio's top bar and its window — pick a JPG, PNG or WEBP, see it, add a note, Generate;
//   · the read (actions/deckEstimator readDeckFromPhoto → lib/deck/photoDeckServer) with its progress said in words;
//   · THE SIZE STEP: width, depth and height are confirmed before anything is built — a size from the note as said, a
//     size the model judged offered as an ESTIMATE and named so, a size it could not judge left empty to type;
//   · the build is the studio's (its host calls lib/deck/photoDeck photoDeckDesign and opens the deck in the 3D);
//   · THE REVIEW: the reference photo beside the model, what was assumed, what the studio built differently, what is
//     still an estimate; build again, change the sizes, and the contractor's own "I checked it" before a proposal.
//
// The picture is re-drawn in the browser before it is sent: at most 1,800 px on its long side, a JPEG, and so without
// whatever the camera wrote into the file (where it was taken, on what phone). The window is an admin's for now —
// the studio shows the button only when its page says so, and the server asks again.

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, EyeOff, ImagePlus, Maximize2, Minimize2, RotateCcw, Ruler, Sparkles, Trash2, TriangleAlert, Undo2, Upload, X } from "lucide-react";
import { deckPhotoHref, readDeckFromPhoto, uploadDeckPhoto } from "@/actions/deckEstimator";
import type { DeckDesign } from "@/lib/deck/design";
import { PD_LIMITS, PD_SEND_MAX_SIDE, readerCaution, refusedPick, type PdSizeFrom, type PhotoDeckRead, type PhotoDeckSizes } from "@/lib/deck/photoDeckRead";
import { PHOTO_DECK_NOT_ENGINEERED, checkPhotoDeckSizes, estimateLines, photoDeckSizeOffers, type SizeOffer } from "@/lib/deck/photoDeck";
import { cx, feetText, parseFeet, parseInches } from "./deck-v1-parts";

/** What the window hands the studio to build from. */
export interface PhotoDeckOrder {
  read: PhotoDeckRead;
  by: string;
  sizes: PhotoDeckSizes;
  photo: { url: string; w: number; h: number } | null;
  ask: string;
}

interface Picked {
  file: File;
  w: number;
  h: number;
  /** An object URL of the picture as it is sent, for the preview and the review. */
  preview: string;
}

/** The picture as it is sent: re-drawn at most `PD_SEND_MAX_SIDE` px, a JPEG on white — the camera's own data is not in it. */
async function prepPhoto(file: File): Promise<{ file: File; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That picture could not be opened — it may be damaged. Try another JPG, PNG or WEBP."));
      el.src = url;
    });
    if (Math.min(img.naturalWidth, img.naturalHeight) < 240) throw new Error("That picture is too small to read a deck from. Use a larger photo.");
    const scale = Math.min(1, PD_SEND_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(64, Math.round(img.naturalWidth * scale));
    const h = Math.max(64, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("This browser could not prepare the picture. Try another browser.");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("This browser could not prepare the picture. Try another browser.");
    return { file: new File([blob], "deck-reference.jpg", { type: "image/jpeg" }), w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const sizeText = (offer: SizeOffer, unit: "ft" | "in") => (offer.value === null ? "" : unit === "ft" ? feetText(offer.value) : String(offer.value));
const same = (a: number, b: number | null) => b !== null && Math.abs(a - b) < 1 / 24;

/** What is said while the model reads, by how long it has been reading. */
const READING_WORDS: Array<[number, string]> = [
  [0, "Looking at the deck in the photo…"],
  [7, "Reading its shape, its levels and its stairs…"],
  [16, "Reading the boards and the railing…"],
  [30, "Still reading — a detailed photo can take a minute…"],
  [70, "Almost there — checking what it could not see…"],
];

export interface PhotoDeckHost {
  design: DeckDesign;
  /** This user may have a photo read (an admin's for now): without it the review shows and confirms, and reads nothing. */
  canRead: boolean;
  /**
   * This user is told WHICH AI read the photo, and why it was not Claude — a platform admin only (lib/deck/access
   * canSeePhotoDeckReader). Owner, 2026-11-21, of "Read by gpt-6.1-sol, not Claude." above the 3D: "Don't show it to
   * users." Everyone else is told what to check on the deck, and nothing of the model.
   */
  showReader: boolean;
  /** The studio's own code checks that fail on the deck as it stands (lib/deck/checks) — shown in the review. */
  failing: string[];
  /** Builds the deck and opens it (the studio's own: lib/deck/photoDeck through its one door). */
  onBuild: (order: PhotoDeckOrder) => Promise<void> | void;
  /** The contractor's "I checked it". */
  onConfirm: () => void;
  /** The photo and its notes taken off the design: the deck stays as it stands. */
  onRemove: () => void;
  /** Back to the deck that was open before the photo's was built — null when there is none to go back to. */
  onUndo: (() => void) | null;
  /** To a step of the studio, from a line of the review. */
  go: (step: "size" | "materials" | "stairs" | "accessories" | "roof" | "house" | "checks") => void;
}

export function usePhotoDeck(host: PhotoDeckHost) {
  const { design } = host;
  const fp = design.fromPhoto ?? null;
  const [open, setOpen] = React.useState(false);
  const [step, setStep] = React.useState<"pick" | "reading" | "sizes">("pick");
  const [picked, setPicked] = React.useState<Picked | null>(null);
  const [ask, setAsk] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [retry, setRetry] = React.useState(false);
  /** The reading, the model that made it and — when that was not Claude — why, in words (lib/deck/photoDeckServer). */
  const [result, setResult] = React.useState<{ read: PhotoDeckRead; by: string; notClaude: string | null } | null>(null);
  const [sizes, setSizes] = React.useState({ width: "", depth: "", height: "" });
  const [badField, setBadField] = React.useState<"width" | "depth" | "height" | null>(null);
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const [reviewAsk, setReviewAsk] = React.useState<string | null>(null);
  const [pip, setPip] = React.useState<"small" | "large" | "off">("small");
  /** The stored photo's read link, asked of the server when the picture is not in this browser's memory. */
  const [stored, setStored] = React.useState<{ url: string; href: string } | null>(null);
  /** The picture kept on the server for the file now picked: one upload however often the sizes are changed. */
  const kept = React.useRef<{ preview: string; photo: { url: string; w: number; h: number } | null } | null>(null);
  /** The reference photo of the deck that stands, when it is this browser's own picture. */
  const [shown, setShown] = React.useState<{ url: string; preview: string } | null>(null);
  const run = React.useRef(0);
  const offers = React.useMemo(() => (result ? photoDeckSizeOffers(result.read) : null), [result]);

  // The reference photo to show beside the model: this browser's own picture when the deck was built here, else a
  // read link for the stored one (15 minutes — asked again when it runs out, on the picture's error).
  const wantUrl = fp?.url ?? "";
  const mine = shown && fp && shown.url === wantUrl ? shown.preview : null;
  const askStored = React.useCallback(() => {
    if (!wantUrl) return;
    void deckPhotoHref(wantUrl)
      .then((href) => setStored(href ? { url: wantUrl, href } : null))
      .catch(() => setStored(null));
  }, [wantUrl]);
  React.useEffect(() => {
    if (!wantUrl || mine) return;
    if (stored?.url === wantUrl) return;
    askStored();
  }, [wantUrl, mine, stored, askStored]);
  const href = mine ?? (stored && stored.url === wantUrl ? stored.href : null);

  const reset = () => {
    run.current++;
    setBusy(null);
    setError(null);
    setRetry(false);
    setBadField(null);
  };
  const close = () => {
    reset();
    setOpen(false);
  };

  /** The window, from the top bar: a new photo. */
  const start = () => {
    reset();
    setStep("pick");
    setResult(null);
    setOpen(true);
  };

  const pick = async (file: File | null | undefined) => {
    if (!file) return;
    setError(null);
    setRetry(false);
    const refused = refusedPick(file);
    if (refused) {
      setError(refused);
      return;
    }
    setBusy("Opening the photo…");
    try {
      const p = await prepPhoto(file);
      setPicked({ ...p, preview: URL.createObjectURL(p.file) });
      setResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That picture could not be opened.");
    }
    setBusy(null);
  };

  const generate = async () => {
    if (!picked || busy) return;
    const my = ++run.current;
    setError(null);
    setRetry(false);
    setStep("reading");
    const started = Date.now();
    setBusy(READING_WORDS[0][1]);
    const tick = setInterval(() => {
      if (run.current !== my) return;
      const sec = (Date.now() - started) / 1000;
      setBusy([...READING_WORDS].reverse().find(([at]) => sec >= at)?.[1] ?? READING_WORDS[0][1]);
    }, 1000);
    try {
      const form = new FormData();
      form.set("file", picked.file);
      form.set("w", String(picked.w));
      form.set("h", String(picked.h));
      form.set("ask", ask.slice(0, PD_LIMITS.ask));
      const res = await readDeckFromPhoto(form);
      if (run.current !== my) return;
      if (!res.ok) {
        setError(res.error);
        // The picture itself was refused, or there is no deck in it: another picture, not another try.
        setRetry(res.reason === "busy" || res.reason === "unreadable");
        setStep("pick");
        return;
      }
      const o = photoDeckSizeOffers(res.read);
      setResult({ read: res.read, by: res.by, notClaude: res.fallback?.words ?? readerCaution(res.by) });
      setSizes({ width: sizeText(o.width, "ft"), depth: sizeText(o.depth, "ft"), height: sizeText(o.height, "in") });
      setBadField(null);
      setStep("sizes");
    } catch {
      if (run.current !== my) return;
      setError("The photo could not be sent. Check the connection and try again.");
      setRetry(true);
      setStep("pick");
    } finally {
      clearInterval(tick);
      if (run.current === my) setBusy(null);
    }
  };

  const build = async () => {
    if (!result || !offers || busy) return;
    const checked = checkPhotoDeckSizes({ widthFt: parseFeet(sizes.width), depthFt: parseFeet(sizes.depth), heightIn: parseInches(sizes.height) });
    if (!checked.ok) {
      setError(checked.error);
      setBadField(checked.field);
      return;
    }
    setError(null);
    setBadField(null);
    const from = (v: number, offer: SizeOffer): PdSizeFrom => (offer.from && same(v, offer.value) ? offer.from : "typed");
    const order: PhotoDeckOrder = {
      read: result.read,
      by: result.by,
      ask,
      photo: null,
      sizes: { widthFt: checked.widthFt, depthFt: checked.depthFt, heightIn: Math.round(checked.heightIn), from: { width: from(checked.widthFt, offers.width), depth: from(checked.depthFt, offers.depth), height: from(Math.round(checked.heightIn), offers.height) } },
    };
    setBusy("Building the deck…");
    try {
      if (picked) {
        // The reference photo goes to the shop's private files, once; a server that keeps no files builds the deck without it.
        if (kept.current?.preview !== picked.preview) {
          const form = new FormData();
          form.set("file", picked.file);
          form.set("w", String(picked.w));
          form.set("h", String(picked.h));
          const up = await uploadDeckPhoto(form).catch(() => null);
          kept.current = { preview: picked.preview, photo: up && up.ok && up.url && up.url.length <= 600 ? { url: up.url, w: up.w, h: up.h } : null };
        }
        order.photo = kept.current.photo;
        if (order.photo) setShown({ url: order.photo.url, preview: picked.preview });
      } else if (fp?.url) {
        // The sizes changed on a deck already built: the same photo.
        order.photo = { url: fp.url, w: fp.w, h: fp.h };
      }
      await host.onBuild(order);
      setPip("small");
      setReviewOpen(false);
      setOpen(false);
    } catch {
      setError("The deck could not be built. Try again.");
    }
    setBusy(null);
  };

  /** From the review: the same photo read again, with the note changed if the contractor wants. */
  const regenerate = async () => {
    reset();
    setReviewOpen(false);
    setStep("pick");
    setResult(null);
    setAsk(fp?.ask ?? "");
    setOpen(true);
    // This browser's own picture is still here; a deck opened from a draft brings the stored one back.
    if (picked && shown && fp && shown.url === fp.url && picked.preview === shown.preview) return;
    setPicked(null);
    if (!href) return;
    setBusy("Bringing the photo back…");
    try {
      const blob = await (await fetch(href)).blob();
      const p = await prepPhoto(new File([blob], "deck-reference.jpg", { type: blob.type || "image/jpeg" }));
      const next = { ...p, preview: URL.createObjectURL(p.file) };
      setPicked(next);
      if (fp?.url) {
        kept.current = { preview: next.preview, photo: { url: fp.url, w: fp.w, h: fp.h } };
        setShown({ url: fp.url, preview: next.preview });
      }
    } catch {
      setError("The saved photo could not be opened. Pick it again.");
    }
    setBusy(null);
  };

  /** From the review: the sizes again, on the reading already made — no second read. */
  const changeSizes = () => {
    if (!fp) return;
    reset();
    setReviewOpen(false);
    setResult({ read: fp.read, by: fp.by, notClaude: readerCaution(fp.by) });
    setAsk(fp.ask);
    setSizes({ width: feetText(design.shape.widthFt), depth: feetText(design.shape.depthFt), height: String(design.heightIn) });
    setStep("sizes");
    setOpen(true);
  };

  /** The review, opened by itself or because a proposal was asked for before the design was confirmed. */
  const review = (why: string | null = null) => {
    setReviewAsk(why);
    setReviewOpen(true);
  };

  return { fp, open, step, picked, ask, setAsk, busy, error, retry, result, offers, sizes, setSizes, badField, reviewOpen, reviewAsk, setReviewOpen, pip, setPip, href, askStored, start, close, pick, generate, build, regenerate, changeSizes, review, host };
}
export type PhotoDeck = ReturnType<typeof usePhotoDeck>;

/** The studio's busy mark: one square with the line running round its frame, the step in words beside it. */
function Busy({ words }: { words: string }) {
  return (
    <div className="v1-hp-busy" role="status" aria-live="polite" data-photo-deck-busy>
      <svg className="v1-hp-busy-box" viewBox="0 0 56 56" aria-hidden="true">
        <rect className="v1-hp-busy-track" x="2" y="2" width="52" height="52" />
        <rect className="v1-hp-busy-run" x="2" y="2" width="52" height="52" />
      </svg>
      <span>{words}</span>
    </div>
  );
}

/** The button in the studio's top bar. */
export function PhotoDeckButton({ pd }: { pd: PhotoDeck }) {
  return (
    <button type="button" className="v1-btn v1-btn-primary v1-pd-open" onClick={pd.start} data-photo-deck-open>
      <Sparkles size={16} aria-hidden="true" /> AI Photo to Deck
    </button>
  );
}

function Lines({ title, list, tone, go }: { title: string; list: string[]; tone?: "warn" | "ok"; go?: React.ReactNode }) {
  if (!list.length) return null;
  return (
    <section className={cx("v1-pd-list", tone === "warn" && "is-warn", tone === "ok" && "is-ok")}>
      <h4 className="v1-pd-list-title">
        {title} <span className="v1-pd-count">{list.length}</span>
      </h4>
      <ul>
        {list.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {go}
    </section>
  );
}

function SizeBox({ id, label, hint, unit, value, offer, bad, onChange }: { id: string; label: string; hint: string; unit: string; value: string; offer: SizeOffer; bad: boolean; onChange: (v: string) => void }) {
  const parsed = unit === "ft" ? parseFeet(value) : parseInches(value);
  // The words under the box follow what is IN the box: the model's estimate while it stands, the user's own once typed.
  const asOffered = offer.value !== null && parsed !== null && same(parsed, offer.value);
  const estimate = asOffered && offer.from === "estimate";
  return (
    <label className={cx("v1-pd-size", bad && "is-bad", estimate && "is-estimate")} htmlFor={id}>
      <span className="v1-lbl">
        <span>{label}</span>
        {estimate ? <span className="v1-pd-tag" data-photo-deck-estimate={id}>Estimate</span> : null}
      </span>
      <span className="v1-pd-size-row">
        <input id={id} className="v1-in v1-in-big v1-pd-size-in" inputMode="decimal" autoComplete="off" value={value} placeholder="—" aria-invalid={bad} onChange={(e) => onChange(e.target.value)} data-photo-deck-size={id} />
        <span className="v1-pd-unit">{unit}</span>
      </span>
      <span className="v1-pd-size-words">{value.trim() === "" ? (offer.value === null ? offer.words : "Type the size.") : asOffered ? offer.words : "Typed by you."}</span>
      <span className="v1-meta">{hint}</span>
    </label>
  );
}

/** The window: the photo, the note, the read, the sizes. */
export function PhotoDeckDialog({ pd }: { pd: PhotoDeck }) {
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const [over, setOver] = React.useState(false);
  React.useEffect(() => {
    if (!pd.open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pd.step !== "reading") pd.close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // (the window's own keys: bound while it is open)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pd.open, pd.step]);
  if (!pd.open || typeof document === "undefined") return null;
  const read = pd.result?.read ?? null;
  const reading = pd.step === "reading";
  return createPortal(
    <div className="jf-deck-v1 v1-hp-portal" data-nest>
      <div className="v1-hp-scrim" role="dialog" aria-modal="true" aria-label="AI Photo to Deck" data-photo-deck-dialog data-photo-deck-step={pd.step}>
        <div className="v1-hp-sheet v1-pd-sheet">
          <div className="v1-hp-head">
            <div>
              <h3 className="v1-h3">
                <Sparkles size={18} aria-hidden="true" /> AI Photo to Deck
              </h3>
              <span className="v1-meta">
                {pd.step === "sizes" ? "Step 2 of 2 — confirm the sizes. A photo shows what a deck looks like, not how big it is." : "Step 1 of 2 — a photo of a deck you like. The studio builds a similar deck you can edit, price and send."}
              </span>
            </div>
            <button ref={closeRef} type="button" className="v1-icon-btn" onClick={pd.close} aria-label={reading ? "Stop and close" : "Close"} data-photo-deck-close>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="v1-pd-body">
            {pd.step !== "sizes" ? (
              <>
                <div className="v1-pd-pick">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => {
                      void pd.pick(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                    data-photo-deck-file
                  />
                  {pd.picked ? (
                    <figure className="v1-pd-preview" data-photo-deck-preview>
                      {/* The picture as it will be sent (a local object URL). */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={pd.picked.preview} alt="The reference photo" />
                      <figcaption className="v1-meta">
                        {pd.picked.w} × {pd.picked.h} px
                        {!reading ? (
                          <button type="button" className="v1-btn v1-btn-sm" onClick={() => fileRef.current?.click()} disabled={!!pd.busy} data-photo-deck-change>
                            <ImagePlus size={15} aria-hidden="true" /> Use another photo
                          </button>
                        ) : null}
                      </figcaption>
                    </figure>
                  ) : (
                    <button
                      type="button"
                      className={cx("v1-pd-drop", over && "is-over")}
                      onClick={() => fileRef.current?.click()}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setOver(true);
                      }}
                      onDragLeave={() => setOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setOver(false);
                        void pd.pick(e.dataTransfer.files?.[0]);
                      }}
                      disabled={!!pd.busy}
                      data-photo-deck-drop
                    >
                      <Upload size={26} aria-hidden="true" />
                      <b>Upload a photo of a deck</b>
                      <span>JPG, PNG or WEBP, up to 25 MB. Click, or drop the picture here.</span>
                      <span className="v1-meta">Best: the whole deck in the picture, taken from the yard, with its railing and stairs showing.</span>
                    </button>
                  )}
                </div>
                <div className="v1-pd-side">
                  <label className="v1-field" htmlFor="v1-pd-ask">
                    <span className="v1-lbl">
                      <span>What should it be like?</span>
                      <span className="v1-lbl-aside">Optional</span>
                    </span>
                    <textarea
                      id="v1-pd-ask"
                      className="v1-in v1-pd-ask"
                      rows={5}
                      maxLength={PD_LIMITS.ask}
                      value={pd.ask}
                      onChange={(e) => pd.setAsk(e.target.value)}
                      disabled={reading}
                      placeholder="Create a deck similar to this photo. Make it 16 feet wide and 12 feet deep, with composite decking, black railings, and stairs on the right side."
                      data-photo-deck-ask
                    />
                    <span className="v1-meta">Sizes you type here are used as they are. Anything you leave out comes from the photo.</span>
                  </label>
                  {pd.busy ? <Busy words={pd.busy} /> : null}
                  {pd.error ? (
                    <p className="v1-call v1-call-bad" role="alert" data-photo-deck-error>
                      {pd.error}
                    </p>
                  ) : null}
                  <div className="v1-pd-acts">
                    <button type="button" className="v1-btn v1-btn-primary v1-btn-big" onClick={() => void pd.generate()} disabled={!pd.picked || !!pd.busy} data-photo-deck-generate>
                      <Sparkles size={16} aria-hidden="true" /> {pd.retry ? "Try again" : "Generate Deck"}
                    </button>
                    <button type="button" className="v1-btn" onClick={pd.close} data-photo-deck-cancel>
                      {reading ? "Stop" : "Cancel"}
                    </button>
                  </div>
                  <p className="v1-meta v1-pd-fine">The photo is read by AI and kept with this deck in your company&rsquo;s private files. The deck that is open now stays saved as it is: this makes a new one.</p>
                </div>
              </>
            ) : read && pd.offers ? (
              <>
                <div className="v1-pd-pick">
                  {pd.picked || pd.href ? (
                    <figure className="v1-pd-preview">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={pd.picked?.preview ?? pd.href ?? ""} alt="The reference photo" />
                    </figure>
                  ) : null}
                  <div className="v1-pd-saw" data-photo-deck-saw>
                    <h4 className="v1-pd-list-title">Here&rsquo;s what I see</h4>
                    <p>{read.summary || "A deck."}</p>
                  </div>
                  <Lines title="Plain in the photo" list={read.seen} tone="ok" />
                  <Lines title="Assumed" list={read.assumed} />
                  <Lines title="Could not tell — check these" list={read.missing} tone="warn" />
                </div>
                <div className="v1-pd-side">
                  {/* WHICH AI READ IT (2026-11-22): said here, before anything is built — and loudly when it was not Claude.
                      To a platform admin only (2026-11-21, owner: "Don't show it to users"). */}
                  {!pd.host.showReader ? null : pd.result?.notClaude ? (
                    <p className="v1-call v1-call-bad" role="alert" data-photo-deck-not-claude>
                      {pd.result.notClaude}
                    </p>
                  ) : pd.result?.by ? (
                    <p className="v1-meta" data-photo-deck-read-by>
                      Read by {pd.result.by}.
                    </p>
                  ) : null}
                  <div className="v1-pd-sizes" data-photo-deck-sizes>
                    <SizeBox id="width" label="Width" hint="Along the house." unit="ft" value={pd.sizes.width} offer={pd.offers.width} bad={pd.badField === "width"} onChange={(v) => pd.setSizes((s) => ({ ...s, width: v }))} />
                    <SizeBox id="depth" label="Depth" hint="Out from the house." unit="ft" value={pd.sizes.depth} offer={pd.offers.depth} bad={pd.badField === "depth"} onChange={(v) => pd.setSizes((s) => ({ ...s, depth: v }))} />
                    <SizeBox id="height" label="Height" hint="The boards above the ground." unit="in" value={pd.sizes.height} offer={pd.offers.height} bad={pd.badField === "height"} onChange={(v) => pd.setSizes((s) => ({ ...s, height: v }))} />
                  </div>
                  <p className="v1-call v1-call-warn v1-pd-warn">
                    <span>
                      <TriangleAlert size={15} aria-hidden="true" /> A size marked <b>Estimate</b> was judged from the photo. Measure the real one — every size stays editable after the deck is built.
                    </span>
                  </p>
                  {pd.busy ? <Busy words={pd.busy} /> : null}
                  {pd.error ? (
                    <p className="v1-call v1-call-bad" role="alert" data-photo-deck-error>
                      {pd.error}
                    </p>
                  ) : null}
                  <div className="v1-pd-acts">
                    <button type="button" className="v1-btn v1-btn-primary v1-btn-big" onClick={() => void pd.build()} disabled={!!pd.busy} data-photo-deck-build>
                      <Check size={16} aria-hidden="true" /> Build the deck
                    </button>
                    <button type="button" className="v1-btn" onClick={pd.close} disabled={!!pd.busy}>
                      Cancel
                    </button>
                  </div>
                  <p className="v1-meta v1-pd-fine">{PHOTO_DECK_NOT_ENGINEERED}</p>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** How many lines of the review still want the contractor's eye. */
function toCheck(design: DeckDesign): number {
  const fp = design.fromPhoto;
  return fp ? estimateLines(design).length + fp.notes.differs.length + fp.notes.missing.length : 0;
}

/** The line above the picture: this deck came from a photo, whether it is confirmed, and the way to its review. */
export function PhotoDeckStrip({ pd }: { pd: PhotoDeck }) {
  const { fp } = pd;
  if (!fp) return null;
  const n = toCheck(pd.host.design) + pd.host.failing.length;
  return (
    <div className={cx("v1-pd-strip", fp.confirmed && "is-confirmed")} data-photo-deck-strip data-photo-deck-confirmed={fp.confirmed ? "yes" : "no"}>
      <span className="v1-pd-strip-words">
        <Sparkles size={15} aria-hidden="true" />
        <b>Made from a photo</b>
        <span>{fp.confirmed ? "Confirmed by you." : n ? `Not confirmed yet — ${n} ${n === 1 ? "thing" : "things"} to check.` : "Not confirmed yet."}</span>
        {pd.host.showReader && readerCaution(fp.by) ? <span className="v1-pd-strip-warn" data-photo-deck-strip-reader>Read by {fp.by}, not Claude.</span> : null}
      </span>
      <span className="v1-pd-strip-acts">
        {pd.host.onUndo ? (
          <button type="button" className="v1-btn v1-btn-sm" onClick={pd.host.onUndo} data-photo-deck-undo>
            <Undo2 size={15} aria-hidden="true" /> Back to my deck
          </button>
        ) : null}
        {pd.pip === "off" && pd.href ? (
          <button type="button" className="v1-btn v1-btn-sm" onClick={() => pd.setPip("small")} data-photo-deck-show>
            Show photo
          </button>
        ) : null}
        <button type="button" className={cx("v1-btn", "v1-btn-sm", !fp.confirmed && "v1-btn-primary")} onClick={() => pd.review()} data-photo-deck-review-open>
          {fp.confirmed ? "Review" : "Review and confirm"}
        </button>
      </span>
    </div>
  );
}

/** The reference photo over a corner of the 3D: the model turns beside the picture it was made from. */
export function PhotoDeckPip({ pd, hidden }: { pd: PhotoDeck; hidden?: boolean }) {
  if (!pd.fp || !pd.href || pd.pip === "off" || hidden) return null;
  const large = pd.pip === "large";
  return (
    <figure className={cx("v1-pd-pip", large && "is-large")} data-photo-deck-pip={pd.pip}>
      {/* The shop's own private picture, by a short-lived read link (or this browser's copy). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={pd.href} alt="The reference photo this deck was made from" onError={pd.askStored} onClick={() => pd.review()} />
      <figcaption>
        <span>Reference photo</span>
        <button type="button" className="v1-pd-pip-btn" onClick={() => pd.setPip(large ? "small" : "large")} aria-label={large ? "Smaller photo" : "Bigger photo"} data-photo-deck-pip-size>
          {large ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
        </button>
        <button type="button" className="v1-pd-pip-btn" onClick={() => pd.setPip("off")} aria-label="Hide the photo" data-photo-deck-pip-hide>
          <EyeOff size={14} aria-hidden="true" />
        </button>
      </figcaption>
    </figure>
  );
}

/** The review: the photo, what to check, and the contractor's own confirmation. */
export function PhotoDeckReview({ pd }: { pd: PhotoDeck }) {
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const [sureRemove, setSureRemove] = React.useState(false);
  const { fp, reviewOpen } = pd;
  React.useEffect(() => {
    if (!reviewOpen) return;
    setSureRemove(false);
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && pd.setReviewOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewOpen]);
  if (!fp || !reviewOpen || typeof document === "undefined") return null;
  const design = pd.host.design;
  const estimates = estimateLines(design);
  const to = (step: Parameters<PhotoDeckHost["go"]>[0], label: string) => (
    <button
      type="button"
      className="v1-btn v1-btn-sm v1-pd-go"
      onClick={() => {
        pd.setReviewOpen(false);
        pd.host.go(step);
      }}
    >
      {label}
    </button>
  );
  return createPortal(
    <div className="jf-deck-v1 v1-hp-portal" data-nest>
      <div className="v1-hp-scrim" role="dialog" aria-modal="true" aria-label="The deck made from a photo" data-photo-deck-review>
        <div className="v1-hp-sheet v1-pd-sheet">
          <div className="v1-hp-head">
            <div>
              <h3 className="v1-h3">
                <Sparkles size={18} aria-hidden="true" /> Made from a photo
              </h3>
              <span className="v1-meta">
                {feetText(design.shape.widthFt)} × {feetText(design.shape.depthFt)} ft, {design.heightIn} in. high{pd.host.showReader && fp.by ? ` · read by ${fp.by}` : ""}
                {fp.confirmed ? " · confirmed by you" : " · not confirmed yet"}
              </span>
            </div>
            <button ref={closeRef} type="button" className="v1-icon-btn" onClick={() => pd.setReviewOpen(false)} aria-label="Close" data-photo-deck-review-close>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="v1-pd-body">
            <div className="v1-pd-pick">
              {pd.href ? (
                <figure className="v1-pd-preview">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pd.href} alt="The reference photo" onError={pd.askStored} />
                </figure>
              ) : (
                <p className="v1-meta">The reference photo is not kept on this server.</p>
              )}
              {fp.ask ? (
                <div className="v1-pd-saw">
                  <h4 className="v1-pd-list-title">Your note</h4>
                  <p>{fp.ask}</p>
                </div>
              ) : null}
              <div className="v1-pd-saw">
                <h4 className="v1-pd-list-title">What was seen</h4>
                <p>{fp.read.summary || "A deck."}</p>
              </div>
              <Lines title="Plain in the photo" list={fp.notes.seen} tone="ok" />
            </div>
            <div className="v1-pd-side">
              {pd.host.showReader && readerCaution(fp.by) ? (
                <p className="v1-call v1-call-bad" role="alert" data-photo-deck-review-reader>
                  {readerCaution(fp.by)}
                </p>
              ) : null}
              {pd.reviewAsk ? (
                <p className="v1-call v1-call-warn" role="alert" data-photo-deck-ask-confirm>
                  {pd.reviewAsk}
                </p>
              ) : null}
              <Lines title="Code checks to fix" list={pd.host.failing} tone="warn" go={to("checks", "Open Checks")} />
              <Lines title="Still an estimate — measure" list={estimates} tone="warn" go={to("size", "Open Size")} />
              <Lines title="Different from the photo" list={fp.notes.differs} tone="warn" />
              <Lines title="Could not tell — check these" list={fp.notes.missing} tone="warn" />
              <Lines title="Assumed" list={fp.notes.assumed} />
              <div className="v1-pd-jump">
                <span className="v1-meta">Change a part by hand:</span>
                {to("size", "Size & shape")}
                {to("materials", "Boards & railing")}
                {to("stairs", "Stairs")}
                {to("accessories", "Built-ins")}
                {to("checks", "Code checks")}
              </div>
              <p className="v1-meta v1-pd-fine">{PHOTO_DECK_NOT_ENGINEERED}</p>
              <div className="v1-pd-acts">
                {fp.confirmed ? (
                  <span className="v1-pd-done" data-photo-deck-confirmed-mark>
                    <Check size={16} aria-hidden="true" /> You confirmed this design.
                  </span>
                ) : (
                  <button
                    type="button"
                    className="v1-btn v1-btn-primary v1-btn-big"
                    onClick={() => {
                      pd.host.onConfirm();
                      pd.setReviewOpen(false);
                    }}
                    data-photo-deck-confirm
                  >
                    <Check size={16} aria-hidden="true" /> I checked it — confirm design
                  </button>
                )}
                <button type="button" className="v1-btn" onClick={pd.changeSizes} data-photo-deck-resize>
                  <Ruler size={15} aria-hidden="true" /> Change sizes
                </button>
                {pd.host.canRead ? (
                  <button type="button" className="v1-btn" onClick={() => void pd.regenerate()} data-photo-deck-regenerate>
                    <RotateCcw size={15} aria-hidden="true" /> Regenerate
                  </button>
                ) : null}
              </div>
              <p className="v1-meta">Regenerate and Change sizes build the deck again from the photo: changes made to it by hand since are replaced.</p>
              <div className="v1-pd-remove">
                {sureRemove ? (
                  <>
                    <span className="v1-meta">Take the photo and these notes off this deck? The deck stays as it is.</span>
                    <button type="button" className="v1-btn v1-btn-sm v1-btn-danger" onClick={pd.host.onRemove} data-photo-deck-remove-yes>
                      Yes, remove
                    </button>
                    <button type="button" className="v1-btn v1-btn-sm" onClick={() => setSureRemove(false)}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button type="button" className="v1-btn v1-btn-sm v1-btn-quiet" onClick={() => setSureRemove(true)} data-photo-deck-remove>
                    <Trash2 size={14} aria-hidden="true" /> Remove the photo from this deck
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
