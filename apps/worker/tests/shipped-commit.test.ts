import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const commit = (digit: string) => digit.repeat(40);
const [base, replaced, built, read] = [commit("a"), commit("b"), commit("c"), commit("d")];

/** The storage's answers for an item that went through these stages, and the worker's own resolver over them. */
const SCRIPT = `
  import { readFileSync } from "node:fs";
  import { loadPacks } from "@acharapakha/factory-platform/packs";
  import { shipping, writesIn } from "./src/bindings/shipping.ts";
  const { workType, base, stages, joined } = JSON.parse(readFileSync(0, "utf8"));
  const { workTypes, roles } = await loadPacks();
  const read = {
    item: async () => ({ workType, route: stages.map(({ stageId }, i) => ({ stageId, traversalId: "t" + i })) }),
    intake: async () => ({
      repository: "repo",
      baseRevision: base,
      ticket: { identifier: "EX-1", objective: { labels: { uSources: [] } } },
      record: { sourceObject: { sourceObjectId: "id-1" } },
    }),
    traversalRuns: async (_item, id) => stages[Number(id.slice(1))].runs.map((run, i) => ({ runId: id + "-" + i, ...run })),
    changeSummary: async (_item, head) => ({ baseRevision: head === joined?.headRevision ? joined.baseRevision : base }),
    // The last pass is the one that ships.
    shipRecords: async () =>
      joined ? [{ request: { traversalId: ship.traversalId, number: 1 }, result: { variant: "joined" }, joined }] : [],
    runResult: async (runId) => "journal-" + runId,
  };
  const ship = { itemId: "item-1", traversalId: "t" + (stages.length - 1), stageId: "ship", requestId: "req-1" };
  const { source, reviewed } = shipping({
    projectId: "11111111-aaaa-4111-8111-000000000001",
    machineId: "machine",
    dataRoot: "/data",
    repository: {
      repoId: "repo",
      baseRef: "main",
      connectorInstanceId: "code",
      place: { hostname: "example.org", account: "example-org", repo: { owner: "example-org", name: "example" } },
    },
    workTypes,
    service: { instanceId: "local", actorId: "control", kind: "service" },
    writes: writesIn(workTypes, roles),
    criticalPaths: [],
    passthrough: false,
  });
  const review = await reviewed("item-1", "t" + (stages.length - 2), read);
  const ships = (await source(ship, read))?.headRevision ?? null;
  console.log(JSON.stringify({ ships, reviewed: review?.workspace.baseRevision ?? null }));
`;
type Run = { phase: string; headRevision: string | null };
const ended = (phase: string, headRevision: string | null = null): Run => ({ phase, headRevision });

type Stage = [stageId: string, ...runs: Run[]];
/** What an item reads and ships after these stages, and after this join of the change that ships. */
const shipped = (...stages: Stage[]) => asked(stages);
function asked(stages: Stage[], joined?: Readonly<Record<string, string>>): unknown {
  const all = [...stages, ["ship"] as const].map(([stageId, ...runs]) => ({ stageId, runs }));
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", SCRIPT], {
    cwd: new URL("../", import.meta.url),
    input: JSON.stringify({ workType: "ticket_with_review", base, stages: all, joined }),
    encoding: "utf8",
  });
  assert.ok(stdout, stderr);
  return JSON.parse(stdout);
}

// Why: a review runs between the change and its shipping. If its run counted as the last work, another commit than the
// one that was built would ship, or none. The shipped packs decide which stage writes, so they are the real ones here.
for (const [name, review] of [
  ["is given up", ended("cancelled")],
  ["fails", ended("failed")],
  ["ends well", ended("completed")],
  ["names a commit of its own", ended("completed", read)],
] as const)
  test(`the commit that was built last is the one that is read and ships when its review ${name}`, () => {
    const earlier = [
      ["implement", ended("completed", replaced)],
      ["review", ended("completed")],
    ] as const;
    assert.deepEqual(
      shipped(
        [...earlier[0]],
        [...earlier[1]],
        ["implement", ended("failed", read), ended("completed", built)],
        ["review", review],
      ),
      { ships: built, reviewed: built },
    );
  });

// Why: a later try that should have changed something and didn't must not fall back to an older commit in silence.
test("no commit is read or ships when the last work has none", () => {
  const found = shipped(
    ["implement", ended("completed", replaced)],
    ["review", ended("completed")],
    ["implement", ended("failed")],
    ["review", ended("completed")],
  );
  assert.deepEqual(found, { ships: null, reviewed: null });
});

// Why: a joined commit is made while the change ships, so no agent has read it. If the review were told that it is about
// that commit, the owner would be shown an answer about other people's work that nobody looked at.
test("a change that was joined with its target branch ships joined, and its review stays about the agent's own commit", () => {
  const [moved, joined] = [commit("e"), commit("f")];
  const stages: Stage[] = [
    ["implement", ended("completed", built)],
    ["review", ended("completed")],
  ];
  const join = { from: built, previousBase: base, baseRevision: moved, headRevision: joined, mirror: "copy" };
  assert.deepEqual(asked(stages, join), { ships: joined, reviewed: built });
});

// Why: the program could have approved under older rules before the merge waited for checks.
test("the worker rechecks owner input when a program's approval is used", () => {
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
    import { shipping } from "./src/bindings/shipping.ts";
    const { access } = shipping({ repository: { place: {} }, passthrough: true });
    const eligible = async (approver, itemId, entries) => {
      const read = {
        approval: async () => ({ approver }),
        item: async () => ({ status: "running" }),
        settingsSnapshot: async () => ({ snapshot: { policyVersion: 1 } }),
        ownerInput: async id => id === "work" ? entries : [],
      };
      return (await access({ scope: { itemId }, approval: { approvalId: "old" } }, {}, read)).approverEligible;
    };
    const program = { via: "helper" };
    const remark = [{ kind: "remark", state: "received" }];
    console.log(JSON.stringify([
      await eligible(program, "work", []),
      await eligible(program, "work", remark),
      await eligible(program, "work", [{ kind: "answer", state: "pending" }]),
      await eligible(program, undefined, []),
      await eligible({ kind: "human" }, "work", remark),
    ]));
  `,
    ],
    { cwd: new URL("../", import.meta.url), encoding: "utf8" },
  );
  assert.ok(stdout, stderr);
  assert.deepEqual(JSON.parse(stdout), [true, false, false, false, true]);
});
