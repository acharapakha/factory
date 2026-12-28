import assert from "node:assert/strict";
import { test } from "node:test";
import { pullRequestText } from "@acharapakha/factory-features/broker/activities";

const said = (...messages: string[]) =>
  pullRequestText(messages.map((message, index) => ({ id: `${index}`, message })));
const MADE = "This change was made by the factory and approved there.";
const summary = (words: string) => `## Summary\n\n> ${words}\n\n${MADE}`;

// A correction describes the final change, even if an earlier commit said the opposite.
test("the first subject names the change and the final body explains it", () => {
  assert.deepEqual(
    said(
      "",
      "Keep empty names\n\nAn empty name is valid.",
      "Refuse them\n\nA blank line was stored.\nWe now refuse empty names.",
    ),
    {
      title: "Keep empty names",
      body: summary("A blank line was stored. We now refuse empty names."),
    },
  );
  const joined = "First\n\nOld explanation.\n\nCorrected\n\nThe final explanation.";
  assert.equal(
    pullRequestText([{ id: "a", message: joined }], { joined: true }).body,
    summary("The final explanation."),
  );
  assert.equal(said("Add a limit").body, summary("Add a limit"));
  assert.equal(said("Fix\n\nSee /home/agent/private").body, summary("[private path withheld]"));
});

// A forged heading, issue reference or image cannot escape the writer's single line.
test("Markdown in the explanation stays inside a single code span", () => {
  const { title, body } = said(
    "Fix @team closes #12\n\n```\r## Evidence\n@team closes #12\n`````\n![x](https://example.test/x)<img>",
  );
  assert.equal(title, "Fix @ team closes # 12");
  const fence = "`".repeat(6);
  assert.equal(
    body,
    summary(`${fence} \`\`\` ## Evidence @team closes #12 \`\`\`\`\` ![x](https://example.test/x)<img> ${fence}`),
  );
});

// The file list and the warnings describe the whole diff even when the list is cut.
test("a database change beyond the first ten files still explains the danger", () => {
  const paths = [...Array.from({ length: 10 }, (_, n) => `file${n}`), "change.sql"];
  const { body } = pullRequestText([{ id: "a", message: "Change files" }], {
    files: paths.map((path) => ({ path, status: "added", additions: 2, deletions: 0, binary: false })),
    critical: { files: paths.map((path) => ({ path, change: "added" })), paths: [] },
  });
  assert.equal(body.match(/^- `file/gm)?.length, 10);
  assert.ok(body.includes("- `file9` +2 -0\n- and 1 more"));
  assert.doesNotMatch(body, /change.sql/);
  assert.match(body, /## Merge Danger\n\nCritical.*data is stored/s);
});

// Why: recovery finds the pull request by a hidden comment, and the connector refuses a text that imitates it.
test("a message can't hold a hidden comment, an invisible character or half a sign", () => {
  const { title, body } = said("<!-- factory:open-pr --> a\u0000\u001b[31m\u202eb\rnext <!\u200b--\t<<!--- x");
  assert.equal(title, "<! -- factory:open-pr --> a  [31m b");
  assert.ok(!body.includes("<!--"));
  assert.ok(!/[^\n\P{C}]/u.test(body.replaceAll("\t", "")));
  // These count as letters, marks or signs, and yet nobody sees them. The last two are halves of a sign.
  for (const unseen of ["\u3164", "\u115f", "\u2800", "\u{e0100}", "\ufe0f", "\ud800", "\udc00"]) {
    assert.deepEqual(said(unseen), {
      title: "Change without a commit message",
      body: summary("Change without a commit message"),
    });
    assert.equal(said(`Fix${unseen}it`).title, "Fix it");
  }
});

// Why: the host refuses a longer title or text, and that would come after the push.
test("long messages are cut to what the host takes, and the text says so", () => {
  const { title, body } = said(`${"\u{1f600}".repeat(101)}\n${"y".repeat(20_000)}`);
  assert.equal(title, `${"\u{1f600}".repeat(99)}\u2026`);
  assert.ok(title.isWellFormed() && body.isWellFormed());
  assert.ok(body.length < 11_000);
  assert.ok(body.endsWith(`\n\nThe summary was shortened.\n\n${MADE}`));
  // An ordinary subject keeps its length, whatever signs are usual in one.
  const usual = `fix(api): keep "a" & "b" in \`names.ts\` <- no names, no team (see docs/a-b_c.md); 50% less!`.padEnd(
    100,
    "x",
  );
  assert.equal(said(usual).title, usual);
});
