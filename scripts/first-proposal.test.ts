import { describe, expect, it } from "bun:test";
import { githubCodeHost } from "../packages/connectors/github/src/index.ts";
import { pullRequestText } from "../packages/features/broker/src/activities/index.ts";

const branch = "factory/item";

describe("first proposal", () => {
  // Why: the host refuses a longer title only after the push. A text that fills the owner's card can't be approved at all.
  it("no sign makes the escaped title or text too long for the host or for the card", async () => {
    const host = githubCodeHost({
      gh: {
        hostname: "github.com",
        account: "owner",
        allowedRepos: [],
        exec: async () => {
          throw Error("unexpected gh");
        },
      },
      gitExec: async () => {
        throw Error("unexpected git");
      },
      transport: async () => {
        throw Error("unexpected HTTP");
      },
    });
    const effect = {
      effectClass: "open_pr",
      targetRef: "pr",
      audience: "a",
      reach: "outside",
      shipping: false,
    } as const;
    const facts = { triggersExecutor: "no", factsRevision: "f", checkedAt: "2026-01-01T00:00:00.000Z" } as const;
    const signs = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index));
    for (const sign of [...signs, "@a", "://", "www.a", "gh-1", "`a", "``\n", "\u{1f600}", "a\n"]) {
      const { title, body } = pullRequestText([{ id: "1", message: `a${sign.repeat(20_000)}` }]);
      const rendered = host.render({
        destination: { ...effect, ...facts },
        proposerLabels: { untrusted: true, sensitive: true },
        payload: { kind: "pr", head: branch, base: "main", title, body },
      });
      if (!rendered.ok) expect.unreachable();
      if (!(rendered.value.title.length <= 256)) expect.unreachable(`title of ${sign}`);
      // The card shows the text in quotes. A third of its 65,536 characters leaves room for the commits and files.
      if (!(JSON.stringify(rendered.value.body).length <= 21_845)) expect.unreachable(`text of ${sign}`);
    }
  });
});
