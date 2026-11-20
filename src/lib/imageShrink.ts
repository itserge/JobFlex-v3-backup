// PHOTOS MADE SMALL IN THE BROWSER, BEFORE THEY ARE SENT (ticket 6MBXAY/EDEGDD, 2026-11-20).
//
// Vercel refuses any request body over 4.5 MB with a bare "413 FUNCTION_PAYLOAD_TOO_LARGE" (text/plain, before our
// code runs, and with no line in the runtime logs). A Server Action that carries a photo as a data URL inflates it by
// a third, so ONE ordinary iPhone JPEG of 3.4 MB was enough: the page then said only "An unexpected response was
// received from the server." A model reads a 1600 px photo as well as a 4032 px one, so every photo that goes into a
// request is redrawn here — longest side ≤ maxSide, JPEG, stepped down until it is under maxBytes.
//
// HEIC: Safari (and so every iPhone) opens it and it comes out as JPEG; Chrome and Firefox cannot open it at all, and
// the model could not read it either — that is refused with words the person can act on (PhotoUnreadableError).
//
// Client only (canvas, createImageBitmap). No React.

export type ShrinkOptions = {
  /** Longest side in px. */
  maxSide?: number;
  /** The JPEG must come out at or under this many bytes. */
  maxBytes?: number;
  /** First JPEG quality tried. */
  quality?: number;
};

export type ShrunkPhoto = { blob: Blob; width: number; height: number; type: "image/jpeg" };

/** The photo could not be opened by this browser (HEIC outside Safari, a damaged file). `message` is for the person. */
export class PhotoUnreadableError extends Error {
  constructor(public readonly fileName: string, heic: boolean) {
    super(
      heic
        ? `${fileName} is an iPhone HEIC photo, which this browser can't open. Send it from the iPhone itself, or save it as JPEG first (on the iPhone: Settings → Camera → Formats → Most Compatible).`
        : `${fileName} couldn't be opened as a photo. Try another one, or save it as JPEG first.`,
    );
    this.name = "PhotoUnreadableError";
  }
}

export function isHeic(file: { name: string; type: string }): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

/** True for anything a photo picker can hand us that we treat as a photo (an iPhone's HEIC can arrive with no type). */
export function looksLikePhoto(file: { name: string; type: string }): boolean {
  return file.type.startsWith("image/") || isHeic(file);
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close(): void }> {
  if (typeof createImageBitmap === "function") {
    try {
      // "from-image" turns the camera's EXIF rotation into pixels, so a portrait photo stays upright once redrawn.
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall through to <img>, which some Safari versions decode where createImageBitmap does not */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", quality));
}

/**
 * The photo redrawn as a JPEG no longer than `maxSide` and no heavier than `maxBytes` (quality first, then size, are
 * stepped down). Throws PhotoUnreadableError when the browser cannot open the file.
 */
export async function shrinkPhoto(file: File, opts: ShrinkOptions = {}): Promise<ShrunkPhoto> {
  const maxSide = opts.maxSide ?? 1600;
  const maxBytes = opts.maxBytes ?? 400 * 1024;
  let img: Awaited<ReturnType<typeof decode>>;
  try {
    img = await decode(file);
  } catch {
    throw new PhotoUnreadableError(file.name || "This photo", isHeic(file));
  }
  try {
    if (!img.width || !img.height) throw new PhotoUnreadableError(file.name || "This photo", isHeic(file));
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new PhotoUnreadableError(file.name || "This photo", false);
    let side = maxSide;
    let last: { blob: Blob; width: number; height: number } | null = null;
    for (let round = 0; round < 6; round++) {
      const scale = Math.min(1, side / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      canvas.width = w;
      canvas.height = h;
      // A transparent PNG would turn black as JPEG: paint white under it.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img.source, 0, 0, w, h);
      for (const q of [opts.quality ?? 0.82, 0.7, 0.6]) {
        const blob = await toJpeg(canvas, q);
        if (!blob) continue;
        last = { blob, width: w, height: h };
        if (blob.size <= maxBytes) return { ...last, type: "image/jpeg" };
      }
      side = Math.round(side * 0.75);
    }
    if (last) return { ...last, type: "image/jpeg" };
    throw new PhotoUnreadableError(file.name || "This photo", false);
  } finally {
    img.close();
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * The most a request may carry in data URLs and still pass Vercel's 4.5 MB body limit with the rest of the form
 * around it. Count `dataUrl.length` (characters = bytes: base64 is ASCII).
 */
export const REQUEST_PHOTO_BUDGET = 3_600_000;

/**
 * One photo as a data URL small enough to ride in a Server Action (≤ 2048 px, ≤ 900 KB → ~1.2 MB of base64), for the
 * places that store or read a single photo per call. Throws PhotoUnreadableError (its message is for the person).
 */
export async function photoDataUrlForAction(file: File, opts: ShrinkOptions = {}): Promise<string> {
  const small = await shrinkPhoto(file, { maxSide: opts.maxSide ?? 2048, maxBytes: opts.maxBytes ?? 900 * 1024, quality: opts.quality ?? 0.85 });
  return blobToDataUrl(small.blob);
}
