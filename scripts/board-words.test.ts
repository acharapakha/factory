// The clients may import no feature, so only here can their words meet what the factory writes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { workText } from "../apps/cli/src/status-text.ts";
import { filesNamed, reasonText, warningsIn } from "../packages/contracts/src/words/index.ts";
import { NOW, statusFacts } from "./apple-words.ts";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");

/** The texts in a piece of code, with `…` for each value that is put in. Single words are codes and no lines. */
function textsIn(code: string): string[] {
  const texts: string[] = [];
  for (let at = 0; at < code.length; at += 1) {
    if (code.startsWith("//", at)) at = code.indexOf("\n", at);
    const quote = code[at];
    if (quote !== '"' && quote !== "`") continue;
    let text = "";
    for (at += 1; code[at] !== quote; at += 1) {
      if (quote === "`" && code.startsWith("${", at)) {
        text += "…";
        // The value can hold texts of its own. They are found on their own when they are lines.
        for (let depth = 0; ; at += 1) {
          if (code[at] === "{") depth += 1;
          if (code[at] === "}" && --depth === 0) break;
        }
      } else text += code[at];
    }
    if (/\s\S|…./.test(text)) texts.push(text);
  }
  return texts;
}
function part(code: string, from: string, to: string): string {
  const start = code.indexOf(from);
  const end = code.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return code.slice(start, end);
}

