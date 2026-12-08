"use client";
// The "Trade" select in an opened subscriber (Admin → Subscribers, 2026-11-25): a trade set here wins over the rules
// (lib/subscriberTrade) and reads "set by admin"; "Automatic" hands the company back to them.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setOrgTrade } from "@/actions/subscriberTrade";
import { TRADE_TYPES } from "@/lib/tradeTypes";
import { TRADE_RULE_LABEL } from "@/lib/subscriberTradeShared";
import type { TradeFields } from "./by-trade";
import t from "./by-trade.module.css";

export function TradeEdit({ row }: { row: TradeFields & { organizationId: string | null } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const manual = row.tradeRule === "manual";
  const value = manual ? (row.trade ?? "") : "";
  const autoWords = `${row.tradeAuto ?? "Unknown"}${row.tradeRule && !manual && row.tradeRule !== "unknown" ? ` · ${TRADE_RULE_LABEL[row.tradeRule]}` : ""}`;

  const save = (next: string) => {
    if (!row.organizationId) return;
    setError(null);
    start(async () => {
      const r = await setOrgTrade(row.organizationId!, next || null).catch(() => ({ ok: false as const, error: "Could not save." }));
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  };

  return (
    <div className={`${t.edit} ${t.edit}`} onClick={(e) => e.stopPropagation()} data-trade-edit>
      <span className={t.editLbl}>Trade</span>
      <span className="bp-sel bp-sel--admin">
        <select className="bp-sel-in" value={value} disabled={pending} onChange={(e) => save(e.target.value)} aria-label="Trade" data-trade-select>
          <option value="">Automatic ({row.tradeAuto ?? "Unknown"})</option>
          {TRADE_TYPES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </span>
      <span className={t.editNote}>
        {pending ? (
          "Saving…"
        ) : error ? (
          error
        ) : manual ? (
          <>
            <span className={t.setBy} data-set-by-admin>
              Set by admin
            </span>
            {row.tradeSetBy ? ` (${row.tradeSetBy})` : ""} · automatic would be {row.tradeAuto ?? "Unknown"}
          </>
        ) : (
          <>Automatic: {autoWords}</>
        )}
      </span>
    </div>
  );
}
