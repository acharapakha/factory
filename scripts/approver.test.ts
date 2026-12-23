import assert from "node:assert/strict";
import { test } from "node:test";
import { approverStillCounts } from "../apps/worker/src/bindings/critical.ts";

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
