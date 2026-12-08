"use client";
// QUICKBOOKS — the Integrations card (2026-11-24, QuickBooks plan part 1; owner: "lets do it", then "go with
// recommended"). Connect the shop's QuickBooks Online company and answer the setup questions: which product or
// service JobFlex invoices use (an existing one, or "JobFlex work" made on an income account) and the day invoices
// start going. Nothing is sent to QuickBooks yet: clients and invoices come in part 2, payments in part 3, sub bills
// in part 4. While the Intuit app is on its practice side, only JobFlex staff see this card.
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookOpen, Check, Link2, Unplug } from "lucide-react";
import { disconnectQuickBooks, readQuickBooksChoices, saveQuickBooksSetup } from "@/actions/quickbooks";
import { toast } from "@/components/ui/Toast";
import { QBO_NEW_ITEM_NAME, qboDayWords, qboReadsLevel, qboReadsWords, type QboChoices } from "@/lib/quickbooks/shared";
import type { QuickBooksData } from "../settings-data";
import styles from "../meta-connection.module.css";
import layout from "./integration-cards.module.css";

const NOTICE: Record<string, { title: string; sub: string }> = {
  connected: { title: "QuickBooks connected", sub: "Answer the setup questions below so JobFlex knows how your invoices go in." },
  denied: { title: "QuickBooks was not connected", sub: "Intuit reported that access was declined. Nothing changed." },
  invalid_state: { title: "QuickBooks was not connected", sub: "The sign-in took too long or was opened from another tab. Try again from this page." },
  failed: { title: "QuickBooks was not connected", sub: "Intuit did not complete the sign-in. Try again in a minute; if it keeps failing, write to support." },
};

const NEW = "new";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

interface Form {
  item: string;
  account: string;
  startDate: string;
}