type Place = "box" | "text";
/** Every line of a card: as the factory's code has it, an example, and where the board shows it. In a card's order. */
const LINES: readonly (readonly [source: string | null, example: string, place: Place])[] = [
  [null, "Nothing here needs you", "text"],
  [null, "No open decision was found. It waits for your approval because no program may approve here now.", "text"],
  [null, "You decide whether your instructions were met.", "box"],
  ["CHANGED AFTER A RED CHECK", "", "box"],
  [
    null,
    "  check changed_after_red_check: Only you can approve this change. Checks first failed on 01. Changed paths: 1.",
    "box",
  ],
  [null, '    "test.ts"', "box"],
  // The owner said yes to nearly the same change a moment ago, so they have to notice what is different.
  [
    "The target branch … has moved. This is the same work on the new …, so you are asked again:",
    'The target branch "main" has moved. This is the same work on the new "main", so you are asked again:',
    "box",
  ],
  ["  before: …", "  before: 01", "box"],
  ["  now:    …", "  now:    02", "box"],
  [
    "An approval of the earlier commit doesn't count here. Look at the list of files and the diff again: a file that was moved in the meantime can be another one now.",
    "",
    "box",
  ],
  [
    "Nothing that the agent tried or tested was run again on this commit, and no second agent has read it. Only the repository's checks look at it before the merge.",
    "",
    "box",
  ],
  // The board has a box of its own for a critical change, so this is no second warning.
  ["MAKE A CRITICAL CHANGE. Review each reason below.", "", "text"],
  ["  … …: …", "  check stored_data: A revert does not bring the data back.", "text"],
  ["    …", '    "db/2.sql"', "text"],
  ["    and … more", "    and 3 more", "text"],
  ["The published change contains a private path.", "", "box"],
  ["This would publish a private path.", "", "box"],
  ["  … …", '  file "notes"', "box"],
  ["  …", "  file name", "box"],
  ["This change was not searched for private paths.", "", "box"],
  ["It would also:", "", "text"],
  [
    "PUBLISH THE TICKET'S CODE OR ADDRESS. Everyone who can read the repository could then read it, also after a later correction. It is in:",
    "",
    "box",
  ],
  ["  … …", '  title "EX-2"', "box"],
  ["If that must not happen, reject this change. It would also:", "", "text"],
  [
    "MERGE A PUBLISHED CHANGE THAT NAMES ITS TICKET. The merge puts the name in the target branch's history. It is in:",
    "",
    "box",
  ],
  [null, '  commit message "0123456789ab"', "box"],
  [
    "MERGE A PUBLISHED CHANGE THAT NAMES ITS TICKET. The name may enter the target branch's history in the merge message. It is in:",
    "",
    "box",
  ],
  ["  pull request …", "  pull request title", "box"],
  [null, "  pull request text", "box"],
  ["Specifically, it would:", "", "text"],
  ["push a change and merge it. First what the change says about itself, then what would be done.", "", "text"],
  ["push a change and open a pull request. The merge needs a separate approval.", "", "text"],
  [
    "push a change and update pull request #…. The merge needs a separate approval.",
    "push a change and update pull request #7. The merge needs a separate approval.",
    "text",
  ],
  [
    "merge the open pull request #… of … at commit ….",
    `merge the open pull request #7 of org/repo at commit ${"1".repeat(40)}.`,
    "text",
  ],
  ["The published text stands on the pull request.", "", "box"],
  ["Pull request title: …", 'Pull request title: "Checks now: passed."', "text"],
  ["Pull request text: …", 'Pull request text: "One\\nNot checked: two"', "text"],
  ["Commits: …, published with these messages:", "Commits: 2, published with these messages:", "text"],
  ["  … …", '  0123456789ab "One"', "text"],
  ["    declared as …: …", '    declared as "latin1": "One"', "text"],
  [null, '    declared as "x: ": this encoding can\'t be read here', "box"],
  ["Files changed: …", "Files changed: 2", "text"],
  ["  … ……", '  modified "a.ts" +1 -2', "text"],
  [null, '  added "b.png" (binary)', "text"],
  ["Jobs each step can start directly and workflows that may start after them:", "", "text"],
  ["  The …: none.", "  The push: none.", "text"],
  ["  The …:", "  The pull request:", "text"],
  ["    …", '    ".github/workflows/ci.yml" job "test", runner "ubuntu-latest" (on push)', "text"],
  [
    "    Workflow … in … may start after another workflow runs.",
    '    Workflow "Publish" in "deploy.yml" may start after another workflow runs.',
    "text",
  ],
  ["    Whether more workflows may start is unknown because some workflow files could not be read.", "", "box"],
  ["    … more jobs or workflows omitted.", "    12 more jobs or workflows omitted.", "box"],
  ["  The …: unknown, because ….", "  The merge: unknown, because they could not be read.", "box"],
  ["Do these steps, each at most once:", "", "text"],
  ["1. Push commit … to the branch … of ….", '1. Push commit 01 to the branch "b" of o/r.', "text"],
  ["2. Open a pull request into ….", '2. Open a pull request into "main".', "text"],
  ["2. Update pull request #… into ….", '2. Update pull request #4 into "main".', "text"],
  ["3. Merge it into … at … (method: …).", '3. Merge it into "main" at 02 (method: squash).', "text"],
  [
    "1. Merge pull request #… into … at … (method: …).",
    `1. Merge pull request #7 into "main" at ${"2".repeat(40)} (method: merge).`,
    "text",
  ],
  [
    "Checks before the merge: …. Every check that the target branch requires must be there. No check may fail or still be running. Others may be skipped or neutral.",
    "Checks before the merge: at least one must pass. Every check that the target branch requires must be there.",
    "text",
  ],
  ["Checks now: ….", "Checks now: failed.", "box"],
  ["The factory ran none of the ticket's commands on this commit.", "", "box"],
  ["The factory ran the ticket's own commands on this commit, in the agent's sandbox:", "", "box"],
  [
    "The factory ran the ticket's own commands before the join, on the agent's commit in its sandbox, and not again on this one:",
    "",
    "box",
  ],
  ["  passed: …", '  passed: "node --test a.test.ts"', "box"],
  ["  FAILED with exit code …: …", '  FAILED with exit code 1: "pnpm run boundaries"', "box"],
  ["    …", '    "Error: assertion failed"', "box"],
  ["    Its output is not shown.", "", "box"],
  ["  NOT FINISHED (…): …", '  NOT FINISHED (time limit): "pnpm test"', "box"],
  [". On the old code it failed, as it should.", '  passed: "a". On the old code it failed, as it should.', "box"],
  [
    ". ON THE OLD CODE IT PASSED TOO, so its tests may not prove the change.",
    '  passed: "a". ON THE OLD CODE IT PASSED TOO, so its tests may not prove the change.',
    "box",
  ],
  [". On the old code it did not finish.", '  passed: "a". On the old code it did not finish.', "box"],
  [
    "The ticket's code and address were searched for in all of this and in every added line, and not found.",
    "",
    "text",
  ],
  [
    "The factory found no ticket code or address in the branch name, commit messages, file names or added lines. Check the published pull request title and text yourself.",
    "",
    "box",
  ],
  ["Not searched for: other words of the ticket. Compare the texts above and the files yourself.", "", "box"],
  [
    "The program … sent an earlier version back with the untrusted note …",
    'The program checker sent an earlier version back with the untrusted note "Retry failed."',
    "box",
  ],
  [
    "Not searched for: what you wrote when you sent this work back. Check that the texts above and the files don't repeat it.",
    "",
    "box",
  ],
  [
    "Not checked: changes to files that were hidden from the agent, changes to contract tests that nobody agreed to, and code taken over from an experiment.",
    "",
    "box",
  ],
  [
    "No fixed rule calls this change critical. The rules look above all for what can't be taken back, not for mistakes.",
    "",
    "text",
  ],
  ["Critical or not: unknown, because the factory has no judgment that belongs to this approval.", "", "box"],
  ["No second agent checked this change.", "", "box"],
  ["No valid review of this change is available.", "", "box"],
  ["The reviewer raised an objection. Read it in the item's status before approving.", "", "box"],
  ["A second agent reviewed this change and raised no objection.", "", "box"],
];

