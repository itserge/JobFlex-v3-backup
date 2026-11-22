import "server-only";
// WHO MAY USE THE DECK STUDIO (owner-locked 2026-10-20, CLAUDE.md; the rule is lib/editions hasEdition): the free
// trial, the $79/month add-on, a complimentary grant and a platform admin (hasFullAccess) get the whole studio;
// every other account previews it. The page, the print sheets and every server action ask this one function.
import { hasFullAccess } from "@/lib/fullAccess";
import { editionFacts } from "@/lib/editionAccess";
import { editionLevel, type EditionLevel } from "@/lib/editions";

/**
 * HOW FAR THE STUDIO OPENS TO THIS USER: "full" — saving, sending and printing included; "preview" — the studio
 * designs and saves nothing, and a saved deck opens to look at and print; "none" — the studio is coming soon. The
 * design-time actions ask for "preview" or better, every save for "full".
 */
export async function deckStudioAccess(user: { id: string; email?: string | null }, organizationId?: string | null): Promise<EditionLevel> {
  if (!organizationId) return "none";
  try {
    return editionLevel(await editionFacts(organizationId, user.id), "deck");
  } catch {
    // The plan could not be read: the admin's rule still answers; everyone else waits for the next read.
    return (await hasFullAccess(organizationId, user.id).catch(() => false)) ? "full" : "none";
  }
}

/** The whole studio — saving, sending and printing included (deckStudioAccess "full"). */
export async function canUseDeckEstimator(user: { id: string; email?: string | null }, organizationId?: string | null): Promise<boolean> {
  return (await deckStudioAccess(user, organizationId)) === "full";
}

/** The studio to design in: the whole of it, or its preview. */
export async function canDesignDeck(user: { id: string; email?: string | null }, organizationId?: string | null): Promise<boolean> {
  return (await deckStudioAccess(user, organizationId)) !== "none";
}

/**
 * AI PHOTO TO DECK (2026-11-20; lib/deck/photoDeck) — a deck made from a reference photo — is a platform admin's while
 * it is being tried (owner: "only for admin Deck Studio to test after it's done"): the admin's own rule
 * (lib/fullAccess — the flag and a seat in this company), asked by the page for its button and by the server action
 * for the read. Opening it to every shop with the studio is this one function.
 */
export async function canUsePhotoToDeck(user: { id: string }, organizationId?: string | null): Promise<boolean> {
  if (!organizationId) return false;
  return hasFullAccess(organizationId, user.id).catch(() => false);
}

/**
 * WHICH AI READ THE PHOTO (2026-11-21) — "Read by gpt-6.1-sol, not Claude", and why it was not Claude — is said to a
 * platform admin only. Owner, of that line above the 3D: "Don't show it to users." It is how an admin sees that the
 * server's Claude key is missing or failing; a shop's own people are told what to check on the deck, never which model
 * drew it. Its own rule, apart from canUsePhotoToDeck: opening AI Photo to Deck to every shop must not open this.
 */
export async function canSeePhotoDeckReader(user: { id: string }, organizationId?: string | null): Promise<boolean> {
  if (!organizationId) return false;
  return hasFullAccess(organizationId, user.id).catch(() => false);
}
