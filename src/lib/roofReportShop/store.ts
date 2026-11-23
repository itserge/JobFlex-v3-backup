import "server-only";

// THE ROOF REPORT SHOP'S ROWS (2026-11-19) — the buyers' pages, the packs paid and the reports made, kept in SyncState
// (./shared says what each row is). No table of its own; nothing here talks to Stripe or measures a roof.
//
// A buyer's page is one row read and written whole. Two requests can meet on it (a pack landing while a report is
// being made), so every change is a compare-and-swap: read the row, work out the next one, write it only if nobody
// wrote in between — and try again when somebody did. A paid pack is landed inside ONE transaction with its own
// `roofBuy:` row, which is created, never upserted: whichever of the return page and Stripe's webhook gets there
// first lands the pack, and the other finds the row and does nothing.

import { createHash, randomBytes } from "crypto";
import { db } from "@/lib/db";
import { TOKEN_LENGTH, addPack, isWalletToken, tokenFrom, type ReportOrder, type ReportPack, type ReportPurchase, type ReportWallet } from "./shared";

const WALLET = "roofWallet:";
const MAIL = "roofWalletMail:";
const BUY = "roofBuy:";
const ORDER = "roofOrder:";
const CAS_ATTEMPTS = 8;

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const mailKey = (email: string) => `${MAIL}${sha(email.trim().toLowerCase()).slice(0, 40)}`;
/** A wallet's public name in lists: the first ten letters of its token's hash — it opens nothing. */
export const walletRef = (token: string): string => sha(token).slice(0, 10);

function parse<T>(cursor: string | null | undefined): T | null {
  if (!cursor) return null;
  try {
    return JSON.parse(cursor) as T;
  } catch {
    return null;
  }
}

export async function readWallet(token: string): Promise<ReportWallet | null> {
  if (!isWalletToken(token)) return null;
  const row = await db.syncState.findUnique({ where: { key: WALLET + token }, select: { cursor: true } });
  const w = parse<ReportWallet>(row?.cursor);
  return w && w.token === token ? w : null;
}

/** A new buyer's page, empty, and its link filed under the email (for "send me my link"). */
export async function createWallet(input: { email: string; company: { name: string; phone: string | null }; mode: "live" | "test" }): Promise<ReportWallet> {
  const token = tokenFrom(randomBytes(TOKEN_LENGTH));
  const wallet: ReportWallet = { token, ref: walletRef(token), email: input.email, company: input.company, credits: 0, bought: 0, used: 0, reports: [], tries: {}, mode: input.mode, createdAt: new Date().toISOString() };
  await db.syncState.create({ data: { key: WALLET + token, cursor: JSON.stringify(wallet) } });
  await fileUnderEmail(input.email, token).catch((err) => console.warn("[roof-report-shop] link not filed under its email:", err instanceof Error ? err.message : err));
  return wallet;
}

async function fileUnderEmail(email: string, token: string): Promise<void> {
  const key = mailKey(email);
  for (let i = 0; i < CAS_ATTEMPTS; i++) {
    const row = await db.syncState.findUnique({ where: { key } });
    const tokens = (parse<{ tokens: string[] }>(row?.cursor)?.tokens ?? []).filter(isWalletToken);
    if (tokens.includes(token)) return;
    const next = JSON.stringify({ tokens: [token, ...tokens].slice(0, 20) });
    if (!row) {
      try {
        await db.syncState.create({ data: { key, cursor: next } });
        return;
      } catch {
        continue;
      }
    }
    const { count } = await db.syncState.updateMany({ where: { key, cursor: row.cursor }, data: { cursor: next } });
    if (count === 1) return;
  }
}

/** Every buyer's page an email holds, newest first. */
export async function walletsOfEmail(email: string): Promise<ReportWallet[]> {
  const row = await db.syncState.findUnique({ where: { key: mailKey(email) }, select: { cursor: true } });
  const tokens = (parse<{ tokens: string[] }>(row?.cursor)?.tokens ?? []).filter(isWalletToken);
  const out: ReportWallet[] = [];
  for (const t of tokens) {
    const w = await readWallet(t);
    if (w) out.push(w);
  }
  return out;
}

export class WalletBusyError extends Error {
  constructor() {
    super("The page is being changed by another request. Try again.");
  }
}

/**
 * One change to a buyer's page, written only if nobody wrote in between. `change` gives the next wallet, or a value
 * that is not a wallet (a refusal) — then nothing is written and that value comes back.
 */
