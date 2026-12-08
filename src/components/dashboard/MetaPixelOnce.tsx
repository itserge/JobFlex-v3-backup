"use client";

/* One Meta pixel event, once per company (2026-10-23) — MetaStartTrial's rule for an event with no data: the browser
   remembers the company, so a reload or a later visit sends nothing, and it is sent only when the pixel is on the
   page (the live site); the pixel's script can land a moment after this mounts, so it is waited for briefly.
   Sent BY ID to the company's Pixel only (2026-11-18, lib/ads/pixelClient). */

import * as React from "react";
import { pagePixel, sendPixelEvent } from "@/lib/ads/pixelClient";
import { markMetaSent } from "@/actions/metaPixel";

const sentHere = new Set<string>();

export function MetaPixelOnce({ name, organizationId, eventId, pixelId }: { name: string; organizationId: string; eventId?: string; /** The company's Pixel (null: the page's). */ pixelId?: string | null }) {
  React.useEffect(() => {
    const key = `jf_meta_${name}:${organizationId}`;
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
    void sendPixelEvent(name, undefined, { eventId, pixel: pixelId ?? null }).then((sent) => {
      if (!sent) {
        sentHere.delete(key);
        return;
      }
      try {
        window.localStorage.setItem(key, "1");
      } catch {
        /* storage blocked: once per page load then */
      }
      if (name === "CompleteRegistration") void markMetaSent("CompleteRegistration", pixelId ?? pagePixel()).catch(() => undefined);
    });
  }, [name, organizationId, eventId, pixelId]);
  return null;
}
