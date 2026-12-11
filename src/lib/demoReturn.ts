import "server-only";
// AN ADMIN'S OWN LOOK AT THE DEMO, AND THE WAY BACK (owner, 2026-12-10: "make in admin investors a link to see the
// platform live as well — there is no way to look at it, only for those who have links").
//
// A browser holds one sign-in to JobFlex. Looking at the demo as its guest replaces it — so before an admin's browser
// becomes the guest, its own session cookie is put aside in a cookie of its own (httpOnly, the same browser, the same
// site: nothing that was not already there), and leaving the demo puts it back. The admin is back on Admin → Investors,
// still signed in. A session too large to keep aside (Auth.js splits those over several cookies) is not kept: leaving
// then signs the browser out, and the admin signs in again.
//
// Only a GUEST's request puts a session back: a stray copy left in a browser that is signed in as somebody is dropped,
// never swapped in. What is put back is checked like any session cookie — a made-up one is no sign-in.
import { cookies } from "next/headers";
import { auth, signOut } from "@/lib/auth";
import { demoBackPath } from "@/lib/investorDemoShared";

export const DEMO_RETURN_COOKIE = "jf_demo_return";
/** Auth.js's session cookie, under https and without. */
const SESSION_COOKIES = ["__Secure-authjs.session-token", "authjs.session-token"] as const;
/** A cookie holds about 4,000 characters, its name included. */
const KEEP_MAX = 3_800;
/** A little longer than a visit (lib/investorDemoShared DEMO_VISIT_MS), so a visit that ran its hours still finds it. */
const KEEP_SECONDS = 5 * 60 * 60;

/** Put this browser's own sign-in aside. Called for an admin's request, before it becomes the guest's. */
export async function keepOwnSession(): Promise<void> {
  const jar = await cookies();
  const name = SESSION_COOKIES.find((n) => jar.get(n)?.value);
  const value = name ? jar.get(name)?.value : undefined;
  if (!name || !value || value.length > KEEP_MAX) {
    jar.delete(DEMO_RETURN_COOKIE);
    return;
  }
  jar.set(DEMO_RETURN_COOKIE, value, { httpOnly: true, sameSite: "lax", path: "/", secure: name.startsWith("__Secure-"), maxAge: KEEP_SECONDS });
}

/**
 * End a guest's visit in this browser and say where to go: the sign-in kept aside is put back (an admin's own look),
 * else the guest is signed out (a reader's visit). A browser that is not the guest's is left as it is.
 */
export async function leaveDemo(): Promise<string> {
  const session = await auth().catch(() => null);
  const jar = await cookies();
  const kept = jar.get(DEMO_RETURN_COOKIE)?.value;
  if (session?.user && !session.user.demo) {
    // Signed in as somebody: nothing to leave, and a stray copy is dropped.
    if (kept) jar.delete(DEMO_RETURN_COOKIE);
    return "/dashboard";
  }
  const back = demoBackPath(session?.user?.demoBack) ?? "/";
  if (kept) {
    const name = SESSION_COOKIES.find((n) => jar.has(n)) ?? (process.env.NODE_ENV === "production" ? SESSION_COOKIES[0] : SESSION_COOKIES[1]);
    jar.set(name, kept, { httpOnly: true, sameSite: "lax", path: "/", secure: name.startsWith("__Secure-"), maxAge: 7 * 24 * 60 * 60 });
    jar.delete(DEMO_RETURN_COOKIE);
    return back;
  }
  if (session?.user?.demo) await signOut({ redirect: false });
  return back;
}
