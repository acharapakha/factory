import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { execution, fixtureHost, hash, secondEmail } from "./host-fixture.ts";

const body = { summary: "One reader", questions: ["Which source?"], directions: ["Trace calls", "Read logs"] };

function researcher(t: TestContext, last: string) {
  const f = fixtureHost(t);
  const itemId = "item";
  assert.ok(validateItemId(itemId));
  f.state.head = "a".repeat(40);
  f.launch.workspace = { repository: "repo", baseRevision: f.state.head };
  f.launch.research = { kind: "brief", itemId, traversalId: "visit" };
  f.state.reply = last;
  return f;
}

// Why: an altered pointer in a recovered journal could substitute another valid brief.
test("host recovery rejects a changed result digest", async (t) => {
  const f = researcher(t, JSON.stringify(body));
  const host = await f.open();
  await host.ready();
  const result = await host.run(execution);
  assert.equal(result.variant, "completed");
  const path = join(f.root, `${result.journalRef}.json`);
  const original = readFileSync(path, "utf8");
  writeFileSync(path, original.replace(hash(f.kept[0] ?? ""), hash("changed")));
  await assert.rejects(host.read(), { type: "journal_invalid" });
});

// Why: quoted JSON may conceal a protected value or pattern from a scan of the agent's raw text.
for (const [reason, last] of [
  ["invalid_brief", JSON.stringify({ ...body, questions: [] })],
  ["protected_value_shown", JSON.stringify({ ...body, summary: secondEmail }).replace("@", "\\u0040")],
  ["brief_withheld", JSON.stringify({ ...body, summary: "private-pattern" }).replace("-", "\\u002d")],
] as const)
  test(`research withholds the whole result on ${reason}`, async (t) => {
    const f = researcher(t, last);
    const output = f.options.output;
    f.options.output = (receipt) => ({
      ...output(receipt),
      scanner: {
        scan: async (bytes) => ({
          ok: true,
          value: Buffer.from(bytes).toString().split("\n").includes("private-pattern")
            ? [{ kind: "rule", rule: "private", startLine: 1, startColumn: 1, endLine: 1, endColumn: 15 }]
            : [],
        }),
      },
    });
    const host = await f.open();
    await host.ready();
    await assert.rejects(host.run(execution), { type: "turn_lost" });
    const found = await host.read();
    assert.ok(found.variant === "found");
    assert.equal(found.loss?.reason, reason);
    assert.deepEqual([...f.kept, ...f.released], []);
  });
