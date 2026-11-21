"use client";

// THE YARD AND LAWN WORKS ADD-ON, ON SCREEN — for a Classic shop (owner, 2026-11-20: "users that came before new sign
// up pricing just add it to their subscription as a tool to add $55"; actions/lawnAddon, lib/lawnAddonBilling). Two
// pieces, one state:
//   · LawnAddonCard — the Subscription page's row, beside Deck Studio's: on the plan (with Remove), or the way to add
//     it; nothing at all for a shop it is not offered to (the new plans sell it as a tool);
//   · LawnAddonGate — what the tool's own address shows a Classic shop that does not hold it: what it does, the
//     price, and the same button.
// Adding asks once, in place, with what today's charge is in words; nothing is charged before that second press. The
// Deck Studio add-on's own styles (deck-addon.module.css): the same card, the same buttons.

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Route } from "next";
import { Check } from "lucide-react";
import { addLawnWorks, getLawnAddonView, removeLawnWorks, type LawnAddonScreen } from "@/actions/lawnAddon";
import { lawnAddonWords, lawnTrialWords } from "@/lib/lawnAddon";
import { toast } from "@/components/ui/Toast";
import s from "../deck-addon/deck-addon.module.css";

const LAWN_HREF = "/dashboard/lawn-estimator" as Route;
const DOES = [
  "Any yard measured from an aerial photo: grass, beds, ground to clear",
  "Gravel, pressure washing, roof washing and moss treatment priced too",
  "A one-time job or a regular service plan, sent to the client",
  "Your lawn clients and the week's schedule",
];
const dollars = (cents: number) => `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
const NO_READ = "Couldn't read your plan. Check the connection and try again.";
const read = () => getLawnAddonView().catch(() => ({ ok: false as const, error: NO_READ }));

function useScreen() {
  const [screen, setScreen] = React.useState<LawnAddonScreen | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const apply = React.useCallback((res: Awaited<ReturnType<typeof read>>) => {
    if (res.ok) {
      setScreen(res.screen);
      setError(null);
    } else setError(res.error);
  }, []);
  const reload = React.useCallback(async () => apply(await read()), [apply]);
  React.useEffect(() => {
    let live = true;
    void read().then((res) => {
      if (live) apply(res);
    });
    return () => {
      live = false;
    };
  }, [apply]);
  return { screen, error, reload };
}

/** The add button and its one question, shared by the row and the gate. */
function AddButton({ screen, onAdded }: { screen: LawnAddonScreen; onAdded: () => void }) {
  const router = useRouter();
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const v = screen.view;
  if (v.kind !== "offer") return null;
  const per = lawnAddonWords(v.termCents, v.interval);
  if (!screen.owner) return <span className={s.note} data-lawn-addon-reason>The account owner adds it, from here or from Subscription.</span>;
  if (!v.canAdd) return v.reason ? <span className={s.note} data-lawn-addon-reason>{v.reason}</span> : null;
  const add = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await addLawnWorks();
      if (!res.ok) setFailed(res.error);
      else {
        toast.success("Yard and Lawn Works added", res.chargedCents > 0 ? `${dollars(res.chargedCents)} charged for the rest of this billing period. Then ${lawnAddonWords(res.termCents, res.interval)} with your plan.` : `${lawnAddonWords(res.termCents, res.interval)} with your plan.`);
        setAsking(false);
        onAdded();
        router.refresh();
      }
    } catch {
      setFailed("Couldn't add Yard and Lawn Works. Try again.");
    }
    setBusy(false);
  };
  return (
    <>
      {failed ? <p className={s.error} role="alert" data-lawn-addon-error>{failed}</p> : null}
      {asking ? (
        <>
          <span className={s.note} data-lawn-addon-ask>{`Add it to your plan? Today your card pays for the rest of this billing period (prorated), then ${per} with each bill.`}</span>
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => void add()} disabled={busy} data-lawn-addon-yes>
            {busy ? "Adding…" : `Add · ${per}`}
          </button>
          <button type="button" className={`${s.btn} ${s.btnQuiet}`} onClick={() => setAsking(false)} disabled={busy}>
            Not now
          </button>
        </>
      ) : (
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => setAsking(true)} data-lawn-addon-open>
          Add Yard and Lawn Works · {per}
        </button>
      )}
    </>
  );
}

/** The Subscription page's row: the add-on on the plan, or the way to it. Reads its own state. */
export function LawnAddonCard() {
  const router = useRouter();
  const { screen, error, reload } = useScreen();
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await removeLawnWorks();
      if (!res.ok) setFailed(res.error);
      else {
        toast.success("Yard and Lawn Works removed", "The unused part of this period is a credit on your next bill.");
        setConfirm(false);
        await reload();
        router.refresh();
      }
    } catch {
      setFailed("Couldn't remove Yard and Lawn Works. Try again.");
    }
    setBusy(false);
  };

  const v = screen?.view;
  // Not offered to this shop (the new plans sell it as a tool; a plan that ended has nothing to add a line to).
  if (!error && (!v || v.kind === "none")) return null;
  const on = v?.kind === "held" || v?.kind === "trial" || v?.kind === "included";
  return (
    <section className={`${s.da} ${s.card}`} aria-label="Yard and Lawn Works add-on" data-lawn-addon-card data-lawn-addon-state={v?.kind ?? "error"}>
      <div className={s.cardHead}>
        <h3 className={s.cardTitle}>Yard and Lawn Works add-on</h3>
        {v ? (
          <span className={`${s.cardState} ${on ? s.cardOn : ""}`} data-lawn-addon-words>
            {v.kind === "held" ? `On your plan · ${lawnAddonWords(v.termCents, v.interval, true)}` : v.kind === "trial" ? "Included in your trial" : v.kind === "included" ? "Open on this account" : v.kind === "offer" ? lawnAddonWords(v.termCents, v.interval, true) : ""}
          </span>
        ) : null}
      </div>
      {error ? <p className={s.error} role="alert">{error}</p> : null}
      {v ? (
        <p className={s.note}>
          {v.kind === "held"
            ? "The whole lawn and yard tool: any yard measured from the air and priced, service plans, your lawn clients and the week's schedule."
            : v.kind === "trial"
              ? `${lawnTrialWords(v.monthCents)} Nothing is added to your subscription now — add it here once the trial is over to keep using it.`
              : v.kind === "included"
                ? "This account has the whole tool — nothing to add."
                : "Type an address and price the yard from the air: mowing, beds, clearing, gravel, pressure washing and the roof — one-time jobs and regular service plans. Added to the plan you have: one bill, one card."}
        </p>
      ) : null}
      {failed ? <p className={s.error} role="alert">{failed}</p> : null}
      {screen && v ? (
        <div className={s.acts}>
          {v.kind === "held" ? (
            screen.owner ? (
              confirm ? (
                <>
                  <span className={s.note}>Remove it now? The tool closes at once; the unused part of this period is a credit on your next bill. Your estimates and clients stay.</span>
                  <button type="button" className={s.btn} onClick={() => void remove()} disabled={busy} data-lawn-addon-remove-yes>
                    {busy ? "Removing…" : "Remove Yard and Lawn Works"}
                  </button>
                  <button type="button" className={`${s.btn} ${s.btnQuiet}`} onClick={() => setConfirm(false)} disabled={busy}>
                    Keep it
                  </button>
                </>
              ) : (
                <>
                  <Link className={s.btn} href={LAWN_HREF}>Open Yard and Lawn Works</Link>
                  <button type="button" className={`${s.btn} ${s.btnQuiet}`} onClick={() => setConfirm(true)} data-lawn-addon-remove>
                    Remove
                  </button>
                </>
              )
            ) : (
              <Link className={s.btn} href={LAWN_HREF}>Open Yard and Lawn Works</Link>
            )
          ) : v.kind === "offer" ? (
            <AddButton screen={screen} onAdded={() => void reload()} />
          ) : (
            <Link className={s.btn} href={LAWN_HREF}>Open Yard and Lawn Works</Link>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** The tool's own address, for a Classic shop on a paid plan without the add-on: what it does, what it costs, the
 *  button. Once added the page is asked again and the tool opens. */
export function LawnAddonGate() {
  const { screen, error, reload } = useScreen();
  const v = screen?.view;
  return (
    <section className={`${s.da} ${s.card}`} style={{ maxWidth: 620, margin: "48px auto" }} aria-label="Yard and Lawn Works" data-lawn-addon-gate>
      <div className={s.body} style={{ padding: 0 }}>
        <span className={s.kicker}>Add it to your plan</span>
        <h1 className={s.title}>Yard and Lawn Works</h1>
        <p className={s.lead}>Type the client&rsquo;s address and price the yard from the air — then send the estimate or keep them on a regular service plan.</p>
        <ul className={s.list}>
          {DOES.map((line) => (
            <li key={line}>
              <Check className={s.tick} aria-hidden="true" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        {v?.kind === "offer" ? (
          <div className={s.price}>
            <span className={s.priceBig} data-lawn-addon-price>
              {lawnAddonWords(v.termCents, v.interval, true)}
            </span>
            <span className={s.priceNote}>On the plan you already have: one bill, one card. Remove it any time — the unused part of the period comes back as a credit.</span>
          </div>
        ) : null}
        {error ? <p className={s.error} role="alert">{error}</p> : null}
        <div className={s.acts}>
          {screen && v?.kind === "offer" ? <AddButton screen={screen} onAdded={() => void reload()} /> : null}
          {v && v.kind !== "offer" && v.kind !== "none" ? <Link className={`${s.btn} ${s.btnPrimary}`} href={LAWN_HREF}>Open Yard and Lawn Works</Link> : null}
          <Link className={`${s.btn} ${s.btnQuiet}`} href={"/dashboard/subscription" as Route}>
            See your plan
          </Link>
        </div>
      </div>
    </section>
  );
}
