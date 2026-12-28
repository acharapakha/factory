import { execFileSync } from "node:child_process";
import { test } from "node:test";

/** Asks the store for a second join. Only the storage reads are replaced, so the plans give the real operation keys. */
const SETUP = `
  import assert from "node:assert/strict";
  import { mock } from "node:test";
  import * as db from "@acharapakha/factory-platform-db";
  let read;
  mock.module("@acharapakha/factory-platform-db", { exports: { ...db, readTogether: (_, work) => work(read) } });
  const { planMerge, planPublication, planShip, shipStore } = await import("../src/activities/index.ts");
  const { base, fixture, head, stage } = await import("./fixture.ts");
  const { snapshot: { source } } = await fixture({ openPr: 17, expectedOldRevision: head });
  const plans = { ship: planShip, publication: planPublication, merge: planMerge };
  const kinds = Object.keys(plans);
  const pushed = {
    headRevision: "4".repeat(40), prNumber: 17, representationDigest: "sha256:" + "5".repeat(64), baseSha: "6".repeat(40),
  };
  const joined = {
    from: pushed.headRevision, previousBase: pushed.baseSha, baseRevision: base, headRevision: head, mirror: "item.1", pushed,
  };
  const refused = "base_moved_after_push";

  /** What the join starts with: a refusal, or the proof that it carries on. */
  async function ask(states, operationId) {
    const operations = new Map(Object.entries(states).map(([kind, state]) =>
      [plans[kind](stage, source).proposal.operationKey, { operationId: kind, state }]));
    read = {
      item: async () => ({ status: "running", route: [stage] }),
      shipRecord: async () => null,
      shipRecords: async () => [
        { request: { traversalId: stage.traversalId, number: 1, pushed: {} }, result: { variant: "joined" }, joined },
      ],
      changeSummary: async () => ({ repository: source.repository, headRevision: head, baseRevision: base }),
      effect: async ({ operationKey }) => operations.get(operationKey) ?? null,
    };
    const started = new Error("The join started");
    let proof = null;
    const store = shipStore({ projectId: stage.projectId }, {
      closeForJoin: async () => "closed now",
      join: async () => async (given) => {
        proof = given;
        throw started;
      },
    });
    const request = { ...stage, number: 2, ...(operationId && { pushed: { operationId, approvalId: "approval" } }) };
    const answer = await store.join(request).catch((error) => {
      if (error !== started) throw error;
    });
    return answer ? answer.reason : proof;
  }
`;

const run = (check: string) =>
  execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "-"], {
    cwd: import.meta.dirname,
    input: SETUP + check,
  });

// Why: a merge alone has its own operation. Looking only for the three steps would refuse to join its moved target.
test("a second join finds the operation of the joined commit, whichever steps it has", () => {
  run(`
    for (const kind of kinds) {
      assert.equal(await ask({ [kind]: "in_progress" }, kind), "closed now");
      assert.equal(await ask({ [kind]: "in_progress" }, "another"), refused);
      assert.deepEqual(await ask({ [kind]: "planned" }), pushed);
      assert.equal(await ask({ [kind]: "in_progress" }), refused);
    }
  `);
});

// Why: the old proof says what stands on the host only as long as nothing was sent since.
test("a proof is carried on only if no operation of the joined commit has started", () => {
  run(`
    assert.equal(await ask({}), refused);
    assert.deepEqual(await ask({ ship: "planned", publication: "planned" }), pushed);
    assert.equal(await ask({ publication: "completed", merge: "planned" }), refused);
  `);
});
