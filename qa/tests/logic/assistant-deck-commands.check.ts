// THE OPERATOR CHANGES A DECK THE WAY THE STUDIO DOES (2026-12-07; lib/assistant/deckChange).
//
// The owner, after speaking to the Operator's own screen: "it don't understand the command to modify the deck … he
// can't understand 'add steps around all 4 sides around the gazebo' … sometimes I cannot say exactly how it read it
// in the code." A change now has three ways in — the commands the Operator's model wrote for what was meant, the
// studio's rules on the person's own words, the studio's AI reader for the rest — and every one ends in the studio's
// own commands, carried out through the studio's doors. Checked here with no database and no network: the reader is
// played.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-deck-commands.check.ts
import { defaultDeckDesign, normalizeDeckDesign, stepsAllRound, type DeckDesign } from "../../../src/lib/deck/design";
import { parseUtterance } from "../../../src/lib/deck/voice/parse";
import { designSummary, type BrainEnv } from "../../../src/lib/deck/voice/assistant";
import { COMMAND_GUIDE, READER_SYSTEM, checkCommands } from "../../../src/lib/deck/voice/schema";
import type { DeckCommand } from "../../../src/lib/deck/voice/commands";
import { parseDeckCommands, replayDeck, understandDeck, type DeckReader } from "../../../src/lib/assistant/deckChange";
import { openAsk } from "../../../src/lib/assistant/quickAsks";

let bad = 0;
let count = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  count++;
  if (!ok) bad++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const base = (over: Record<string, unknown> = {}): DeckDesign => normalizeDeckDesign({ ...defaultDeckDesign({ state: "TX", frostIn: 12 }), ...over });
const env: BrainEnv = {};
const flight = (id: string, side: "front" | "left" | "right") => ({ id, side, atFt: 4, widthFt: 4, level: "upper", wrap: false, wrapSides: 1, landing: "pad", handrail: "auto" });
/** A free-standing deck, low enough for box steps (a gazebo's floor). */
const free = (over: Record<string, unknown> = {}) => base({ placement: "detached", heightIn: 36, ...over });
/** The same against a house. */
const house = (over: Record<string, unknown> = {}) => base({ placement: "attached", heightIn: 36, ...over });
const cmdsOf = (text: string, design: DeckDesign): DeckCommand[] => parseUtterance(text, { design, subject: null }).clauses.flatMap((c) => c.cmds);
const stairsCmd = (text: string, design: DeckDesign) => cmdsOf(text, design).find((c) => c.do === "stairs") as (DeckCommand & { wrap?: boolean; wrapSides?: number; op?: string }) | undefined;
const wraps = (d: DeckDesign) => d.stairs.filter((s) => s.wrap);

