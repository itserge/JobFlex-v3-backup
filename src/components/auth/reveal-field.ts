// A REQUIRED FIELD LEFT EMPTY OR WRONG, SHOWN (owner, 2026-11-18). The sign-up's step 1 and the "Finish setting up
// your company" sheet check their fields before anything is sent: the first wrong one gets the caret and is brought to
// the middle of what can be seen — the screen, or, with a phone's keyboard up, the part of it above the keyboard — so
// the field and the line under it are never under the keyboard. Smooth, unless the person asked for less motion
// (prefers-reduced-motion): then straight there. The red frame and the line are the form's own (aria-invalid and the
// field's message); this only moves to it.
//
// Called inside the tap or the Enter that sent the form, so a phone raises its keyboard for the focused field.
//
// What must stay in sight with the field is named by its scroller: the phone sign-up's sheet body says Start
// (data-reveal-keep, a selector; owner, 2026-11-21). When the middle would leave it under the keyboard, the field goes
// up by as much as that takes and it can stay in sight itself. Nothing names one on a desk.

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The nearest box that scrolls the field — the phone sheet's body, the setup sheet — or null for the page itself. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll" || oy === "overlay") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/** What its scroller says must stay in sight with the field (data-reveal-keep), or null. */
function keepOf(scroller: HTMLElement | null): HTMLElement | null {
  const sel = scroller?.dataset.revealKeep;
  return scroller && sel ? scroller.querySelector<HTMLElement>(sel) : null;
}

/** The field (its label box with the line under it) to the middle of what can be seen, once. */
function centre(box: HTMLElement, smooth: boolean) {
  const scroller = scrollerOf(box);
  const vv = window.visualViewport;
  const seenTop = Math.max(scroller ? scroller.getBoundingClientRect().top : 0, vv ? vv.offsetTop : 0);
  const seenBottom = Math.min(scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight, vv ? vv.offsetTop + vv.height : window.innerHeight);
  const r = box.getBoundingClientRect();
  // Taller than what can be seen (a small phone with the keyboard up): its top, a little under the edge.
  let delta = r.height <= seenBottom - seenTop ? (r.top + r.bottom) / 2 - (seenTop + seenBottom) / 2 : r.top - seenTop - 8;
  const keep = keepOf(scroller);
  if (keep) {
    // Where it stands in the flow, not where a sticky rule may be holding it.
    const held = keep.style.position;
    keep.style.position = "static";
    const k = keep.getBoundingClientRect();
    keep.style.position = held;
    const under = k.bottom - delta - (seenBottom - 8);
    if (under > 0) delta += Math.min(under, Math.max(0, r.top - delta - (seenTop + 8)));
  }
  if (Math.abs(delta) < 4) return;
  const behavior: ScrollBehavior = smooth ? "smooth" : "auto";
  if (scroller) scroller.scrollBy({ top: delta, behavior });
  else window.scrollBy({ top: delta, behavior });
}

export function revealField(input: HTMLElement | null | undefined): void {
  if (!input) return;
  const box = (input.closest("label, .fld") as HTMLElement | null) ?? input;
  const smooth = !reducedMotion();
  input.focus({ preventScroll: true });
  centre(box, smooth);
  // The keyboard rises after the focus and shrinks what can be seen: the field is centred again above it.
  const vv = window.visualViewport;
  if (vv) {
    let t = 0;
    const again = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => centre(box, smooth), 60);
    };
    vv.addEventListener("resize", again);
    window.setTimeout(() => vv.removeEventListener("resize", again), 1600);
  }
  // A sheet that was just opened for it (the phone's sign-up) carries the field while it travels: once more after.
  window.setTimeout(() => centre(box, smooth), smooth ? 360 : 0);
}