export function QuickBooksConnection({ data: initial, mobile = false }: { data: QuickBooksData; mobile?: boolean }) {
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState<"choices" | "save" | "disconnect" | null>(null);
  const [choices, setChoices] = useState<QboChoices | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const params = useSearchParams();
  const notice = NOTICE[params.get("quickbooks") ?? ""];
  const practice = data.env === "sandbox";
  const status = data.connected ? "Connected" : data.enabled ? "Not connected" : "Coming soon";
  const primary = `${styles.button} ${styles.primary}`;

  async function openSetup() {
    setBusy("choices");
    try {
      const r = await readQuickBooksChoices();
      if (!r.ok) throw new Error(r.error);
      setChoices(r.choices);
      const made = r.choices.items.find((i) => i.name === QBO_NEW_ITEM_NAME);
      const kept = data.setup && r.choices.items.some((i) => i.id === data.setup?.itemId) ? data.setup.itemId : null;
      const services = r.choices.accounts.find((a) => /service/i.test(a.name)) ?? r.choices.accounts[0];
      setForm({ item: kept ?? made?.id ?? NEW, account: services?.id ?? "", startDate: data.setup?.startDate ?? r.today });
    } catch (error) {
      toast.error("Couldn't read QuickBooks", error instanceof Error ? error.message : "Try again in a minute.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!form) return;
    setBusy("save");
    try {
      const r = await saveQuickBooksSetup({ itemId: form.item === NEW ? null : form.item, incomeAccountId: form.item === NEW ? form.account || null : null, startDate: form.startDate });
      if (!r.ok) throw new Error(r.error);
      setData((d) => ({ ...d, ...r.view }));
      setForm(null);
      setChoices(null);
      toast.success("Saved", "JobFlex knows how your invoices go into QuickBooks.");
    } catch (error) {
      toast.error("Not saved", error instanceof Error ? error.message : "Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    if (!window.confirm("Disconnect QuickBooks? JobFlex stops sending to it and forgets the company and your setup answers. Nothing already in QuickBooks is changed.")) return;
    setBusy("disconnect");
    try {
      const r = await disconnectQuickBooks();
      if (!r.ok) throw new Error(r.error);
      setData((d) => ({ ...d, connected: false, companyName: "", connectedAt: null, lastError: null, setup: null }));
      setForm(null);
      setChoices(null);
      toast.success("QuickBooks disconnected", "Nothing more goes to QuickBooks.");
    } catch (error) {
      toast.error("Couldn't disconnect", error instanceof Error ? error.message : "Try again in a minute.");
    } finally {
      setBusy(null);
    }
  }

  const picked = choices && form && form.item !== NEW ? choices.items.find((i) => i.id === form.item) : null;
  const level = data.readsThisMonth === null ? null : qboReadsLevel(data.readsThisMonth);

  return (
    <section className={`${styles.root} ${layout.surface} ${mobile ? `${styles.mobile} ${layout.mobile}` : ""}`} aria-label="QuickBooks connection" data-qbo-card>
      <header className={styles.header}>
        <div className={styles.brand}><BookOpen size={22} aria-hidden="true" /><h2>QuickBooks Online</h2></div>
        <span className={`${styles.status} ${data.connected ? styles.connected : ""}`} data-qbo-status>
          {data.connected && <Check size={14} aria-hidden="true" />}{status}
        </span>
      </header>
      <div className={styles.body}>
        {notice && <div className={styles.notice} role="status"><strong>{notice.title}</strong><p>{notice.sub}</p></div>}
        {practice && (
          <div className={styles.notice} role="note" data-qbo-practice>
            <strong>Test mode — JobFlex staff only</strong>
            <p>This connects to Intuit&apos;s practice QuickBooks companies, not real books. Shops see this card once Intuit approves JobFlex&apos;s app.</p>
          </div>
        )}
        {data.lastError && <div className={styles.error} role="alert"><strong>QuickBooks needs attention</strong><p>{data.lastError}</p></div>}
        {data.connected ? (
          <div className={styles.page}>
            <div>
              <p className={styles.label}>Connected company{practice ? " (practice)" : ""}</p>
              <h3 className={layout.account} data-qbo-company>{data.companyName || "QuickBooks company"}</h3>
              <p className={styles.label} style={{ marginTop: 6 }}>Since {when(data.connectedAt)}</p>
            </div>
            {data.canManage && (
              <div className={styles.actions}>
                <button className={styles.button} type="button" disabled={busy !== null} onClick={() => void disconnect()} data-qbo-disconnect>
                  <Unplug size={16} aria-hidden="true" />{busy === "disconnect" ? "Disconnecting…" : "Disconnect from QuickBooks"}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className={styles.intro}>
            <h3>Your invoices and payments in your QuickBooks books, typed once</h3>
            <p>
              Connect your QuickBooks Online company. The invoices JobFlex sends and the payments it collects go into QuickBooks by themselves, so nobody types them twice and your accountant
              sees the same numbers you do.
            </p>
            <div className={layout.connectActions}>
              {!data.enabled ? (
                <button className={primary} type="button" disabled>Coming soon</button>
              ) : data.canManage ? (
                <a className={primary} href={data.connectHref} data-qbo-connect><Link2 size={18} aria-hidden="true" />Connect to QuickBooks</a>
              ) : (
                <p className={styles.label}>An owner or manager connects it.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {data.connected && (
        <div className={layout.section} data-qbo-setup>
          <h3 className={layout.sectionTitle}>Setup</h3>
          {form && choices ? (
            <div style={{ display: "grid", gap: 16 }}>
              <div className={layout.fields}>
                <label className={layout.field}>
                  <span>Product or service on each invoice</span>
                  <select value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} disabled={busy !== null} data-qbo-item>
                    {choices.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                    {!choices.items.some((i) => i.name === QBO_NEW_ITEM_NAME) && <option value={NEW}>{`Make a new one: ${QBO_NEW_ITEM_NAME}`}</option>}
                  </select>
                </label>
                {form.item === NEW ? (
                  <label className={layout.field}>
                    <span>Income account it books to</span>
                    <select value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} disabled={busy !== null} data-qbo-account>
                      {choices.accounts.length === 0 && <option value="">No income accounts in QuickBooks</option>}
                      {choices.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </label>
                ) : (
                  <div className={layout.field}>
                    <span>Income account it books to</span>
                    <p style={{ minHeight: 46, display: "flex", alignItems: "center", margin: 0 }} data-qbo-item-account>{picked?.incomeAccountName || "Set on that product in QuickBooks"}</p>
                  </div>
                )}
                <label className={layout.field}>
                  <span>Send invoices from</span>
                  <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} disabled={busy !== null} data-qbo-start />
                </label>
              </div>
              <p className="prow-d">Invoices JobFlex sends from this day on go to QuickBooks. If someone already typed some of them into QuickBooks, pick a later day so nothing is doubled.</p>
              <div className={layout.connectActions} style={{ marginTop: 0 }}>
                <button className={primary} type="button" disabled={busy !== null || !form.startDate || (form.item === NEW && !form.account)} onClick={() => void save()} data-qbo-save>
                  {busy === "save" ? "Saving…" : "Save"}
                </button>
                <button className={styles.button} type="button" disabled={busy !== null} onClick={() => { setForm(null); setChoices(null); }}>Cancel</button>
              </div>
            </div>
          ) : data.setup ? (
            <div style={{ display: "grid", gap: 12 }} data-qbo-setup-done>
              <p>
                Invoices JobFlex sends from <strong>{qboDayWords(data.setup.startDate)}</strong> on will go to QuickBooks as <strong>{data.setup.itemName}</strong>
                {data.setup.incomeAccountName ? <> ({data.setup.incomeAccountName})</> : null}.
              </p>
              <p className="prow-d">Sending starts with the next JobFlex update. Nothing has gone to QuickBooks yet.</p>
              {data.canManage && (
                <div><button className={styles.button} type="button" disabled={busy !== null} onClick={() => void openSetup()} data-qbo-change>{busy === "choices" ? "Reading QuickBooks…" : "Change"}</button></div>
              )}
            </div>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              <p>Two questions before anything goes to QuickBooks: which product or service your invoices use, and from which day.</p>
              {data.canManage ? (
                <div><button className={primary} type="button" disabled={busy !== null} onClick={() => void openSetup()} data-qbo-open-setup>{busy === "choices" ? "Reading QuickBooks…" : "Answer the setup questions"}</button></div>
              ) : (
                <p className={styles.label}>An owner or manager answers them.</p>
              )}
            </div>
          )}
        </div>
      )}

      <div className={layout.section}>
        <h3 className={layout.sectionTitle}>What will go to QuickBooks</h3>
        <ol className={layout.scopes}>
          <li>Each client who gets an invoice becomes a QuickBooks customer, matched to one already there by email or name.</li>
          <li>Each invoice JobFlex sends (deposit, progress, final, service plan) goes in with the same number, date and amount, and the job&apos;s name. A changed or voided invoice follows.</li>
          <li>Each payment JobFlex records, card, bank, cash or check, is applied to its invoice. A refund follows as a refund.</li>
          <li>Approved subcontractor invoices become bills, and payments to subs pay them. What already goes through Ramp is skipped, so nothing is counted twice.</li>
          <li>It runs one way: JobFlex sends, and changes nothing else in your books. These start in the next updates, one at a time.</li>
        </ol>
        {data.readsThisMonth !== null && (
          <p className={level === "ok" ? "prow-d" : "prow-d prow-warn"} style={{ marginTop: 16 }} data-qbo-reads>
            {`JobFlex staff: ${qboReadsWords(data.readsThisMonth)}.`}
          </p>
        )}
      </div>
    </section>
  );
}