export async function changeWallet<R>(token: string, change: (w: ReportWallet) => { wallet: ReportWallet } | { refuse: R }): Promise<{ wallet: ReportWallet } | { refuse: R } | null> {
  if (!isWalletToken(token)) return null;
  const key = WALLET + token;
  for (let i = 0; i < CAS_ATTEMPTS; i++) {
    const row = await db.syncState.findUnique({ where: { key } });
    const w = parse<ReportWallet>(row?.cursor);
    if (!row || !w) return null;
    const next = change(w);
    if ("refuse" in next) return next;
    const { count } = await db.syncState.updateMany({ where: { key, cursor: row.cursor }, data: { cursor: JSON.stringify(next.wallet) } });
    if (count === 1) return next;
    await new Promise((r) => setTimeout(r, 15 + Math.floor(Math.random() * 40) * (i + 1)));
  }
  throw new WalletBusyError();
}

/**
 * A PAID PACK, LANDED ONCE. The pack's own row is created and the reports go on the balance in one transaction; a
 * second caller with the same Checkout session finds the row and adds nothing. Returns whether THIS call landed it.
 */
export async function landPurchase(token: string, pack: ReportPack, purchase: ReportPurchase): Promise<{ added: boolean; wallet: ReportWallet | null }> {
  if (!isWalletToken(token)) return { added: false, wallet: null };
  const buyKey = BUY + purchase.session;
  const key = WALLET + token;
  for (let i = 0; i < CAS_ATTEMPTS; i++) {
    if (await db.syncState.findUnique({ where: { key: buyKey }, select: { key: true } })) return { added: false, wallet: await readWallet(token) };
    try {
      const wallet = await db.$transaction(async (tx) => {
        const row = await tx.syncState.findUnique({ where: { key } });
        const w = parse<ReportWallet>(row?.cursor);
        if (!row || !w) throw new Error("no-wallet");
        await tx.syncState.create({ data: { key: buyKey, cursor: JSON.stringify(purchase) } });
        const next = addPack(w, pack);
        const { count } = await tx.syncState.updateMany({ where: { key, cursor: row.cursor }, data: { cursor: JSON.stringify(next) } });
        if (count !== 1) throw new Error("moved");
        return next;
      });
      return { added: true, wallet };
    } catch (err) {
      if (err instanceof Error && err.message === "no-wallet") return { added: false, wallet: null };
      // the pack's row exists (somebody landed it), or the wallet moved: look again
      await new Promise((r) => setTimeout(r, 20 + Math.floor(Math.random() * 50) * (i + 1)));
    }
  }
  if (await db.syncState.findUnique({ where: { key: buyKey }, select: { key: true } })) return { added: false, wallet: await readWallet(token) };
  throw new WalletBusyError();
}

export const newOrderId = (): string => `ro${randomBytes(9).toString("hex")}`;
export const isOrderId = (v: unknown): v is string => typeof v === "string" && /^ro[0-9a-f]{18}$/.test(v);

export async function writeOrder(order: ReportOrder): Promise<void> {
  await db.syncState.upsert({ where: { key: ORDER + order.id }, create: { key: ORDER + order.id, cursor: JSON.stringify(order) }, update: { cursor: JSON.stringify(order) } });
}

export async function readOrder(id: string): Promise<ReportOrder | null> {
  if (!isOrderId(id)) return null;
  const row = await db.syncState.findUnique({ where: { key: ORDER + id }, select: { cursor: true } });
  return parse<ReportOrder>(row?.cursor);
}

/** Every pack paid, newest first — the money alone, as the investor figures read it (lib/investors: one-time sales). */
export async function listPurchases(): Promise<ReportPurchase[]> {
  const buys = await db.syncState.findMany({ where: { key: { startsWith: BUY } }, select: { cursor: true }, take: 5000 });
  return buys.map((r) => parse<ReportPurchase>(r.cursor)).filter((r): r is ReportPurchase => !!r && typeof r.at === "string").sort((a, b) => (a.at < b.at ? 1 : -1));
}

/** Every pack paid and every report made or tried, newest first — the admin's page reads these. */
export async function listShopRows(): Promise<{ purchases: ReportPurchase[]; orders: ReportOrder[] }> {
  const [buys, orders] = await Promise.all([
    db.syncState.findMany({ where: { key: { startsWith: BUY } }, select: { cursor: true }, take: 5000 }),
    db.syncState.findMany({ where: { key: { startsWith: ORDER } }, select: { cursor: true }, take: 5000 }),
  ]);
  const newest = <T extends { at: string }>(rows: Array<{ cursor: string }>) => rows.map((r) => parse<T>(r.cursor)).filter((r): r is T => !!r && typeof r.at === "string").sort((a, b) => (a.at < b.at ? 1 : -1));
  return { purchases: newest<ReportPurchase>(buys), orders: newest<ReportOrder>(orders) };
}
