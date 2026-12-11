"use client";

// THE HVAC JOB FILE (2026-12-10; the HVAC workspace, part 1 — admins only for now).
//
// One job on one page, from its estimate to paid: who it is for, the six steps with the one in hand marked, what
// to do now, the lines and the price, the payments, and what has happened so far. From the owner's design (the
// job file with its steps on top). The page keeps nothing of its own (lib/hvac/jobFileServer reads the records),
// and its buttons are the actions the Proposals page already uses — "The customer said yes" and "The work is
// done" are updateProposalStatus, a recorded payment is recordRemainingPayment, the payment link is the payment
// reminder. Sending the proposal and putting the work on the calendar open the pages that own them.
//
// Photos (2026-12-10): the job's own photos — the rows its page and the crew's gallery hold (lib/jobMedia) — are
// shown and added here through the uploader every job page uses (lib/media/uploadJobMedia). In the closeout form a
// photo of the new unit's plate is read by the estimator's reader (actions/hvacEstimator readHvacNameplate) into
// the brand, the model, the serial number and the year, and is kept on the job.
//
// Parts (2026-12-10, part 3 — piece 1): a sold job's parts against the company's stock (lib/hvac/jobParts). The
// card's buttons are the inventory's own actions — "Take from stock" is the job page's "loaded", the order is the
// inventory's purchase order by email, "Received" and "Leftovers back" are its receive and return — so the
// Inventory page, the proposal's Warehouse card and the job's page keep showing the same rows.

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { BadgeCheck, Banknote, Boxes, CalendarDays, Camera, Check, ClipboardCheck, ClipboardList, ExternalLink, Fan, FileText, History, ImagePlus, Mail, MapPin, Package, PackageCheck, Phone, ScanLine, Send, ShieldCheck, Truck as TruckIcon, Undo2, User, Wallet, Warehouse, Wrench, Zap } from "lucide-react";
import { toast } from "@/components/ui/Toast";
import { longDate, shortDate } from "@/lib/format";
import { taxRateLabel } from "@/lib/pricing/totals";
import { fileSteps, whatNow, type NextAct } from "@/lib/hvac/jobFile";
import type { JobFile } from "@/lib/hvac/jobFileServer";
import { updateProposalStatus } from "@/actions/proposals";
import { recordRemainingPayment } from "@/actions/installments";
import { notifyPaymentReminder } from "@/actions/notify";
import { closeOutHvacInstall, ensureHvacJob, setHvacInstallDay } from "@/actions/hvacJob";
import { readHvacNameplate } from "@/actions/hvacEstimator";
import { uploadJobPhoto } from "@/actions/jobMedia";
import { loadJobMaterials, receivePurchaseOrder, returnJobMaterials, seedTradeItems, sendPurchaseOrder } from "@/actions/inventory";
import { setProposalInventoryLink } from "@/actions/inventoryLink";
import { inventoryHref } from "@/lib/inventory";
import { bestSource, coveredWords, isContended, orderGroups, orderLineWords, partlyWords, partsFact, partsSummary, partsWords, takeSources, waitsForParts, type PartOrder } from "@/lib/hvac/jobParts";
import { priceWords } from "@/lib/inventorySuppliers";
import { CLOSEOUT_CHECKS, carriedSpecs, closeoutProblems, requiredChecks, swapNote, type PlateRead } from "@/lib/hvac/closeout";
import { EQUIPMENT_KINDS } from "@/lib/equipment";
import { PhotoUnreadableError, photoDataUrlForAction } from "@/lib/imageShrink";
import { IMAGE_ACCEPT, MEDIA_KINDS, type MediaKind } from "@/lib/jobMediaShared";
import { MediaUploadError, uploadJobMedia } from "@/lib/media/uploadJobMedia";
import { kindLook } from "./hvac-look";
import s from "./hvac-home.module.css";

