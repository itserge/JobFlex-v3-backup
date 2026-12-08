import "server-only";
// OPEN IT (2026-12-07). The owner, after his first spoken requests on the Operator's own screen: "I'm asking open me a
// roof proposal and it couldn't open me the last roof proposal … I would command with voice and everything pops up
// instantly." Nothing opened a record: the model looked the proposal up with find (which wants words to search for —
// "the last roof proposal" has none), tried again, and ran out of steps.
//
// open_record names ONE record — by its id, by what it is ("the newest roof proposal"), or by words — and hands it
// back as the thing this answer is about. The Operator's screen shows it at once (the card's sheet opens by itself:
// the drawing or the roof from the air, the price, the button to its page); by text the reply carries the link.
// A look-up: it changes nothing.
import { z } from "zod";
import { db } from "@/lib/db";
import { appBaseUrl } from "@/lib/appUrl";
import { proposalScope } from "@/lib/assistant/actor";
import { dayWords, money } from "@/lib/assistant/shared";
import { findClients, findJobs, findLeads, findProjects, newestProposals } from "@/lib/assistant/find";
import { recallWorkset } from "@/lib/assistant/workset";
import type { ReadTool } from "@/lib/assistant/tools";

export type OpenWhat = "proposal" | "client" | "lead" | "job" | "project";
export type OpenTrade = "roof" | "deck" | "fence" | "hvac" | "lawn";
export type OpenArgs = { what: OpenWhat; id: string | null; trade: OpenTrade | null; query: string | null };

const PATH: Record<OpenWhat, string> = { proposal: "proposals", client: "clients", lead: "leads", job: "jobs", project: "projects" };

