import { describe, expect, it } from "bun:test";
import { bindings } from "./defects.ts";

describe("conformance", () => {
  // Why: a passing reference connector alone cannot tell us whether the suite catches a broken one.
  it("the conformance suite rejects each defective connector", async () => {
    const control = bindings.find(({ label }) => label === "control");
    if (!control) expect.unreachable("missing control binding");
    for (const { run } of control.cases) await run();

    const rejected: string[] = [];
    for (const { label, cases } of bindings) {
      if (label === "control") continue;
      let failed = false;
      for (const { run } of cases) {
        try {
          await run();
        } catch {
          failed = true;
        }
      }
      if (failed) rejected.push(label);
    }
    expect(rejected).toStrictEqual([
      "per challenge",
      "late issue",
      "double proof",
      "spent loser",
      "lock probe",
      "health",
      "result",
      "bytes",
      "error",
      "readiness",
      "stdout",
      "stderr",
    ]);
  });
});
