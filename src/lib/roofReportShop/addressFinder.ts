import "server-only";

// THE ADDRESS FINDER ON A BUYER'S PAGE (owner, 2026-11-20: "where the buyer … types in the address, make it in one row
// and with auto finder the address"). Google's address suggestions, asked FROM THE SERVER (Places API (New):
// places:autocomplete, then the one place picked), with the key JobFlex already holds for its Places searches
// (GOOGLE_MAPS_API_KEY — lib/subFinder/places). Not Google's map script in the browser, because the buyer's page
// address is a private key (lib/keyPages): that script reports the whole page address to Google, and the page sends
// no referrer, which a browser key restricted to jobflex.app would refuse anyway. From here Google sees what was
// typed and nothing of the page.
//
// One typing session is one Google session token (the browser makes it): the suggestions are free inside a session
// that ends in a pick, and the pick is one Place Details call. In development GOOGLE_PLACES_BASE points both calls at
// the stand's fake, as for the other Places searches.

import { cleanAddress, type ReportAddress } from "./shared";

export interface AddressSuggestion {
  placeId: string;
  /** "12629 NE 100th Pl" */
  main: string;
  /** "Kirkland, WA, USA" */
  more: string;
}

function base(): string {
  const dev = process.env.NODE_ENV !== "production" ? process.env.GOOGLE_PLACES_BASE?.trim() : "";
  return (dev || "https://places.googleapis.com").replace(/\/$/, "");
}

/** Suggestions can be asked: the key is set (or, in development, the fake's address). */
export function addressFinderOn(): boolean {
  return Boolean(process.env.GOOGLE_MAPS_API_KEY) || Boolean(process.env.NODE_ENV !== "production" && process.env.GOOGLE_PLACES_BASE?.trim());
}

const text = (v: unknown): string => (v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string" ? (v as { text: string }).text : "");

/** Google's suggestions for what was typed: addresses in the United States, five at most. */
export async function suggestAddresses(input: { q: string; session: string }): Promise<AddressSuggestion[]> {
  if (!addressFinderOn()) return [];
  const res = await fetch(`${base()}/v1/places:autocomplete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": process.env.GOOGLE_MAPS_API_KEY ?? "" },
    body: JSON.stringify({ input: input.q, sessionToken: input.session, includedRegionCodes: ["us"], languageCode: "en", regionCode: "US" }),
    signal: AbortSignal.timeout(6_000),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { suggestions?: Array<{ placePrediction?: Record<string, unknown> }>; error?: { message?: string } };
  if (!res.ok) throw new Error(`Google's suggestions answered ${res.status}${j.error?.message ? `: ${j.error.message}` : ""}`);
  return (j.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is Record<string, unknown> => !!p && typeof p.placeId === "string")
    .map((p) => {
      const f = (p.structuredFormat ?? {}) as Record<string, unknown>;
      const whole = text(p.text);
      return { placeId: String(p.placeId), main: text(f.mainText) || whole, more: text(f.secondaryText) };
    })
    .filter((s) => s.main)
    .slice(0, 5);
}

type Component = { longText?: string; shortText?: string; types?: string[] };

/** A place's address in the four parts an order takes, from Google's address components. */
export function addressFromComponents(components: ReadonlyArray<Component>, formatted: string): ReportAddress | null {
  const of = (type: string, short = false) => {
    const c = components.find((x) => (x.types ?? []).includes(type));
    return (short ? c?.shortText : c?.longText) ?? "";
  };
  const street = [of("street_number"), of("route")].filter(Boolean).join(" ");
  const unit = of("subpremise");
  const city = of("locality") || of("postal_town") || of("sublocality") || of("neighborhood") || of("administrative_area_level_3");
  return cleanAddress({ address: unit ? `${street} #${unit}` : street || formatted.split(",")[0], city, state: of("administrative_area_level_1", true), zip: of("postal_code") });
}

/** The place picked: its address in four parts and Google's one line. Null when it is not a street address. */
export async function pickAddress(input: { placeId: string; session: string }): Promise<{ address: ReportAddress; line: string } | null> {
  if (!addressFinderOn()) return null;
  const url = `${base()}/v1/places/${encodeURIComponent(input.placeId)}?sessionToken=${encodeURIComponent(input.session)}&languageCode=en&regionCode=US`;
  const res = await fetch(url, {
    headers: { "X-Goog-Api-Key": process.env.GOOGLE_MAPS_API_KEY ?? "", "X-Goog-FieldMask": "formattedAddress,addressComponents" },
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { formattedAddress?: string; addressComponents?: Component[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`Google's place answered ${res.status}${j.error?.message ? `: ${j.error.message}` : ""}`);
  const line = String(j.formattedAddress ?? "").replace(/,\s*USA$/, "");
  const address = addressFromComponents(j.addressComponents ?? [], line);
  return address ? { address, line } : null;
}
