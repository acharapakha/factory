import assert from "node:assert/strict";
import { test } from "node:test";
import { pullRequestText } from "@acharapakha/factory-features/broker/activities";

const said = (...messages: string[]) =>
  pullRequestText(messages.map((message, index) => ({ id: `${index}`, message })));
const MADE = "This change was made by the factory.";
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
      body: summary("A blank line was stored.\n> We now refuse empty names."),
    },
  );
  assert.equal(said("Add a limit").body, summary("Add a limit"));
  assert.equal(said("Fix\n\nSee /home/agent/private").body, summary("`[private` path withheld]"));
});

test("titles keep visible signs beside the issue number and name without making references", () => {
  assert.equal(said("Read issue #12 with @team").title, "Read issue ＃12 with ＠team");
});

test("repository paths and web addresses stay readable, including in file names", () => {
  const subject = "Fix src/users/auth.ts and app/home/page.tsx";
  const { title, body } = pullRequestText([{ id: "a", message: `${subject}\n\nSee https://example.org/users/list` }], {
    files: [{ path: "tests/users/auth.ts", status: "added", additions: 1, deletions: 0, binary: false }],
  });
  assert.equal(title, subject);
  assert.match(body, /See `https:\/\/example.org\/users\/list`/);
  assert.ok(body.includes("- `tests/users/auth.ts` +1 -0"));
});

test("escaped and encoded home paths are private too", () => {
  for (const root of ["%2fUsers%2F", "%2Fhome%2f", "file:///home/", "\\/home\\/", "C:\\Users\\", "~/"]) {
    assert.equal(said(`See ${root}agent`).body, summary("`[private` path withheld]"));
  }
});

test("emoji shortcodes stay text in titles and summaries", () => {
  const { title, body } = said("Keep :octocat: :+1: :heavy_check_mark: 🚀");
  assert.equal(title, "Keep : octocat: : +1: : heavy_check_mark: 🚀");
  assert.equal(body, summary("Keep `:octocat:` `:+1:` `:heavy_check_mark:` 🚀"));
});

test("the title cannot link a commit even at the length limit", () => {
  const id = "0123456789abcdef0123456789abcdef01234567";
  assert.doesNotMatch(said(`1234567 ${"x".repeat(81)} abcdef01suffix`).title, /[0-9a-f]{7}/i);
  for (const start of ["See ", "See ".padEnd(90, " ")]) {
    const { title } = said(`${start}abcdef0 ${id}`);
    assert.doesNotMatch(title, /[0-9a-f]{7}/i);
    assert.ok(title.length <= 100 && title.startsWith(`${start}abcdef`));
  }
});

test("ordinary punctuation and the writer's code spans leave the surrounding prose readable", () => {
  const approval =
    "The approval loop approved a change whose pull request had a failed check. It now asks `gh` for the checks first and leaves the card to a person (see `checkHead` in `approve-loop.mts`).";
  const bundle =
    "Constant strings over 4,096 characters broke the bundle check. PLAN_RULES is now a list of two parts; nothing joins them in the source.";
  for (const line of [approval, bundle, 'Re-check [read/write]: "x + y = 50%" with `git diff`.']) {
    assert.equal(said(line).body, summary(line));
  }
});

test("only words that could notify, link or change the formatting need quoting", () => {
  const id = "0123456789abcdef0123456789abcdef01234567";
  assert.equal(
    said(`The log says @someone fixes #12 via https://example.com and shows <img src=x> with **bold** at ${id}`).body,
    summary(
      `The log says \`@someone\` fixes \`#12\` via \`https://example.com\` and shows \`<img\` \`src=x>\` with \`**bold**\` at \`${id}\``,
    ),
  );
  assert.equal(
    said("See GH-12 or owner/repo#12 and mail name@example.org").body,
    summary("See `GH-12` or `owner/repo#12` and mail `name@example.org`"),
  );
});

test("paragraphs and simple bullets stay in the quote and stop at six lines", () => {
  const { body } = said("Fix\n\nA change.\n\n- Run `git diff`\n- See #12\n- Read /home/agent/private\n- Done\nExtra");
  assert.equal(
    body,
    `## Summary\n\n> A change.\n>\n> - Run \`git diff\`\n> - See \`#12\`\n> \`[private\` path withheld]\n> - Done\n\nThe summary was shortened.\n\n${MADE}`,
  );
});

