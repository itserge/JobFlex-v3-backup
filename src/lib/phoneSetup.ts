import "server-only";
// FINISH SETTING UP YOUR COMPANY — FOR A SIGN-UP BY TEXT (owner, 2026-11-12). A shop that signed up with a phone
// number owes one screen before the app is its own: the company email (required — the sign-up never asked for one;
// Stripe's card page did, and it stands prefilled), proven by a six-digit code emailed to it before the screen saves
// (lib/emailProof), the office phone (the proven number, prefilled), the company name (step 1's, editable) and, since
// 2026-11-18, "Your name" (lib/ownerName). Owed again when another sign-up proves the address this account held unproven.
// Shown to the owner on every dashboard page until it is saved (components/company-setup/phone-setup-sheet, mounted
// by app/dashboard/layout); the save is actions/phoneSetup.
//
// The mark is a SyncState row `phoneSetup:<orgId>`, written with the account (actions/signupCheckout) — no schema
// change. Email and Google sign-ups never get one: their address was proven at sign-up. An email sign-up gets the
// screen's short form instead — "Your name" and the company name, no code — while `ownerNameDue:<userId>` stands
// (owner, 2026-11-18: step 1 asks for the company name, not the person's).
import { db } from "@/lib/db";
import { prettyUsPhone } from "@/lib/phoneLoginShared";
import { ownerNameDue } from "@/lib/ownerName";

export const phoneSetupKey = (orgId: string) => `phoneSetup:${orgId}`;

/** Inside the account's transaction. */
export async function markPhoneSetupDue(client: Pick<typeof db, "syncState">, orgId: string): Promise<void> {
  await client.syncState.upsert({ where: { key: phoneSetupKey(orgId) }, create: { key: phoneSetupKey(orgId), cursor: new Date().toISOString() }, update: {} });
}

export async function phoneSetupDue(orgId: string): Promise<boolean> {
  return Boolean(await db.syncState.findUnique({ where: { key: phoneSetupKey(orgId) }, select: { key: true } }));
}

export async function clearPhoneSetup(client: Pick<typeof db, "syncState">, orgId: string): Promise<void> {
  await client.syncState.deleteMany({ where: { key: phoneSetupKey(orgId) } });
}

export interface PhoneSetupView {
  companyName: string;
  /** The account's address (from Stripe's card page), else the company's billing email; "" after it was given up. */
  email: string;
  officePhone: string;
  /** The address this account held unproven was proven by its owner on another account (lib/emailProof). */
  released: boolean;
  /** "phone": the sign-up by text's whole screen (the email and its code); "name": an email sign-up's short one —
   *  "Your name" and the company name, no code (owner, 2026-11-18). */
  mode: "phone" | "name";
  /** The person's own name is asked, required: the account still carries the company's in its place (lib/ownerName). */
  askName: boolean;
}

/** What the sheet opens with, or null when nothing is owed: the sign-up by text's screen, or — step 1 asked for the
 *  company name, not the person's (2026-11-18) — the short one for "Your name". Never throws: a failed read shows no
 *  sheet. */
export async function phoneSetupView(orgId: string, userId: string): Promise<PhoneSetupView | null> {
  try {
    const [phoneDue, nameDue] = await Promise.all([phoneSetupDue(orgId), ownerNameDue(userId)]);
    if (!phoneDue && !nameDue) return null;
    const [org, user] = await Promise.all([
      db.organization.findUnique({ where: { id: orgId }, select: { name: true, billingEmail: true, phone: true } }),
      db.user.findUnique({ where: { id: userId }, select: { email: true, phone: true } }),
    ]);
    if (!org) return null;
    const released = /@unproven\.jobflex\.invalid$/i.test(user?.email ?? "");
    return {
      companyName: org.name ?? "",
      email: released ? org.billingEmail || "" : user?.email || org.billingEmail || "",
      officePhone: org.phone || prettyUsPhone(user?.phone) || "",
      released,
      mode: phoneDue ? "phone" : "name",
      askName: nameDue,
    };
  } catch {
    return null;
  }
}
