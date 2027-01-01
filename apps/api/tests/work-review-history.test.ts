import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { validateProjectId, validateWorkReviewHistory } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import * as db from "@acharapakha/factory-platform-db";
import { workBindings } from "../src/bindings/work.ts";
import { principal } from "./fixtures/client-sessions.ts";

afterEach(() => mock.restore());

it("settles a single reviewer's objection when both reviewers of the next change clear it", async () => {
  const projectId = "proj-1";
  if (!validateProjectId(projectId)) expect.unreachable();
  const itemId = "item-1";
  const objection = { code: "not_the_ticket", text: "Include the CLI output", paths: [] };
  const reviewed = {
    schemaVersion: 1,
    headRevision: "second-head",
    diffDigest: digest("second-diff"),
    summary: "Checked the corrected change",
    lookedAt: [],
  };
  const noObjections: (typeof objection)[] = [];
  const approval = { ...reviewed, answer: "approve", reasons: noObjections };
  const corrected = {
    traversalId: "second-review",
    headRevision: reviewed.headRevision,
    phase: "completed",
    revoked: false,
  };
  const correctness = {
    ...corrected,
    focus: "correctness",
    runId: "run-correctness",
    answer: approval,
  };
  const design = { ...corrected, focus: "design", runId: "run-design" };
  const runs = [
    {
      ...corrected,
      traversalId: "first-review",
      headRevision: "first-head",
      focus: null,
      runId: "run-first",
      answer: { ...reviewed, headRevision: "first-head", answer: "ask_owner", reasons: [objection] },
    },
    correctness,
    { ...design, phase: "running", answer: null },
  ];
  const reads = {
    item: async () => ({ status: "running", route: [{ stageId: "review", traversalId: corrected.traversalId }] }),
    reviewHistory: async () => runs,
    reviewLabels: async () => null,
  } as unknown as db.Reads;
  spyOn(db, "readTogether").mockImplementation(async (_context, read) => read(reads));
  const handler = new Map(workBindings({ resolveScope: async () => ({ ok: true, value: { projectId } }) }, "test")).get(
    "GetWorkReviewHistory",
  );
  if (!handler) expect.unreachable();

  const firstReasons = async () => {
    const history = await handler(
      principal("owner"),
      {},
      { projectId, id: itemId },
      undefined,
      undefined,
      async () => true,
    );
    if (!validateWorkReviewHistory(history) || history.reviews[0]?.variant !== "answered") expect.unreachable();
    expect<unknown>(history.reviews.map(({ runId }) => runId)).toEqual(["run-first", "run-correctness", "run-design"]);
    return history.reviews[0].reasons;
  };

  expect(await firstReasons()).toEqual([objection]);
  runs[2] = { ...design, answer: { ...reviewed, answer: "ask_owner", reasons: [objection] } };
  expect(await firstReasons()).toEqual([objection]);
  runs[2] = { ...design, answer: approval };
  runs[1] = { ...correctness, answer: { ...reviewed, answer: "ask_owner", reasons: [objection] } };
  expect(await firstReasons()).toEqual([objection]);
  runs[1] = { ...correctness, revoked: true };
  expect(await firstReasons()).toEqual([objection]);
  runs[1] = correctness;
  expect<unknown>(await firstReasons()).toEqual([{ ...objection, settledBy: design.runId }]);
});
