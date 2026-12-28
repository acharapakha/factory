import assert from "node:assert/strict";
import { test } from "node:test";
import { approverStillCounts, reviewMayApprove } from "../apps/worker/src/bindings/critical.ts";

// Why: the owner ends the mode with a restart. What a program approved before must not ship after it.
test("a program's approval counts only with the mode on, and one that names nobody never does", () => {
  const person = { instanceId: "local", actorId: "holder", kind: "human" } as const;
  const program = {
    instanceId: "local",
    actorId: "bot",
    kind: "client",
    onBehalfOf: "holder",
    via: "helper",
  } as const;
  assert.deepEqual(
    [person, program, null, undefined].map((approver) => [
      approverStillCounts(approver, true),
      approverStillCounts(approver, false),
    ]),
    [
      [true, true],
      [true, false],
      [false, false],
      [false, false],
    ],
  );
});

// A worker must never take another project's permission or bypass a code.
test("the review grant names exactly this project and requires a plain yes", () => {
  const read = (named?: string, code?: string) =>
    reviewMayApprove({ FACTORY_REVIEW_APPROVAL: named, FACTORY_APPROVAL_CODE: code }, "own");
  assert.equal(read(), false);
  assert.equal(read(undefined, "false"), false);
  assert.equal(read("false", "true"), false);
  assert.equal(read("own", "false"), true);
  for (const other of ["true", "other", ""])
    assert.throws(() => read(other, "false"), {
      message: "FACTORY_REVIEW_APPROVAL must be false or the project of FACTORY_PROJECTS",
    });
  for (const code of [undefined, "true", ""])
    assert.throws(() => read("own", code), { message: "FACTORY_REVIEW_APPROVAL needs FACTORY_APPROVAL_CODE=false" });
});
