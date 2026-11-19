// "YOUR NAME" IS ASKED IN THE APP (owner, 2026-11-18). Step 1 of the sign-up asks for the company name and an email
// or a phone (or Google) — not the person's name. The account is made with the company name standing in for the
// person's own (User.name), so every place that prints a name — the header, the admin's tables, a team invite — says
// the company, never an empty box or "undefined". The stand-in is marked here, the same kind of mark as the setup
// screen's `phoneSetup:<orgId>`: a SyncState row `ownerNameDue:<userId>`, no schema change. The first dashboard open
// asks "Your name" (components/company-setup/phone-setup-sheet, saved by actions/phoneSetup) and the mark goes;
// so does a name saved in Settings → Account (actions/accountSettings updateProfile).
// Google gives the name, so a Google sign-up gets no mark (unless Google gave none).
import { db } from "@/lib/db";

export const ownerNameDueKey = (userId: string) => `ownerNameDue:${userId}`;

/** Inside the account's transaction (actions/signupCheckout). */
export async function markOwnerNameDue(client: Pick<typeof db, "syncState">, userId: string): Promise<void> {
  await client.syncState.upsert({ where: { key: ownerNameDueKey(userId) }, create: { key: ownerNameDueKey(userId), cursor: new Date().toISOString() }, update: {} });
}

/** True while User.name is the company's stand-in. Never throws: a failed read answers false (no prompt). */
export async function ownerNameDue(userId: string): Promise<boolean> {
  try {
    return Boolean(await db.syncState.findUnique({ where: { key: ownerNameDueKey(userId) }, select: { key: true } }));
  } catch {
    return false;
  }
}

export async function clearOwnerNameDue(client: Pick<typeof db, "syncState">, userId: string): Promise<void> {
  await client.syncState.deleteMany({ where: { key: ownerNameDueKey(userId) } });
}

/**
 * The name a letter to the owner greets ("Hi <first> —"). While the person has not typed their own name the account
 * carries the company's, and its first word ("Hi Bob's —") is no greeting: null, so the letter says "Hi there".
 * Never throws.
 */
export async function mailNameOf(userId: string | null | undefined, name: string | null | undefined): Promise<string | null> {
  if (!name?.trim()) return null;
  if (userId && (await ownerNameDue(userId))) return null;
  return name;
}
