import { describe, expect, it } from "bun:test";
import type { Reads } from "@acharapakha/factory-platform-db";
import { planMerge, planPublication, planShip, shipStore } from "../src/activities/index.ts";
import { base, fixture, head, stage } from "./fixture.ts";

const {
  snapshot: { source },
} = await fixture({ openPr: 17, expectedOldRevision: head });
const plans = { ship: planShip, publication: planPublication, merge: planMerge };
const kinds = ["ship", "publication", "merge"] as const;
const pushed = {
  headRevision: "4".repeat(40),
  prNumber: 17,
  representationDigest: `sha256:${"5".repeat(64)}` as const,
  baseSha: "6".repeat(40),
};
const joined = {
  from: pushed.headRevision,
  previousBase: pushed.baseSha,
  baseRevision: base,
  headRevision: head,
  mirror: "item.1",
  pushed,
};

async function ask(states: Partial<Record<keyof typeof plans, string>>, operationId?: string) {
  const operations = new Map<string, { operationId: string; state: string }>();
  for (const kind of kinds) {
    const state = states[kind];
    if (state) operations.set(plans[kind](stage, source).proposal.operationKey, { operationId: kind, state });
  }
  const read = {
    shipRecord: async () => undefined,
    item: async () => ({ status: "running", route: [stage] }),
    shipRecords: async () => [
      { request: { traversalId: stage.traversalId, number: 1, pushed: {} }, result: { variant: "joined" }, joined },
    ],
    changeSummary: async () => ({ repository: source.repository, headRevision: head, baseRevision: base }),
    effect: async ({ operationKey }: { operationKey: string }) => operations.get(operationKey),
  } as unknown as Reads;
  const unexpected = () => expect.unreachable();
  const proofs: unknown[] = [];
  const store = shipStore(
    { projectId: stage.projectId },
    {
      source: unexpected,
      facts: unexpected,
      privateText: unexpected,
      shipment: unexpected,
      closeConflictedMerge: async () => expect.unreachable(),
      closeForJoin: async () => fresh,
      join: async () => async (proof) => {
        proofs.push(proof);
        return { variant: "unmoved" };
      },
    },
    {
      readTogether: async (_, work) => work(read),
      keepShipRecord: async (_, _kind, _id, build) => (await build(read)).body,
    },
  );
  const result = await store.join({
    ...stage,
    number: 2,
    ...(operationId && { pushed: { operationId, approvalId: "approval" } }),
  });
  return { result, proofs };
}
const fresh = { ...pushed, headRevision: head };
const refused: Awaited<ReturnType<typeof ask>> = {
  result: { variant: "refused" as const, reason: "base_moved_after_push" },
  proofs: [],
};
const carried: Awaited<ReturnType<typeof ask>> = { result: { variant: "unmoved" as const }, proofs: [pushed] };

describe("before join", () => {
  // Only the matching operation can justify a new push after a base move.
  it("a second join finds the operation of the joined commit, whichever steps it has", async () => {
    for (const kind of kinds) {
      expect(await ask({ [kind]: "in_progress" }, kind)).toEqual({ result: { variant: "unmoved" }, proofs: [fresh] });
      expect(await ask({ [kind]: "in_progress" }, "another")).toEqual(refused);
      expect(await ask({ [kind]: "planned" })).toEqual(carried);
      expect(await ask({ [kind]: "in_progress" })).toEqual(refused);
    }
  });

  // Starting any operation invalidates the previous push proof.
  it("a proof is carried on only if no operation of the joined commit has started", async () => {
    expect(await ask({})).toEqual(refused);
    expect(await ask({ ship: "planned", publication: "planned" })).toEqual(carried);
    expect(await ask({ publication: "completed", merge: "planned" })).toEqual(refused);
  });
});