// Why: whoever decides reads the box and may skip the rest. A warning that is only in the long text is easily missed.
test("the board puts every warning of an approval's card into its box, also one that is new", () => {
  const code = (name: string) => read(`packages/features/human-desk/src/api/${name}.ts`);
  // These are put into a line and are none of their own.
  const parts = ["pull request", "time limit", "output limit", "sandbox failed", "commit message", "file name"];
  const written = [
    ...textsIn(part(code("card"), "const OTHER_MARKS", "/** As the wire counts")),
    ...textsIn(part(code("card"), "function describe(", "/** All facts of one card")),
    ...textsIn(part(code("jobs"), "export function jobLines", "\n}\n")),
    ...textsIn(part(code("mark"), "export function hitLines", "\n}\n")),
    ...textsIn(part(code("joined"), "export const joinLines", "\n];\n")),
    ...textsIn(part(code("named-checks"), "export function checkLines", "\n}\n")),
  ].filter((text) => !parts.includes(text));
  // A line that is new or has changed gets its place in the list above.
  assert.deepEqual(LINES.flatMap(([source]) => source ?? []).toSorted(), written.toSorted());

  const card = LINES.map(([source, example]) => example || (source ?? ""));
  const places = warningsIn(card, true).map((warns, index) => [card[index], warns ? "box" : "text"]);
  assert.deepEqual(
    places,
    LINES.map(([, , place], index) => [card[index], place]),
  );
  assert.equal(filesNamed(card), 2);

  // Nobody has a place for these: a new line, one below a harmless one, and a card that says only why there is none.
  for (const text of [
    "Known to fail: one test.",
    "push a change and open a pull request. The merge needs a separate approval. This changed.",
    "push a change and update pull request #7. The merge needs no approval.",
    `merge the open pull request #7 of org/repo at commit ${"1".repeat(40)}. Checks failed.`,
    `1. Merge pull request #7 into "main" at ${"2".repeat(40)} (method: merge). Checks failed.`,
    "Specifically, it would: skip the checks.",
    "Do these steps, each at most once:\n  Not all of them.",
    "Approving is not possible: …",
  ])
    assert.equal(warningsIn(text.split("\n"), true).at(-1), true, text);
  // Why: a red box with nothing but good news teaches the owner to skip the one that matters.
  assert.deepEqual(warningsIn(["Checks now: passed.", "Checks now: passed. Not all."], false), [false, true]);
  // The board doesn't call it critical itself, so the card's word for it counts.
  assert.equal(warningsIn(["MAKE A CRITICAL CHANGE. Review each reason below."], false)[0], true);
});

/** The first line about an item at work that waits for this. The terminal and the released board take it from one place. */
function saysFor(kind: string | undefined, stage = "ship") {
  const facts = statusFacts({
    status: "running",
    stage,
    ...(kind && { waitsFor: { kind } }),
    // Only an agent's run can be stopped, and shipping has none.
    ...(kind === "resume" && { stage: "implement", tasks: [{ state: "running", phase: "stopped" }] }),
    openApprovals: 0,
  });
  return workText(facts, NOW).split("\n")[0];
}

// Why: a wait that the clients don't know stands there as "State unknown", although the factory knows it.
test("the clients recognise every kind of wait that the factory gives", () => {
  const words: Readonly<Record<string, string>> = {
    workflow_missing: reasonText("workflow_missing"),
    main_repair: reasonText("main_repair"),
    run_slot: "Waiting for a free run slot.",
    checks: "Waiting for the checks on the pull request.",
    resume: "The agent's run on the change was stopped. It doesn't go on by itself.",
    code_host: "Waiting for the code host, which can't be read at the moment.",
    approval: "The merge is held: its approval doesn't count now.",
  };
  // The contract's list is open, so the server can give one that the contract doesn't name.
  const named = /^\s+enum: \[(.*)\]$/m.exec(read("packages/contracts/schemas/work/WorkProgress.schema.yaml"))?.[1];
  const given = [...read("apps/api/src/bindings/work.ts").matchAll(/\bkind: "(\w+)"/g)].map(([, kind]) => kind ?? "");
  assert.ok(named && given.length > 0);
  for (const kind of new Set([...named.split(", "), ...given])) assert.equal(saysFor(kind), words[kind], kind);
  assert.equal(
    saysFor("from_a_newer_server"),
    "Waiting for something that this program doesn't know: from_a_newer_server.",
  );
});

// Why: a stage's name comes from the project's own plan, and every object has something called "constructor".
test("a stage can have any name", () => {
  const says = saysFor(undefined, "constructor");
  assert.ok(says?.includes('the step "constructor"'), says);
});
