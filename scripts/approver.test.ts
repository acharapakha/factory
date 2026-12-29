import { describe, expect, it } from "bun:test";
import { approverStillCounts, reviewMayApprove } from "../apps/worker/src/bindings/critical.ts";

describe("approver", () => {
  // Why: the owner ends the mode with a restart. What a program approved before must not ship after it.
  it("a program's approval counts only with the mode on, and one that names nobody never does", () => {
    const person = { instanceId: "local", actorId: "holder", kind: "human" } as const;
    const program = {
      instanceId: "local",
      actorId: "bot",
      kind: "client",
      onBehalfOf: "holder",
      via: "helper",
    } as const;
    expect(
      [person, program, null, undefined].map((approver) => [
        approverStillCounts(approver, true),
        approverStillCounts(approver, false),
      ]),
    ).toStrictEqual([
      [true, true],
      [true, false],
      [false, false],
      [false, false],
    ]);
  });

  // A worker must never take another project's permission or bypass a code.
  it("the review grant names exactly this project and requires a plain yes", () => {
    const read = (named?: string, code?: string) =>
      reviewMayApprove({ FACTORY_REVIEW_APPROVAL: named, FACTORY_APPROVAL_CODE: code }, "own");
    expect(read()).toBe(false);
    expect(read(undefined, "false")).toBe(false);
    expect(read("false", "true")).toBe(false);
    expect(read("own", "false")).toBe(true);
    for (const other of ["true", "other", ""])
      expect(() => read(other, "false")).toThrow(
        expect.objectContaining({
          message: "FACTORY_REVIEW_APPROVAL must be false or the project of FACTORY_PROJECTS",
        }),
      );
    for (const code of [undefined, "true", ""])
      expect(() => read("own", code)).toThrow(
        expect.objectContaining({ message: "FACTORY_REVIEW_APPROVAL needs FACTORY_APPROVAL_CODE=false" }),
      );
  });
});
