// The account's business name changed in Settings → the AI desk's hello follows (2026-11-22: an account renamed after
// its desk was set up kept answering "Hello, it's d"; the owner then saved the name callers hear and it still did).
// Data-level check of lib/aiDesk/numbers deskFollowsAccountName, against a throwaway company removed at the end.
//
//   DATABASE_URL=file:/path/to/a/COPY.db NODE_PATH=.cache/shim/node_modules npx tsx --tsconfig tsconfig.json qa/tests/logic/ai-desk-name-follows.check.ts
import "../_lib/_server-only";
import { PrismaClient } from "@prisma/client";
import { deskFollowsAccountName, readDeskSettings, saveDeskSettings } from "../../../src/lib/aiDesk/numbers";
import { defaultGreeting, EMPTY_PROFILE } from "../../../src/lib/aiDesk/profile";
import { DEFAULT_DESK } from "../../../src/lib/aiDesk/shared";

const db = new PrismaClient();
const SLUG = "qa-deskname-follows";
let failures = 0;
let n = 0;
const check = (label: string, ok: boolean, detail: unknown = ""): void => {
  n++;
  if (!ok) {
    failures++;
    console.error(`  ✗ ${label}${detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
};

async function main() {
  await db.syncState.deleteMany({ where: { key: { startsWith: "aidesk:" }, cursor: { contains: SLUG } } }).catch(() => null);
  await db.organization.deleteMany({ where: { slug: SLUG } });
  const org = await db.organization.create({ data: { name: "d", slug: SLUG } });
  const id = org.id;
  const desk = (greeting: string, about: string, sayName = "") => saveDeskSettings(id, { ...DEFAULT_DESK, sayName, brief: SLUG, profile: { ...EMPTY_PROFILE, greeting, about } });
  const rename = async (to: string) => {
    // As the actions do: the desk first (it reads the old name), then the account.
    await deskFollowsAccountName(id, to);
    await db.organization.update({ where: { id }, data: { name: to } });
  };
  try {
    // 1. The case: set up as "d", then the account is given its real name.
    await desk(defaultGreeting("d"), "d is a custom closets company.");
    await rename("SmartSpace");
    let s = await readDeskSettings(id);
    check("the hello and the line about the company follow the account's new name", s.profile?.greeting === "Hello, it's SmartSpace on a recorded line. How can I help you?" && s.profile?.about === "SmartSpace is a custom closets company.", s.profile);
    check("…and the desk is marked as changed now", !!s.profileUpdatedAt && Date.now() - new Date(s.profileUpdatedAt).getTime() < 60_000, s.profileUpdatedAt);

    // 2. A desk with a name of its own answers with that name: the account's is not its business.
    await desk(defaultGreeting("Smart Space Closet"), "Smart Space Closet is a custom closets company.", "Smart Space Closet");
    await rename("SmartSpace LLC");
    s = await readDeskSettings(id);
    check("a desk with its own name callers hear is left alone", s.profile?.greeting === defaultGreeting("Smart Space Closet") && s.sayName === "Smart Space Closet", s.profile?.greeting);

    // 3. A hello the owner shortened by hand, or wrote, is theirs.
    await desk(defaultGreeting("Smart"), "We build closets.");
    await rename("SmartSpace Closets");
    s = await readDeskSettings(id);
    check("a ready hello with a name of the owner's choosing is not overwritten by an account rename", s.profile?.greeting === defaultGreeting("Smart"), s.profile?.greeting);
    await desk("Thanks for calling SmartSpace Closets — closets done right. How can I help?", "We build closets.");
    await rename("Hartwell Closets");
    s = await readDeskSettings(id);
    check("the owner's own words keep, with the old name replaced where it stands", s.profile?.greeting === "Thanks for calling Hartwell Closets — closets done right. How can I help?", s.profile?.greeting);

    // 4. Nothing to follow: the same name, no desk, an unknown company — and never an error.
    const before = JSON.stringify(await readDeskSettings(id));
    await deskFollowsAccountName(id, "Hartwell Closets");
    await deskFollowsAccountName(id, "  ");
    check("the same name, or none, changes nothing", JSON.stringify(await readDeskSettings(id)) === before);
    await db.syncState.deleteMany({ where: { key: `aidesk:${id}` } });
    await deskFollowsAccountName(id, "Another Name");
    await deskFollowsAccountName("no-such-company", "Another Name");
    check("a company with no desk, or no such company, is no error and gets no desk", (await db.syncState.findUnique({ where: { key: `aidesk:${id}` } })) === null);
  } finally {
    await db.syncState.deleteMany({ where: { key: `aidesk:${id}` } }).catch(() => null);
    await db.organization.deleteMany({ where: { slug: SLUG } }).catch(() => null);
    await db.$disconnect();
  }
  console.log(failures ? `ai-desk-name-follows: ${failures} of ${n} FAILED` : `ai-desk-name-follows: ${n} checks ok`);
  process.exit(failures ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
