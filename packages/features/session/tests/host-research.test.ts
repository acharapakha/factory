import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { validateItemId } from "@acharapakha/factory-contracts";
import { err } from "@acharapakha/factory-contracts/kernel";
import { execution, fixtureHost, hash, lookup, secondEmail, teardown } from "./host-fixture.ts";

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

// A researcher may report progress but still cannot read or write evidence.
test("a researcher gets only checkpoint and can finish without calling it", async (t) => {
  const f = researcher(t, JSON.stringify(body));
  const read = f.options.readLaunch;
  f.options.factoryTools = ["checkpoint", "record_evidence"];
  f.options.readLaunch = async (receipt) => ({ ...(await read(receipt)), factoryTools: f.options.factoryTools });
  const host = await f.open();
  await host.ready();
  assert.equal((await host.run(execution)).variant, "completed");
  assert.deepEqual(f.specs[0]?.tools, ["mcp__factory__checkpoint", "mcp__sandbox__read_file", "mcp__sandbox__search"]);
  await host.end();
});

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

// Even a correctly sealed test from another traversal must never reach the runner.
test("only the current sealed source reaches the reproduction runner", async (t) => {
  const test = { path: "tests/sum.test.mjs", source: "sample test source\n" };
  const f = researcher(t, JSON.stringify(test));
  const itemId = "item";
  assert.ok(validateItemId(itemId));
  f.launch.research = { kind: "test", itemId, traversalId: "visit" };
  const seen: unknown[] = [];
  f.options.reproduction = {
    read: async () => Buffer.from(f.kept[0] ?? ""),
    open: async () => ({
      async red(base, file) {
        seen.push([base, file.path, file.digest, Buffer.from(file.bytes).toString()]);
        return { kind: "refused", reason: "already_passes" };
      },
      green: async () => assert.fail(),
    }),
  };
  const host = await f.open();
  await host.ready();
  await host.run(execution);
  await host.end();
  const resultDigest = hash(f.kept[0] ?? assert.fail());
  const request = {
    hostId: f.options.hostId,
    projectId: f.receipt.projectId,
    itemId,
    traversalId: "visit",
    resultDigest,
    repository: "repo",
  };
  const reproduce = host.calls["session.reproduce.v1"];
  assert.equal((await reproduce({ ...request, traversalId: "old" })).outcome.variant, "refused");
  assert.deepEqual(await reproduce(request), {
    resultDigest,
    outcome: { variant: "refused", reason: "already_passes" },
  });
  assert.deepEqual(seen, [[f.state.head, test.path, hash(test.source), test.source]]);

  // A refusal would end the ticket, so the test waits for the place of another run. What that run could not clean up
  // is not in the way.
  Object.assign(f.receipt, lookup.fence);
  await host.ready();
  const waiting = reproduce(request);
  await pause(50);
  assert.equal(seen.length, 1);
  const removal = Promise.withResolvers<void>();
  f.options.workspace.remove = async () => {
    await removal.promise;
    return err({ kind: "io", code: "EBUSY" });
  };
  const failed = assert.rejects(host.calls["session.teardown.v1"]({ ...teardown, fence: lookup.fence }), {
    type: "cleanup_failed",
  });
  // Longer than the host's own pause between two looks.
  await pause(700);
  assert.equal(seen.length, 1, "the sandbox was still being removed");
  removal.resolve();
  await failed;
  assert.deepEqual((await waiting).outcome, { variant: "refused", reason: "already_passes" });
  assert.equal(seen.length, 2);
});
