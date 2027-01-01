import { describe, expect, it } from "bun:test";
import { type Handoff, type HandoffRecord, type Labels, validateHandoffRecord } from "@acharapakha/factory-contracts";
import { handoffsFor, type StoredHandoff } from "@acharapakha/factory-platform-db";

const labels: Labels = { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] };
const claims: Handoff = {
  typeOfWork: "implementation",
  result: "done",
  smooth: "yes",
  done: ["Ran the tests"],
  deviations: [{ what: "Left the docs", why: "They are generated" }],
  decisions: [{ what: "Kept the parser", why: "Two callers need it" }],
  open: ["The docs"],
};

function left(runId: string, role: HandoffRecord["role"], visit: string, more: object = { claims }): StoredHandoff {
  const author = "claims" in more ? "agent" : "factory";
  const record: unknown = {
    format: 1,
    handoffId: `handoff-${runId}`,
    itemId: "item",
    runId,
    author,
    role,
    typeOfWork: role === "reviewer" ? "review" : "implementation",
    result: author === "agent" ? "done" : "interrupted",
    smooth: author === "agent" ? "yes" : "unknown",
    recordedAt: "2026-01-01T00:00:00.000Z",
    facts: {},
    ...more,
  };
  if (!validateHandoffRecord(record)) throw new Error("Invalid test handoff");
  const { facts: _, ...rest } = record;
  return {
    record: rest,
    assignmentId: `assignment-${visit}-${role}`,
    traversalId: visit,
    labels: author === "agent" ? labels : null,
    runState: "completed",
    measured: {},
    summary: null,
  };
}
const me = (visit: string, role: string) => ({ runId: "me", assignmentId: `assignment-${visit}-${role}` });
const ids = (passed: ReturnType<typeof handoffsFor>) => passed.map(({ handoffId, brief }) => [handoffId, brief]);
const [a, b] = ["a".repeat(40), "b".repeat(40)];

describe("handoffs for the next agent", () => {
  const writer = left("writer-1", "writer", "build-1", { claims, revision: a });
  const review = left("review-1", "reviewer", "review-1", { claims, revision: a });
  const repair = left("writer-2", "writer", "build-2", { claims, revision: b });

  it("the first reviewer of a version gets those of its makers without their reasons, also in a repair round", () => {
    const passed = handoffsFor([writer], me("review-1", "reviewer"), "review-1", a);
    expect(ids(passed)).toStrictEqual([["handoff-writer-1", true]]);
    expect(passed[0]?.labels).toStrictEqual(labels);
    expect(ids(handoffsFor([writer, review, repair], me("review-2", "reviewer"), "review-2", b))).toStrictEqual([
      ["handoff-writer-1", true],
      ["handoff-review-1", false],
      ["handoff-writer-2", true],
    ]);
  });

  it("a correction keeps earlier reviews and the latest writer's full handoff", () => {
    const earlier = Array.from({ length: 7 }, (_, index) =>
      left(`old-${index}`, "reviewer", `visit-${index}`, index ? { claims, revision: a } : {}),
    );
    const beside = left("beside", "reviewer", "review-2", { claims, revision: b });
    const passed = handoffsFor(
      [writer, ...earlier, repair, { ...beside, assignmentId: "other-focus" }],
      me("review-2", "reviewer"),
      "review-2",
      b,
      true,
    );
    expect(ids(passed)).toStrictEqual([
      ["handoff-writer-1", true],
      ...earlier.map(({ record }) => [record.handoffId, false]),
      ["handoff-writer-2", false],
    ]);
  });

  it("the second writer and a later reviewer of the same version get all", () => {
    for (const [role, reviewed] of [
      ["writer", undefined],
      ["reviewer", a],
    ] as const)
      expect(ids(handoffsFor([writer, review], me("next", role), "next", reviewed))).toStrictEqual([
        ["handoff-writer-1", false],
        ["handoff-review-1", false],
      ]);
  });

  it("a corrected plan on the same commit has a first reviewer again", () => {
    const plan = left("plan-2", "researcher", "plan-2", { claims, revision: a });
    expect(ids(handoffsFor([review, plan], me("review-2", "reviewer"), "review-2", a))).toStrictEqual([
      ["handoff-review-1", false],
      ["handoff-plan-2", true],
    ]);
  });

  it("a reviewer does not get what the one beside it left, and is still the first", () => {
    const beside = { ...review, assignmentId: "assignment-beside" };
    expect(ids(handoffsFor([writer, beside], me("review-1", "reviewer"), "review-1", a))).toStrictEqual([
      ["handoff-writer-1", true],
    ]);
  });

  it("a factory handoff is passed on only to the run that takes the place of the one that ended", () => {
    const cut = left("cut", "writer", "build-1", {});
    expect(ids(handoffsFor([cut], me("build-1", "writer"), "build-1", undefined))).toStrictEqual([
      ["handoff-cut", false],
    ]);
    expect(handoffsFor([cut], me("review-1", "reviewer"), "review-1", a)).toHaveLength(0);
  });
});