const openRecord: ReadTool<OpenArgs> = {
  kind: "read",
  name: "open_record",
  need: "proposals.read",
  card: {
    label: "Open",
    purpose: "Open one record on the person's screen — a proposal or estimate (the newest, the newest of a trade, or by name), a client, a lead, a job or a project.",
    when: "'Open the last roof proposal', 'show me the deck estimate', 'pull up Smith's proposal', 'open it', 'open Dana's page': open_record — with the id when the conversation has it, else what it is (trade, words). Never answer an 'open …' with a list or a link you wrote yourself.",
    objects: ["proposal", "estimate", "client", "lead", "job", "project"],
    effect: "read",
    group: "lookups",
    version: 1,
    since: "2026-12-07",
    samples: [
      { say: "open me the last roof proposal", args: { what: "proposal", id: null, trade: "roof", query: null } },
      { say: "pull up the Smith estimate", args: { what: "proposal", id: null, trade: null, query: "Smith" } },
      { say: "open Dana Lee's page", args: { what: "client", id: null, trade: null, query: "Dana Lee" } },
    ],
  },
  description:
    "Open ONE record on the person's screen: a proposal or estimate, a client, a lead, a job or a project. Give its id when you have it (built lately, the conversation's records, find); else say what it is — for a proposal the trade ('the last roof proposal' = trade roof) and/or words from its title, client or address; with neither, the newest proposal is opened. The record appears on their screen at once: answer with one short sentence naming what you opened (its name, who it is for, the total) — never a link, never a list. Use it whenever they say open, show me, pull up, bring up, let me see, go to — about one record.",
  params: z.object({
    what: z.enum(["proposal", "client", "lead", "job", "project"]).describe("what to open; an estimate is a proposal"),
    id: z.string().max(64).nullable().describe("its id when known; else null"),
    trade: z.enum(["roof", "deck", "fence", "hvac", "lawn"]).nullable().describe("for a proposal: its trade when they named one ('the roof proposal'); else null"),
    query: z.string().max(80).nullable().describe("words to find it by when there is no id: a client's name, a title, an address; null = the newest"),
  }) as unknown as z.ZodType<OpenArgs>,
  async run({ actor, now }, a) {
    const org = actor.organizationId;
    const tz = actor.timezone;
    const base = (await appBaseUrl()).replace(/\/$/, "");
    const link = (id: string) => `${base}/dashboard/${PATH[a.what]}/${id}`;
    const note = "It is open on their screen now. Say in one short sentence what you opened — never a link.";
    if (a.what === "proposal") {
      const select = { id: true, title: true, trade: true, status: true, total: true, currency: true, address: true, sentAt: true, viewedAt: true, viewCount: true, createdAt: true, client: { select: { name: true, email: true } } } as const;
      let rows: Awaited<ReturnType<typeof newestProposals>> = [];
      if (a.id) {
        const one = await db.proposal.findFirst({ where: { id: a.id, organizationId: org, ...proposalScope(actor) }, select });
        if (one) rows = [one];
      }
      // "Open it", with nothing named: the proposal the conversation touched last.
      if (!rows.length && !a.trade && !a.query?.trim()) {
        // (only one touched in the last minutes: later than that "the latest" is the newest by its date)
        const last = (await recallWorkset(actor).catch(() => [])).find((it) => it.kind === "proposal" && now.getTime() - Date.parse(it.at) < 15 * 60_000);
        const one = last ? await db.proposal.findFirst({ where: { id: last.id, organizationId: org, status: { not: "ARCHIVED" }, ...proposalScope(actor) }, select }) : null;
        if (one) rows = [one];
      }
      if (!rows.length) rows = await newestProposals(org, proposalScope(actor), { trade: a.trade, q: a.query, take: 3 });
      // Words that hit nothing, with a trade named: the trade's newest is still the likeliest ("the roof one for the corner house").
      if (!rows.length && a.trade && a.query?.trim()) rows = await newestProposals(org, proposalScope(actor), { trade: a.trade, take: 3 });
      if (!rows.length) return { opened: false, note: a.trade ? `There is no ${a.trade} proposal yet. Offer to build one.` : "No proposal matches. Say so, and offer to look by the client's name." };
      const p = rows[0];
      return {
        opened: true,
        proposalId: p.id,
        title: p.title,
        client: p.client?.name ?? null,
        trade: p.trade ?? a.trade ?? null,
        status: p.status,
        total: money(p.total, p.currency),
        address: p.address,
        created: dayWords(p.createdAt, tz),
        sent: p.sentAt ? dayWords(p.sentAt, tz) : null,
        link: link(p.id),
        // (not a list of records: the answer is about the one that opened; these are only what else it might have been)
        alsoMatches: rows.slice(1).map((r) => `${r.title}${r.client ? ` for ${r.client.name}` : ""} — ${money(r.total, r.currency)}, ${dayWords(r.createdAt, tz)}`),
        note,
      };
    }
    const q = a.query?.trim() ?? "";
    if (a.what === "client") {
      const one = a.id ? await db.client.findFirst({ where: { id: a.id, organizationId: org, deletedAt: null }, select: { id: true, name: true, email: true, phone: true, address: true, city: true } }) : null;
      const rows = one ? [one] : q ? await findClients(org, q) : [];
      if (!rows.length) return { opened: false, note: "No client matches. Say so." };
      if (rows.length > 1 && !one) return { opened: false, clients: rows.slice(0, 4).map((c) => ({ id: c.id, name: c.name, address: [c.address, c.city].filter(Boolean).join(", ") || null })), note: "Several match: ask which one, numbered, then open it by its id." };
      const c = rows[0];
      return { opened: true, clientId: c.id, name: c.name, phone: c.phone, email: c.email, address: [c.address, c.city].filter(Boolean).join(", ") || null, link: link(c.id), note };
    }
    if (a.what === "lead") {
      const one = a.id ? await db.lead.findFirst({ where: { id: a.id, organizationId: org }, select: { id: true, name: true, status: true, source: true, address: true, createdAt: true } }) : null;
      const rows = one ? [one] : q ? await findLeads(org, q) : await db.lead.findMany({ where: { organizationId: org }, select: { id: true, name: true, status: true, source: true, address: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 });
      if (!rows.length) return { opened: false, note: "No lead matches. Say so." };
      if (rows.length > 1 && !one) return { opened: false, leads: rows.slice(0, 4).map((l) => ({ id: l.id, name: l.name, address: l.address })), note: "Several match: ask which one, numbered, then open it by its id." };
      const l = rows[0];
      return { opened: true, leadId: l.id, name: l.name, status: l.status, source: l.source, address: l.address, came: dayWords(l.createdAt, tz), link: link(l.id), note };
    }
    if (a.what === "job") {
      const one = a.id ? await db.job.findFirst({ where: { id: a.id, organizationId: org }, select: { id: true, title: true, status: true, client: { select: { name: true } } } }) : null;
      const rows = one ? [one] : q ? await findJobs(org, q) : await db.job.findMany({ where: { organizationId: org }, select: { id: true, title: true, status: true, client: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 1 });
      if (!rows.length) return { opened: false, note: "No job matches. Say so." };
      if (rows.length > 1 && !one) return { opened: false, jobs: rows.slice(0, 4).map((j) => ({ id: j.id, title: j.title, client: j.client?.name ?? null })), note: "Several match: ask which one, numbered, then open it by its id." };
      const j = rows[0];
      return { opened: true, jobId: j.id, title: j.title, client: j.client?.name ?? null, status: j.status, link: link(j.id), note };
    }
    const one = a.id ? await db.project.findFirst({ where: { id: a.id, organizationId: org }, select: { id: true, name: true, number: true, status: true, client: { select: { name: true } } } }) : null;
    const rows = one ? [one] : q ? await findProjects(org, q) : await db.project.findMany({ where: { organizationId: org, status: { not: "ARCHIVED" } }, select: { id: true, name: true, number: true, status: true, client: { select: { name: true } } }, orderBy: { updatedAt: "desc" }, take: 1 });
    if (!rows.length) return { opened: false, note: "No project matches. Say so." };
    if (rows.length > 1 && !one) return { opened: false, projects: rows.slice(0, 4).map((p) => ({ id: p.id, name: p.name, client: p.client?.name ?? null })), note: "Several match: ask which one, numbered, then open it by its id." };
    const p = rows[0];
    return { opened: true, projectId: p.id, name: p.name, number: p.number, client: p.client?.name ?? null, status: p.status, link: link(p.id), note };
  },
};

export const OPEN_TOOLS = [openRecord] as const;
