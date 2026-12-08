"use client";

// ADMIN · "Unsubscribe from emails" inside the account sheet (2026-11-11).
//
// Where the address stands on the do-not-email list (lib/mailBlock), read on open, and one button: put it on (an
// account owner's JobFlex letters stop too — actions/mailBlock adminBlockEmail) or take it off. It stops marketing and
// automatic letters only (lib/mailBlockShared); what still goes is said beside the button.

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { toast } from "@/components/ui/Toast";
import { adminBlockEmail, adminClearBounce, adminMailBlockState, adminUnblockEmail } from "@/actions/mailBlock";
import { bounceWords, type MailBounce } from "@/lib/mailBounceShared";
import { SOURCE_LABEL, type MailBlock } from "@/lib/mailBlockShared";
import { longDate } from "@/lib/format";
import shared from "./admin-shared.module.css";
import s from "./admin-users.module.css";
import { makeCx, errorMessage } from "./admin-kit";

const cx = makeCx(s, shared);

export function MailBlockControl({ email }: { email: string }) {
  const [block, setBlock] = useState<MailBlock | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  // The undeliverable list (lib/mailBounce, 2026-12-02): a letter came back — the address does not exist.
  const [bounce, setBounce] = useState<MailBounce | null>(null);

  useEffect(() => {
    adminMailBlockState(email).then(
      (r) => {
        setBlock(r.block);
        setBounce(r.bounce);
      },
      () => setBlock(null),
    );
  }, [email]);

  async function flip() {
    if (busy || block === undefined) return;
    setBusy(true);
    try {
      if (block) {
        const r = await adminUnblockEmail(email);
        if (!r.ok) throw new Error(r.error);
        setBlock(null);
        toast.success("Taken off the list", `${email} gets JobFlex emails again.`);
      } else {
        const r = await adminBlockEmail({ email, reason: "Unsubscribed from the account card by a JobFlex admin" });
        if (!r.ok) throw new Error(r.error);
        setBlock(r.block);
        toast.success("Unsubscribed", `${email} gets no more marketing or automatic emails.`);
      }
    } catch (err) {
      toast.error("Couldn't change it", errorMessage(err, "Please try again."));
    } finally {
      setBusy(false);
    }
  }

  async function clearBounce() {
    if (busy || !bounce) return;
    setBusy(true);
    try {
      const r = await adminClearBounce(email);
      if (!r.ok) throw new Error(r.error);
      setBounce(null);
      toast.success("Marked deliverable", `${email} gets every JobFlex email again.`);
    } catch (err) {
      toast.error("Couldn't change it", errorMessage(err, "Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cx("au-mb")} data-mail-block={block ? "on" : block === null ? "off" : "loading"}>
      {bounce ? (
        <p className={cx("au-mb-bounce")} data-mail-bounce={bounce.code || "bounce"}>
          {`${bounceWords(bounce)} · bounce ${bounce.code || "—"}${bounce.at ? ` · ${longDate(bounce.at)}` : ""}${bounce.count > 1 ? ` · ${bounce.count} reports` : ""}`}
          <span className={cx("au-mb-why")}>Only sign-in codes and password resets go to it. {bounce.why}</span>
        </p>
      ) : null}
      <p className={cx("au-mb-state")}>
        {block === undefined
          ? "Checking the do-not-email list…"
          : block
            ? `On the do-not-email list · ${SOURCE_LABEL[block.source]}${block.at ? ` · ${longDate(block.at)}` : ""}`
            : "Gets JobFlex emails."}
        {block?.reason ? <span className={cx("au-mb-why")}>{block.reason}</span> : null}
      </p>
      <div className={cx("au-mb-row")}>
        <button type="button" className={cx("btn", block ? "btn-ghost" : "btn-danger", "btn-sm")} onClick={() => void flip()} disabled={busy || block === undefined} data-mail-block-btn>
          {busy ? "Saving…" : block ? "Take off the list" : "Unsubscribe from emails"}
        </button>
        {bounce ? (
          <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} onClick={() => void clearBounce()} disabled={busy} data-mail-bounce-clear>
            Mark deliverable
          </button>
        ) : null}
        <Link className={cx("btn", "btn-ghost", "btn-sm", "au-mail-link")} href={"/admin/mail/blocked" as Route}>
          Do-not-email list
        </Link>
      </div>
      <p className={cx("au-mb-fine")}>Stops marketing and automatic emails. Proposals, invoices, receipts, sign-in codes, billing notices and replies still go.</p>
    </div>
  );
}
