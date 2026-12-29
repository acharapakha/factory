import { describe, expect, it } from "bun:test";
import { pullRequestText } from "@acharapakha/factory-features/broker/activities";

const said = (...messages: string[]) =>
  pullRequestText(messages.map((message, index) => ({ id: `${index}`, message })));
const MADE = "This change was made by the factory.";
const summary = (words: string) => `## Summary\n\n> ${words}\n\n${MADE}`;

describe("request text", () => {
  // A correction describes the final change, even if an earlier commit said the opposite.
  it("the first subject names the change and the final body explains it", () => {
    expect(
      said(
        "",
        "Keep empty names\n\nAn empty name is valid.",
        "Refuse them\n\nA blank line was stored.\nWe now refuse empty names.",
      ),
    ).toStrictEqual({
      title: "Keep empty names",
      body: summary("A blank line was stored.\n> We now refuse empty names."),
    });
    expect(said("Add a limit").body).toBe(summary("Add a limit"));
    expect(said("Fix\n\nSee /home/agent/private").body).toBe(summary("`[private` path withheld]"));
  });

  it("titles keep visible signs beside the issue number and name without making references", () => {
    expect(said("Read issue #12 with @team").title).toBe("Read issue ＃12 with ＠team");
  });

  it("repository paths and web addresses stay readable, including in file names", () => {
    const subject = "Fix src/users/auth.ts and app/home/page.tsx";
    const { title, body } = pullRequestText(
      [{ id: "a", message: `${subject}\n\nSee https://example.org/users/list` }],
      {
        files: [{ path: "tests/users/auth.ts", status: "added", additions: 1, deletions: 0, binary: false }],
      },
    );
    expect(title).toBe(subject);
    expect(body).toMatch(/See `https:\/\/example.org\/users\/list`/);
    expect(body.includes("- `tests/users/auth.ts` +1 -0")).toBeTruthy();
  });

  it("escaped and encoded home paths are private too", () => {
    for (const root of ["%2fUsers%2F", "%2Fhome%2f", "file:///home/", "\\/home\\/", "C:\\Users\\", "~/"]) {
      expect(said(`See ${root}agent`).body).toBe(summary("`[private` path withheld]"));
    }
  });

  it("emoji shortcodes stay text in titles and summaries", () => {
    const { title, body } = said("Keep :octocat: :+1: :heavy_check_mark: 🚀");
    expect(title).toBe("Keep : octocat: : +1: : heavy_check_mark: 🚀");
    expect(body).toBe(summary("Keep `:octocat:` `:+1:` `:heavy_check_mark:` 🚀"));
  });

  it("the title cannot link a commit even at the length limit", () => {
    const id = "0123456789abcdef0123456789abcdef01234567";
    expect(said(`1234567 ${"x".repeat(81)} abcdef01suffix`).title).not.toMatch(/[0-9a-f]{7}/i);
    for (const start of ["See ", "See ".padEnd(90, " ")]) {
      const { title } = said(`${start}abcdef0 ${id}`);
      expect(title).not.toMatch(/[0-9a-f]{7}/i);
      expect(title.length <= 100 && title.startsWith(`${start}abcdef`)).toBeTruthy();
    }
  });

  it("ordinary punctuation and the writer's code spans leave the surrounding prose readable", () => {
    const approval =
      "The approval loop approved a change whose pull request had a failed check. It now asks `gh` for the checks first and leaves the card to a person (see `checkHead` in `approve-loop.mts`).";
    const bundle =
      "Constant strings over 4,096 characters broke the bundle check. PLAN_RULES is now a list of two parts; nothing joins them in the source.";
    for (const line of [approval, bundle, 'Re-check [read/write]: "x + y = 50%" with `git diff`.']) {
      expect(said(line).body).toBe(summary(line));
    }
  });

  it("only words that could notify, link or change the formatting need quoting", () => {
    const id = "0123456789abcdef0123456789abcdef01234567";
    expect(
      said(`The log says @someone fixes #12 via https://example.com and shows <img src=x> with **bold** at ${id}`).body,
    ).toBe(
      summary(
        `The log says \`@someone\` fixes \`#12\` via \`https://example.com\` and shows \`<img\` \`src=x>\` with \`**bold**\` at \`${id}\``,
      ),
    );
    expect(said("See GH-12 or owner/repo#12 and mail name@example.org").body).toBe(
      summary("See `GH-12` or `owner/repo#12` and mail `name@example.org`"),
    );
  });

  it("paragraphs and simple bullets stay in the quote and stop at six lines", () => {
    const { body } = said("Fix\n\nA change.\n\n- Run `git diff`\n- See #12\n- Read /home/agent/private\n- Done\nExtra");
    expect(body).toBe(
      `## Summary\n\n> A change.\n>\n> - Run \`git diff\`\n> - See \`#12\`\n> \`[private\` path withheld]\n> - Done\n\nThe summary was shortened.\n\n${MADE}`,
    );
  });

  it("an escaped closing bracket cannot start a link definition across lines", () => {
    const { body } = said("Fix\n\n[foo \\]\nbar]: /org/repo/issues/12\nSee [foo \\] bar]");
    expect(body).toBe(summary("`[foo` `\\]`\n> bar]: /org/repo/issues/12\n> See [foo `\\]` bar]"));
  });

  it("no line can open another block or smuggle a link out of a code span", () => {
    expect(said("Fix\n\n```\r## Evidence\n> more\n1. first\n- - nested\n![x](https://example.test/x)<img>").body).toBe(
      summary(
        "```` ``` ````\n> `##` Evidence\n> `>` more\n> `1.` first\n> - `-` nested\n> `![x](https://example.test/x)<img>`",
      ),
    );
    expect(said("Fix\n\na | b\n--- | ---\n===\n+ list\n- [x] task\nSee [this one](there)").body).toBe(
      summary("a `|` b\n> `---` `|` ---\n> `===`\n> `+` list\n> - `[x]` task\n> See [this `one](there)`"),
    );
    // A link definition is parsed before the apparent inline code.
    expect(said("[see `here]: target`").body).toBe(summary("`[see` `here]: target`"));
    expect(said("- [ ] task").body).toBe(summary("- `[` ] task"));
  });

  // The file list and the warnings describe the whole diff even when the list is cut.
  it("a database change beyond the first ten files still explains the danger", () => {
    const paths = [...Array.from({ length: 10 }, (_, n) => `file${n}`), "change.sql"];
    const { body } = pullRequestText([{ id: "a", message: "Change files" }], {
      files: paths.map((path) => ({ path, status: "added", additions: 2, deletions: 0, binary: false })),
      critical: { files: paths.map((path) => ({ path, change: "added" })), paths: [] },
    });
    expect(body.match(/^- `file/gm)?.length).toBe(10);
    expect(body.includes("- `file9` +2 -0\n- and 1 more")).toBeTruthy();
    expect(body).not.toMatch(/change.sql/);
    expect(body).toMatch(/## Merge Danger\n\nCritical.*data is stored/s);
  });

  // Why: recovery finds the pull request by a hidden comment, and the connector refuses a text that imitates it.
  it("a message can't hold a hidden comment, an invisible character or half a sign", () => {
    const { title, body } = said("<!-- factory:open-pr --> a\u0000\u001b[31m\u202eb\rnext <!\u200b--\t<<!--- x");
    expect(title).toBe("<! -- factory:open-pr --> a  [31m b");
    expect(!body.includes("<!--")).toBeTruthy();
    expect(!/[^\n\P{C}]/u.test(body.replaceAll("\t", ""))).toBeTruthy();
    // These count as letters, marks or signs, and yet nobody sees them. The last two are halves of a sign.
    for (const unseen of ["\u3164", "\u115f", "\u2800", "\u{e0100}", "\ufe0f", "\ud800", "\udc00"]) {
      expect(said(unseen)).toStrictEqual({
        title: "Change without a commit message",
        body: summary("Change without a commit message"),
      });
      expect(said(`Fix${unseen}it`).title).toBe("Fix it");
    }
  });

  // Why: the host refuses a longer title or text, and that would come after the push.
  it("long messages are cut to what the host takes, and the text says so", () => {
    const { title, body } = said(`${"\u{1f600}".repeat(101)}\n${"y".repeat(20_000)}`);
    expect(title).toBe(`${"\u{1f600}".repeat(99)}\u2026`);
    expect(title.isWellFormed() && body.isWellFormed()).toBeTruthy();
    expect(body.length < 11_000).toBeTruthy();
    expect(body.endsWith(`\n\nThe summary was shortened.\n\n${MADE}`)).toBeTruthy();
    // An ordinary subject keeps its length, whatever signs are usual in one.
    const usual = `fix(api): keep "a" & "b" in \`names.ts\` <- no names, no team (see docs/a-b_c.md); 50% less!`.padEnd(
      100,
      "x",
    );
    expect(said(usual).title).toBe(usual);
  });
});
