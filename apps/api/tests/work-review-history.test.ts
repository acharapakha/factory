import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { validateProjectId, validateWorkReviewHistory } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import * as db from "@acharapakha/factory-platform-db";
import { workBindings } from "../src/bindings/work.ts";
import { principal } from "./fixtures/client-sessions.ts";

afterEach(() => mock.restore());

it.each(["correctness", "design"])("settles earlier objections after a verified %s correction", async (focus) => {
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
    focus: focus === "design" ? "correctness" : "design",
    runId: "run-correctness",
    answer: approval,
  };
  const objector = {
    ...corrected,
    focus,
    runId: "run-objector",
    answer: { ...reviewed, answer: "ask_owner", reasons: [objection] },
  };
  const returning = {
    ...objector,
    traversalId: "third-review",
    runId: "run-return",
    headRevision: "third-head",
    answer: { ...approval, headRevision: "third-head", diffDigest: digest("third-diff") },
  };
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
    objector,
    returning,
  ];
  let passed = false;
  const reads = {
    item: async () => ({ status: "running", route: [{ stageId: "review", traversalId: corrected.traversalId }] }),
    reviewHistory: async () => runs,
    reviewLabels: async () => null,
    review: async (_id: string, _evenRevoked: boolean, selection: { traversalId: string }) =>
      passed && selection.traversalId === returning.traversalId
        ? { ...returning, other: { runId: correctness.runId, answer: approval } }
        : null,
  } as unknown as db.Reads;
  spyOn(db, "readTogether").mockImplementation(async (_context, read) => read(reads));
  const handler = new Map(workBindings({ resolveScope: async () => ({ ok: true, value: { projectId } }) }, "test")).get(
    "GetWorkReviewHistory",
  );
  if (!handler) expect.unreachable();

  const reasons = async () => {
    const history = await handler(
      principal("owner"),
      {},
      { projectId, id: itemId },
      undefined,
      undefined,
      async () => true,
    );
    if (!validateWorkReviewHistory(history)) expect.unreachable();
    expect<unknown>(history.reviews.map(({ runId }) => runId)).toEqual([
      "run-first",
      "run-correctness",
      "run-objector",
      "run-return",
    ]);
    return history.reviews.flatMap((review) => (review.variant === "answered" ? review.reasons : []));
  };

  expect<unknown>((await reasons())[0]).toEqual(objection);
  passed = true;
  const settled = { ...objection, settledBy: returning.runId };
  expect<unknown>(await reasons()).toEqual([settled, settled]);
  runs[1] = { ...correctness, revoked: true };
  expect<unknown>(await reasons()).toEqual([objection, objection]);
});
