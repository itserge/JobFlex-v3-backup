// THE CRM SHEET — the two "who is talking" numbers on Overview (audit brief 02 WORK-012, 2026-11-29). Read once here
// for the desktop sheet (app/dashboard/crm/page.tsx) and the phone (mobile-crm-v2/crm-snapshot.ts), so the two never
// count different things again. What the numbers mean and where their rows lead: lib/crm/sheet.
import "server-only";
import { db } from "@/lib/db";

/**
 * `teamChats` — the team chats THIS person is in: the same rule the Messages page lists by (a member of the chat, or,
 * for a chat from before members were recorded, someone who wrote in it). Keep in step with
 * app/dashboard/messages/page.tsx and actions/messages.ts. It used to be every chat in the company, so the number on
 * the row could be bigger than the list it opened.
 *
 * `needsAnswer` — client threads waiting for the company's answer, the Inbox's own "Needs answer" count
 * (lib/inbox/server inboxCounts). Null where the plan has no Inbox: the sheet then shows no client row at all.
 */
export async function readTalkCounts(organizationId: string, userId: string, smartCrmOpen: boolean): Promise<{ teamChats: number; needsAnswer: number | null }> {
  const [teamChats, needsAnswer] = await Promise.all([
    db.conversation.count({
      where: {
        organizationId,
        OR: [{ participants: { some: { userId } } }, { AND: [{ participants: { none: {} } }, { messages: { some: { authorId: userId } } }] }],
      },
    }),
    smartCrmOpen ? db.clientThread.count({ where: { organizationId, status: "NEEDS_REPLY" } }) : Promise.resolve(null),
  ]);
  return { teamChats, needsAnswer };
}
