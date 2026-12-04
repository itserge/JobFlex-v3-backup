"use client";
// THE ASSISTANT · THE SIDEBAR ROW (2026-11-04). Right under SmartHelp in every
// nav. SmartHelp stays the one filled row (DESIGN.md): this one is white in an
// ink frame — a blue square holding Lucide AudioLines in white, ink "Assistant",
// a square "NEW" tag framed in blue. Flat, square, no shadow at rest.
//   desk / blueprint → opens the desk panel; the folded rail draws the square alone.
//   drawer / more    → goes to the Operator's page on a phone (the host closes itself
//                      first): the new screen (/operator) for those who have it, the
//                      handheld page for everyone else (./events operatorHref).
// Drawn only for those who have the Assistant (actions/assistant assistantDoor:
// platform admins until the owner opens it, never the field crew), asked once per
// page load and hidden until the answer is yes.

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { AudioLines } from "lucide-react";
import { assistantDoor } from "@/actions/assistant";
import { useNavRole } from "@/components/v3/blueprint-shell/nav-role";
import { openAssistant, operatorHref } from "./events";
import styles from "./assistant-row.module.css";

type Variant = "desk" | "blueprint" | "drawer" | "more";

export type AssistantDoor = { visible: boolean; app: boolean };
const SHUT: AssistantDoor = { visible: false, app: false };

/** One question per page load, shared by every row and the dial button on the page. */
let asked: Promise<AssistantDoor> | null = null;

/** Do they have the Operator, and is theirs the new screen (/operator)? Shut until the answer is in. */
export function useAssistantDoor(): AssistantDoor {
  const [door, setDoor] = useState<AssistantDoor>(SHUT);
  useEffect(() => {
    let live = true;
    asked ??= assistantDoor().catch(() => SHUT);
    void asked.then((d) => {
      if (live) setDoor(d);
    });
    return () => {
      live = false;
    };
  }, []);
  return door;
}

export function useAssistantVisible(): boolean {
  return useAssistantDoor().visible;
}

export function AssistantRow({ variant, onBeforeOpen, role }: { variant: Variant; onBeforeOpen?: () => void; role?: string | null }) {
  const navRole = useNavRole();
  const { visible, app } = useAssistantDoor();
  if (!visible || (role ?? navRole) === "INSTALLER") return null;
  const inner = (
    <>
      <span className={styles.mark} aria-hidden="true">
        <AudioLines />
      </span>
      <span className={styles.name}>AI Operator</span>
      <span className={styles.tag} aria-hidden="true">
        NEW
      </span>
    </>
  );
  const label = "AI Operator — ask or tell JobFlex what to do";
  return (
    <div className={`${styles.wrap} ${styles[variant]}`} data-nest="">
      {variant === "drawer" || variant === "more" ? (
        <Link className={styles.row} href={operatorHref(app) as Route} aria-label={label} onClick={() => onBeforeOpen?.()}>
          {inner}
        </Link>
      ) : (
        <button type="button" className={styles.row} aria-label={label} title="AI Operator" onClick={(e) => openAssistant(e.currentTarget)}>
          {inner}
        </button>
      )}
    </div>
  );
}
