// WHERE lib/phoneGate's checks are found by code that may not import it (owner, 2026-12-10). lib/db, lib/trialLock,
// lib/trialMeter, the mail and text senders and the purchases are reached from client bundles too (a client estimator
// imports lib/parcel → lib/db …), and lib/phoneGate reads next/headers and the session — so they ask through
// globalThis. lib/phoneGate puts its checks here when it loads, and lib/auth and lib/orgContext load it: every request
// with a session has them. No imports here, on purpose.
type G = Record<string, unknown>;
const WRITE = "__jobflexPhoneWriteCheck";
const REFUSE = "__jobflexPhoneRefuse";

/** lib/phoneGate, as it loads. */
export function setPhoneHooks(write: (model: string) => Promise<void>, refuse: () => Promise<void>): void {
  (globalThis as unknown as G)[WRITE] = write;
  (globalThis as unknown as G)[REFUSE] = refuse;
}

/** The database client's write guard: throws "Confirm your phone first" for a locked request's write to this model. */
export async function phoneWriteCheck(model: string): Promise<void> {
  const f = (globalThis as unknown as G)[WRITE] as ((model: string) => Promise<void>) | undefined;
  if (f) await f(model);
}

/** What spends or sends before it writes (a paid look-up, a client's letter, a text, a charge). */
export async function phoneRefuse(): Promise<void> {
  const f = (globalThis as unknown as G)[REFUSE] as (() => Promise<void>) | undefined;
  if (f) await f();
}