function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).map((n) => s[n as string] ?? "").join(" ");
}
const money2 = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const METHODS = [["CASH", "Cash"], ["CHECK", "Check"], ["BANK_TRANSFER", "Bank transfer"], ["OTHER", "Other"]] as const;
const EMAIL_WHY: Record<string, string> = { "no-email": "there is no email on file", failed: "the email could not be sent", "opted-out": "the customer asked not to get emails" };
const SMS_WHY: Record<string, string> = { "no-phone": "there is no phone on file", failed: "the text could not be sent", disabled: "texting is not turned on" };
const STAGE_WORDS: Record<string, string> = { PAID: "Paid", UNPAID: "To pay", PENDING: "Customer is paying", WAIVED: "Closed" };
/** Words of ours, meant for the screen whole: a list of what is missing can be long, and it is never cut. */
class Plain extends Error {}
const KIND_WORDS: Record<string, string> = { BEFORE: "Before", PROGRESS: "Progress", AFTER: "After" };
/** The picture on each "what now" button, by what it does or where it goes. */
const ACT_ICON: Record<string, React.ReactNode> = {
  accept: <BadgeCheck />, workDone: <ClipboardCheck />, payment: <Banknote />, payLink: <Send />, day: <CalendarDays />, closeout: <ClipboardCheck />, parts: <Package />,
  estimate: <FileText />, proposal: <FileText />, calendar: <CalendarDays />, plans: <ShieldCheck />,
};
/** Why a photo did not go, in the words the uploader and the photo reader already wrote for a person. */
const photoWords = (err: unknown): string =>
  err instanceof Plain || err instanceof MediaUploadError || err instanceof PhotoUnreadableError ? err.message : err instanceof Error && err.message && err.message.length < 200 ? err.message : "The photo could not be added. Try again.";
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export function HvacJobFile({ file, timeZone }: { file: JobFile; /** The company's zone: a day reads the same on the server and in the browser. */ timeZone?: string }) {
  const router = useRouter();
  const { row, estimate, proposal } = file;
  const day = (iso: string | null | undefined) => (iso ? shortDate(iso, { timeZone: timeZone || "UTC" }) : null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [ask, setAsk] = React.useState<"accept" | "workDone" | "payment" | "day" | "closeout" | null>(null);
  const [amount, setAmount] = React.useState("");
  const [method, setMethod] = React.useState<(typeof METHODS)[number][0]>("CASH");
  const [note, setNote] = React.useState("");
  // The day the work goes on the calendar, and the installation's closeout (lib/hvac/closeout) — the form opens
  // with what the proposal named and the unit the file says it replaces; the technician types what the plate says.
  const install = file.install;
  const [dayVal, setDayVal] = React.useState(file.scheduledDay && file.scheduledDay >= file.today ? file.scheduledDay : "");
  const [co, setCo] = React.useState(() => ({
    kind: install?.proposed?.kind ?? "split-ac-furnace",
    brand: install?.proposed?.brand ?? "",
    model: install?.proposed?.model ?? "",
    serial: "",
    indoorSerial: "",
    installedOn: file.scheduledDay && file.scheduledDay <= file.today ? file.scheduledDay : file.today,
    warrantyPartsUntil: "",
    warrantyLaborUntil: "",
    replacedUnitId: install?.replacesId ?? "",
    checks: [] as string[],
    staticInWc: "",
    tempSplitF: "",
    yearMade: "",
    note: "",
  }));
  // Photos. A photo hangs on a job, so the first one opens the job when the proposal has none yet (ensureHvacJob).
  const [madeJob, setMadeJob] = React.useState<string | null>(null);
  const jobId = file.job?.id ?? madeJob;
  // What a new photo shows: "Before" until the work is done, "After" from then on — unless the person picked.
  const [pickedKind, setShotKind] = React.useState<MediaKind | null>(null);
  const shotKind: MediaKind = pickedKind ?? (row.step === "done" || row.step === "paid" ? "AFTER" : "BEFORE");
  const [sending, setSending] = React.useState<{ done: number; total: number } | null>(null);
  const [photoSaid, setPhotoSaid] = React.useState<{ ok: boolean; text: string } | null>(null);
  // What the plate photo printed beside the model: written on the unit only while the model typed is that model.
  const [plate, setPlate] = React.useState<PlateRead | null>(null);
  // Parts: which question is open on the card ("take", "back", or an order to one supplier), what its last button
  // did, and the leftovers being typed.
  const parts = file.parts;
  const [partsAsk, setPartsAsk] = React.useState<string | null>(null);
  const [partsSaid, setPartsSaid] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [back, setBack] = React.useState<Record<string, string>>({});
  // What arrived of an order that comes in pieces, as typed: keyed by order and part.
  const [arrived, setArrived] = React.useState<Record<string, string>>({});
  // Where "Take from stock" takes from: a truck's id, null = the shop's shelf, undefined = not chosen yet (the
  // place that covers the most is offered first).
  const [takeFrom, setTakeFrom] = React.useState<string | null | undefined>(undefined);
  const photoInput = React.useRef<HTMLInputElement>(null);
  const afterInput = React.useRef<HTMLInputElement>(null);
  const plateInput = React.useRef<HTMLInputElement>(null);
  // What the last button did, in words that stay on the card until the next press — a toast alone is gone in a
  // few seconds, and "did the payment link go out?" is not a thing to guess.
  const [said, setSaid] = React.useState<{ ok: boolean; text: string } | null>(null);

  const estimateHref = `/dashboard/hvac-estimator?estimate=${encodeURIComponent(estimate.id)}`;
  const proposalHref = proposal ? `/dashboard/manual-blueprint?proposal=${encodeURIComponent(proposal.id)}` : estimateHref;
  const TO: Record<"estimate" | "proposal" | "calendar" | "plans", string> = { estimate: estimateHref, proposal: proposalHref, calendar: "/dashboard/calendar", plans: "/dashboard/hvac-estimator/service-desk?tab=plans" };

  const contract = proposal ? row.amount : estimate.subtotal;
  // Where the job's parts stand (lib/hvac/jobParts): a seventh step in the strip and the card's words while a part
  // is still to get or on its way. Nothing to say when the stock list does not know the job's parts.
  const partsNow = partsFact(parts);
  const now = whatNow(row, {
    sentOn: day(proposal?.sentAt),
    viewedOn: day(proposal?.viewedAt),
    acceptedOn: day(proposal?.acceptedAt),
    scheduledOn: day(row.scheduledFor),
    contract: money2(contract),
    collected: money2(proposal?.paid ?? 0),
    left: money2(row.left),
    canReach: !!(proposal?.client && (proposal.client.email || proposal.client.phone)),
    hasCustomer: !!proposal?.client,
    install: !!install && !install.closeout,
    parts: partsNow,
  });
  const steps = fileSteps(row.step, partsNow);
  const lines = proposal ? proposal.lines : estimate.lines;
  const showPay = !!proposal && (row.step === "sold" || row.step === "scheduled" || row.step === "done" || row.step === "paid" || proposal.paid > 0);
  const showPhotos = !!proposal && (row.step === "sold" || row.step === "scheduled" || row.step === "done" || row.step === "paid");

  const run = async (what: string, fn: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(what);
    setSaid(null);
    try {
      const text = await fn();
      if (text) { toast.success(text); setSaid({ ok: true, text }); }
      setAsk(null);
      router.refresh();
    } catch (err) {
      const text = err instanceof Plain ? err.message : err instanceof Error && err.message && err.message.length < 200 ? err.message : "Nothing was changed. Try again.";
      toast.error("That did not go through", text);
      setSaid({ ok: false, text });
    } finally {
      setBusy(null);
    }
  };
  const setStatus = (status: "ACCEPTED" | "COMPLETED", said: string) =>
    run(status, async () => {
      if (!proposal) return null;
      const res = await updateProposalStatus(proposal.id, status);
      if (!res.ok) throw new Error(res.reason === "provider_paid" ? "A card payment is already on this proposal — it cannot be moved back." : "A stage of this proposal is already paid — it cannot be moved back.");
      return said;
    });
  const recordPayment = () =>
    run("payment", async () => {
      if (!proposal) return null;
      const typed = Number(amount.replace(/[^0-9.]/g, ""));
      if (amount.trim() && !(typed > 0)) throw new Error("Type the amount received, for example 100.");
      if (typed > row.left + 0.005) throw new Error(`That is more than the ${money2(row.left)} still owed.`);
      await recordRemainingPayment({ proposalId: proposal.id, method, amount: amount.trim() ? typed : undefined, note: note.trim() || undefined });
      setAmount("");
      setNote("");
      return amount.trim() && typed < row.left - 0.005 ? `${money2(typed)} recorded. ${money2(row.left - typed)} is still owed.` : "Payment recorded. Nothing is owed.";
    });
  const sendPayLink = () =>
    run("payLink", async () => {
      if (!proposal) return null;
      const res = await notifyPaymentReminder({ proposalId: proposal.id, installmentId: proposal.openStageId ?? "" });
      if (res.skipped) throw new Error(res.reason === "no-client-email" ? "This customer has no email or phone on file — add one on their page, then send again." : res.reason === "nothing-owed" ? "Nothing is owed on this proposal." : "This proposal could not be found.");
      // Said by what each channel reports, never by what was hoped: "sent" is the only word that counts.
      const byEmail = res.email === "sent", byText = res.sms === "sent";
      if (!byEmail && !byText) throw new Error(`Nothing went out: ${EMAIL_WHY[res.email] ?? "the email did not go"}, and ${SMS_WHY[res.sms] ?? "the text did not go"}.`);
      return `The payment link went out ${byEmail && byText ? "by email and by text" : byText ? "by text" : "by email"}.`;
    });

  const setDay = () =>
    run("day", async () => {
      if (!dayVal) throw new Plain("Pick a day.");
      const res = await setHvacInstallDay({ estimateId: estimate.id, day: dayVal });
      if (!res.ok) throw new Plain(res.error);
      const words = shortDate(`${res.day}T12:00:00.000Z`, { timeZone: "UTC" });
      const hour = new Date(res.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: timeZone || "UTC" });
      return res.moved ? `Moved to ${words}, ${hour}. The crew on the job gets a text.` : `On the calendar for ${words}, ${hour}. Move the hour on the Calendar if you need to.`;
    });
  const num = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
  const notNumber = (v: string) => !!v.trim() && !Number.isFinite(Number(v));
  const closeoutInput = () => ({
    kind: co.kind, brand: co.brand, model: co.model, serial: co.serial, indoorSerial: co.indoorSerial || null,
    // The size and the refrigerant are the installed model's or they are not written (lib/hvac/closeout carriedSpecs).
    ...carriedSpecs(co.model, install?.proposed ?? null, plate),
    yearMade: /^\d{4}$/.test(co.yearMade.trim()) ? Number(co.yearMade) : null,
    installedOn: co.installedOn, warrantyPartsUntil: co.warrantyPartsUntil || null, warrantyLaborUntil: co.warrantyLaborUntil || null,
    replacedUnitId: co.replacedUnitId || null, checks: co.checks, staticInWc: num(co.staticInWc), tempSplitF: num(co.tempSplitF), note: co.note || null,
  });
  const closeOut = () =>
    run("closeout", async () => {
      if (notNumber(co.staticInWc)) throw new Plain("Type the static pressure as a number, for example 0.5 — or leave it empty.");
      if (notNumber(co.tempSplitF)) throw new Plain("Type the temperature split as a number, for example 19 — or leave it empty.");
      if (co.yearMade.trim() && !/^\d{4}$/.test(co.yearMade.trim())) throw new Plain("Type the year made as four digits, for example 2026 — or leave it empty.");
      const input = closeoutInput();
      // The same rules the action checks (lib/hvac/closeout): said here first, so nothing is sent half-filled.
      const problems = closeoutProblems(input, file.today);
      if (problems.length) throw new Plain(problems.join(" "));
      const res = await closeOutHvacInstall({ estimateId: estimate.id, ...input });
      if (!res.ok) throw new Plain(res.error);
      return `The installation is closed out.${res.unitId ? " The new unit is on the customer's file." : ""}${res.workDone ? " The work is marked done." : ""}`;
    });
  // Any change to the form takes a refusal off the card: it was about what the form held then.
  const edit = (patch: Partial<typeof co>) => { setCo((was) => ({ ...was, ...patch })); if (said && !said.ok) setSaid(null); };
  const checksNeeded = requiredChecks(!!co.replacedUnitId);
  const swap = install && co.model.trim() ? swapNote(install.proposed, co) : null;

  // Photos go up one at a time — a phone on a jobsite does better with one stream — each made small first.
  // The job a photo or a part hangs on: the proposal's own, made with no day when there is none yet.
  const needJob = async (): Promise<string> => {
    if (jobId) return jobId;
    const res = await ensureHvacJob({ estimateId: estimate.id });
    if (!res.ok) throw new Plain(res.error);
    setMadeJob(res.jobId);
    return res.jobId;
  };
  const sendPhotos = async (files: File[], kind: MediaKind, caption?: string, onSent?: () => void) => {
    const job = await needJob();
    for (let i = 0; i < files.length; i++) {
      setSending({ done: i, total: files.length });
      await uploadJobMedia({ jobId: job, door: { session: true }, file: files[i], kind, caption: caption ?? null, inlineUpload: (dataUrl, filename, k) => uploadJobPhoto(job, dataUrl, filename, k) });
      onSent?.();
    }
  };
  const addPhotos = async (list: FileList | null, kind: MediaKind) => {
    const files = Array.from(list ?? []);
    if (!files.length || busy) return;
    setBusy("photos");
    setPhotoSaid(null);
    let sent = 0;
    try {
      await sendPhotos(files, kind, undefined, () => { sent++; });
      setPhotoSaid({ ok: true, text: `${sent} photo${sent === 1 ? "" : "s"} added as “${KIND_WORDS[kind].toLowerCase()}”.` });
    } catch (err) {
      setPhotoSaid({ ok: false, text: `${sent ? `${sent} of ${files.length} added. ` : ""}${photoWords(err)}` });
    } finally {
      setSending(null);
      setBusy(null);
      router.refresh();
    }
  };
  // A photo of the new unit's plate, read into the form. The kind is left as it is — a plate cannot tell an air
  // conditioner from a heat pump — and nothing typed is wiped by a field the plate did not give.
  const readPlate = async (list: FileList | null) => {
    const f = list?.[0];
    if (!f || busy) return;
    setBusy("plate");
    setPhotoSaid(null);
    try {
      const dataUrl = await photoDataUrlForAction(f, { maxSide: 1600, maxBytes: 700 * 1024 });
      const res = await readHvacNameplate({ dataUrl, hint: co.kind === "furnace-only" || co.kind === "boiler" ? "indoor" : co.kind === "water-heater" || co.kind === "other" ? "other" : "outdoor" });
      if (!res.ok) throw new Plain(res.error);
      const r = res.read;
      if (!r.model && !r.serial) throw new Plain("Nothing could be read off that photo. Type it in, or try a closer, straight-on photo of the plate.");
      // Only what the plate gave is written: a field it did not print keeps whatever is typed in it right now.
      edit({ ...(r.brand ? { brand: r.brand } : {}), ...(r.model ? { model: r.model } : {}), ...(r.serial ? { serial: r.serial } : {}), ...(r.yearMade ? { yearMade: String(r.yearMade) } : {}) });
      setPlate(r.model ? { model: r.model, tons: r.tons ?? null, refrigerant: r.refrigerant ?? null } : null);
      const got = [r.brand ? "the brand" : null, r.model ? "the model" : null, r.serial ? "the serial number" : null, r.yearMade ? "the year" : null].filter((x): x is string => !!x);
      // The photo itself stays with the job.
      let kept = true;
      try { await sendPhotos([f], "AFTER", "New unit plate"); } catch { kept = false; }
      setPhotoSaid({ ok: true, text: `Read off the plate: ${andList(got)} (${r.confidence} confidence). Check them against the plate.${kept ? " The photo is saved on the job." : " The photo itself could not be saved. Add it with “Add photos of the installation”."}` });
    } catch (err) {
      setPhotoSaid({ ok: false, text: photoWords(err) });
    } finally {
      setSending(null);
      setBusy(null);
      router.refresh();
    }
  };
  const sendingWords = sending ? `Sending ${sending.done + 1} of ${sending.total}…` : "Sending…";

  // Parts. Each button is one of the inventory's own actions; what it did stays on the card in words.
  const partsRun = async (what: string, fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(what);
    setPartsSaid(null);
    try {
      const text = await fn();
      setPartsSaid({ ok: true, text });
      setPartsAsk(null);
    } catch (err) {
      setPartsSaid({ ok: false, text: err instanceof Plain ? err.message : err instanceof Error && err.message && err.message.length < 200 ? err.message : "Nothing was changed. Try again." });
    } finally {
      setBusy(null);
      router.refresh();
    }
  };
  const partsSum = parts ? partsSummary(parts.lines) : null;
  const toOrder = parts ? orderGroups(parts.lines, parts.suppliers) : { groups: [], noSupplier: [] };
  // How many of the missing parts more than one supplier sells (lib/inventorySuppliers): the card then says the
  // buttons are a choice, not two orders to send.
  const sameParts = (() => { const seen = new Map<string, number>(); for (const g of toOrder.groups) for (const l of g.lines) seen.set(l.itemId, (seen.get(l.itemId) ?? 0) + 1); return [...seen.values()].filter((c) => c > 1).length; })();
  // Where the parts can be taken from (lib/hvac/jobParts): the shop's shelf, and each truck that carries one of
  // them. A company with no truck has the shelf alone, and the card asks nothing new.
  const sources = parts ? takeSources(parts.lines) : [];
  const source = sources.find((x) => takeFrom !== undefined && x.id === takeFrom) ?? bestSource(sources) ?? { id: null, name: "The shop", take: 0, left: 0, fromTruck: 0, fromShop: 0 };
  const toTake = { take: source.take, left: source.left };
  const canTake = sources.some((x) => x.take > 0);
  const partsOpen = !!parts && parts.stockItems > 0 && parts.linked && !parts.takenAt;
  const showParts = !!parts && !!proposal && (row.step === "sold" || row.step === "scheduled" || !!parts.takenAt || parts.orders.length > 0);
  // A refusal of "What arrived?" is said inside that box, beside its button: the card's own line stands above the
  // list of orders, out of sight on a phone when the box is the thing in hand. Only while the box is on the
  // screen — if its order is gone (received in another tab), the words go back to the card's line.
  const saidInBox = !!partsSaid && !partsSaid.ok && !!parts && parts.orders.some((o) => partsAsk === `in:${o.id}`);
  const saidOnCard = saidInBox ? null : partsSaid;
  const n = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
  const addStandardParts = () =>
    partsRun("parts-seed", async () => {
      const res = await seedTradeItems("hvac");
      if (!res.ok) throw new Plain(res.error);
      return res.added ? `${n(res.added, "part")} added to your stock list, each with 0 on the shelf. Count what you have on the Inventory page.` : "Your stock list already has the standard parts.";
    });
  const connectStock = () =>
    partsRun("parts-link", async () => {
      if (!proposal) throw new Plain("This job has no proposal yet.");
      const res = await setProposalInventoryLink({ proposalId: proposal.id, linked: true, trade: "hvac" });
      if (!res.ok) throw new Plain(res.error);
      return "This job now draws on your stock.";
    });
  const takeFromStock = () =>
    partsRun("parts-take", async () => {
      const res = await loadJobMaterials(await needJob(), source.id ? { locationId: source.id } : undefined);
      if (!res.ok) throw new Plain(res.error === "Already loaded" ? "The parts were already taken for this job." : res.error);
      const where = source.id ? `for this job: ${source.fromTruck} from ${source.name}${source.fromShop ? `, ${source.fromShop} from the shelf` : ""}` : "from the shelf for this job";
      return `${n(toTake.take, "part line")} taken ${where}.${toTake.left ? ` ${n(toTake.left, "line")} ${toTake.left === 1 ? "was" : "were"} not there: that part is yours to get.` : ""}`;
    });
  const orderFrom = (supplierId: string) =>
    partsRun(`parts-order:${supplierId}`, async () => {
      const g = toOrder.groups.find((x) => x.supplierId === supplierId);
      if (!g) throw new Plain("There is nothing to order from this supplier now.");
      const res = await sendPurchaseOrder({ trade: "hvac", supplierId, lines: g.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })), jobId: await needJob() });
      if (!res.ok) throw new Plain(res.error);
      return `The order went to ${g.supplierName} by email (${res.to}): ${n(res.count, "part")}.`;
    });
  const orderIn = (orderId: string) =>
    partsRun(`parts-in:${orderId}`, async () => {
      const res = await receivePurchaseOrder(orderId);
      if (!res.ok) throw new Plain(res.error === "Already received" ? "This order was already received." : res.error);
      return `The order is in: ${n(res.received, "part")} on the shelf.`;
    });
  // Part of an order arrived: only what is typed goes on the shelf, the rest stays on order (lib/purchaseOrders —
  // the action refuses more than is still on its way; the same is said here before the trip to the server).
  const orderPartIn = (o: PartOrder) =>
    partsRun(`parts-part:${o.id}`, async () => {
      const typed = o.lines.filter((l) => l.itemId).map((l) => ({ itemId: l.itemId as string, name: l.name, left: l.quantity, quantity: Number(arrived[`${o.id}:${l.itemId}`] ?? "") })).filter((l) => l.quantity > 0);
      if (!typed.length) throw new Plain("Type how many of each part arrived.");
      if (typed.some((l) => !Number.isInteger(l.quantity))) throw new Plain("Type a whole number for what arrived.");
      const over = typed.find((l) => l.quantity > l.left);
      if (over) throw new Plain(`Only ${over.left} of “${over.name}” ${over.left === 1 ? "is" : "are"} still on the way.`);
      const res = await receivePurchaseOrder(o.id, typed.map((l) => ({ itemId: l.itemId, quantity: l.quantity })));
      if (!res.ok) throw new Plain(res.error === "Already received" ? "This order was already received." : res.error);
      setArrived({});
      return res.left ? `${n(res.received, "part")} on the shelf. ${n(res.left, "line")} of this order ${res.left === 1 ? "is" : "are"} still on the way.` : `The rest of the order is in: ${n(res.received, "part")} on the shelf.`;
    });
  const leftoversBack = () =>
    partsRun("parts-back", async () => {
      if (!jobId || !parts) throw new Plain("Nothing was taken for this job.");
      const lines = parts.out.map((o) => ({ itemId: o.itemId, quantity: Number(back[o.itemId] ?? "") })).filter((l) => l.quantity > 0);
      if (!lines.length) throw new Plain("Type how many of each part came back.");
      const over = parts.out.find((o) => Number(back[o.itemId] ?? "") > o.quantity + 1e-9);
      if (over) throw new Plain(`Only ${over.quantity} of “${over.name}” ${over.quantity === 1 ? "is" : "are"} out on this job.`);
      const res = await returnJobMaterials(jobId, lines);
      if (!res.ok) throw new Plain(res.error);
      setBack({});
      return res.toTrucks ? `${n(res.returned, "part")} back where ${res.returned === 1 ? "it" : "they"} came from: the truck first, the shelf for the rest.` : `${n(res.returned, "part")} back on the shelf.`;
    });
  /** One line's place, in a few words and a tone. */
  const partState = (l: NonNullable<typeof parts>["lines"][number]): { words: string; tone: "done" | "wait" | "go" | "off" } => {
    const out = parts?.out.find((o) => o.itemId === l.itemId);
    const outNow = out?.quantity ?? 0;
    // Taken: from the shelf — or from a truck, said by its name; both when both gave.
    const gave = out?.from ?? [];
    const offTrucks = gave.reduce((sum, g) => sum + g.quantity, 0);
    const takenWords = !gave.length ? `${outNow} taken from the shelf` : gave.length === 1 && offTrucks >= outNow ? `${outNow} taken from ${gave[0].name}` : `${outNow} taken · ${gave.map((g) => `${g.quantity} from ${g.name}`).join(" · ")}`;
    if (parts?.takenAt) return outNow > 0 ? { words: takenWords, tone: "done" } : { words: "Not from the shelf", tone: "off" };
    if (!partsOpen) return { words: "", tone: "off" };
    if (l.kind === "untracked") return { words: "Not on your stock list", tone: "off" };
    // Covered — but when other sold jobs need more of it than is left, that is said: whoever takes first has it.
    // (Where it is — the shelf, or a truck by its name — is lib/hvac/jobParts coveredWords.)
    if (l.have >= l.quantity) return isContended(l) ? { words: `${coveredWords(l)} · other jobs need ${l.others}`, tone: "wait" } : { words: coveredWords(l), tone: "done" };
    const onOrder = l.ordered > 0 ? ` · ${l.ordered} on order` : "";
    if (l.toGet <= 0) return { words: `On order${l.have > 0 ? ` · ${l.have} ${l.trucks.length ? "on hand" : "on the shelf"}` : ""}`, tone: "go" };
    if (l.kind === "perJob") return { words: `To buy for this job${l.have > 0 ? ` · ${l.have} here` : ""}${onOrder}`, tone: "wait" };
    return { words: `${partlyWords(l)}${onOrder}`, tone: "wait" };
  };

  // The closeout once it is made, and its days and readings in words.
  const closed = install?.closeout ?? null;
  const ymdWords = (ymd: string) => longDate(`${ymd}T12:00:00.000Z`, { timeZone: "UTC" });
  const readings = closed ? [closed.staticInWc != null ? `static ${closed.staticInWc} in. w.c.` : null, closed.tempSplitF != null ? `split ${closed.tempSplitF} °F` : null].filter(Boolean).join(" · ") : "";

  const press = (a: Extract<NextAct, { kind: "do" }>) => {
    // "Go to the parts" changes nothing: it brings the Parts card, where the order and "what arrived" are, into view.
    if (a.what === "parts") { const card = document.getElementById("hvac-file-parts"); card?.scrollIntoView({ behavior: "smooth", block: "start" }); card?.focus({ preventScroll: true }); return; }
    if (a.what === "payLink") void sendPayLink();
    else { setSaid(null); setAsk(a.what); if (a.what === "payment") setAmount(""); }
  };

  return (
    <div className={cx("home")} data-hvac-job-file={row.step}>
      {/* The band: who, what kind of work, the figures that matter now, and the picture of the work. */}
      <header className={cx("hero", kindLook(row.kindId).hero)}>
        <div className={cx("hero-main")}>
          <span className={cx("hero-k")}>{kindLook(row.kindId).icon}{row.kind}</span>
          <h1 className={cx("page-title", "file-title")}>{row.who}</h1>
          <p className={cx("page-sub")}>{[row.place ?? estimate.address, `started ${day(estimate.createdAt)}`].filter(Boolean).join(" · ")}</p>
          <div className={cx("hero-stats")}>
            <div className={cx("hero-stat")}><span>{showPay ? "Contract" : proposal ? "Proposal, with tax" : "Estimate, before tax"}</span><b>{money2(contract)}</b></div>
            {proposal && showPay ? <div className={cx("hero-stat", proposal.paid > 0 && "hero-stat-good")}><span>Received</span><b>{money2(proposal.paid)}</b></div> : null}
            {proposal && showPay ? <div className={cx("hero-stat", proposal.remaining > 0 ? "hero-stat-warm" : "hero-stat-good")}><span>Balance due</span><b>{money2(proposal.remaining)}</b></div> : null}
            {row.step === "scheduled" && row.scheduledFor ? <div className={cx("hero-stat")}><span>On the calendar</span><b>{day(row.scheduledFor)}</b></div> : null}
          </div>
        </div>
        <div className={cx("hero-side")}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a small drawing of our own, from /public */}
          {row.kindId ? <div className={cx("hero-art")}><img src={`/hvac/jobs/${row.kindId}.svg`} alt="" width={240} height={145} /></div> : null}
        </div>
      </header>

      <ol className={cx("steps")} aria-label="Where this job stands" data-hvac-file-steps={steps.length}>
        {steps.map((st, i) => (
          <li key={st.label} className={cx("stp", `stp-${st.state}`)} aria-current={st.state === "now" ? "step" : undefined} data-hvac-file-step={st.state}>
            <span className={cx("stp-dot")}>{st.state === "done" ? <Check /> : i + 1}</span>
            <span className={cx("stp-name")}>{st.label}</span>
          </li>
        ))}
      </ol>

      <div className={cx("file-grid")}>
        <div className={cx("file-main")}>
          <section className={cx("card", "now")} aria-label="What to do now" data-hvac-file-now>
            <div className={cx("now-k")}><Zap />What now</div>
            <h2 className={cx("now-t")}>{now.title}</h2>
            <p className={cx("now-w")}>{now.words}</p>
            <div className={cx("now-acts")}>
              {now.acts.map((a) =>
                a.kind === "link" ? (
                  <Link key={a.label} href={TO[a.to] as Route} className={cx("btn", a.primary ? "btn-primary" : "btn-ghost")} data-hvac-file-link={a.to}>{ACT_ICON[a.to]}{a.label}</Link>
                ) : (
                  <button key={a.label} type="button" className={cx("btn", a.primary ? "btn-primary" : "btn-ghost")} disabled={!!busy} onClick={() => press(a)} data-hvac-file-do={a.what}>
                    {busy === a.what ? "Working…" : <>{ACT_ICON[a.what]}{a.label}</>}
                  </button>
                ),
              )}
            </div>

            <p className={cx("said", said ? (said.ok ? "said-ok" : "said-bad") : "said-none")} role="status" aria-live="polite" data-hvac-file-said={said ? (said.ok ? "ok" : "bad") : undefined}>{said?.text ?? ""}</p>

            {ask === "accept" && (
              <div className={cx("ask")} role="group" aria-label="Mark the proposal accepted" data-hvac-file-ask="accept">
                <p><b>Mark it accepted?</b> The price and the terms are kept exactly as they are now, with today's date. Use this when the customer agreed in person or by phone.</p>
                <div className={cx("now-acts")}>
                  <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} onClick={() => void setStatus("ACCEPTED", "Marked accepted.")} data-hvac-file-yes>{busy ? "Working…" : "Yes, the customer agreed"}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setAsk(null)}>Not yet</button>
                </div>
              </div>
            )}
            {ask === "workDone" && (
              <div className={cx("ask")} role="group" aria-label="Mark the work done" data-hvac-file-ask="workDone">
                <p><b>Is the work finished?</b> The job moves to payment. If the customer has an email, they get your review link.{row.left > 0 ? ` ${money2(row.left)} stays open to collect.` : ""}</p>
                <div className={cx("now-acts")}>
                  <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} onClick={() => void setStatus("COMPLETED", "The work is marked done.")} data-hvac-file-yes>{busy ? "Working…" : "Yes, it is done"}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setAsk(null)}>Not yet</button>
                </div>
              </div>
            )}
            {ask === "payment" && (
              <form className={cx("ask")} aria-label="Record a payment" data-hvac-file-ask="payment" onSubmit={(e) => { e.preventDefault(); void recordPayment(); }}>
                <p><b>Record money you already have.</b> No card is charged. Leave the amount empty to record all {money2(row.left)}.</p>
                <div className={cx("pay-form")}>
                  <label className={cx("fld")}><span>Amount received</span>
                    <input id="hvac-file-amount" className={cx("cust-in")} inputMode="decimal" placeholder={money2(row.left)} value={amount} onChange={(e) => { setAmount(e.target.value); if (said && !said.ok) setSaid(null); }} />
                  </label>
                  <label className={cx("fld")}><span>How it was paid</span>
                    <select id="hvac-file-method" className={cx("cust-in")} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                      {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className={cx("fld", "fld-wide")}><span>Note (optional)</span>
                    <input id="hvac-file-note" className={cx("cust-in")} maxLength={300} placeholder="Check number, who took it…" value={note} onChange={(e) => setNote(e.target.value)} />
                  </label>
                </div>
                <div className={cx("now-acts")}>
                  <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} data-hvac-file-yes>{busy ? "Working…" : "Record the payment"}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setAsk(null)}>Cancel</button>
                </div>
              </form>
            )}
            {ask === "day" && (
              <form className={cx("ask")} aria-label="Set the day" data-hvac-file-ask="day" onSubmit={(e) => { e.preventDefault(); void setDay(); }}>
                {file.scheduledDay
                  ? <p><b>Move it to another day.</b> It keeps its hour. The crew on the job gets a text.</p>
                  : <p><b>Pick the day.</b> The job goes on the calendar from 9:00 AM to 2:00 PM, your company's time. Your “Job scheduled” texts go out, as they do from the Calendar. You can change the hour and add the crew there.</p>}
                <div className={cx("pay-form")}>
                  <label className={cx("fld")}><span>{install ? "Install day" : "Day of the work"}</span>
                    <input id="hvac-file-day" className={cx("cust-in")} type="date" min={file.today} value={dayVal} onChange={(e) => { setDayVal(e.target.value); if (said && !said.ok) setSaid(null); }} />
                  </label>
                </div>
                <div className={cx("now-acts")}>
                  <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy || !dayVal} data-hvac-file-yes>{busy ? "Working…" : file.scheduledDay ? "Move it" : "Put it on the calendar"}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setAsk(null)}>Cancel</button>
                </div>
              </form>
            )}
            {ask === "closeout" && install && (
              <form className={cx("ask")} aria-label="Close out the installation" data-hvac-file-ask="closeout" onSubmit={(e) => { e.preventDefault(); void closeOut(); }}>
                <p><b>Close out the installation.</b> Type what is on the new unit's plate. It goes on the customer's file with its warranty{proposal?.status === "ACCEPTED" ? ", and the work is marked done. If the customer has an email, they get your review link" : ""}.</p>
                <div className={cx("co-photo")} data-hvac-co-photos>
                  <input ref={plateInput} type="file" accept={IMAGE_ACCEPT} capture="environment" hidden onChange={(e) => { void readPlate(e.target.files); e.target.value = ""; }} data-hvac-co-plate-input />
                  <input ref={afterInput} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => { void addPhotos(e.target.files, "AFTER"); e.target.value = ""; }} data-hvac-co-photo-input />
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => plateInput.current?.click()} data-hvac-co-plate>{busy === "plate" ? "Reading the plate…" : <><ScanLine />Read the plate from a photo</>}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => afterInput.current?.click()} data-hvac-co-add-photos>{busy === "photos" ? sendingWords : <><Camera />Add photos of the installation</>}</button>
                  <span className={cx("co-photo-n")} data-hvac-co-photo-count>{file.photoCount ? `${file.photoCount} photo${file.photoCount === 1 ? "" : "s"} on this job` : "No photos on this job yet"}</span>
                </div>
                {photoSaid ? <p className={cx("said", photoSaid.ok ? "said-ok" : "said-bad")} role="status" data-hvac-photo-said={photoSaid.ok ? "ok" : "bad"}>{photoSaid.text}</p> : null}
                <div className={cx("pay-form", "co-form")}>
                  <label className={cx("fld")}><span>Kind</span>
                    <select id="hvac-co-kind" className={cx("cust-in")} value={co.kind} onChange={(e) => edit({ kind: e.target.value })}>
                      {EQUIPMENT_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                    </select>
                  </label>
                  <label className={cx("fld")}><span>Brand</span><input id="hvac-co-brand" className={cx("cust-in")} maxLength={60} value={co.brand} onChange={(e) => edit({ brand: e.target.value })} /></label>
                  <label className={cx("fld")}><span>Model installed</span><input id="hvac-co-model" className={cx("cust-in")} maxLength={60} value={co.model} onChange={(e) => edit({ model: e.target.value })} /></label>
                  <label className={cx("fld")}><span>Serial number</span><input id="hvac-co-serial" className={cx("cust-in")} maxLength={60} placeholder="From the plate" value={co.serial} onChange={(e) => edit({ serial: e.target.value })} /></label>
                  <label className={cx("fld")}><span>Indoor unit serial (if there is one)</span><input id="hvac-co-indoor" className={cx("cust-in")} maxLength={60} value={co.indoorSerial} onChange={(e) => edit({ indoorSerial: e.target.value })} /></label>
                  <label className={cx("fld")}><span>Installed on</span><input id="hvac-co-day" className={cx("cust-in")} type="date" max={file.today} value={co.installedOn} onChange={(e) => edit({ installedOn: e.target.value })} /></label>
                  <label className={cx("fld")}><span>Parts warranty until</span><input id="hvac-co-parts" className={cx("cust-in")} type="date" min={co.installedOn || undefined} value={co.warrantyPartsUntil} onChange={(e) => edit({ warrantyPartsUntil: e.target.value })} /></label>
                  <label className={cx("fld")}><span>Labor warranty until</span><input id="hvac-co-labor" className={cx("cust-in")} type="date" min={co.installedOn || undefined} value={co.warrantyLaborUntil} onChange={(e) => edit({ warrantyLaborUntil: e.target.value })} /></label>
                  <label className={cx("fld")}><span>Year made (optional)</span><input id="hvac-co-year" className={cx("cust-in")} inputMode="numeric" maxLength={4} placeholder="On the plate" value={co.yearMade} onChange={(e) => edit({ yearMade: e.target.value.replace(/[^0-9]/g, "") })} /></label>
                  <label className={cx("fld", "fld-wide")}><span>Which unit did it replace?</span>
                    <select id="hvac-co-replaced" className={cx("cust-in")} value={co.replacedUnitId} onChange={(e) => edit({ replacedUnitId: e.target.value, checks: e.target.value ? co.checks : co.checks.filter((c) => c !== "removed") })}>
                      <option value="">None — nothing was taken out</option>
                      {install.units.map((u) => <option key={u.id} value={u.id}>{u.line}</option>)}
                    </select>
                  </label>
                  <label className={cx("fld")}><span>Static pressure, in. w.c. (optional)</span><input id="hvac-co-static" className={cx("cust-in")} inputMode="decimal" placeholder="0.50" value={co.staticInWc} onChange={(e) => edit({ staticInWc: e.target.value.replace(/[^0-9.]/g, "") })} /></label>
                  <label className={cx("fld")}><span>Temperature split, °F (optional)</span><input id="hvac-co-split" className={cx("cust-in")} inputMode="decimal" placeholder="19" value={co.tempSplitF} onChange={(e) => edit({ tempSplitF: e.target.value.replace(/[^0-9.]/g, "") })} /></label>
                  <label className={cx("fld", "fld-wide")}><span>Note (optional)</span><input id="hvac-co-note" className={cx("cust-in")} maxLength={600} placeholder="Anything the next technician should know" value={co.note} onChange={(e) => edit({ note: e.target.value })} /></label>
                </div>
                {swap ? <p className={cx("said", "said-warn")} data-hvac-co-swap>{swap} Both are kept on the job.</p> : null}
                <fieldset className={cx("co-checks")} data-hvac-co-checks>
                  <legend>Tick what was done</legend>
                  {CLOSEOUT_CHECKS.filter((c) => checksNeeded.includes(c.id)).map((c) => (
                    <label key={c.id} className={cx("co-check")}>
                      <input type="checkbox" checked={co.checks.includes(c.id)} onChange={(e) => edit({ checks: e.target.checked ? [...co.checks, c.id] : co.checks.filter((x) => x !== c.id) })} data-hvac-co-check={c.id} />
                      <span>{c.label}</span>
                    </label>
                  ))}
                </fieldset>
                <div className={cx("now-acts")}>
                  <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} data-hvac-file-yes>{busy ? "Working…" : "Close out the installation"}</button>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setAsk(null)}>Cancel</button>
                </div>
              </form>
            )}
          </section>

          {closed && install && (
            <section className={cx("card")} aria-label="The installation" data-hvac-file-closeout>
              <div className={cx("head")}>
                <div className={cx("head-l")}>
                  <span className={cx("card-ic", "tone-green")} aria-hidden="true"><BadgeCheck /></span>
                  <div className={cx("card-title")}>The installation</div>
                  <div className={cx("card-sub")}>Closed out {longDate(closed.closedAt, { timeZone: timeZone || "UTC" })}{closed.closedBy ? ` by ${closed.closedBy}` : ""}. {closed.unitId ? "The unit is on the customer's file." : "This job has no customer, so the unit is kept here only."}</div>
                </div>
              </div>
              {/* A record read years later: every day carries its year. */}
              <dl className={cx("rec", "co-rec")}>
                <div><dt>Installed</dt><dd>{install.installed}</dd></div>
                {closed.indoorSerial ? <div><dt>Indoor unit serial</dt><dd>{closed.indoorSerial}</dd></div> : null}
                <div><dt>Installed on</dt><dd>{ymdWords(closed.installedOn)}</dd></div>
                <div><dt>Warranty</dt><dd data-hvac-closeout-warranty>{[closed.warrantyPartsUntil ? `parts until ${ymdWords(closed.warrantyPartsUntil)}` : null, closed.warrantyLaborUntil ? `labor until ${ymdWords(closed.warrantyLaborUntil)}` : null].filter(Boolean).join(" · ") || "Not recorded"}</dd></div>
                {closed.replaced ? <div><dt>It replaced</dt><dd>{closed.replaced}</dd></div> : null}
                {closed.swapped && closed.proposed ? <div data-hvac-closeout-swapped><dt>The proposal named</dt><dd>{closed.proposed}</dd></div> : null}
                {readings ? <div><dt>Start-up readings</dt><dd>{readings}</dd></div> : null}
                <div><dt>Checked</dt><dd>{CLOSEOUT_CHECKS.filter((c) => closed.checks.includes(c.id)).map((c) => c.label.split(":")[0]).join(" · ")}</dd></div>
                {closed.note ? <div><dt>Note</dt><dd>{closed.note}</dd></div> : null}
              </dl>
            </section>
          )}

          {/* The job's parts against the company's stock, from the customer's yes until they are taken (and after,
              while something is out on the job or an order is still on its way). */}
          {showParts && parts && (
            <section className={cx("card")} id="hvac-file-parts" tabIndex={-1} aria-label="Parts" data-hvac-file-parts={parts.takenAt ? "taken" : !parts.stockItems ? "no-stock" : !parts.linked ? "off" : partsSum && waitsForParts(partsSum) ? "waiting" : "ready"}>
              <div className={cx("head")}>
                <div className={cx("head-l")}>
                  <span className={cx("card-ic", parts.takenAt || (partsOpen && partsSum && !waitsForParts(partsSum)) ? "tone-green" : partsOpen ? "tone-amber" : "tone-slate")} aria-hidden="true"><Package /></span>
                  <div className={cx("card-title")}>Parts</div>
                  <div className={cx("card-sub")} data-hvac-parts-words>
                    {parts.takenAt
                      ? `${parts.out.some((o) => o.from?.length) ? "Taken for this job" : "Taken from the shelf"} ${day(parts.takenAt)}.${parts.out.length ? "" : " Nothing of it is out on the job now."}`
                      : !parts.stockItems
                        ? "What this job needs. You keep no HVAC stock list in JobFlex yet, so the shelf cannot be checked."
                        : !parts.linked
                          ? "What this job needs. It was made as an estimate only: it does not draw on your stock."
                          : partsSum ? partsWords(partsSum) : ""}
                  </div>
                </div>
                <Link href={inventoryHref("hvac", "stock") as Route} className={cx("btn", "btn-ghost", "btn-sm")} data-hvac-parts-inventory><Boxes />Open the inventory</Link>
              </div>
              {partsOpen && partsSum && partsSum.lines - partsSum.untracked > 0 ? (
                <div className={cx("meter", partsSum.ready < partsSum.lines - partsSum.untracked && "meter-amber")} data-hvac-parts-meter>
                  <div className={cx("meter-bar")}><i style={{ width: `${Math.round((partsSum.ready / (partsSum.lines - partsSum.untracked)) * 100)}%` }} /></div>
                  <b>{partsSum.ready} of {partsSum.lines - partsSum.untracked} {partsSum.onTruck ? "on hand" : "on the shelf"}</b>
                </div>
              ) : null}
              <ul className={cx("lines")}>
                {parts.lines.map((l) => {
                  const st = partState(l);
                  return (
                    <li key={`${l.itemId ?? "x"}:${l.name}`} className={cx("line")} data-hvac-part={l.kind} data-hvac-part-tone={st.tone}>
                      <span className={cx("line-n")}>{l.name}<small> · {l.quantity} {l.unit}</small></span>
                      {st.words ? <span className={cx("chip", `chip-${st.tone}`, "pt-chip")}>{st.words}</span> : null}
                    </li>
                  );
                })}
              </ul>

              {!parts.takenAt && !parts.stockItems && (
                <div className={cx("now-acts")}>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => { setPartsSaid(null); setPartsAsk("seed"); }} data-hvac-parts-seed><Boxes />Add the standard parts to my stock list</button>
                </div>
              )}
              {/* A whole stock list in one press: it asks first, with the number, and says how it is undone. */}
              {partsAsk === "seed" && !parts.takenAt && !parts.stockItems && (
                <div className={cx("ask")} role="group" aria-label="Add the standard parts" data-hvac-parts-ask="seed">
                  <p><b>Add {parts.standardParts ? `the ${parts.standardParts} standard HVAC parts` : "the standard HVAC parts"} to your stock list?</b> They are the parts your estimates and repairs already use. Each starts with 0 on the shelf, so count your shelf on the Inventory page after. They stay on your list until you remove them there, one by one.</p>
                  <div className={cx("now-acts")}>
                    <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} onClick={() => void addStandardParts()} data-hvac-parts-yes>{busy === "parts-seed" ? "Working…" : "Yes, add them"}</button>
                    <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setPartsAsk(null)}>Not yet</button>
                  </div>
                </div>
              )}
              {!parts.takenAt && parts.stockItems > 0 && !parts.linked && (
                <div className={cx("now-acts")}>
                  <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => void connectStock()} data-hvac-parts-link>{busy === "parts-link" ? "Working…" : <><Package />Connect this job to my stock</>}</button>
                </div>
              )}
              {partsOpen && (canTake || toOrder.groups.length > 0) && (
                <div className={cx("now-acts")}>
                  {canTake ? <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => { setPartsSaid(null); setPartsAsk("take"); }} data-hvac-parts-take><PackageCheck />Take from stock</button> : null}
                  {toOrder.groups.map((g) => (
                    <button key={g.supplierId} type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy || !g.canEmail} title={g.canEmail ? undefined : `${g.supplierName} has no email yet`} onClick={() => { setPartsSaid(null); setPartsAsk(`order:${g.supplierId}`); }} data-hvac-parts-order={g.supplierId} data-hvac-parts-order-main={g.main ? "yes" : "no"}>
                      <Send />Order from {g.supplierName} · {n(g.lines.length, "part")}{g.total != null ? ` · ${priceWords(g.total)}` : ""}
                    </button>
                  ))}
                </div>
              )}
              {partsOpen && sameParts ? <p className={cx("card-sub", "pt-note")} data-hvac-parts-choice>More than one supplier sells {sameParts === 1 ? "one of these parts" : "these parts"}. Each button says what its order comes to at the prices on file. A part ordered from one is not ordered from the other.</p> : null}
              {partsOpen && toOrder.groups.some((g) => !g.canEmail) ? <p className={cx("card-sub", "pt-note")} data-hvac-parts-noemail>{toOrder.groups.filter((g) => !g.canEmail).map((g) => g.supplierName).join(", ")} {toOrder.groups.filter((g) => !g.canEmail).length === 1 ? "has" : "have"} no email yet. Add it on the Inventory page to order from here.</p> : null}
              {partsOpen && toOrder.noSupplier.length ? <p className={cx("card-sub", "pt-note")} data-hvac-parts-nosupplier>No supplier is set for: {toOrder.noSupplier.join(", ")}. Set one on the Inventory page to order by email.</p> : null}

              <p className={cx("said", saidOnCard ? (saidOnCard.ok ? "said-ok" : "said-bad") : "said-none")} role="status" aria-live="polite" data-hvac-parts-said={saidOnCard ? (saidOnCard.ok ? "ok" : "bad") : undefined}>{saidOnCard?.text ?? ""}</p>

              {partsAsk === "take" && partsOpen && (
                <div className={cx("ask")} role="group" aria-label="Take the parts from stock" data-hvac-parts-ask="take">
                  {source.id ? (
                    <p><b>Take {n(toTake.take, "part line")} for this job?</b> {source.fromTruck} from {source.name}{source.fromShop ? ` and ${source.fromShop} from the shop’s shelf` : ""}. Their cost goes on the job. {toTake.left ? `${n(toTake.left, "line")} ${toTake.left === 1 ? "is" : "are"} not on ${source.name} or the shelf: you get what is there, and the rest is yours to get. ` : ""}This is done once for a job. Leftovers go back where they came from.</p>
                  ) : (
                    <p><b>Take {n(toTake.take, "part line")} from the shelf for this job?</b> Their cost goes on the job. {toTake.left ? `${n(toTake.left, "line")} ${toTake.left === 1 ? "is" : "are"} not on the shelf: you get what is there, and the rest is yours to buy. ` : ""}This is done once for a job. Leftovers can go back.</p>
                  )}
                  {sources.length > 1 ? (
                    <div className={cx("src")} role="radiogroup" aria-label="Take the parts from" data-hvac-parts-sources>
                      {sources.map((x) => (
                        <button key={x.id ?? "shop"} type="button" role="radio" aria-checked={x.id === source.id} className={cx("src-opt", x.id === source.id && "src-on")} disabled={!!busy} onClick={() => setTakeFrom(x.id)} data-hvac-parts-source={x.id ?? "shop"}>
                          <b>{x.id ? <TruckIcon /> : <Warehouse />}{x.name}</b>
                          <span>{x.take ? `${n(x.take, "part line")}${x.left ? ` · ${x.left} not there` : ""}` : "None of these parts"}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className={cx("now-acts")}>
                    <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy || toTake.take === 0} onClick={() => void takeFromStock()} data-hvac-parts-yes>{busy === "parts-take" ? "Working…" : "Yes, take them"}</button>
                    <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setPartsAsk(null)}>Not yet</button>
                  </div>
                </div>
              )}
              {partsOpen && toOrder.groups.filter((g) => partsAsk === `order:${g.supplierId}`).map((g) => (
                <div key={g.supplierId} className={cx("ask")} role="group" aria-label={`Order from ${g.supplierName}`} data-hvac-parts-ask="order">
                  <p><b>Send this order to {g.supplierName} by email?</b> {g.lines.map((l) => `${l.quantity} × ${l.name}${l.sku ? ` (no. ${l.sku})` : ""}${l.cost != null ? ` at ${priceWords(l.cost)}` : ""}`).join(", ")}. {g.total != null ? `At the prices on file it comes to ${priceWords(g.total)}. ` : ""}The email says it is for this job. When it arrives, press Received.</p>
                  <div className={cx("now-acts")}>
                    <button type="button" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} onClick={() => void orderFrom(g.supplierId)} data-hvac-parts-yes>{busy === `parts-order:${g.supplierId}` ? "Sending…" : "Send the order"}</button>
                    <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setPartsAsk(null)}>Not yet</button>
                  </div>
                </div>
              ))}

              {parts.orders.length > 0 && (
                <>
                  <div className={cx("mini-t")}>On order</div>
                  <ul className={cx("lines")} data-hvac-parts-orders>
                    {parts.orders.map((o) => {
                      // An order of one single piece arrives whole or not at all; anything more can come in pieces.
                      const canSplit = o.lines.filter((l) => l.itemId).reduce((sum, l) => sum + l.quantity, 0) > 1;
                      return (
                        <li key={o.id} className={cx("line", "pt-order")} data-hvac-parts-order-row={o.id}>
                          <span className={cx("line-n")}>{o.lines.map(orderLineWords).join(", ")}<small> · {o.supplier} · sent {day(o.sentAt)}</small></span>
                          <span className={cx("pt-order-acts")}>
                            {canSplit ? <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => { setPartsSaid(null); setArrived({}); setPartsAsk(`in:${o.id}`); }} data-hvac-parts-part={o.id}><PackageCheck />Part of it arrived</button> : null}
                            <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => void orderIn(o.id)} data-hvac-parts-received={o.id}>{busy === `parts-in:${o.id}` ? "Working…" : <><Check />{o.partial ? "The rest is in" : "Received"}</>}</button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {parts.orders.filter((o) => partsAsk === `in:${o.id}`).map((o) => (
                    <form key={o.id} className={cx("ask")} aria-label="What arrived of this order" data-hvac-parts-ask="in" onSubmit={(e) => { e.preventDefault(); void orderPartIn(o); }}>
                      <p><b>What arrived?</b> Type how many of each part came in from {o.supplier}. They go on the shelf now. The rest stays on order.</p>
                      <div className={cx("pay-form", "co-form")}>
                        {o.lines.filter((l) => l.itemId).map((l) => (
                          <label key={l.itemId} className={cx("fld")}><span>{l.name} · {l.quantity} on the way</span>
                            <input className={cx("cust-in")} inputMode="numeric" placeholder="0" value={arrived[`${o.id}:${l.itemId}`] ?? ""} onChange={(e) => { setArrived({ ...arrived, [`${o.id}:${l.itemId}`]: e.target.value.replace(/[^0-9]/g, "") }); if (partsSaid && !partsSaid.ok) setPartsSaid(null); }} data-hvac-parts-in-qty={l.itemId} />
                          </label>
                        ))}
                      </div>
                      {saidInBox && partsSaid ? <div className={cx("said", "said-bad")} role="alert" data-hvac-parts-said="bad">{partsSaid.text}</div> : null}
                      <div className={cx("now-acts")}>
                        <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} data-hvac-parts-yes>{busy === `parts-part:${o.id}` ? "Working…" : "Put them on the shelf"}</button>
                        <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setPartsAsk(null)}>Cancel</button>
                      </div>
                    </form>
                  ))}
                </>
              )}

              {parts.takenAt && parts.out.length > 0 && (
                partsAsk === "back" ? (
                  <form className={cx("ask")} aria-label="Leftovers back on the shelf" data-hvac-parts-ask="back" onSubmit={(e) => { e.preventDefault(); void leftoversBack(); }}>
                    <p><b>What came back?</b> {parts.out.some((o) => o.from?.length) ? "Type how many of each part came back. A part that came off a truck goes back to that truck, the rest on the shelf." : "Type how many of each part go back on the shelf."} Their cost comes off the job.</p>
                    <div className={cx("pay-form", "co-form")}>
                      {parts.out.map((o) => (
                        <label key={o.itemId} className={cx("fld")}><span>{o.name} · {o.quantity} out</span>
                          <input className={cx("cust-in")} inputMode="decimal" placeholder="0" value={back[o.itemId] ?? ""} onChange={(e) => { setBack({ ...back, [o.itemId]: e.target.value.replace(/[^0-9.]/g, "") }); if (partsSaid && !partsSaid.ok) setPartsSaid(null); }} data-hvac-parts-back-qty={o.itemId} />
                        </label>
                      ))}
                    </div>
                    <div className={cx("now-acts")}>
                      <button type="submit" className={cx("btn", "btn-primary", "btn-sm")} disabled={!!busy} data-hvac-parts-yes>{busy === "parts-back" ? "Working…" : "Put them back"}</button>
                      <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => setPartsAsk(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <div className={cx("now-acts")}>
                    <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => { setPartsSaid(null); setPartsAsk("back"); }} data-hvac-parts-back><Undo2 />Leftovers back</button>
                  </div>
                )
              )}
            </section>
          )}

          {/* The job's photos, from the customer's yes on. The rows are the job's own (its page and the crew's
              gallery show the same ones); captions, videos and removing a photo stay on the job's page. */}
          {showPhotos && (
            <section className={cx("card")} aria-label="Photos" data-hvac-file-photos={file.photoCount}>
              <div className={cx("head")}>
                <div className={cx("head-l")}>
                  <span className={cx("card-ic", "tone-violet")} aria-hidden="true"><Camera /></span>
                  <div className={cx("card-title")}>Photos</div>
                  <div className={cx("card-sub")}>{file.photoCount ? `${file.photoCount} on this job. Photos the crew sends from their phones land here too.` : jobId ? "None yet. Add them here, or the crew sends them from their phones." : "None yet. The first photo opens this job on your Jobs page, with no day set."}</div>
                </div>
                {jobId ? <Link href={`/dashboard/jobs/${jobId}` as Route} className={cx("btn", "btn-ghost", "btn-sm")} data-hvac-file-job-page><ExternalLink />Open the job's page</Link> : null}
              </div>
              <div className={cx("ph-add")}>
                <div className={cx("ph-kinds")} role="radiogroup" aria-label="What the photos show">
                  {MEDIA_KINDS.map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={shotKind === k} className={cx("ph-kind", shotKind === k && "ph-kind-on")} onClick={() => setShotKind(k)} data-hvac-photo-kind={k}>{KIND_WORDS[k]}</button>
                  ))}
                </div>
                <input ref={photoInput} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => { void addPhotos(e.target.files, shotKind); e.target.value = ""; }} data-hvac-photo-input />
                <button type="button" className={cx("btn", "btn-ghost", "btn-sm")} disabled={!!busy} onClick={() => photoInput.current?.click()} data-hvac-photo-add>{busy === "photos" && ask !== "closeout" ? sendingWords : <><ImagePlus />Add photos</>}</button>
              </div>
              {photoSaid && ask !== "closeout" ? <p className={cx("said", photoSaid.ok ? "said-ok" : "said-bad")} role="status" data-hvac-photo-said={photoSaid.ok ? "ok" : "bad"}>{photoSaid.text}</p> : null}
              {file.photos.length ? (
                <ul className={cx("ph-grid")}>
                  {file.photos.map((p) => (
                    <li key={p.id}>
                      <a href={p.src} target="_blank" rel="noreferrer" className={cx("ph")} title={p.caption ?? undefined} data-hvac-photo={p.kind}>
                        {/* A signed link to a private file: a plain img, not the image optimizer. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {p.video ? <span className={cx("ph-video")}>Video</span> : <img src={p.src} alt={p.caption ?? `${KIND_WORDS[p.kind] ?? "Job"} photo`} loading="lazy" />}
                        <span className={cx("ph-tag")}>{p.caption || KIND_WORDS[p.kind] || "Photo"}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              {file.photoCount > file.photos.length ? <p className={cx("card-sub")} data-hvac-photo-more>The newest {file.photos.length} are shown. All {file.photoCount} are on the job's page.</p> : null}
            </section>
          )}

          {/* Money to track starts with the customer's yes: before it the card would only say "nothing yet". Once it
              is there it sits above the lines, because by then it is what the page is opened for. */}
          {proposal && showPay && (
            <section className={cx("card")} aria-label="Payments" data-hvac-file-pay>
              <div className={cx("head")}>
                <div className={cx("head-l")}>
                  <span className={cx("card-ic", "tone-green")} aria-hidden="true"><Wallet /></span>
                  <div className={cx("card-title")}>Payments</div>
                  <div className={cx("card-sub")}>A payment counts only once it is confirmed. A link that was sent does not lower the balance.</div>
                </div>
              </div>
              <div className={cx("kpis")}>
                <div className={cx("kpi")}><span>Contract</span><b>{money2(contract)}</b></div>
                <div className={cx("kpi", proposal.paid > 0 && "kpi-good")}><span>Received</span><b data-hvac-file-paid>{money2(proposal.paid)}</b></div>
                <div className={cx("kpi", proposal.remaining > 0 ? "kpi-due" : "kpi-good")}><span>Balance due</span><b data-hvac-file-left>{money2(proposal.remaining)}</b></div>
              </div>
              <div className={cx("meter")} data-hvac-file-meter>
                <div className={cx("meter-bar")}><i style={{ width: `${contract > 0 ? Math.min(100, Math.round((proposal.paid / contract) * 100)) : 0}%` }} /></div>
                <b>{contract > 0 ? Math.min(100, Math.round((proposal.paid / contract) * 100)) : 0}% collected</b>
              </div>
              <ul className={cx("lines")}>
                {proposal.stages.map((st) => (
                  <li key={st.id} className={cx("line")}>
                    <span className={cx("line-n")}>{st.label}<small> · {STAGE_WORDS[st.status] ?? st.status}</small></span>
                    <b>{money2(st.amount)}</b>
                  </li>
                ))}
              </ul>
              {proposal.payments.length > 0 && (
                <>
                  <div className={cx("cust-k", "hist-k")}>Received so far</div>
                  <ul className={cx("lines")} data-hvac-file-history>
                    {proposal.payments.map((x) => (
                      <li key={x.id} className={cx("line")}>
                        <span className={cx("line-n")}>{x.how}<small> · {day(x.at)}</small></span>
                        <b>{money2(x.amount)}</b>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
          <section className={cx("card")} aria-label="The price" data-hvac-file-price>
            <div className={cx("head")}>
              <div className={cx("head-l")}>
                <span className={cx("card-ic", "tone-blue")} aria-hidden="true"><FileText /></span>
                <div className={cx("card-title")}>{proposal ? "The proposal" : "The estimate"}</div>
                <div className={cx("card-sub")}>{proposal ? "The lines and the price the customer sees." : "The saved lines. Tax is worked out when the proposal is made."}</div>
              </div>
              <Link href={(proposal ? proposalHref : estimateHref) as Route} className={cx("btn", "btn-ghost", "btn-sm")}><FileText />{proposal ? "Open the proposal" : "Open the estimate"}</Link>
            </div>
            {lines.length === 0 ? (
              <div className={cx("empty")}><b>No lines saved yet</b><span>Open the estimate, finish its last step and save it.</span></div>
            ) : (
              <ul className={cx("lines")}>
                {lines.map((l, i) => (
                  <li key={`${l.name}-${i}`} className={cx("line")}>
                    <span className={cx("line-n")}>{l.name}{l.quantity !== 1 ? <small> · {l.quantity} × {money2(l.unitPrice)}</small> : null}</span>
                    <b>{money2(l.total)}</b>
                  </li>
                ))}
              </ul>
            )}
            <dl className={cx("sums")}>
              {proposal ? (
                <>
                  <div><dt>Subtotal</dt><dd>{money2(proposal.subtotal)}</dd></div>
                  {proposal.discountTotal > 0 && <div><dt>{proposal.discountLabel ?? "Discount"}</dt><dd>−{money2(proposal.discountTotal)}</dd></div>}
                  <div><dt>Tax · {taxRateLabel(proposal.taxRate)}</dt><dd>{money2(proposal.taxTotal)}</dd></div>
                  <div className={cx("sums-t")}><dt>Total</dt><dd data-hvac-file-total>{money2(proposal.total)}</dd></div>
                </>
              ) : (
                <div className={cx("sums-t")}><dt>Before tax</dt><dd data-hvac-file-total>{money2(estimate.subtotal)}</dd></div>
              )}
            </dl>
          </section>

        </div>

        <aside className={cx("file-side")}>
          <section className={cx("card")} aria-label="Job record" data-hvac-file-record>
            <div className={cx("head")}>
              <div className={cx("head-l")}>
                <span className={cx("card-ic", "tone-slate")} aria-hidden="true"><ClipboardList /></span>
                <div className={cx("card-title")}>Job record</div>
              </div>
            </div>
            <dl className={cx("rec")}>
              <div><dt><User />Customer</dt><dd>{proposal?.client ? <Link className={cx("link")} href={`/dashboard/clients/${proposal.client.id}` as Route}>{proposal.client.name}</Link> : "Not on the job yet"}</dd></div>
              {proposal?.client?.phone ? <div><dt><Phone />Phone</dt><dd>{proposal.client.phone}</dd></div> : null}
              {proposal?.client?.email ? <div><dt><Mail />Email</dt><dd>{proposal.client.email}</dd></div> : null}
              <div><dt><MapPin />Address</dt><dd>{proposal?.client?.address || estimate.address || "—"}</dd></div>
              <div><dt><Wrench />Kind of work</dt><dd>{row.kind}</dd></div>
              <div><dt><Fan />{closed ? "Unit installed" : "Unit there now"}</dt><dd>{install?.installed ?? estimate.unit ?? "Not recorded"}</dd></div>
            </dl>
          </section>
          <section className={cx("card")} aria-label="What has happened" data-hvac-file-activity>
            <div className={cx("head")}>
              <div className={cx("head-l")}>
                <span className={cx("card-ic", "tone-blue")} aria-hidden="true"><History /></span>
                <div className={cx("card-title")}>What has happened</div>
              </div>
            </div>
            {file.activity.length === 0 ? (
              <p className={cx("card-sub")}>Nothing yet. Sending, the customer's yes and payments show up here.</p>
            ) : (
              <ul className={cx("acts-list")}>
                {file.activity.map((a, i) => (
                  <li key={`${a.at}-${i}`}><span>{day(a.at)}{a.who ? ` · ${a.who}` : ""}</span>{a.summary}</li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
