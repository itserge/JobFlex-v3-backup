"use client";

/* THE READY MESSAGES (owner, 2026-11-28: "give the option to send a message — or a ready message, professional").
 * The chips are the ready ones that fit this send (lib/proposals/sendMessages, picked on the server by what changed or
 * by the stage); the box under them is what goes, and the office can change every word. A chip reads "on" while the
 * box still holds its words exactly. */

import * as React from "react";
import type { ReadyMessage } from "@/lib/proposals/sendMessages";

const MAX = 4000;

/** The two sheets' width: as wide as the window allows on a desk, so the email sits beside the words (two columns from
 *  ~900px of sheet, send-sheets.css); a phone's sheet is the screen's width, the side panel keeps its own. */
export const WIDE = "min(1240px, 100%)";

export function ReadyMessages({
  messages,
  value,
  onChange,
  disabled,
  hint,
}: {
  messages: ReadyMessage[];
  value: string;
  /** `id`: the chip picked; null = typed by hand. */
  onChange: (text: string, id: string | null) => void;
  disabled?: boolean;
  hint: string;
}) {
  const on = messages.find((m) => m.body === value)?.id ?? null;
  const boxId = React.useId();
  return (
    <div className="bps-fld bps-fld--wide" data-send-message>
      <span>Message</span>
      {messages.length ? (
        <div className="bps-chips" role="group" aria-label="Ready messages">
          {messages.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`bps-chip${on === m.id ? " is-on" : ""}`}
              aria-pressed={on === m.id}
              disabled={disabled}
              onClick={() => onChange(m.body, m.id)}
              data-ready-message={m.id}
            >
              {m.label}
            </button>
          ))}
        </div>
      ) : null}
      <textarea
        id={boxId}
        className="bps-in snd-msg"
        rows={8}
        maxLength={MAX}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value, null)}
        aria-label="Message to the client"
        data-send-message-box
      />
      <span className="bps-hint">{hint}</span>
    </div>
  );
}

/** A thrown server action, in words for the office. */
export function sendError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message.trim() : "";
  if (msg === "Not found") return "That proposal is no longer available to you. Reload the page.";
  if (!msg || msg.toLowerCase().includes("fetch failed")) return "Something went wrong. Check your connection and try again.";
  if (msg.startsWith("[")) return fallback;
  return msg;
}
