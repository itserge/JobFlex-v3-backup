"use server";
// AN ADMIN'S OWN LOOK AT THE LIVE PLATFORM (owner, 2026-12-10: "make in admin investors a link to see the platform live
// as well, because there is no way to look at it, only for those who have links already"). Two actions, each a form's:
// the button on Admin → Investors that opens the demo for the admin — no investor link, whether or not the door is
// open to readers — and the demo mark's "Back to admin" that ends the look (lib/demoReturn, lib/investorDemo).
import { redirect } from "next/navigation";
import type { Route } from "next";
import { AuthError } from "next-auth";
import { auth, signIn } from "@/lib/auth";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { openDemoForAdmin } from "@/lib/investorDemo";
import { keepOwnSession, leaveDemo } from "@/lib/demoReturn";
import { DEMO_ADMIN_BACK, DEMO_PROVIDER } from "@/lib/investorDemoShared";

/** Platform admin only: this browser becomes the demo company's guest (look-only, lib/demoLock) and the app opens.
 *  The admin's own sign-in is kept aside and put back by "Back to admin". */
export async function enterDemoAsAdminAction(): Promise<void> {
  await requirePlatformAdmin();
  let ticket: string;
  try {
    ticket = await openDemoForAdmin();
  } catch {
    redirect(`${DEMO_ADMIN_BACK}?platform=nocompany` as Route);
  }
  // Keep the admin's own session — never a guest's (a second press while already looking).
  const session = await auth().catch(() => null);
  if (session?.user?.id && !session.user.demo) await keepOwnSession();
  try {
    await signIn(DEMO_PROVIDER, { ticket, redirectTo: "/dashboard" });
  } catch (err) {
    // signIn ends in Next's redirect when it worked; only a refused sign-in is caught here.
    if (err instanceof AuthError) redirect(`${DEMO_ADMIN_BACK}?platform=failed` as Route);
    throw err;
  }
}

/** The demo mark's way out: the guest's visit ends, and the browser's own sign-in is put back when one was kept. */
export async function leaveDemoAction(): Promise<void> {
  redirect((await leaveDemo()) as Route);
}
