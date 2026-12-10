// THE END OF A DESK CALL, PLAYED WITHOUT A PHONE (2026-12-08, voice control part 1). The Operator's desk_call asks the
// phone company for a call; on the stand that is the pretend model's own little server (qa/fixtures/
// assistant-fake-openai.ts, TWILIO_API_BASE), so no phone rings and nothing ever comes back. This plays what would:
// the newest desk call to a CLIENT is answered and a message is taken, or the newest desk call to a LEAD rings out —
// through the app's own functions, exactly as Twilio's webhooks and the voice server would call them.
// Stand only: it refuses anything but a file: database.
//
//   set -a; source <stand>/stand.env; set +a
//   npx --no-install tsx --tsconfig tsconfig.json qa/fixtures/desk-call-ends.ts client "No problem, 3 PM works"
//   npx --no-install tsx --tsconfig tsconfig.json qa/fixtures/desk-call-ends.ts lead no-answer
import "../tests/_lib/_server-only";
import { db } from "../../src/lib/db";
import { clientCallAnswered, clientCallMessage, clientCallStatus, finishClientCall } from "../../src/lib/aiDesk/clientCalls";
import { leadCallStatus } from "../../src/lib/aiDesk/leadCalls";
import { verifyCallToken } from "../../src/lib/aiDesk/voiceToken";

if (!String(process.env.DATABASE_URL).startsWith("file:")) throw new Error("stand only");

async function main() {
  const [who, what = ""] = process.argv.slice(2);
  const key = who === "lead" ? "leadcall:" : "clientcall:";
  const rows = await db.syncState.findMany({ where: { key: { startsWith: key } }, select: { key: true, cursor: true } });
  const calls = rows
    .map((r) => ({ id: r.key.slice(key.length), call: JSON.parse(r.cursor) as { sid: string | null; at: string; status: string } }))
    .filter((r) => r.call.sid && (r.call.status === "calling" || r.call.status === "talking"))
    .sort((a, b) => b.call.at.localeCompare(a.call.at));
  const c = calls[0];
  if (!c?.call.sid) throw new Error(`no desk call to a ${who} is out`);
  if (who === "lead") {
    const lead = await db.lead.findUnique({ where: { id: c.id }, select: { organizationId: true, name: true } });
    if (!lead) throw new Error("no such lead");
    await leadCallStatus(lead.organizationId, c.id, { CallStatus: what || "no-answer", CallSid: c.call.sid, CallDuration: "0" });
    console.log(`played: ${lead.name} — ${what || "no-answer"}`);
    return;
  }
  const client = await db.client.findUnique({ where: { id: c.id }, select: { organizationId: true, name: true, phone: true } });
  if (!client) throw new Error("no such client");
  const xml = await clientCallAnswered(client.organizationId, c.id, { CallSid: c.call.sid, AnsweredBy: "human", To: client.phone ?? "" }, "http://localhost");
  const token = verifyCallToken(/<Parameter name="token" value="([^"]+)"/.exec(xml)?.[1] ?? "");
  if (!token) throw new Error("the call was not handed to the live desk");
  const about = what || "No problem, that works";
  await clientCallMessage(token, { name: client.name, phone: client.phone ?? "", about });
  await finishClientCall(token, { outcome: "done", transcript: [{ role: "desk", text: "Hi, this is the AI assistant, calling on a recorded line." }, { role: "caller", text: about }], seconds: 41, booked: null, messageTaken: true });
  await clientCallStatus(client.organizationId, c.id, { CallStatus: "completed", CallSid: c.call.sid, CallDuration: "41" });
  console.log(`played: ${client.name} answered — "${about}"`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
