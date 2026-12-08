"use client";

/* Meta StartTrial (ad owner, 2026-10-22), the browser half of lib/metaStartTrial: drawn by the dashboard layout
   only while the event is due. Sent once per company — the browser remembers the company, so a reload or a later
   visit sends nothing — and only when the pixel is on the page; the pixel's script can land a moment after this
   mounts, so it is waited for briefly.

   ONE PIXEL (2026-11-18, lib/ads/pixelClient): sent BY ID to the company's Pixel (the one its person was bound to
   at sign-up, lib/ads/visitorPixel). The dashboard tells the page that Pixel (components/meta-pixel-hint), so the
   page initialises it; if this page somehow runs another, nothing is sent and nothing is marked. */

import * as React from "react";
import type { MetaStartTrialEvent } from "@/lib/metaStartTrial";
import { pagePixel, sendPixelEvent } from "@/lib/ads/pixelClient";
import { markMetaSent } from "@/actions/metaPixel";

const SENT_PREFIX = "jf_meta_start_trial:";
const sentHere = new Set<string>();

export function MetaStartTrial({ event, pixelId }: { event: MetaStartTrialEvent; pixelId: string | null }) {
  React.useEffect(() => {
    const key = SENT_PREFIX + event.organizationId;
    if (sentHere.has(key)) return;
    try {
      if (window.localStorage.getItem(key)) {
        sentHere.add(key);
        return;
      }
    } catch {
      /* storage blocked: this page still remembers below */
    }
    sentHere.add(key);
    // An unpriced trial (lib/metaStartTrial) still counts: the event goes without a value rather than not at all.
    const data =
      event.value === null
        ? { content_name: event.contentName }
        : { value: event.value, currency: event.currency, predicted_ltv: event.predictedLtv, content_name: event.contentName };
    void sendPixelEvent("StartTrial", data, { eventId: event.eventId, pixel: pixelId }).then((sent) => {
      if (!sent) {
        // Not sent (no Pixel on the page, or another one): a later page may send it while it is still due.
        sentHere.delete(key);
        return;
      }
      try {
        window.localStorage.setItem(key, "1");
      } catch {
        /* storage blocked: once per page load then */
      }
      // …and on the server, so another browser of the company does not send it again.
      void markMetaSent("StartTrial", pixelId ?? pagePixel()).catch(() => undefined);
    });
  }, [event, pixelId]);
  return null;
}