async function main() {
  console.log("── said the way people say it: steps round the deck");
  {
    check("a free-standing deck may take steps on all four sides; one against a house, three", stepsAllRound(free()) && !stepsAllRound(house()));
    // His own words, and the ways the same thing is said.
    const four = [
      "add steps around all 4 sides around the gazebo",
      "add steps around all four sides of the gazebo",
      "put steps all the way around it",
      "steps all around the gazebo",
      "I want steps on every side",
      "steps on all four sides",
      "make the steps go around the whole thing",
      "wrap the steps all the way around",
      "steps around the whole perimeter",
      "box steps on all sides",
    ];
    for (const said of four) {
      const c = stairsCmd(said, free());
      check(`"${said}" → box steps on four sides`, c?.wrap === true && c.wrapSides === 4 && c.op === "add", c ?? cmdsOf(said, free()));
    }
    const round = stairsCmd("steps around the deck", house());
    check("…against a house 'around the deck' is three sides: the house takes the fourth", round?.wrap === true && round.wrapSides === 3, round);
    const three = stairsCmd("steps on the front and both sides", house());
    check("'the front and both sides' is three sides", three?.wrap === true && three.wrapSides === 3, three);
    const one = stairsCmd("add stairs on the left", free());
    check("a plain flight stays a plain flight", one !== undefined && !one.wrap, one);
    const rail = cmdsOf("put railing on all four sides", free());
    check("…and 'all four sides' said of a railing is not steps", !rail.some((c) => c.do === "stairs" && (c as { wrap?: boolean }).wrap), rail);
  }

  console.log("── carried out through the studio's own doors");
  {
    const gazebo = free({ stairs: [flight("s1", "front"), flight("s2", "left")] });
    const u = await understandDeck(gazebo, "add steps around all 4 sides around the gazebo", null, env, null);
    check("the rules alone read it: one set of box steps on four sides, in place of the flights that were there", u.ok && u.by === "rules" && wraps(u.design).length === 1 && wraps(u.design)[0].wrapSides === 4 && u.design.stairs.length === 1, u.ok ? { by: u.by, stairs: u.design.stairs, did: u.did } : u);
    check("…what was done is told in the studio's words", u.ok && /box steps/i.test(u.did) && /4 sides/.test(u.did) && /take the place of the 2 stairs/.test(u.did), u.ok ? u.did : u);
    check("…and the summary the Operator's model reads says so", u.ok && /box steps \(wrap\) round 4 sides/.test(designSummary(u.design)), u.ok ? designSummary(u.design) : "");
    const again = u.ok ? replayDeck(gazebo, u.cmds, env, "again") : null;
    check("the commands kept with the change make the same deck when run again", !!again && u.ok && JSON.stringify(again.design.stairs.map((s) => [s.wrap, s.wrapSides, s.side])) === JSON.stringify(u.design.stairs.map((s) => [s.wrap, s.wrapSides, s.side])), again?.design.stairs);

    const att = await understandDeck(house(), "", '[{"do":"stairs","op":"add","wrap":true,"wrapSides":4}]', env, null);
    check("the model's own commands are run as they are — and the studio still keeps its rules: against a house, three sides", att.ok && att.by === "commands" && wraps(att.design)[0]?.wrapSides === 3 && /fourth side/.test(att.did), att.ok ? { did: att.did, stairs: att.design.stairs } : att);

    const high = await understandDeck(free({ heightIn: 60 }), "steps all the way around", '[{"do":"stairs","op":"add","wrap":true,"wrapSides":4}]', env, null);
    check("what the studio refuses is said in the studio's words, never guessed past", !high.ok && high.say.length > 10 && !/couldn't work out/.test(high.say), high);

    const two = await understandDeck(house(), "make it two feet wider and use cedar", null, env, null);
    const before = house();
    check("two changes in one sentence are both made", two.ok && two.design.shape.widthFt === before.shape.widthFt + 2 && JSON.stringify(two.design) !== JSON.stringify(before) && two.cmds.length >= 2, two.ok ? { did: two.did, cmds: two.cmds } : two);
  }

  console.log("── what no rule reads goes to the studio's AI reader");
  {
    const asked: Array<{ text: string; summary: string }> = [];
    const reader: DeckReader = async (text, summary) => {
      asked.push({ text, summary });
      return { cmds: checkCommands([{ do: "stairs", op: "add", wrap: true, wrapSides: 4 }]).cmds, unsupported: null };
    };
    const loose = "let people walk up onto it from anywhere they like";
    check("(the sentence is one no rule reads)", cmdsOf(loose, free()).length === 0, cmdsOf(loose, free()));
    const u = await understandDeck(free(), loose, null, env, reader);
    check("a loose sentence is read by the studio's AI — with the deck as it stands", u.ok && u.by === "reader" && wraps(u.design)[0]?.wrapSides === 4 && asked.length === 1 && asked[0].text === loose && /stairs|deck|ft/i.test(asked[0].summary), u.ok ? { by: u.by, did: u.did } : u);

    const none: DeckReader = async () => ({ cmds: [], unsupported: "a zip line off the corner" });
    const no = await understandDeck(free(), "zzz qqq", null, env, none);
    check("what the studio has no command for is said plainly, and nothing is changed", !no.ok && /can't do "a zip line off the corner"/.test(no.say), no);
    const pool = await understandDeck(free(), "add a slide into the pool", null, env, none);
    check("…and where the studio's own rules already have an answer, that answer is the one given", !pool.ok && /pool/.test(pool.say) && !/zip line/.test(pool.say), pool);
    const silent = await understandDeck(free(), "zzz qqq", null, env, async () => null);
    check("a reader that answers nothing leaves an honest 'say it another way'", !silent.ok && silent.say.length > 10, silent);
    const thrown = await understandDeck(free(), "zzz qqq", null, env, async () => {
      throw new Error("network");
    });
    check("…and one that fails never throws the change away with an error", !thrown.ok && silent.ok === false && thrown.say === silent.say, thrown);

    let read = 0;
    const counting: DeckReader = async () => {
      read++;
      return null;
    };
    const fast = await understandDeck(free(), "steps on all four sides", null, env, counting);
    check("what the rules read whole is never sent to the AI (instant)", fast.ok && fast.by === "rules" && read === 0, { read });
  }

  console.log("── the model's commands, as it may write them");
  {
    check("a JSON array is taken", parseDeckCommands('[{"do":"stairs","op":"remove","which":"all"}]').cmds.length === 1);
    check("…one object alone too", parseDeckCommands('{"do":"size","width":{"by":2}}').cmds.length === 1);
    check("…and one wrapped in a code fence or under a name", parseDeckCommands('```json\n[{"do":"stairs","op":"add","wrap":true}]\n```').cmds.length === 1 && parseDeckCommands('{"cmds":[{"do":"stairs","op":"add"}]}').cmds.length === 1);
    const junk = parseDeckCommands('[{"do":"launch_rocket"},{"do":"stairs","op":"add"}]');
    check("a command the studio does not have is dropped, the rest kept", junk.cmds.length === 1 && junk.dropped === 1, junk);
    check("nothing, words, or broken JSON is no commands — never a throw", parseDeckCommands(null).cmds.length === 0 && parseDeckCommands("add stairs please").cmds.length === 0 && parseDeckCommands('[{"do":').cmds.length === 0);
    const screen = await understandDeck(free(), "show me the night view", '[{"do":"view","to":"night"}]', env, null);
    check("a command that only moves the studio's screen changes no saved deck", !screen.ok, screen);
    check("the studio's reader and the Operator read from the one guide", READER_SYSTEM.includes(COMMAND_GUIDE) && /wrapSides/.test(COMMAND_GUIDE));
  }

  console.log("── 'open it': the record, at once");
  {
    const roof = openAsk("open me a roof proposal");
    check("'open me a roof proposal' is the newest roof proposal — no model, no questions", roof?.what === "proposal" && roof.trade === "roof" && roof.id === null, roof);
    check("…said the other ways too", openAsk("show me the last deck estimate")?.trade === "deck" && openAsk("pull up my latest roof proposal")?.trade === "roof" && openAsk("open the last proposal")?.what === "proposal", [openAsk("show me the last deck estimate"), openAsk("pull up my latest roof proposal"), openAsk("open the last proposal")]);
    check("a bare 'open it' is whatever was just worked on", openAsk("open it")?.what === "proposal" && openAsk("open it")?.trade === null, openAsk("open it"));
    check("…and a request to MAKE one, or one that names somebody, is not this lane (the model works it out)", openAsk("get me a roof estimate") === null && openAsk("open the Smith proposal") === null && openAsk("roof estimate at 14 Oak St") === null, [openAsk("get me a roof estimate"), openAsk("open the Smith proposal")]);
  }

  console.log(bad ? `\n${bad} of ${count} FAILED` : `\n${count}/${count} passed`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
