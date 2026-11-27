import "server-only";
// BUSINESS ADVISOR · THE PRICE SET IN ADMIN, AND THE TEST CONSENTS (2026-11-27, stage 19). Two SyncState rows, both
// platform-wide (the price is one for everyone; the consents are the testers' own): `advisor:offer` and
// `advisor:consents`. Read and written only from Admin (actions/advisorAdmin), after requirePlatformAdmin. Nothing here
// charges, bills or turns anything on — see ./offer.
import { db } from "@/lib/db";
import { cleanConsents, cleanOffer, type Offer, type TestConsent } from "./offer";

const OFFER_KEY = "advisor:offer";
const CONSENTS_KEY = "advisor:consents";

const parsed = (cursor: string | null | undefined): unknown => {
  try {
    return cursor ? JSON.parse(cursor) : null;
  } catch {
    return null;
  }
};

export async function readOffer(): Promise<Offer | null> {
  const row = await db.syncState.findUnique({ where: { key: OFFER_KEY }, select: { cursor: true } }).catch(() => null);
  return cleanOffer(parsed(row?.cursor));
}

export async function writeOffer(offer: Offer): Promise<void> {
  const cursor = JSON.stringify(offer);
  await db.syncState.upsert({ where: { key: OFFER_KEY }, create: { key: OFFER_KEY, cursor }, update: { cursor } });
}

export async function readConsents(): Promise<TestConsent[]> {
  const row = await db.syncState.findUnique({ where: { key: CONSENTS_KEY }, select: { cursor: true } }).catch(() => null);
  return cleanConsents(parsed(row?.cursor));
}

export async function writeConsents(list: TestConsent[]): Promise<void> {
  const cursor = JSON.stringify(cleanConsents(list));
  await db.syncState.upsert({ where: { key: CONSENTS_KEY }, create: { key: CONSENTS_KEY, cursor }, update: { cursor } });
}
