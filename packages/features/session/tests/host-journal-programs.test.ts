import "@acharapakha/factory-testkit-processes";
import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { closeHostFixtures, execution, fixtureHost, lookup, teardown } from "./host-fixture.ts";

const measurement = {
  type: "usage",
  inputTokens: 10,
  cachedTokens: 7,
  cacheWriteTokens: 2,
  outputTokens: 2,
  quality: "exact",
} as const;
const counts = {
  runId: execution.fence.runId,
  generation: execution.fence.generation,
  turn: execution.logicalTurn.logicalTurnSeq,
  newInputTokens: 3,
  cacheWriteTokens: 2,
  cachedInputTokens: 7,
  outputTokens: 2,
};
const terminal = { type: "turn.completed", stopReason: "end" } as const;

function measuredTurn(f: ReturnType<typeof fixtureHost>) {
  f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
    yield measurement;
    yield terminal;
  };
}

function leftBehind(f: ReturnType<typeof fixtureHost>, operationId: string) {
  const item = { operationId, projectId: f.options.projectId, name: "old", labels: {}, createdAtMs: 0 };
  f.options.containers.listManaged = async () =>
    ok({
      containers: [{ ...item, id: "sandbox", kind: "sandbox" }],
      networks: [{ ...item, id: "network", kind: "sandbox-network" }],
    });
}

type Phase = "started" | "completed";

async function withPausedTurn(phase: Phase, inspect: (root: string) => Promise<void>) {
  const f = fixtureHost();
  const reached = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<true>();
  f.options.used = () => {
    if (phase === "completed") reached.resolve();
    return resume.promise;
  };
  if (phase === "completed") measuredTurn(f);
  else
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      yield measurement;
      reached.resolve();
      await resume.promise;
      yield terminal;
    };
  const host = await f.open();
  await host.ready();
  const turn = host.run(execution);
  try {
    await Promise.race([reached.promise, turn.then(() => expect.unreachable("turn finished before the checkpoint"))]);
    await inspect(f.root);
  } finally {
    resume.resolve(true);
    await turn;
    await host.end();
  }
}

describe("host journal programs", () => {
  afterEach(closeHostFixtures);
  it("a failed crash-test child leaves the parent folder alone and runs only its own test", async () => {
    const parent = fixtureHost();
    const before = (await fs.readdir(parent.root)).sort();
    const failure = new Error("stopped before the turn");
    const scenario = async () => {
      fixtureHost(parent.root);
      throw failure;
    };
    await expect(scenario()).rejects.toBe(failure);
    expect((await fs.stat(parent.root)).isDirectory()).toBe(true);
    expect((await fs.readdir(parent.root)).sort()).toStrictEqual(before);
    expect(parent.steps).toStrictEqual([]);
  });

  // Recovery must still empty the folders after the agent's container is proved gone.
  it("a killed host leaves both failed removals for the next worker before provision", async () => {
    const original = fixtureHost();
    const host = await original.open();
    await host.ready();
    const operationId = original.sandboxes[0]?.operationId;
    if (!operationId) expect.unreachable();
    leftBehind(original, operationId);
    original.options.containers.remove = async () => err({ kind: "unavailable", reason: "busy" });
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    Object.assign(original.receipt, lookup.fence);
    const refused = await host.calls["session.provision.v1"](original.receipt);
    expect(refused.variant).toBe("provision_failed");
    expect(original.errors).toStrictEqual(["container_remove_failed", "container_remove_failed", "preparation_failed"]);
    expect(original.steps).toStrictEqual(["sandbox"]);

    const f = fixtureHost(original.root);
    leftBehind(f, operationId);
    const next = await f.open();
    Object.assign(f.receipt, lookup.fence);
    await next.ready();
    expect(f.steps).toStrictEqual(["remove-sandbox", "empty", "remove-empty", "network", "workspace", "sandbox"]);
    await next.calls["session.teardown.v1"]({ ...teardown, fence: lookup.fence });
  });

  it("run until the host is killed", async () => {
    await withPausedTurn("started", async (root) => {
      const reader = fixtureHost(root);
      reader.options.hostId = "read-only-host";
      const journal = await (await reader.open(false)).read();
      expect(journal.variant).toBe("found");
      if (journal.variant !== "found") expect.unreachable();
      expect(journal.phase).toBe("started");
    });
  });

  for (const phase of ["started", "completed"] as const) {
    it(`a killed host recovers counts once and keeps the ${phase} turn`, async () => {
      await withPausedTurn(phase, async (root) => {
        const f = fixtureHost(root);
        const recovered: unknown[] = [];
        f.options.used = async (used) => {
          recovered.push(used);
          return true;
        };
        const host = await f.open(false);
        const journal = await host.read();
        if (journal.variant !== "found" || journal.phase !== phase) expect.unreachable();
        if (phase === "completed") expect<unknown>(await host.run(execution)).toStrictEqual(journal.result);
        await host.retryUsage();
        expect(recovered).toStrictEqual([counts]);
        await (await f.open(false)).retryUsage();
        expect(recovered).toStrictEqual([counts]);
      });
    });
  }
});