test("the last commit’s sections lead the pull request in writer order", () => {
  const sections = [
    "## Motivation",
    "",
    "The writer needs room to explain the change.",
    "",
    "## Scope",
    "",
    "- Broker",
    "  - Format the text",
    "- Session",
    "",
    "1. Read the commit",
    "   1. Find its sections",
    "2. Format the pull request",
    "",
    "```mermaid",
    "flowchart LR",
    '  Writer["request-text.ts"] -.yes.-> Broker["execute.ts"]',
    '  Broker --> Report["1.5 links"]',
    "```",
  ].join("\n");
  const { body } = pullRequestText(
    [
      { id: "a", message: "Format requests\n\n## Earlier\n\nOld text." },
      { id: "b", message: `Finish formatting\n\n${sections}` },
    ],
    { files: [{ path: "format.ts", status: "added", additions: 2, deletions: 0, binary: false }] },
  );
  assert.equal(body, `${sections}\n\n## Summary\n\n- \`format.ts\` +2 -0\n\n${MADE}`);
});

test("section text is inert and diagrams with active markup become plain code", () => {
  for (const unsafe of [
    "click A callback",
    "A[https://example.test]",
    'A@{ img: "/image" }',
    "sequenceDiagram\nparticipant A\nlink A: Details @ /details",
    'sequenceDiagram\nparticipant A\nlinks A: {"Details": "/details"}',
    'A["`[Details](/details)`"]',
    "%%{init: {}}%%",
    "A[<b>Label</b>]",
  ]) {
    const { body } = said(
      `Fix\n\n## Scope\n\n@team #12 <img> https://example.test\nSee /home/agent/private\n\n\`\`\`mermaid\n${unsafe}\n\`\`\``,
    );
    assert.ok(body.startsWith("## Scope\n\n`@team` `#12` `<img>` `https://example.test`\n`[private` path withheld]"));
    assert.match(body, /\n```text\n/);
    assert.ok(body.includes(`\n${unsafe}\n`));
    assert.doesNotMatch(body, /```mermaid/);
  }
  const { body } = said("Fix\n\n## Scope\n\n```mermaid\nA[/home/agent/private]\n```");
  assert.ok(body.includes("```text\n[private path withheld]\n```"));
  assert.doesNotMatch(body, /\/home\/agent/);
});

test("section limits cut before a whole diagram and report the cut", () => {
  for (const diagram of ["  A --> B\n".repeat(80), `  A["${"x".repeat(6_000)}"]\n`]) {
    const { body } = said(`Fix\n\n## Scope\n\nKeep this.\n\n\`\`\`mermaid\n${diagram}\`\`\`\n\nOmit this.`);
    assert.ok(body.startsWith("## Scope\n\nKeep this.\n\nThe summary was shortened."));
    assert.doesNotMatch(body, /```|Omit this/);
    assert.ok(body.endsWith(`## Summary\n\n${MADE}`));
  }
});

test("an escaped closing bracket cannot start a link definition across lines", () => {
  const { body } = said("Fix\n\n[foo \\]\nbar]: /org/repo/issues/12\nSee [foo \\] bar]");
  assert.equal(body, summary("`[foo` `\\]`\n> bar]: /org/repo/issues/12\n> See [foo `\\]` bar]"));
});

test("no line can open another block or smuggle a link out of a code span", () => {
  assert.equal(
    said("Fix\n\n```\r## Evidence\n> more\n1. first\n- - nested\n![x](https://example.test/x)<img>").body,
    summary(
      "```` ``` ````\n> `##` Evidence\n> `>` more\n> `1.` first\n> - `-` nested\n> `![x](https://example.test/x)<img>`",
    ),
  );
  assert.equal(
    said("Fix\n\na | b\n--- | ---\n===\n+ list\n- [x] task\nSee [this one](there)").body,
    summary("a `|` b\n> `---` `|` ---\n> `===`\n> `+` list\n> - `[x]` task\n> See [this `one](there)`"),
  );
  // A link definition is parsed before the apparent inline code.
  assert.equal(said("[see `here]: target`").body, summary("`[see` `here]: target`"));
  assert.equal(said("- [ ] task").body, summary("- `[` ] task"));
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
