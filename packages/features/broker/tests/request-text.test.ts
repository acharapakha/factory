import assert from "node:assert/strict";
import { test } from "node:test";
import { pullRequestText } from "@acharapakha/factory-features/broker/activities";

const said = (...messages: string[]) =>
  pullRequestText(messages.map((message, index) => ({ id: `${index}`, message })));
const MADE = "This change was made by the factory and approved there. Its records name who approved it.";

// Why: whoever reads the repository's history must learn from the pull request what changed.
test("the title is the commit's subject, and the text is its message and who made the change", () => {
  assert.deepEqual(said("Refuse an empty name\n\nAn empty name was stored as a blank line."), {
    title: "Refuse an empty name",
    body: `\`\`\`\nRefuse an empty name\n\nAn empty name was stored as a blank line.\n\`\`\`\n\n${MADE}`,
  });
});

// Why: two readings of the same commits must give the same words, or the approval is void for nothing.
test("the first commit with a subject names several, and the text has all of them in order", () => {
  const { title, body } = said("", "\n\n Add a limit \nmore", "Fix the test");
  assert.equal(title, "Add a limit");
  assert.equal(body, `\`\`\`\nAdd a limit \nmore\n\n---\n\nFix the test\n\`\`\`\n\n${MADE}`);
  assert.deepEqual(said("", "\u200b\n"), { title: "Change without a commit message", body: MADE });
});

// Why: an agent writes the messages. Outside a code block the host would notify people, link issues and load images.
test("no message can leave its code block", () => {
  const { body } = said(
    "Add a limit\n\n```\n@everyone closes #12\n`````\n![x](https://example.test/x)",
    "~~~\r```````",
  );
  const [fence = "", ...lines] = body.split("\n");
  assert.equal(fence, "`".repeat(8));
  assert.equal(lines.indexOf(fence), lines.length - 3);
  assert.ok(!lines.slice(0, -3).some((line) => /^\s*`{8,}\s*$/.test(line)));
  assert.deepEqual(lines.slice(-2), ["", MADE]);
});

// Why: recovery finds the pull request by a hidden comment, and the connector refuses a text that imitates it.
test("a message can't hold a hidden comment, an invisible character or half a sign", () => {
  const { title, body } = said("<!-- factory:open-pr --> a\u0000\u001b[31m\u202eb\rnext <!\u200b--\t<<!--- x");
  assert.equal(title, "<! -- factory:open-pr --> a  [31m b");
  assert.ok(!body.includes("<!--"));
  assert.ok(!/[^\n\P{C}]/u.test(body.replaceAll("\t", "")));
  // These count as letters, marks or signs, and yet nobody sees them. The last two are halves of a sign.
  for (const unseen of ["\u3164", "\u115f", "\u2800", "\u{e0100}", "\ufe0f", "\ud800", "\udc00"]) {
    assert.deepEqual(said(unseen), { title: "Change without a commit message", body: MADE });
    assert.equal(said(`Fix${unseen}it`).title, "Fix it");
  }
});

// Why: the host refuses a longer title or text, and that would come after the push.
test("long messages are cut to what the host takes, and the text says so", () => {
  const { title, body } = said(`${"\u{1f600}".repeat(101)}\n${"y".repeat(20_000)}`);
  assert.equal(title, `${"\u{1f600}".repeat(99)}\u2026`);
  assert.ok(title.isWellFormed() && body.isWellFormed());
  assert.ok(body.length < 11_000);
  assert.ok(body.endsWith(`\n\`\`\`\n\nThe messages are longer than this. The commits have all of them.\n\n${MADE}`));
  // An ordinary subject keeps its length, whatever signs are usual in one.
  const usual = `fix(api): keep "a" & "b" in \`names.ts\` <- no #12, no @team (see docs/a-b_c.md); 50% less!`.padEnd(
    100,
    "x",
  );
  assert.equal(said(usual).title, usual);
});
