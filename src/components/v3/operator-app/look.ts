// WHICH OPERATOR SCREEN — the board on a phone, the conversation on a desk (owner, 2026-12-07)
//
// "Only for the mobile version": his neon board (./operator-board) is the phone's screen and the one that is to go to
// the App Store; a desk keeps the Blueprint conversation (./operator-app). The server decides from what the browser
// says it is, so the right screen is the first thing painted — no flash of the other one. `?look=board` / `?look=talk`
// names one outright (to look at either on any machine); a desk window made narrow is corrected on the client
// (./operator-desk).
//
// Pure: no request, no window — the page hands in the two headers.

export type OperatorLook = "board" | "talk";

/** The widest window that still gets the board when the browser did not say it is a phone. */
export const BOARD_MAX_WIDTH = 640;

/** A phone, by its own word: the client hint where the browser sends one, else the user agent.
 *  (An iPad calls itself a Mac and keeps the desk's conversation — it has the room for it.) */
export function isPhone(userAgent: string | null | undefined, mobileHint?: string | null): boolean {
  if (mobileHint === "?1") return true;
  return /iPhone|iPod|Android.+Mobile|Mobile.+Firefox|Windows Phone|IEMobile|Opera Mini/i.test(userAgent ?? "");
}

/** The screen to paint, and whether it was asked for by name (then nothing on the client changes it). */
export function operatorLook(input: { userAgent?: string | null; mobileHint?: string | null; look?: string | string[] | null }): { look: OperatorLook; named: boolean } {
  const asked = Array.isArray(input.look) ? input.look[0] : input.look;
  if (asked === "board" || asked === "talk") return { look: asked, named: true };
  return { look: isPhone(input.userAgent, input.mobileHint) ? "board" : "talk", named: false };
}
