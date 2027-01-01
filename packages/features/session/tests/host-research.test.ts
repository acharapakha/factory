import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateItemId } from "@acharapakha/factory-contracts";
import { readResearchResult, readStageResult } from "@acharapakha/factory-contracts/digest";
import { err } from "@acharapakha/factory-contracts/kernel";
import { closeHostFixtures, execution, fixtureHost, hash, lookup, secondEmail, teardown } from "./host-fixture.ts";

const body = { summary: "One reader", questions: ["Which source?"], directions: ["Trace calls", "Read logs"] };
const decidedBody = {
  summary: "The ticket fixes the duration syntax.",
  direction: "Extend the existing CLI duration parser to accept seconds and minutes.",
  reason: "The ticket specifies both the units and the invalid-input error text.",
};

function researcher(last: string) {
  const f = fixtureHost();
  const itemId = "item";
  if (!validateItemId(itemId)) expect.unreachable();
  f.state.head = "a".repeat(40);
  f.launch.workspace = { repository: "repo", baseRevision: f.state.head };
  f.launch.research = { kind: "brief", itemId, traversalId: "visit" };
  f.state.reply = last;
  return f;
}

describe("host research", () => {
  afterEach(closeHostFixtures);
  // A researcher may report progress but still cannot read or write evidence.
  it("a researcher gets only checkpoint and can finish without calling it", async () => {
    const f = researcher(JSON.stringify(body));
    const read = f.options.readLaunch;
    f.options.factoryTools = ["checkpoint", "record_evidence"];
    f.options.readLaunch = async (receipt) => ({ ...(await read(receipt)), factoryTools: f.options.factoryTools });
    const host = await f.open();
    await host.ready();
    if ((await host.run(execution)).variant !== "completed") expect.unreachable();
    expect(f.specs[0]?.tools).toStrictEqual([
      "mcp__factory__checkpoint",
      "mcp__sandbox__read_file",
      "mcp__sandbox__search",
      "mcp__sandbox__handoff",
    ]);
    await host.end();
  });

  it("a plan brief seals a decided direction or a real fork, while ordinary research requires a brief", async () => {
    const decidedPlan = researcher(JSON.stringify(decidedBody));
    if (!decidedPlan.launch.research) expect.unreachable();
    decidedPlan.launch.research = { ...decidedPlan.launch.research, plan: true };
    const decidedHost = await decidedPlan.open();
    await decidedHost.ready();
    if ((await decidedHost.run(execution)).variant !== "completed") expect.unreachable();
    const decidedText = decidedPlan.kept[0] ?? "";
    const decidedBytes = Buffer.from(decidedText);
    const decided = readStageResult(decidedBytes, hash(decidedText));
    expect(decided).toMatchObject({ kind: "direction", body: decidedBody });
    expect(readResearchResult(decidedBytes, hash(decidedText))).toBeUndefined();
    await decidedHost.end();

    const forkPlan = researcher(JSON.stringify(body));
    if (!forkPlan.launch.research) expect.unreachable();
    forkPlan.launch.research = { ...forkPlan.launch.research, plan: true };
    const forkHost = await forkPlan.open();
    await forkHost.ready();
    if ((await forkHost.run(execution)).variant !== "completed") expect.unreachable();
    const forkText = forkPlan.kept[0] ?? "";
    expect(readResearchResult(Buffer.from(forkText), hash(forkText))).toMatchObject({ kind: "brief", body });
    await forkHost.end();

    for (const [plan, reply] of [
      [false, JSON.stringify(decidedBody)],
      [true, JSON.stringify({ ...body, directions: ["Only step one"] })],
      [true, JSON.stringify({ ...decidedBody, directions: body.directions })],
    ] as const) {
      const f = researcher(reply);
      if (plan && f.launch.research) f.launch.research = { ...f.launch.research, plan: true };
      const host = await f.open();
      await host.ready();
      await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
      const found = await host.read();
      if (found.variant !== "found" || found.loss?.reason !== "invalid_brief") expect.unreachable();
      expect(f.kept).toStrictEqual([]);
    }
  });

  // Why: an altered pointer in a recovered journal could substitute another valid brief.
  it("host recovery rejects a changed result digest", async () => {
    const f = researcher(JSON.stringify(body));
    const host = await f.open();
    await host.ready();
    const result = await host.run(execution);
    if (result.variant !== "completed") expect.unreachable();
    const path = join(f.root, `${result.journalRef}.json`);
    const original = readFileSync(path, "utf8");
    writeFileSync(path, original.replace(hash(f.kept[0] ?? ""), hash("changed")));
    await expect(host.read()).rejects.toMatchObject({ type: "journal_invalid" });
  });

  // Why: quoted JSON may conceal a protected value or pattern from a scan of the agent's raw text.
  for (const [reason, last] of [
    ["invalid_brief", JSON.stringify({ ...body, questions: [] })],
    ["protected_value_shown", JSON.stringify({ ...body, summary: secondEmail }).replace("@", "\\u0040")],
    ["brief_withheld", JSON.stringify({ ...body, summary: "private-pattern" }).replace("-", "\\u002d")],
  ] as const)
    it(`research withholds the whole result on ${reason}`, async () => {
      const f = researcher(last);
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
      await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
      const found = await host.read();
      if (!(found.variant === "found")) expect.unreachable();
      if (found.loss?.reason !== reason) expect.unreachable();
      expect([...f.kept, ...f.released]).toStrictEqual([]);
    });

  // Even a correctly sealed test from another traversal must never reach the runner.
  it("only the current sealed source reaches the reproduction runner", async () => {
    const test = { path: "tests/sum.test.mjs", source: "sample test source\n" };
    const f = researcher(JSON.stringify(test));
    let blocked = Promise.withResolvers<void>();
    let resume = Promise.withResolvers<void>();
    f.options.pause = async () => {
      blocked.resolve();
      await resume.promise;
    };
    const itemId = "item";
    if (!validateItemId(itemId)) expect.unreachable();
    f.launch.research = { kind: "test", itemId, traversalId: "visit" };
    const seen: unknown[] = [];
    f.options.reproduction = {
      read: async () => Buffer.from(f.kept[0] ?? ""),
      open: async () => ({
        async red(base, file) {
          seen.push([base, file.path, file.digest, Buffer.from(file.bytes).toString()]);
          return { kind: "refused", reason: "already_passes" };
        },
        green: async () => expect.unreachable(),
      }),
    };
    const host = await f.open();
    await host.ready();
    await host.run(execution);
    await host.end();
    const resultDigest = hash(f.kept[0] ?? expect.unreachable());
    const request = {
      hostId: f.options.hostId,
      projectId: f.receipt.projectId,
      itemId,
      traversalId: "visit",
      resultDigest,
      repository: "repo",
    };
    const reproduce = host.calls["session.reproduce.v1"];
    if ((await reproduce({ ...request, traversalId: "old" })).outcome.variant !== "refused") expect.unreachable();
    expect(await reproduce(request)).toStrictEqual({
      resultDigest,
      outcome: { variant: "refused", reason: "already_passes" },
    });
    expect(seen).toStrictEqual([[f.state.head, test.path, hash(test.source), test.source]]);

    // A refusal would end the ticket, so the test waits for the place of another run. What that run could not clean up
    // is not in the way.
    Object.assign(f.receipt, lookup.fence);
    await host.ready();
    const waiting = reproduce(request);
    await blocked.promise;
    if (seen.length !== 1) expect.unreachable();
    const removal = Promise.withResolvers<void>();
    f.options.workspace.remove = async () => {
      await removal.promise;
      return err({ kind: "io", code: "EBUSY" });
    };
    const failed = expect(
      host.calls["session.teardown.v1"]({ ...teardown, fence: lookup.fence }),
    ).rejects.toMatchObject({
      type: "cleanup_failed",
    });
    // Let the host check for space again while cleanup is still blocked.
    blocked = Promise.withResolvers<void>();
    resume.resolve();
    resume = Promise.withResolvers<void>();
    await blocked.promise;
    expect(seen.length, "the sandbox was still being removed").toBe(1);
    removal.resolve();
    await failed;
    resume.resolve();
    expect((await waiting).outcome).toStrictEqual({ variant: "refused", reason: "already_passes" });
    expect<unknown>(seen.length).toBe(2);
  });
});
