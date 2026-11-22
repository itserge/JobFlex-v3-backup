"use client";

// "GET YOUR NUMBER" ON THE AI DESK — one click, no form (owner, 2026-11-22: "AI desk: a trial shop with a card gets its
// own number right away, calls work in a minute"). The button used to send the company to Texting's business form,
// which a shop holding the AI desk alone cannot open on the new plans; calls need no carrier approval, so the number
// is simply bought (actions/sms getDeskNumber) and the page shows it. The answer — the number, or why not — is said
// beside the button.
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { getDeskNumber } from "@/actions/sms";

export type DeskNumberAsk = { busy: boolean; error: string; note: string; get: () => void };

export function useDeskNumber(): DeskNumberAsk {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const get = useCallback(() => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNote("");
    void getDeskNumber()
      .then((r) => {
        if (r.ok) {
          setNote(r.note ?? "Your number is ready.");
          router.refresh();
        } else setError(r.error);
      })
      .catch(() => setError("Couldn't reach JobFlex. Check the connection and try again."))
      .finally(() => setBusy(false));
  }, [busy, router]);
  return { busy, error, note, get };
}
