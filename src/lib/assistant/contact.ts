import "server-only";
// WHO THEY MEAN — A CLIENT OR A LEAD (owner, 2026-12-08: "use AI desk and call this and this lead or person, or send
// SMS to the client"). A person named out loud may be a client, a lead, or both records of the same human; a message
// and a desk call each need ONE of them, with the phone or email on that record and the right to use it.
//
//   contactNamed   the one record the words name: by id when a look-up gave one, else by name in the company's
//                  clients and leads. A lead and a client that share a phone or an email are ONE person — the record
//                  the caller prefers is kept. Several people: the answer lists them, numbered, each with its id, so
//                  the model asks "which one?" and calls again with that id.
//   The guards     a Lead Center lead nobody accepted yet keeps its contacts closed (lib/leadCenter/contacts); a sales
//                  rep reaches only their own leads (lib/leads/salesAccess); leads off the plan stay off.
//
// Every refusal is a sentence the Operator can say as it is.
import { db } from "@/lib/db";
import type { AssistantActor } from "@/lib/assistant/actor";
import { findClients, findLeadContacts } from "@/lib/assistant/find";
import { roleAllows } from "@/lib/assistant/roles";
import { dayWords } from "@/lib/assistant/shared";
import { isPageLocked } from "@/lib/customPageAccess";
import { isSalesRole } from "@/lib/orgContext";
import { salesCanTouchLead } from "@/lib/leads/salesAccess";
import { contactsLocked } from "@/lib/leadCenter/contacts";
import { samePhone } from "@/lib/clientTimeline/shared";

export type Contact = {
  what: "client" | "lead";
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
};

type LeadRow = { id: string; name: string; status: string; source: string | null; phone: string | null; email: string | null; city: string | null; projectType: string | null; assignedToId: string | null; claimedById: string | null; createdAt: Date };
type ClientRow = { id: string; name: string; phone: string | null; email: string | null; city: string | null };

const LEAD_SELECT = { id: true, name: true, status: true, source: true, phone: true, email: true, city: true, projectType: true, assignedToId: true, claimedById: true, createdAt: true } as const;
const CLIENT_SELECT = { id: true, name: true, phone: true, email: true, city: true } as const;
/** A lead nobody is working any more. */
export const LEAD_CLOSED = new Set(["WON", "LOST", "ARCHIVED"]);

const sameEmail = (a: string | null, b: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** One human with two records: the same phone or the same email. */
export const samePerson = (a: { phone: string | null; email: string | null }, b: { phone: string | null; email: string | null }) => samePhone(a.phone, b.phone) || sameEmail(a.email, b.email);

/** May this person reach this lead — or the sentence that says why not. */
async function leadRefusal(actor: AssistantActor, lead: LeadRow): Promise<string | null> {
  if (!roleAllows(actor.role, "leads.write")) return "Your role in JobFlex doesn't reach leads. Ask your owner or a manager.";
  if (await isPageLocked(actor.organizationId, "leads").catch(() => false)) return "Leads aren't in your plan yet (Settings → Billing).";
  if (contactsLocked(lead)) return `${lead.name} is a Lead Center lead you haven't accepted yet — accept it first, then its phone and email open.`;
  if (isSalesRole(actor.role) && !salesCanTouchLead(lead, actor.userId)) return `${lead.name} is another rep's lead — only they or a manager can reach them.`;
  return null;
}

const leadLine = (l: LeadRow, tz: string) => `${l.name} — lead${l.projectType ? `, ${l.projectType}` : ""}${l.city ? `, ${l.city}` : ""}, came in ${dayWords(l.createdAt, tz)}${LEAD_CLOSED.has(l.status) ? ` (${l.status.toLowerCase()})` : ""} (id ${l.id})`;
const clientLine = (c: ClientRow) => `${c.name} — client${c.city ? `, ${c.city}` : ""} (id ${c.id})`;

/**
 * The one client or lead the words name. `who`: what they said it is, when they said ("the lead Dana"); `id`: the
 * record's id when a look-up in this conversation gave it. `prefer`: which record stands for a person who is both —
 * "client" (their conversation lives on the client), or "open-lead" (a lead still being worked is called as a lead).
 */
export async function contactNamed(
  actor: AssistantActor,
  a: { name: string; who: "client" | "lead" | null; id: string | null },
  opts: { prefer: "client" | "open-lead" },
): Promise<{ ok: true; c: Contact } | { ok: false; say: string }> {
  const org = actor.organizationId;
  let clients: ClientRow[] = [];
  let leads: LeadRow[] = [];
  if (a.id) {
    const [c, l] = await Promise.all([
      a.who === "lead" ? null : db.client.findFirst({ where: { id: a.id, organizationId: org, deletedAt: null }, select: CLIENT_SELECT }),
      a.who === "client" ? null : db.lead.findFirst({ where: { id: a.id, organizationId: org }, select: LEAD_SELECT }),
    ]);
    if (c) clients = [c];
    if (l) leads = [l];
  }
  if (!clients.length && !leads.length) {
    const name = a.name.trim();
    if (name.length < 2) return { ok: false, say: "Who? Say their name." };
    [clients, leads] = await Promise.all([a.who === "lead" ? [] : findClients(org, name), a.who === "client" ? [] : findLeadContacts(org, name)]);
  }
  // One person with both records is one choice, not two.
  if (clients.length && leads.length) {
    if (opts.prefer === "open-lead") {
      const open = leads.filter((l) => !LEAD_CLOSED.has(l.status));
      clients = clients.filter((c) => !open.some((l) => samePerson(l, c)));
      leads = leads.filter((l) => !clients.some((c) => samePerson(l, c)));
    } else leads = leads.filter((l) => !clients.some((c) => samePerson(l, c)));
  }
  // The same lead sent twice (two forms, one person): the newest stands for them.
  leads = leads.filter((l, i) => !leads.slice(0, i).some((o) => samePerson(o, l) && o.name.trim().toLowerCase() === l.name.trim().toLowerCase()));
  // Open leads before closed ones — a closed lead named beside an open one of the same name is not the question.
  if (leads.some((l) => !LEAD_CLOSED.has(l.status)) && leads.length + clients.length > 1) leads = leads.filter((l) => !LEAD_CLOSED.has(l.status));
  const total = clients.length + leads.length;
  if (!total) return { ok: false, say: `I can't find ${a.who === "lead" ? "a lead" : a.who === "client" ? "a client" : "a client or a lead"} named ${a.name.trim()}.` };
  if (total > 1) {
    const rows = [...clients.slice(0, 3).map(clientLine), ...leads.slice(0, 3).map((l) => leadLine(l, actor.timezone))].slice(0, 4);
    return { ok: false, say: `Several match "${a.name.trim()}" — ask which one (say the numbers, never the ids), then call this again with that one's id: ${rows.map((r, i) => `${i + 1}. ${r}`).join("; ")}.` };
  }
  if (clients.length) {
    const c = clients[0];
    return { ok: true, c: { what: "client", id: c.id, name: c.name, phone: c.phone, email: c.email } };
  }
  const l = leads[0];
  const no = await leadRefusal(actor, l);
  if (no) return { ok: false, say: no };
  return { ok: true, c: { what: "lead", id: l.id, name: l.name, phone: l.phone, email: l.email } };
}
