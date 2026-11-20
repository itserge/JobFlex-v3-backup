// WHAT WAS TYPED, KEPT ACROSS THE RELOAD THE "JobFlex was just updated" BANNER ASKS FOR (2026-11-20).
//
// Before the banner's Reload (or Sign in) leaves the page, every visible text box, text area and select on it is
// written to sessionStorage under the page's address; when that address loads again, the boxes that came back EMPTY
// get their words back (a box the page filled from its own saved draft keeps the draft). Nothing secret is kept:
// passwords, one-time codes, card fields (Stripe's are in its own frames anyway), hidden and file inputs are skipped.
// Photos and other files can't be carried — the banner says so only when there were some.
//
// Fields are matched by a key made of the tag, the first of name / id / aria-label / placeholder, and the index
// among fields with that same key. React ids (useId: ":r3:", "«r3»") change between renders and are not used.
//
// Client only. No React: the values are written through the native setter and an `input` event, which is what a
// controlled React input listens to.

const PREFIX = "jf:rescue:";
const MAX_AGE_MS = 30 * 60 * 1000;

type Saved = { at: number; fields: Array<{ key: string; value: string }>; files: number };

function pageKey(): string {
  return `${PREFIX}${window.location.pathname}${window.location.search}`;
}

const SKIP_TYPES = new Set(["password", "hidden", "file", "submit", "button", "reset", "image", "checkbox", "radio", "range", "color"]);

function isReactId(v: string): boolean {
  return /^[:«].*[:»]$/.test(v) || /^(radix-|headlessui-)/.test(v);
}

function rescuable(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): boolean {
  if (el.disabled || (el as HTMLInputElement).readOnly) return false;
  if (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type)) return false;
  const ac = (el.getAttribute("autocomplete") ?? "").toLowerCase();
  if (ac === "one-time-code" || ac.startsWith("cc-") || ac.includes("password")) return false;
  const hint = `${el.name} ${el.id} ${el.getAttribute("aria-label") ?? ""}`.toLowerCase();
  if (/\b(otp|code|cvc|cvv|card|password|token|secret)\b/.test(hint)) return false;
  if (el.closest("[data-no-rescue]")) return false;
  return true;
}

function fieldsOnPage(): Array<{ key: string; el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement }> {
  const out: Array<{ key: string; el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement }> = [];
  const seen = new Map<string, number>();
  const all = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
  for (const el of Array.from(all)) {
    if (!rescuable(el)) continue;
    const id = el.id && !isReactId(el.id) ? el.id : "";
    const base = el.name || id || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "";
    if (!base) continue;
    const stem = `${el.tagName.toLowerCase()}|${base}`;
    const n = seen.get(stem) ?? 0;
    seen.set(stem, n + 1);
    out.push({ key: `${stem}|${n}`, el });
  }
  return out;
}

/** True when any box on the page holds words the person typed (a non-empty, rescuable field). */
export function pageHasTyping(): boolean {
  if (typeof document === "undefined") return false;
  return fieldsOnPage().some(({ el }) => el.value.trim() !== "" && (el instanceof HTMLSelectElement || el.value !== el.defaultValue));
}

/** Write the page's boxes down before a reload. Returns how many were kept. */
export function rescueForm(): number {
  if (typeof window === "undefined") return 0;
  const fields = fieldsOnPage()
    .filter(({ el }) => el.value.trim() !== "")
    .map(({ key, el }) => ({ key, value: el.value.slice(0, 20_000) }));
  const files = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]')).reduce((n, i) => n + (i.files?.length ?? 0), 0);
  try {
    const saved: Saved = { at: Date.now(), fields, files };
    window.sessionStorage.setItem(pageKey(), JSON.stringify(saved));
  } catch {
    return 0;
  }
  return fields.length;
}

function setNative(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Put the kept words back into the boxes that came back empty. Tries for a few seconds (lazy panes mount late).
 * `done(restored)` is called once, with how many boxes were filled.
 */
export function restoreForm(done?: (restored: number) => void): () => void {
  if (typeof window === "undefined") return () => {};
  let saved: Saved | null = null;
  try {
    const raw = window.sessionStorage.getItem(pageKey());
    if (raw) saved = JSON.parse(raw) as Saved;
  } catch {
    saved = null;
  }
  if (!saved || !Array.isArray(saved.fields) || Date.now() - saved.at > MAX_AGE_MS) {
    try {
      window.sessionStorage.removeItem(pageKey());
    } catch {
      /* nothing to clear */
    }
    return () => {};
  }
  const want = new Map(saved.fields.map((f) => [f.key, f.value]));
  let restored = 0;
  let tries = 0;
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    for (const { key, el } of fieldsOnPage()) {
      const v = want.get(key);
      if (v == null) continue;
      if (el.value.trim() === "") {
        setNative(el, v);
        restored++;
      }
      want.delete(key);
    }
    tries++;
    if (want.size === 0 || tries >= 12) {
      stopped = true;
      try {
        window.sessionStorage.removeItem(pageKey());
      } catch {
        /* nothing to clear */
      }
      done?.(restored);
      return;
    }
    timer = window.setTimeout(tick, 400);
  };
  let timer = window.setTimeout(tick, 300);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
  };
}
